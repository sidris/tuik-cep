import assert from "node:assert/strict";
import { reelFaiz, yillikBilesik, donemYillik, bilesik, aylikEsdeger, enflasyonPatikasi, gerekliAylik, ucDeger, hesapla, denEki } from "../hesap.js";

// Temel formüller (Python ile bağımsız doğrulandı)
assert.equal(reelFaiz(36, 23.5), 10.12);
assert.equal(yillikBilesik(1.5), 19.56);
assert.equal(donemYillik(10, 5), 25.7);
assert.equal(bilesik([2.1, 1.8, 1.5]), 5.5);
assert.equal(aylikEsdeger(20, 12), 1.531);
assert.equal(hesapla({ islem: "reel_faiz", a: 36, b: 23.5 }).sonuc, 10.12);
assert.equal(hesapla({ islem: "bilesik", liste: "2.1 1.8 1.5" }).sonuc, 5.5);
assert.equal(hesapla({ islem: "bilesik", liste: "2,1, 1,8, 1,5" }).sonuc, 5.5);
assert.equal(hesapla({ islem: "fark", a: 36, b: 35.5 }).baz_puan, -50);
assert.throws(() => hesapla({ islem: "bilinmeyen" }));

// Ek uyumu
assert.deepEqual([2024, 2026, 2021, 2020, 2019, 2010, 2030, 2000, 2025, 2017].map(denEki),
  ["'ten", "'dan", "'den", "'den", "'dan", "'dan", "'dan", "'den", "'ten", "'den"]);

// Enflasyon patikası: 12 ay %2, Kasım son gerçekleşme; Aralık varsayımı %1
const aylik = Array.from({ length: 12 }, (_, i) => [`2026-${String(i).padStart(2, "0")}-01`.replace("2026-00", "2025-12"), 2]);
const p = enflasyonPatikasi(aylik, 1);
assert.equal(p.son_gerceklesme.ay, "Kas 26");
assert.equal(p.patika.length, 1);
assert.equal(p.patika[0].ay, "Ara 26");
assert.equal(p.patika[0].cikan_ay, "Ara 25");
assert.equal(p.patika[0].yillik, 25.58);
assert.match(p.patika[0].baz_etkisi, /olumlu/);
const p3 = enflasyonPatikasi(aylik, [1, 1.5, 2], 3);
assert.equal(p3.patika.length, 3);
assert.equal(p3.patika[2].aylik_varsayim, 2);
// Gereken aylık oran: patikadaki yıllık hedefi tutturmalı
const g = gerekliAylik(aylik, 25.58, 1);
assert.ok(Math.abs(g - 1) < 0.01, `gerekli aylık ${g}`);
assert.throws(() => enflasyonPatikasi(aylik.slice(0, 5), 1));

// Uç değerler
const ay = (i) => { const y = 2020 + Math.floor(i / 12), m = (i % 12) + 1; return `${y}-${String(m).padStart(2, "0")}-01`; };
// 2020-01'de 50, sonra 10..39 arası; son değer 45 → 2020 Ocak'tan bu yana en yüksek
const rows = [[ay(0), 50], ...Array.from({ length: 70 }, (_, i) => [ay(i + 1), 10 + (i % 30)]), [ay(71), 45]];
const u = ucDeger(rows, "a");
assert.equal(u.tespit.tur, "yuksek");
assert.equal(u.metin, "Ocak 2020'den bu yana en yüksek");
// Tüm geçmişin zirvesi
const u2 = ucDeger([...rows.slice(0, -1), [ay(71), 60]], "a");
assert.equal(u2.tespit.tur, "zirve");
assert.match(u2.metin, /^Verideki son 5 yılın en yüksek seviyesi$/);
// Yakın geçmişte daha yükseği var → tespit yok; üst üste düşüş
const u3 = ucDeger([[ay(0), 1], [ay(1), 9], [ay(2), 8], [ay(3), 7], [ay(4), 6], [ay(5), 5], [ay(6), 4]], "a");
assert.equal(u3.tespit, null);
assert.equal(u3.metin, "Üst üste 5 aydır düşüyor");
// Günlük: 200 günlük dip
const gun = (i) => new Date(Date.UTC(2026, 0, 1) + i * 86400000).toISOString().slice(0, 10);
const gr = [[gun(0), 5], ...Array.from({ length: 300 }, (_, i) => [gun(i + 1), 10 + (i % 7)]), [gun(301), 6]];
assert.equal(ucDeger(gr, "g").metin, "1 Ocak 2026'dan bu yana en düşük");
console.log("Aşama 6 hesap testleri geçti: reel faiz, yıllıklandırma, baz etkisi, uç değerler");

// Veri kartı: uzun tutarlar sütuna sığar
import { kisaDeger, sigdir, cardSvg } from "../render.js";
assert.equal(kisaDeger("25 milyar 874 milyon dolar"), "25,9 mlr $");
assert.equal(kisaDeger("706 milyon dolar"), "706 mn $");
assert.equal(kisaDeger("%30,08"), "%30,08");
const W = (1080 - 144) / 3 - 36;
for (const v of ["25 milyar 874 milyon dolar", "1.234.567 kişi", "%30,08"]) {
  const f = sigdir(v, W, 54);
  assert.ok(f.lines.length <= 2 && f.lines.every((l) => l.length * f.size * 0.58 <= W + 1), v);
}
const svg = cardSvg({ title: "Dış Ticaret", ai: { rakamlar: [{ etiket: "İhracat", deger: "25 milyar 874 milyon dolar" }], ozet: "a ".repeat(400) } });
assert.ok(svg.includes("25,9 mlr $") || svg.includes("25 milyar 874 milyon dolar"));
assert.ok(svg.includes("…"));
console.log("Veri kartı testleri geçti");
