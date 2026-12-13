// Veri Merkezi — hesaplama motoru (Aşama 6)
//
// Asistanın ve göstergelerin kullandığı kesin hesaplar. Model sayı üretmez; bu fonksiyonları
// araç olarak çağırır ve sonucu aktarır. Bütün oranlar yüzde cinsindendir (ör. 2,5 = %2,5).

const r = (x, d = 2) => (Number.isFinite(x) ? Math.round(x * Math.pow(10, d)) / Math.pow(10, d) : null);
const AY = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"];
const AY_UZUN = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];

// Fisher: (1 + i) / (1 + π) − 1
export function reelFaiz(nominal, enflasyon) {
  return r(((1 + nominal / 100) / (1 + enflasyon / 100) - 1) * 100);
}

// Aylık oranı 12 aya bileşik yıllıklandır
export function yillikBilesik(aylik) {
  return r((Math.pow(1 + aylik / 100, 12) - 1) * 100);
}

// n aylık toplam değişimi yıllığa çevir
export function donemYillik(toplamDegisim, ay) {
  return r((Math.pow(1 + toplamDegisim / 100, 12 / ay) - 1) * 100);
}

// Ardışık dönemsel oranların bileşik toplamı
export function bilesik(oranlar) {
  return r((oranlar.reduce((a, x) => a * (1 + x / 100), 1) - 1) * 100);
}

export function yuzdeDegisim(eski, yeni) {
  return eski === 0 ? null : r(((yeni - eski) / Math.abs(eski)) * 100);
}

// Aylık bileşik oran: toplam değişimin ay başına eşdeğeri
export function aylikEsdeger(toplamDegisim, ay) {
  return r((Math.pow(1 + toplamDegisim / 100, 1 / ay) - 1) * 100, 3);
}

const ayEkle = (ym, n) => {
  let [y, m] = ym.split("-").map(Number);
  m += n;
  while (m > 12) { m -= 12; y += 1; }
  while (m < 1) { m += 12; y -= 1; }
  return `${y}-${String(m).padStart(2, "0")}`;
};
export const ayEtiket = (ym) => `${AY[Number(ym.slice(5, 7)) - 1]} ${ym.slice(2, 4)}`;
const ayUzun = (ym) => `${AY_UZUN[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;

// Aylık enflasyon senaryosu.
//   aylikRows: [["YYYY-MM-..", aylık %], ...] gerçekleşmeler (en az 12 ay)
//   varsayim: tek sayı (her ay aynı) ya da ay ay dizi
//   ufuk: kaç ay ileri (varsayılan: yıl sonuna kadar, en az 1)
// Yıllık enflasyon son 12 aylık oranların bileşimidir; her ay 12 ay önceki oran hesaptan çıkar (baz etkisi).
export function enflasyonPatikasi(aylikRows, varsayim, ufuk = null) {
  const rows = aylikRows.filter((x) => Number.isFinite(x[1])).map(([t, v]) => [String(t).slice(0, 7), v]);
  if (rows.length < 12) throw new Error("En az 12 aylık gerçekleşme gerekli");
  const son = rows[rows.length - 1][0];
  const n = ufuk || Math.max(1, 12 - Number(son.slice(5, 7)) || 12);
  const vs = Array.isArray(varsayim) ? varsayim : [varsayim];
  if (!vs.length || vs.some((x) => !Number.isFinite(Number(x)))) throw new Error("Geçersiz varsayım");
  const seri = rows.map(([, v]) => v);
  const ay = rows.map(([t]) => t);
  const baslangicYillik = bilesik(seri.slice(-12));
  const patika = [];
  for (let i = 0; i < Math.min(n, 36); i++) {
    const v = Number(vs[Math.min(i, vs.length - 1)]);
    const cikan = seri[seri.length - 12];
    const cikanAy = ay[ay.length - 12];
    seri.push(v);
    const yeniAy = ayEkle(son, i + 1);
    ay.push(yeniAy);
    patika.push({
      ay: ayEtiket(yeniAy), aylik_varsayim: r(v), cikan_ay: ayEtiket(cikanAy), cikan_aylik: r(cikan),
      baz_etkisi: v < cikan ? "olumlu (yıllık düşer)" : v > cikan ? "olumsuz (yıllık artar)" : "nötr",
      yillik: bilesik(seri.slice(-12)),
    });
  }
  return {
    son_gerceklesme: { ay: ayEtiket(son), aylik: r(rows[rows.length - 1][1]), yillik_12ay_bilesik: baslangicYillik },
    patika,
    donem_sonu_yillik: patika[patika.length - 1].yillik,
    not: "Yıllık oran, son 12 aylık değişimlerin bileşimiyle hesaplandı; endeksten hesaplanan resmî oranla ondalıkta fark olabilir.",
  };
}

// Bir hedef yıllık orana belirli bir ayda ulaşmak için gereken sabit aylık oran
export function gerekliAylik(aylikRows, hedefYillik, ufuk) {
  const f = (m) => enflasyonPatikasi(aylikRows, m, ufuk).donem_sonu_yillik;
  let lo = -5, hi = 20;
  if (f(lo) > hedefYillik || f(hi) < hedefYillik) return null;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (f(mid) < hedefYillik) lo = mid; else hi = mid;
  }
  return r((lo + hi) / 2, 2);
}

// ------------------------------------------------------------ tarihsel uç değerler
// Son değerin geçmişe göre konumu: "X'ten bu yana en yüksek/düşük", kayıt, yüzdelik ve seri.
const ESIK_GUN = { g: 180, h: 180, a: 365, c: 730, karar: 365 };

const tarihMetni = (iso, frekansK) => {
  if (frekansK === "a") return ayUzun(iso.slice(0, 7));
  if (frekansK === "c") return `${Math.ceil(Number(iso.slice(5, 7)) / 3)}. çeyrek ${iso.slice(0, 4)}`;
  const [y, m, d] = iso.split("-");
  return `${Number(d)} ${AY_UZUN[Number(m) - 1]} ${y}`;
};

// Yıl sonuna gelen ayrılma eki: 2024'ten, 2026'dan, 2021'den, 2020'den
export function denEki(yil) {
  const y = Number(yil);
  const birler = { 1: "den", 2: "den", 3: "ten", 4: "ten", 5: "ten", 6: "dan", 7: "den", 8: "den", 9: "dan" };
  const onlar = { 1: "dan", 2: "den", 3: "dan", 4: "tan", 5: "den", 6: "tan", 7: "ten", 8: "den", 9: "dan" };
  if (y % 10) return `'${birler[y % 10]}`;
  if (y % 100) return `'${onlar[(y % 100) / 10]}`;
  return "'den";
}

const sureMetni = (gun) => {
  if (gun >= 700) return `${Math.floor(gun / 365.25)} yılın`;
  return `${Math.round(gun / 30.4)} ayın`;
};

export function ucDeger(rows, frekansK = "a") {
  const all = rows.filter((x) => Number.isFinite(x[1]));
  if (all.length < 6) return null;
  const [lastT, last] = all[all.length - 1];
  const prev = all.slice(0, -1);
  const ilkT = all[0][0];
  const sonra = (a, b) => Math.round((new Date(b) - new Date(a)) / 86400000);
  // Son değerden daha yüksek (ya da eşit) en yakın geçmiş gözlem
  let ustT = null, altT = null;
  for (let i = prev.length - 1; i >= 0 && (!ustT || !altT); i--) {
    if (!ustT && prev[i][1] >= last) ustT = prev[i][0];
    if (!altT && prev[i][1] <= last) altT = prev[i][0];
  }
  const kapsam = sonra(ilkT, lastT);
  const sirali = prev.map((p) => p[1]).sort((a, b) => a - b);
  const altinda = sirali.filter((v) => v < last).length;
  const yuzdelik = Math.round((altinda / sirali.length) * 100);
  // Üst üste aynı yönde değişim sayısı (karar serilerinde anlamsız)
  let seri = 0, seriYon = 0;
  for (let i = all.length - 1; i > 0; i--) {
    const d = Math.sign(Math.round((all[i][1] - all[i - 1][1]) * 1e6));
    if (d === 0) break;
    if (!seriYon) seriYon = d;
    if (d !== seriYon) break;
    seri += 1;
  }
  const esik = ESIK_GUN[frekansK] || 365;
  let tespit = null;
  if (!ustT && kapsam >= esik) tespit = { tur: "zirve", yon: 1, metin: `Verideki son ${sureMetni(kapsam)} en yüksek seviyesi`, ozet: `${sureMetni(kapsam)} zirvesi` };
  else if (!altT && kapsam >= esik) tespit = { tur: "dip", yon: -1, metin: `Verideki son ${sureMetni(kapsam)} en düşük seviyesi`, ozet: `${sureMetni(kapsam)} dibi` };
  else if (ustT && sonra(ustT, lastT) >= esik) tespit = { tur: "yuksek", yon: 1, metin: `${tarihMetni(ustT, frekansK)}${denEki(ustT.slice(0, 4))} bu yana en yüksek`, ozet: `${sureMetni(sonra(ustT, lastT))} en yükseği`, beri: ustT };
  else if (altT && sonra(altT, lastT) >= esik) tespit = { tur: "dusuk", yon: -1, metin: `${tarihMetni(altT, frekansK)}${denEki(altT.slice(0, 4))} bu yana en düşük`, ozet: `${sureMetni(sonra(altT, lastT))} en düşüğü`, beri: altT };
  const seriMetni = frekansK !== "g" && seri >= 3
    ? `Üst üste ${seri} ${{ a: "aydır", c: "çeyrektir", h: "haftadır" }[frekansK] || "dönemdir"} ${seriYon > 0 ? "artıyor" : "düşüyor"}`
    : null;
  return {
    son: last, tarih: lastT, kapsam_baslangic: ilkT, gozlem: all.length,
    en_yuksek: Math.max(...all.map((p) => p[1])), en_dusuk: Math.min(...all.map((p) => p[1])),
    yuzdelik, tespit, ...(seriMetni ? { seri: { sayi: seri, yon: seriYon, metin: seriMetni } } : {}),
    // Uygulama kartı için tek satır (yoksa null)
    metin: tespit ? tespit.metin : seriMetni,
  };
}

// Asistan için genel hesap aracı
export function hesapla(args) {
  const n = (k) => {
    const v = Number(String(args[k] ?? "").replace(",", "."));
    if (!Number.isFinite(v)) throw new Error(`${k} sayı olmalı`);
    return v;
  };
  const liste = (k) => String(args[k] ?? "").split(/[;\s]+|,\s+/).filter(Boolean).map((x) => Number(x.replace(",", ".")));
  switch (args.islem) {
    case "reel_faiz": return { sonuc: reelFaiz(n("a"), n("b")), formul: "((1 + nominal/100) / (1 + enflasyon/100) − 1) × 100", basit_fark: r(n("a") - n("b")) };
    case "yillik_bilesik": return { sonuc: yillikBilesik(n("a")), formul: "((1 + aylık/100)^12 − 1) × 100" };
    case "donem_yillik": return { sonuc: donemYillik(n("a"), n("b")), formul: "((1 + toplam/100)^(12/ay) − 1) × 100" };
    case "aylik_esdeger": return { sonuc: aylikEsdeger(n("a"), n("b")), formul: "((1 + toplam/100)^(1/ay) − 1) × 100" };
    case "bilesik": { const l = liste("liste"); if (!l.length || l.some((x) => !Number.isFinite(x))) throw new Error("liste geçersiz"); return { sonuc: bilesik(l), formul: "Π(1 + oran/100) − 1" }; }
    case "yuzde_degisim": return { sonuc: yuzdeDegisim(n("a"), n("b")), formul: "(yeni − eski) / |eski| × 100" };
    case "fark": return { sonuc: r(n("b") - n("a"), 4), formul: "b − a", baz_puan: Math.round((n("b") - n("a")) * 100) };
    case "ortalama": { const l = liste("liste"); if (!l.length || l.some((x) => !Number.isFinite(x))) throw new Error("liste geçersiz"); return { sonuc: r(l.reduce((s, x) => s + x, 0) / l.length, 4) }; }
    default: throw new Error("Bilinmeyen işlem: " + args.islem);
  }
}
