// Katalogdaki her seri kodunu kaynağına sorarak doğrular (GitHub Actions'ta çalışır).
// Çıktı: iş özeti (markdown tablo) + katalog-durum.json
import { writeFileSync, appendFileSync } from "node:fs";
import { KATALOG } from "./katalog.js";
import { evdsAll, fredSeries, isoDate } from "./worker.js";
import { yahooGecmis } from "./anlik.js";

const env = { EVDS_API_KEY: (process.env.EVDS_API_KEY || "").trim(), FRED_API_KEY: (process.env.FRED_API_KEY || "").trim() };
const now = new Date();
const today = now.toISOString().slice(0, 10);
const start = new Date(now.getTime() - 3 * 366 * 86400000).toISOString().slice(0, 10);
// Beklenen en uzun gecikme (gün): bunu aşan seri "eski" sayılır
const MAX_GECIKME = { g: 10, h: 21, a: 80, c: 200, karar: 9999 };

async function fredMeta(kod) {
  const r = await fetch(`https://api.stlouisfed.org/fred/series?series_id=${kod}&api_key=${env.FRED_API_KEY}&file_type=json`);
  const j = await r.json();
  const s = j.seriess && j.seriess[0];
  return s ? { ad: s.title, frekans: s.frequency, birim: s.units, mevsim: s.seasonal_adjustment_short, guncelleme: s.last_updated, baslangic: s.observation_start, bitis: s.observation_end } : null;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const out = [];
for (const d of KATALOG) {
  if (d.kaynak === "tcmb" || d.kaynak === "hesap") { out.push({ id: d.id, ad: d.ad, kaynak: d.kaynak, kod: d.kod, durum: d.kaynak === "tcmb" ? "karar tablosu" : "hesaplanacak" }); continue; }
  const rec = { id: d.id, ad: d.ad, kaynak: d.kaynak, kod: d.kod, frekans: d.frekans };
  try {
    let rows;
    if (d.kaynak === "yahoo") {
      rows = await yahooGecmis(d.kod, start, today);
    } else if (d.kaynak === "fred") {
      rows = await fredSeries(env, d.kod, start, today, d.units || "lin");
      rec.meta = await fredMeta(d.kod).catch(() => null);
      await sleep(600); // FRED: dakikada 120 istek sınırı
    } else {
      rows = (await evdsAll(env, d.kod, start, today, d.formul || "")).filter((r) => typeof r[1] === "number");
    }
    if (!rows.length) { rec.durum = "VERİ YOK"; out.push(rec); continue; }
    const [t, v] = rows[rows.length - 1];
    rec.son_tarih = isoDate(t);
    rec.son_deger = v;
    rec.gozlem = rows.length;
    const gecikme = Math.round((now - new Date(rec.son_tarih)) / 86400000);
    rec.gecikme_gun = gecikme;
    rec.durum = gecikme > (d.gecikme ?? MAX_GECIKME[d.frekans] ?? 120) ? "ESKİ" : "tamam";
  } catch (e) {
    rec.durum = "HATA";
    rec.hata = String(e && e.message).replace(env.FRED_API_KEY, "***").replace(env.EVDS_API_KEY, "***").slice(0, 160);
  }
  out.push(rec);
}

writeFileSync("katalog-durum.json", JSON.stringify({ tarih: now.toISOString(), seriler: out }, null, 1));
const say = (k) => out.filter((r) => r.durum === k).length;
let md = `## Katalog doğrulaması (${today})\n\n`;
md += `Toplam ${out.length} · tamam ${say("tamam")} · eski ${say("ESKİ")} · veri yok ${say("VERİ YOK")} · hata ${say("HATA")} · hesap/karar ${say("hesaplanacak") + say("karar tablosu")}\n\n`;
md += "| Durum | id | Gösterge | Kaynak | Kod | Son gözlem | Son değer | Gecikme | Kaynaktaki ad |\n|---|---|---|---|---|---|---|---|---|\n";
for (const r of out) {
  md += `| ${r.durum} | ${r.id} | ${r.ad} | ${r.kaynak} | ${r.kod} | ${r.son_tarih || ""} | ${r.son_deger ?? ""} | ${r.gecikme_gun ?? ""} | ${(r.meta && `${r.meta.ad} (${r.meta.frekans}, ${r.meta.birim}, ${r.meta.mevsim})`) || r.hata || ""} |\n`;
}
console.log(md);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, md);
