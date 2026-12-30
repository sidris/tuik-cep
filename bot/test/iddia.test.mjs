import assert from "node:assert/strict";
import { INDICATORS, onemliRevizyonlar, revizyonOzeti } from "../worker.js";
import { sayiCoz, degerlendir, bultenDegerlendir, cevapTaslagi, sayfaOzeti, iddiaKontrol, istem, bultenRakamlari, duzelt, sureBasi, rakamBul } from "../iddia.js";

const D = (id) => INDICATORS.find((d) => d.id === id);
const ay = (b, v) => { let [y, m] = b.split("-").map(Number); return v.map((x) => { const t = `${y}-${String(m).padStart(2, "0")}-01`; if (++m > 12) { m = 1; y++; } return [t, x]; }); };

// sayılar
for (const [s, v, tol] of [["%9,3", 9.3, 0.05], ["yüzde 30,08", 30.08, 0.005], ["143,3 milyar dolar", 143.3e9, 0.05e9], ["3 milyon 352 bin", 3352000, 500], ["11.476", 11476, 0.5], ["9.3", 9.3, 0.05], ["1,234.5", 1234.5, 0.05], ["-%7,40", -7.4, 0.005], ["%-2,15", -2.15, 0.005], ["%30", 30, 0.5]]) {
  const r = sayiCoz(s); assert.ok(Math.abs(r.v - v) < 1e-6 * Math.max(1, Math.abs(v)), `${s} → ${r.v}`); assert.ok(Math.abs(r.tol - tol) < 1e-6 * Math.max(1, tol), `${s} tol ${r.tol}`);
}
assert.equal(sayiCoz("arttı"), null);

const tufe = ay("2025-09", [33.29, 32.87, 31.07, 30.89, 30.65, 31.53, 30.87, 32.37, 32.61, 32.11, 31.75, 31.51, 29.73, 29.77, 30.08]);
const aylik = ay("2026-08", [1.84, 1.84, 2.58, 1.11]);
const h = (c, d = D("tufe"), r = tufe, k = []) => degerlendir(c, d, r, k);
assert.equal(h({ tur: "deger", sayi: "%30,08" }).hukum, "dogru");
assert.equal(h({ tur: "deger", sayi: "%30" }).hukum, "dogru");
assert.equal(h({ tur: "deger", sayi: "%31" }).hukum, "yanlis");
assert.equal(h({ tur: "deger", sayi: "%29,77" }).hukum, "baglam"); // geçen ayın verisi
assert.equal(h({ tur: "deger", sayi: "%29,77", donem: "2026-10" }).hukum, "dogru");
assert.equal(h({ tur: "deger", sayi: "%29,77", donem: "2026-11" }).hukum, "yanlis");
assert.equal(h({ tur: "deger", sayi: "%30", donem: "2026-12" }).hukum, "belirsiz"); // henüz açıklanmadı
assert.equal(h({ tur: "deger", sayi: "%1,11" }, D("tufe"), tufe, [{ def: D("aylik_tufe"), rows: aylik }]).hukum, "baglam"); // aylık rakam
const isz = ay("2026-08", [7.9, 8.5, 8.4, 9.3]);
assert.equal(h({ tur: "degisim", sayi: "0,9 puan", olcu: "puan", yon: "artti" }, D("issizlik"), isz).hukum, "dogru");
assert.equal(h({ tur: "degisim", sayi: "%0,9", olcu: "yuzde", yon: "artti" }, D("issizlik"), isz).hukum, "baglam");
assert.equal(h({ tur: "degisim", sayi: "0,9 puan", olcu: "puan", yon: "azaldi" }, D("issizlik"), isz).hukum, "yanlis");
assert.equal(h({ tur: "yon", yon: "artti", bas_donem: "2025-11" }).hukum, "yanlis");
assert.equal(h({ tur: "uc", yon: "en_yuksek", bas_donem: "2026-08" }, D("issizlik"), isz).hukum, "dogru");
assert.equal(h({ tur: "uc", yon: "en_yuksek", bas_donem: "2015-01" }, D("issizlik"), isz).hukum, "belirsiz"); // veri yetmiyor
assert.equal(h({ tur: "uc", yon: "en_dusuk", bas_donem: "2025-10" }).hukum, "yanlis");
const rez = [["2026-12-04", 140.249], ["2026-12-11", 144.3], ["2026-12-18", 143.26]];
assert.equal(h({ tur: "deger", sayi: "143,3 milyar dolar" }, D("rezerv"), rez).hukum, "dogru");
assert.equal(h({ tur: "deger", sayi: "153,3 milyar dolar" }, D("rezerv"), rez).hukum, "yanlis");
assert.equal(h({ tur: "degisim", sayi: "1 milyar dolar", olcu: "birim", yon: "azaldi" }, D("rezerv"), rez).hukum, "dogru");
const usd = [["2026-12-28", 51.4565], ["2026-12-29", 51.5575], ["2026-12-30", 51.5831]];
assert.equal(h({ tur: "esik", sayi: "50 lirayı", yon: "ustu" }, D("usd"), usd).hukum, "dogru");
assert.equal(h({ tur: "deger", sayi: "51,60" }, D("usd"), usd).hukum, "dogru");
assert.equal(h({ tur: "deger", sayi: "55,60" }, D("usd"), usd).hukum, "yanlis");
assert.equal(h({ tur: "diger", sayi: "" }).hukum, "belirsiz");
assert.equal(degerlendir({ tur: "deger", sayi: "%5" }, D("tufe"), []).hukum, "belirsiz");

// bülten rakamı
const b = { etiket: "Genç işsizlik", deger: "%18,1", degisim: "bir önceki aya göre: 3,0 puan artış", donem: "Kasım 2026" };
assert.equal(bultenDegerlendir({ tur: "deger", sayi: "%18,1" }, b).hukum, "dogru");
assert.equal(bultenDegerlendir({ tur: "deger", sayi: "%15,1" }, b).hukum, "yanlis");
assert.equal(bultenDegerlendir({ tur: "degisim", sayi: "3 puan", yon: "artti" }, b).hukum, "dogru");
assert.equal(bultenDegerlendir({ tur: "degisim", sayi: "3 puan", yon: "azaldi" }, b).hukum, "yanlis");
assert.equal(bultenDegerlendir({ tur: "degisim", sayi: "0,71 puan", yon: "artti" }, { ...b, deger: "%35,11", degisim: "önceki ay: %34,40" }).hukum, "dogru");
assert.equal(bultenDegerlendir({ tur: "deger", sayi: "3 milyon 352 bin" }, { ...b, deger: "3,35 milyon kişi" }).hukum, "dogru");
assert.equal(bultenDegerlendir({ tur: "uc", sayi: "%18,1" }, b).hukum, "belirsiz");

assert.equal(duzelt({ gosterge: "Yıllık TÜFE" }).gosterge, "tufe");
assert.equal(duzelt({ gosterge: "politika faizi", rakam: "yok", donem: "yok" }).gosterge, "politika_faizi");
assert.deepEqual([duzelt({ gosterge: "uydurma" }).gosterge, duzelt({ rakam: "b7-0" }).rakam, duzelt({ donem: "yok" }).donem], ["", "7-0", ""]);

assert.equal(sureBasi("son iki yılın zirvesine çıktı", "2026-11-01"), "2024-11");
assert.equal(sureBasi("son 18 ayın en düşüğü", "2026-11-01"), "2025-05");
assert.equal(h({ tur: "uc", yon: "en_yuksek", alinti: "son 3 ayın zirvesi" }, D("issizlik"), isz).hukum, "dogru");
const RL = [{ no: "1-0", etiket: "Genç nüfusta işsizlik oranı" }, { no: "1-1", etiket: "İpotekli konut satışları" }, { no: "1-2", etiket: "Konut satışları (yıllık)" }];
assert.equal(rakamBul("Genç işsizliği", RL).no, "1-0");
assert.equal(rakamBul("Konut satışı", RL).no, "1-2");
assert.equal(rakamBul("Erkek işsizliği", RL), null);
assert.equal(rakamBul("İşsizlik", RL), null);

// akış: model metinde olmayan cümle ya da sayı uydurursa hüküm yok
const feed = [{ id: 7, title: "İşgücü İstatistikleri", period: "Kasım 2026", url: "u", ai: { rakamlar: [b] } }];
let modelYanit = [];
const eskiFetch = globalThis.fetch;
globalThis.fetch = async (u, o) => {
  u = String(u);
  if (u.includes("feed.json")) return Response.json(feed);
  if (u.includes("generativelanguage")) { assert.ok(JSON.parse(o.body).generationConfig.responseSchema); return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify({ iddialar: modelYanit }) }] } }] }); }
  if (u.startsWith("https://haber.example.com")) return new Response(`<title>x</title><meta property="og:title" content="Genç işsizliği %18,1&#39;e çıktı"><meta name="description" content="Veri">`, { headers: { "content-type": "text/html" } });
  return new Response("yok", { status: 404 });
};
modelYanit = [{ alinti: "Politika faizi %36", konu: "faiz", gosterge: "politika_faizi", tur: "deger", sayi: "%36" }, { alinti: "uydurma cümle %5", konu: "", gosterge: "yok", rakam: "yok", tur: "deger" }, { alinti: "genç işsizliği %15", konu: "genç", rakam: "7-0", tur: "deger", sayi: "%15" }, { alinti: "genç işsizliği %15", konu: "genç", rakam: "7-0", tur: "deger", sayi: "%19" }];
let r = await iddiaKontrol({ GEMINI_API_KEY: "x" }, { metin: "Politika faizi %36, genç işsizliği %15 oldu." }, new Date("2026-12-30T12:00:00Z"));
assert.deepEqual(r.iddialar.map((x) => x.hukum), ["dogru", "yanlis", "belirsiz"]);
assert.ok(r.cevap.includes("%18,1") && !r.cevap.includes("36"));
modelYanit = [{ alinti: "Genç işsizliği %18,1'e çıktı", konu: "genç", rakam: "7-0", tur: "deger", sayi: "%18,1" }];
r = await iddiaKontrol({ GEMINI_API_KEY: "x" }, { metin: "https://haber.example.com/a" });
assert.equal(r.iddialar[0].hukum, "dogru");
assert.ok((await iddiaKontrol({ GEMINI_API_KEY: "x" }, { metin: "https://x.example.org/a" })).hata);
assert.ok((await iddiaKontrol({ GEMINI_API_KEY: "x" }, { metin: "kısa" })).hata);
globalThis.fetch = eskiFetch;
assert.equal(sayfaOzeti("<title>A &amp; B</title>"), "A & B");
assert.equal(cevapTaslagi([{ hukum: "belirsiz" }]), "");
assert.ok(istem("2026-12-30", bultenRakamlari(feed)).includes("7-0: İşgücü"));

// revizyon özeti
const now = new Date("2026-12-30T12:00:00Z"), dg = [{ t: "2026-08-01", eski: 7.8, yeni: 7.9 }, { t: "2026-10-01", eski: 8.3, yeni: 8.4 }];
const l = onemliRevizyonlar(D("issizlik"), dg, now);
assert.equal(revizyonOzeti(D("issizlik"), l, dg, [["2026-07-01", 8.2], ...isz]), "2 ayın değeri en çok 0,1 puan değişti. Son üç dönemin yönü aynı kaldı.");
assert.ok(onemliRevizyonlar(D("rezerv"), [{ t: "2026-12-11", eski: 144300, yeni: 143300 }], now)[0].yeni.startsWith("143,3"));
console.log("iddia kontrolü testleri geçti");
