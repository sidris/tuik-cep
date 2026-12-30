// Veri Merkezi — bilgi yarışması: günün soru havuzu. Sorular da şıklar da resmî seriden kurallarla üretilir, yapay zekâ kullanılmaz.
// Yanlış şıklar aynı göstergenin önceki dönemlerdeki gerçek değerleridir. Hangi üç sorunun sorulacağını telefon seçer
// (yanlış bilinenler birkaç gün sonra yeniden sorulur); puanlar da yalnızca telefonda tutulur.

import { INDICATORS, rowsFor, trNum, todayTR, ppkDecisions, yeniAciklananlar, CB_MEETINGS } from "./worker.js";

const AYLAR = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
const AYDA = ["Ocak’ta", "Şubat’ta", "Mart’ta", "Nisan’da", "Mayıs’ta", "Haziran’da", "Temmuz’da", "Ağustos’ta", "Eylül’de", "Ekim’de", "Kasım’da", "Aralık’ta"];
const yuzde = (d) => (v) => `${v < 0 ? "−" : ""}%${trNum(Math.abs(v), d)}`;
const endeks = (v) => trNum(v, 1);

// soru: değer sorusu, yon: yön sorusu (yoksa sorulmaz). {d} dönem ("Kasım’da", "3. çeyrekte"). onem: seçilme ağırlığı.
// ara: şıklar arasındaki en küçük fark; ondalık ezberletmemek için
const SORULAR = [
  { id: "tufe", ad: "Yıllık TÜFE", onem: 5, ara: 0.5, f: yuzde(2), soru: "{d} yıllık enflasyon kaç oldu?", yon: "{d} yıllık enflasyon önceki aya göre ne yaptı?" },
  { id: "aylik_tufe", ad: "Aylık TÜFE", onem: 5, ara: 0.3, f: yuzde(2), soru: "{d} aylık TÜFE kaç oldu?" },
  { id: "cekirdek_c", ad: "Yıllık C endeksi", onem: 3, ara: 0.5, f: yuzde(2), soru: "{d} C endeksinin yıllık artışı kaçtı?", yon: "{d} yıllık çekirdek enflasyon (C) önceki aya göre ne yaptı?" },
  { id: "ufe", ad: "Yıllık Yİ-ÜFE", onem: 3, ara: 0.5, f: yuzde(2), soru: "{d} yıllık üretici enflasyonu (Yİ-ÜFE) kaç oldu?" },
  { id: "issizlik", ad: "İşsizlik oranı", onem: 5, ara: 0.3, f: yuzde(1), soru: "{d} işsizlik oranı kaç oldu?", yon: "{d} işsizlik oranı önceki aya göre ne yaptı?" },
  { id: "gsyh_yillik", ad: "Yıllık büyüme", onem: 4, ara: 0.5, f: yuzde(1), soru: "{d} ekonomi yıllık yüzde kaç büyüdü?" },
  { id: "sanayi", ad: "Aylık sanayi üretimi", onem: 2, f: yuzde(1), yon: "{d} sanayi üretimi önceki aya göre ne yaptı?", isaret: true },
  { id: "rezerv", ad: "TCMB brüt rezervi", onem: 4, ara: 4, f: (v) => `${trNum(v, 1)} milyar $`, adim: 4, soru: "TCMB’nin brüt rezervi son açıklanan haftada kaç milyar dolardı?", yon: "TCMB’nin brüt rezervi son haftada ne yaptı?" },
  { id: "usd", ad: "Dolar/TL", onem: 3, ara: 1, f: (v) => `${trNum(v, 1)} TL`, adim: 21, soru: "TCMB dolar kuru şu an yaklaşık kaç TL?" },
  { id: "eur", ad: "Euro/TL", onem: 2, ara: 1, f: (v) => `${trNum(v, 1)} TL`, adim: 21, soru: "TCMB euro kuru şu an yaklaşık kaç TL?" },
  { id: "bek_12ay", ad: "12 ay sonrası enflasyon beklentisi", onem: 3, ara: 0.3, f: yuzde(2), soru: "{a} anketinde 12 ay sonrası için enflasyon beklentisi kaçtı?", yon: "{a} anketinde 12 ay sonrasının enflasyon beklentisi ne yaptı?" },
  { id: "ekonomik_guven", ad: "Ekonomik güven endeksi", onem: 2, ara: 1, f: endeks, soru: "{d} ekonomik güven endeksi kaç oldu?", yon: "{d} ekonomik güven endeksi ne yaptı?" },
  { id: "tuketici_guven", ad: "Tüketici güven endeksi", onem: 2, ara: 1, f: endeks, soru: "{d} tüketici güven endeksi kaç oldu?", yon: "{d} tüketici güveni ne yaptı?" },
  { id: "konut_satis", ad: "Konut satışı", onem: 2, ara: 8000, f: (v) => `${trNum(v / 1000, 0)} bin`, soru: "{d} yaklaşık kaç konut satıldı?" },
  { id: "kko", ad: "Kapasite kullanım oranı", onem: 1, ara: 0.4, f: yuzde(1), soru: "{d} imalat sanayinde kapasite kullanım oranı kaçtı?" },
  { id: "cari_12ay", ad: "12 aylık cari denge", onem: 2, ara: 2, f: (v) => `${v < 0 ? "−" : ""}${trNum(Math.abs(v), 1)} milyar $`, soru: "{a} itibarıyla son 12 ayın cari dengesi kaç milyar dolar?" },
];

// Aynı gün herkese aynı şıklar: tarih ve soru adından üretilen sabit sayı
export function tohum(s) { let h = 2166136261; for (const c of s) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619); } return (h >>> 0) / 4294967296; }

const donemDe = (def, t) => { const m = Number(t.slice(5, 7)); return def.frekansK === "c" ? `${Math.ceil(m / 3)}. çeyrekte` : AYDA[m - 1]; };
const donemAdi = (def, t) => { const [y, m, d] = t.split("-").map(Number); return def.frekansK === "c" ? `${y} ${Math.ceil(m / 3)}. çeyrek` : def.frekansK === "a" ? `${AYLAR[m - 1]} ${y}` : `${d} ${AYLAR[m - 1]} ${y}`; };

export function seriSorulari(q, def, rows, gun, yeni = false) {
  if (!rows || rows.length < 4) return [];
  const son = rows[rows.length - 1], once = rows[rows.length - 2], dogru = q.f(son[1]);
  const m = Number(son[0].slice(5, 7));
  const yaz = (s) => { const t = s.replace("{d}", donemDe(def, son[0])).replace("{a}", AYLAR[m - 1]); return t.charAt(0).toLocaleUpperCase("tr") + t.slice(1); };
  const adim = q.adim || 1, eski = rows[rows.length - 1 - adim] || once;
  const ortak = { id: q.id, ad: q.ad, onem: q.onem, yeni, dogruMetin: dogru, donem: donemAdi(def, son[0]), onceki: { deger: q.f(eski[1]), donem: donemAdi(def, eski[0]) },
    seri: rows.slice(-24 * (def.frekansK === "g" ? 3 : 1)).map((r) => r[1]), kaynak: /TÜİK/.test(def.uretici || "") ? "TÜİK" : /TCMB/.test(def.uretici || "") ? "TCMB" : def.uretici || "TCMB EVDS" };
  const out = [];
  if (q.soru) {
    // Şıklar: son bir yılın gerçek değerlerinden, birbirine ve doğruya en az "ara" kadar uzak olanlar. Seri çok durağansa aralık daraltılır.
    let aday = [];
    for (const ara of [q.ara || 0, (q.ara || 0) / 2, (q.ara || 0) / 4, 0]) {
      aday = [];
      for (let i = rows.length - 1 - adim, k = 0; i >= 0 && k < 12; i -= adim, k++) {
        const v = rows[i][1], m = q.f(v);
        if ([{ m: dogru, v: son[1] }, ...aday].every((a) => a.m !== m && Math.abs(a.v - v) >= ara - 1e-9)) aday.push({ m, v });
      }
      if (aday.length >= 2) break;
    }
    if (aday.length >= 2) {
      const ikinci = 1 + Math.floor(tohum(`${gun}${q.id}`) * (aday.length - 1));
      const sik = [{ m: dogru, v: son[1] }, aday[0], aday[ikinci]].sort((a, b) => a.v - b.v);
      out.push({ ...ortak, anahtar: `${q.id}:d`, soru: yaz(q.soru), secenekler: sik.map((s) => s.m), dogru: sik.findIndex((s) => s.m === dogru) });
    }
  }
  if (q.yon) {
    // isaret: serinin kendisi değişim oranıysa yönü işaretinden okunur
    const a = q.isaret ? 0 : once[1], esit = q.f(son[1]) === q.f(a);
    const kiyas = q.isaret ? {} : { onceki: { deger: q.f(once[1]), donem: donemAdi(def, once[0]) } };
    if (!esit) out.push({ ...ortak, ...kiyas, anahtar: `${q.id}:y`, soru: yaz(q.yon), secenekler: ["Arttı", "Azaldı"], dogru: son[1] > a ? 0 : 1 });
  }
  return out;
}

export function ppkSorulari(kararlar, toplantilar, now) {
  const out = [], son = kararlar[kararlar.length - 1];
  const gunYaz = (iso) => `${Number(iso.slice(8, 10))} ${AYLAR[Number(iso.slice(5, 7)) - 1]}`;
  if (son) {
    const f = (v) => yuzde(Number.isInteger(v) ? 0 : 1)(v), d = f(son[1]);
    const onceki = [...kararlar].reverse().find((k) => k[1] !== son[1]);
    // Yakın ve gerçekçi şıklar: son farklı faiz ve ters yönde aynı büyüklükte adım
    const adim = onceki ? onceki[1] - son[1] : 1, l = [son[1], son[1] + adim, son[1] - adim].sort((a, b) => a - b);
    out.push({ id: "politika_faizi", ad: "Politika faizi", onem: 5, yeni: now - Date.parse(son[0]) < 3 * 86400000, anahtar: "politika_faizi:d", soru: "TCMB’nin politika faizi şu an kaç?", secenekler: l.map(f), dogru: l.indexOf(son[1]), dogruMetin: d,
      donem: `${gunYaz(son[0])} ${son[0].slice(0, 4)} kararı`, ...(onceki ? { onceki: { deger: f(onceki[1]), donem: `${gunYaz(onceki[0])} ${onceki[0].slice(0, 4)}` } } : {}), seri: kararlar.slice(-12).map((k) => k[1]), kaynak: "TCMB" });
  }
  const t = toplantilar.filter((x) => x.banka === "TCMB" && Date.parse(x.zaman) > now).slice(0, 3);
  if (t.length === 3) out.push({ id: "ppk_tarih", ad: "Sıradaki PPK toplantısı", onem: 3, yeni: false, anahtar: "ppk_tarih:d", soru: "Bir sonraki PPK toplantısı ne zaman?", secenekler: t.map((x) => gunYaz(x.zaman)), dogru: 0, dogruMetin: gunYaz(t[0].zaman), donem: t[0].zaman.slice(0, 4), kaynak: "TCMB takvimi" });
  return out;
}

const KV = "yarisma-v2";
export async function soruHavuzu(env, now = new Date()) {
  const gun = todayTR(now);
  const c = env.CHAT ? JSON.parse((await env.CHAT.get(KV)) || "null") : null;
  if (c && c.gun === gun && now - Date.parse(c.zaman) < 3600000) return c;
  const bas = new Date(now.getTime() - 4 * 366 * 86400000).toISOString().slice(0, 10);
  const yeni = new Set((await yeniAciklananlar(env, now, 2).catch(() => [])).map((x) => x.id));
  const l = await Promise.all(SORULAR.map(async (q) => {
    const def = INDICATORS.find((d) => d.id === q.id);
    if (!def) return [];
    return seriSorulari(q, def, await rowsFor(env, def, bas, now), gun, yeni.has(q.id));
  }).map((p) => p.catch((e) => { console.log("yarışma sorusu", e && e.message); return []; })));
  const sorular = [...ppkSorulari(await ppkDecisions(env), CB_MEETINGS, now.getTime()), ...l.flat()];
  const v = { gun, zaman: now.toISOString(), sorular };
  if (env.CHAT && sorular.length >= 6) await env.CHAT.put(KV, JSON.stringify(v), { expirationTtl: 2 * 86400 }).catch(() => {});
  return v;
}

export const handleYarisma = async (env) => Response.json(await soruHavuzu(env));
