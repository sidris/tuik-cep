// Veri Merkezi — zaman makinesi ve tarihsel benzerlik
//
// Uzun aylık geçmiş (2005'ten bugüne) KV'de tek kayıtta tutulur, günde bir tazelenir. Seçilen tarihte
// "o gün bilinen" son veri, yayım gecikmeleri dikkate alınarak bulunur. Değerler bugün yayımlanan
// (revize edilmiş) serilerdir; o günkü ilk açıklama değerleri yalnızca kendi arşivimizin başladığı
// Aralık 2026'dan sonrası için vardır. Bu, yanıtta açıkça belirtilir.

import { evdsFetch, evdsAll, parseSeriesItems, isoDate, todayTR, ppkDecisions, trNum } from "./worker.js";
import { KAYNAK } from "./karar.js";

const UZUN_KV = "uzun-v1";
const BAS = "2005-01-01";
const AY_UZUN = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
const AY = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"];
export const ayUzun = (ym) => `${AY_UZUN[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;
const ayKisa = (ym) => `${AY[Number(ym.slice(5, 7)) - 1]} ${ym.slice(2, 4)}`;
const gunUzun = (iso) => `${Number(iso.slice(8, 10))} ${ayUzun(iso)}`;
export const ayEkle = (ym, n) => { const t = Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5, 7)) - 1 + n; return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`; };
// Eksi değerler Türkçe yazımla: −%5,2
const eksi = (v, f) => (v < 0 ? `−${f(-v)}` : f(v));
const yuv = (x, d = 2) => (Number.isFinite(x) ? Math.round(x * 10 ** d) / 10 ** d : null);

// Net asgari ücret (TL/ay), yürürlük ayına göre. Kaynak: ÇSGB ve Resmî Gazete kararları.
export const ASGARI = [
  ["2005-01", 350.15], ["2006-01", 380.46], ["2007-01", 403.03], ["2007-07", 419.15], ["2008-01", 481.55], ["2008-07", 503.26],
  ["2009-01", 527.13], ["2009-07", 546.48], ["2010-01", 576.57], ["2010-07", 599.12], ["2011-01", 629.96], ["2011-07", 658.95],
  ["2012-01", 701.13], ["2012-07", 739.79], ["2013-01", 773.01], ["2013-07", 803.68], ["2014-01", 846], ["2014-07", 891.03],
  ["2015-01", 949.07], ["2015-07", 1000.54], ["2016-01", 1300.99], ["2017-01", 1404.06], ["2018-01", 1603.12], ["2019-01", 2020.9],
  ["2020-01", 2324.71], ["2021-01", 2825.9], ["2022-01", 4253.4], ["2022-07", 5500.35], ["2023-01", 8506.8], ["2023-07", 11402.32],
  ["2024-01", 17002.12], ["2025-01", 22104.67], ["2026-01", 28075.5], ["2027-01", 36521.1],
];
export const asgariUcret = (ym) => { const x = ASGARI.filter(([t]) => t <= ym.slice(0, 7)).pop(); return x ? { deger: x[1], yururluk: x[0] } : null; };

// ------------------------------------------------------------ uzun geçmiş

// [id, EVDS kodu, formül, ay içi toplulaştırma, ölçek]
const SERILER = [
  ["tufe", "TP.TUKFIY2025.GENEL", "3", ""], ["endeks", "TP.TUKFIY2025.GENEL", "", ""], ["faiz", "TP.BISPOLFAIZ.TUR", "", ""],
  ["aofm", "TP.APIFON4", "", "last"], ["usd", "TP.DK.USD.A.YTL", "", "avg"], ["bist", "TP.MK.F.BILESIK", "", "last"],
  ["gram", "TP.MK.KUL.YTL", "", ""], ["ons", "TP.ALTINPIYASA.KAP03", "", "avg"], ["rezerv", "TP.AB.TOPLAM", "", "last", 0.001],
  ["cari", "TP.ODANA6.Q01", "", "", 0.001], ["kredi", "TP.KREHACBS.A1", "3", "last"], ["issizlik", "TP.MEA.TOPLAM.TIG08", "", ""],
  ["gsyh", "TP.GSYIH50.HY.B1GQ", "3", ""], ["gsyhn", "TP.GSYIH20.BY.B1GQ", "", ""], ["reer", "TP.RK.T1.Y", "", ""],
];

async function aylikCek(env, [id, kod, formul, top, olcek = 1], bugun) {
  const g = (iso) => iso.split("-").reverse().join("-");
  const path = `series=${kod}&startDate=${g(BAS)}&endDate=${g(bugun)}&type=json${formul ? `&formulas=${formul}` : ""}${top ? `&frequency=5&aggregationTypes=${top}` : ""}`;
  const rows = parseSeriesItems(await evdsFetch(env, path), 5000).rows.filter((r) => typeof r[1] === "number");
  const o = {};
  for (const [t, v] of rows) {
    const iso = isoDate(t);
    // Çeyreklik veri, çeyreğin son ayına yazılır
    o[/Q/.test(String(t)) ? ayEkle(iso.slice(0, 7), 2) : iso.slice(0, 7)] = yuv(v * olcek, 4);
  }
  if (!Object.keys(o).length) throw new Error(`${id}: boş yanıt`);
  return o;
}

export async function uzunTazele(env, now = new Date()) {
  const bugun = todayTR(now);
  const eski = env.CHAT ? JSON.parse((await env.CHAT.get(UZUN_KV)) || "null") : null;
  const s = { ...((eski && eski.s) || {}) }, hata = [];
  for (let i = 0; i < SERILER.length; i += 5) {
    await Promise.all(SERILER.slice(i, i + 5).map(async (d) => {
      try { s[d[0]] = await aylikCek(env, d, bugun); } catch (e) { hata.push(`${d[0]}: ${String(e && e.message).slice(0, 120)}`); }
    }));
  }
  const v = { zaman: new Date(now).toISOString(), s };
  if (env.CHAT && Object.keys(s).length) await env.CHAT.put(UZUN_KV, JSON.stringify(v));
  uzunBellek = null;
  return { seri: Object.keys(s).length, hata, v };
}

let uzunBellek = null;
export async function uzunVeri(env, now = new Date()) {
  let v = env.CHAT ? JSON.parse((await env.CHAT.get(UZUN_KV)) || "null") : null;
  if (!v || SERILER.some(([id]) => !v.s[id]) || now - new Date(v.zaman) > 48 * 3600000) v = (await uzunTazele(env, now)).v;
  if (uzunBellek && uzunBellek.zaman === v.zaman) return uzunBellek;
  uzunBellek = { zaman: v.zaman, ...turet(v.s, await ppkDecisions(env)) };
  return uzunBellek;
}

// Türetilen aylık seriler: fonlama faizi, reel faiz, kur artışı, 12 aylık cari denge ve GSYH'ye oranlar
export function turet(ham, kararlar = []) {
  const s = Object.fromEntries(SERILER.map(([id]) => [id, { ...(ham[id] || {}) }]));
  const aylar = Object.keys(s.usd).sort();
  const son = aylar[aylar.length - 1];
  for (const a of aylar) {
    // BIS serisi birkaç ay geriden gelir; kararların kapsadığı aylar karar tablosundan alınır
    const k = kararlar.filter(([t]) => t.slice(0, 7) <= a).pop();
    if (k && a >= kararlar[0][0].slice(0, 7)) s.faiz[a] = k[1];
    // Külçe altın serisi kesildiyse: ons fiyatı × dolar kuru / 31,1035
    if (s.gram[a] == null && s.ons[a] != null && s.usd[a] != null) { s.gram[a] = yuv((s.ons[a] * s.usd[a]) / 31.1035); (s._gramHesap ||= {})[a] = 1; }
  }
  s.fon = {}; s.reel = {}; s.usd_yillik = {}; s.cari12 = {}; s.cari_pay = {}; s.rezerv_pay = {};
  // Bir ayda gözlem yoksa en fazla n ay geriye bak
  const son_ = (o, a, n) => { for (let i = 0; i <= n; i++) { const v = o[ayEkle(a, -i)]; if (v != null) return v; } return null; };
  // Son dört çeyreğin GSYH'si, milyar dolar (bin TL / dönem ortalaması kur)
  const gsyhUsd = (a) => {
    let q = a; for (let i = 0; i <= 6 && s.gsyhn[q] == null; i++) q = ayEkle(q, -1);
    let t = 0;
    for (let i = 0; i < 4; i++) {
      const c = ayEkle(q, -3 * i), k = [0, 1, 2].map((j) => s.usd[ayEkle(c, -j)]).filter((x) => x != null);
      if (s.gsyhn[c] == null || !k.length) return null;
      t += s.gsyhn[c] / (k.reduce((x, y) => x + y, 0) / k.length) / 1e6;
    }
    return t;
  };
  for (const a of aylar) {
    const f = a >= "2011-01" ? s.aofm[a] ?? s.faiz[a] : s.faiz[a];
    if (f != null) s.fon[a] = f;
    if (f != null && s.tufe[a] != null) s.reel[a] = yuv(((1 + f / 100) / (1 + s.tufe[a] / 100) - 1) * 100);
    const u = s.usd[ayEkle(a, -12)];
    if (u) s.usd_yillik[a] = yuv((s.usd[a] / u - 1) * 100);
    const c = Array.from({ length: 12 }, (_, i) => s.cari[ayEkle(a, -i)]);
    if (c.every((x) => x != null)) s.cari12[a] = yuv(c.reduce((x, y) => x + y, 0));
    const g = gsyhUsd(a);
    if (g) {
      if (s.cari12[a] != null) s.cari_pay[a] = yuv((s.cari12[a] / g) * 100);
      if (s.rezerv[a] != null) s.rezerv_pay[a] = yuv((s.rezerv[a] / g) * 100);
    }
  }
  return { s, aylar, son, son_ };
}

// ------------------------------------------------------------ benzerlik

// [id, ad, birim, ağırlık, bugünkü değer için kaç ay geriye bakılabilir]
export const OZELLIK = [
  ["tufe", "Yıllık enflasyon", "%", 2, 2], ["fon", "Fonlama faizi", "%", 1.5, 2], ["reel", "Reel faiz", "puan", 1, 2],
  ["usd_yillik", "Dolar/TL yıllık artış", "%", 1.5, 1], ["kredi", "Kredi büyümesi", "%", 1, 4], ["cari_pay", "Cari denge / GSYH", "%", 1, 4],
  ["rezerv_pay", "Brüt rezerv / GSYH", "%", 1, 2], ["gsyh", "Yıllık büyüme", "%", 1, 6], ["issizlik", "İşsizlik", "%", 0.75, 4],
];
const deger = (birim, v) => eksi(v, (x) => (birim === "%" ? `%${trNum(x, 1)}` : `${trNum(x, 1)}${birim ? ` ${birim}` : ""}`));

function durum(u, a, guncel) {
  return Object.fromEntries(OZELLIK.map(([id, , , , geri]) => [id, u.son_(u.s[id], a, guncel || id === "gsyh" ? geri : id === "kredi" ? 1 : 0)]));
}

function olcekler(u) {
  const o = {};
  for (const [id] of OZELLIK) {
    const v = u.aylar.map((a) => u.s[id][a]).filter((x) => x != null);
    const m = v.reduce((x, y) => x + y, 0) / v.length;
    o[id] = Math.sqrt(v.reduce((x, y) => x + (y - m) ** 2, 0) / v.length) || 1;
  }
  return o;
}

// Her göstergenin yakınlığı exp(−|fark| / standart sapma); toplam, ağırlıklı ortalamadır (0-100)
export function benzerlik(a, b, olc) {
  let t = 0, w = 0; const ayrinti = [];
  for (const [id, ad, birim, ag] of OZELLIK) {
    if (a[id] == null || b[id] == null) continue;
    const y = Math.exp(-Math.abs(a[id] - b[id]) / olc[id]);
    t += ag * y; w += ag;
    ayrinti.push({ id, ad, o: deger(birim, b[id]), bugun: deger(birim, a[id]), yakinlik: Math.round(y * 100) });
  }
  return w >= 7 && a.tufe != null && b.tufe != null ? { yuzde: Math.round((t / w) * 100), ayrinti } : null;
}

const SONRA = [["tufe", "Yıllık enflasyon", "%"], ["fon", "Fonlama faizi", "%"], ["usd", "Dolar/TL", "TL"], ["rezerv", "Brüt rezerv", "mlr $"], ["gsyh", "Yıllık büyüme", "%"]];
export function sonrasi(u, a) {
  return SONRA.map(([id, ad, birim]) => {
    const oku = (n) => { const x = ayEkle(a, n); return x > u.son ? null : u.son_(u.s[id], x, id === "gsyh" ? 2 : 0); };
    const f = (v) => (v == null ? null : birim === "%" ? deger("%", v) : birim === "TL" ? trNum(v, v < 10 ? 2 : 1) : `${trNum(v, 0)} ${birim}`);
    const v0 = oku(0);
    return { id, ad, birim, o: f(v0), sonra: [3, 6, 12].map((n) => { const v = oku(n); return { ay: n, deger: f(v), yon: v == null || v0 == null ? 0 : Math.sign(yuv(v - v0, 1)) }; }) };
  });
}

export const BENZER_NOT = "Tarihsel benzerlik geleceği öngörmez. Benzer göstergeler farklı politika, küresel koşul ve kurumsal yapı altında farklı sonuçlar verebilir; bu ekran yalnızca geçmişte ne olduğunu gösterir.";

export function benzerDonemler(u, adet = 5) {
  const bugun = durum(u, u.son, true), olc = olcekler(u);
  const sinir = ayEkle(u.son, -12);
  const puan = u.aylar.filter((a) => a >= "2006-01" && a <= sinir).map((a) => ({ a, b: benzerlik(bugun, durum(u, a, false), olc) })).filter((x) => x.b);
  const sirali = [...puan].sort((x, y) => y.b.yuzde - x.b.yuzde || y.a.localeCompare(x.a));
  const sec = [];
  // Aynı dönemin komşu ayları listeyi doldurmasın: seçilenler arasında en az 9 ay.
  // Son beş yıl aynı döngünün parçası olduğu için oradan yalnızca en benzer ay alınır.
  const yakin = (x) => x >= ayEkle(u.son, -60);
  for (const p of sirali) {
    if (sec.length >= adet) break;
    if (yakin(p.a) && sec.some((x) => yakin(x.a))) continue;
    if (sec.every((s) => p.a > ayEkle(s.a, 8) || p.a < ayEkle(s.a, -8))) sec.push(p);
  }
  return {
    bugun: ayUzun(u.son), donemler: sec.map(({ a, b }) => ({ ay: a, ad: ayUzun(a), yuzde: b.yuzde, duzey: `${b.yuzde >= 75 ? "Güçlü" : b.yuzde >= 60 ? "Orta" : "Zayıf"} benzerlik${yakin(a) ? ", yakın geçmiş" : ""}`, ayrinti: b.ayrinti, sonra: sonrasi(u, a) })),
    seyir: { t: puan.map((p) => p.a), v: puan.map((p) => p.b.yuzde) },
    yontem: `Bugünkü tablo, 2006'dan bu yana her ayla ${OZELLIK.length} göstergede karşılaştırıldı: yıllık enflasyon, fonlama faizi, reel faiz, doların yıllık artışı, kredi büyümesi, cari denge ve brüt rezervin GSYH’ye oranı, yıllık büyüme, işsizlik. Her göstergedeki fark, o göstergenin tarihsel oynaklığına bölünür; enflasyon, faiz ve kur daha yüksek ağırlık alır. Son 12 ay karşılaştırmaya alınmaz; son beş yıldan yalnızca en benzer ay listelenir. %60’ın altı zayıf benzerlik sayılır. Kredi verisi Ekim 2008'de başladığı için daha eski aylar kalan göstergelerle hesaplanır.`,
    not: BENZER_NOT,
  };
}

export async function handleBenzer(env) {
  return Response.json(benzerDonemler(await uzunVeri(env)));
}

// ------------------------------------------------------------ TCMB karar arşivi (2006 →)

export function duyuruListesi(html) {
  const out = [];
  for (const m of String(html).matchAll(/<a\b[^>]*href="([^"]+)"[^>]*>([^<]*Faiz Oranlar[ıi]na [İi]lişkin Bas[ıi]n Duyu[^<]*)<\/a>(?=([\s\S]{0,400}))/gi)) {
    if (/azami|kredi|mevduat/i.test(m[2])) continue;
    const t = m[2].match(/(\d{2})\/(\d{2})\/(\d{4})/) || m[3].match(/collection-tag">\s*(\d{2})\/(\d{2})\/(\d{4})/);
    if (!t) continue;
    out.push({ tarih: `${t[3]}-${t[2]}-${t[1]}`, url: new URL(m[1].replace(/&amp;/g, "&"), "https://www.tcmb.gov.tr/").href });
  }
  return [...new Map(out.map((x) => [x.tarih, x])).values()].sort((a, b) => a.tarih.localeCompare(b.tarih));
}

async function kararYili(env, yil, now) {
  const k = `ppk-arsiv-v1:${yil}`;
  const c = env.CHAT ? await env.CHAT.get(k) : null;
  if (c) return JSON.parse(c);
  const r = await fetch(`https://www.tcmb.gov.tr/wps/wcm/connect/TR/TCMB+TR/Main+Menu/Duyurular/Basin/${yil}/`, { headers: { "user-agent": "Mozilla/5.0 (VeriMerkezi bot)", "accept-language": "tr" } });
  if (!r.ok) throw new Error(`TCMB arşivi HTTP ${r.status}`);
  const l = duyuruListesi(await r.text());
  if (env.CHAT && l.length) await env.CHAT.put(k, JSON.stringify(l), yil < now.getUTCFullYear() ? {} : { expirationTtl: 86400 });
  return l;
}

// Seçilen günde geçerli olan son karar duyurusu. metin: 2014 öncesi yalnızca PDF olduğu için null olabilir.
export async function kararBul(env, tarih, now = new Date()) {
  const yil = Number(tarih.slice(0, 4));
  let k = null;
  for (const y of [yil, yil - 1]) {
    if (y < 2006) break;
    k = (await kararYili(env, y, now)).filter((x) => x.tarih <= tarih).pop();
    if (k) break;
  }
  if (!k) return null;
  if (/\.pdf/i.test(k.url)) return { ...k, metin: null };
  const mk = `ppk-metin-v1:${k.tarih}`;
  let metin = env.CHAT ? await env.CHAT.get(mk) : null;
  if (!metin) {
    try {
      const r = await fetch(k.url, { headers: { "user-agent": "Mozilla/5.0 (VeriMerkezi bot)", "accept-language": "tr" } });
      if (r.ok) metin = KAYNAK.TCMB.metin(await r.text());
      if (metin && metin.length > 200 && env.CHAT) await env.CHAT.put(mk, metin);
    } catch (e) { console.log("karar metni", e && e.message); }
  }
  return { ...k, metin: metin && metin.length > 200 ? metin.slice(0, 6000) : null };
}

// ------------------------------------------------------------ zaman makinesi

// Seçilen günde yayımlanmış son ay: TÜFE izleyen ayın 3-5'inde, cari denge ve işgücü iki ay sonra açıklanır
export function bilinenAy(id, tarih) {
  const a = tarih.slice(0, 7), g = Number(tarih.slice(8, 10));
  if (id === "tufe" || id === "endeks" || id === "reer") return ayEkle(a, g >= 5 ? -1 : -2);
  if (id === "cari12" || id === "cari_pay" || id === "issizlik") return ayEkle(a, g >= 16 ? -2 : -3);
  if (id === "kredi") return ayEkle(a, g >= 10 ? -1 : -2);
  if (id === "gsyh") { // çeyrek bitiminden yaklaşık 70 gün sonra
    let q = a; while (Number(q.slice(5, 7)) % 3) q = ayEkle(q, -1);
    const bitis = (x) => new Date(Date.UTC(Number(x.slice(0, 4)), Number(x.slice(5, 7)), 0));
    while (new Date(tarih) - bitis(q) < 70 * 86400000) q = ayEkle(q, -3);
    return q;
  }
  return a;
}

const gunluk = [["usd", "TP.DK.USD.A.YTL", 1, 0], ["eur", "TP.DK.EUR.A.YTL", 1, 0], ["bist", "TP.MK.F.BILESIK", 1, 0], ["rezerv", "TP.AB.TOPLAM", 0.001, 6], ["aofm", "TP.APIFON4", 1, 0]];

async function gunDegerleri(env, tarih) {
  const geri = (n) => new Date(new Date(tarih).getTime() - n * 86400000).toISOString().slice(0, 10);
  const o = {};
  await Promise.all(gunluk.map(async ([id, kod, olc, gecikme]) => {
    if (id === "aofm" && tarih < "2011-01-10") return;
    try {
      const r = (await evdsAll(env, kod, geri(25 + gecikme), geri(gecikme))).filter((x) => typeof x[1] === "number" && isoDate(x[0]) <= geri(gecikme)).pop();
      if (r) o[id] = { v: r[1] * olc, t: isoDate(r[0]) };
    } catch (e) { console.log("zaman", id, e && e.message); }
  }));
  return o;
}

const kat = (o, b) => (b / o >= 2 ? `${trNum(b / o, 1)} katı` : `${b >= o ? "+" : "−"}%${trNum(Math.abs(b / o - 1) * 100, 0)}`);

export async function zamanMakinesi(env, tarih, now = new Date()) {
  const bugun = todayTR(now), u = await uzunVeri(env, now), { s } = u, a = tarih.slice(0, 7);
  const [o, b, karar] = await Promise.all([gunDegerleri(env, tarih), gunDegerleri(env, bugun), kararBul(env, tarih, now).catch((e) => { console.log("karar arşivi", e && e.message); return null; })]);
  const kartlar = [];
  const ekle = (id, ad, grup, f, ov, bv, fark, seri) => {
    if (!ov || ov.v == null) return;
    const t = seri ? Array.from({ length: 25 }, (_, i) => ayEkle(ov.t.slice(0, 7), i - 24)).filter((x) => s[seri][x] != null) : [];
    kartlar.push({ id, ad, grup, o: f(ov.v), o_tarih: ov.e || (ov.t.length > 7 ? gunUzun(ov.t) : ayUzun(ov.t)), ...(bv && bv.v != null ? { b: f(bv.v), b_tarih: bv.e || (bv.t.length > 7 ? gunUzun(bv.t) : ayUzun(bv.t)), fark: fark(ov.v, bv.v) } : {}), ...(t.length > 5 ? { seri: { t: t.map(ayKisa), v: t.map((x) => s[seri][x]) } } : {}) });
  };
  const ayDeger = (id, x, geri = 3) => { for (let i = 0; i <= geri; i++) { const y = ayEkle(x, -i); if (s[id][y] != null) return { v: s[id][y], t: y }; } return null; };
  const son = (id) => ayDeger(id, u.son, 7);
  const yz = (v) => eksi(v, (x) => `%${trNum(x, 2)}`), yz1 = (v) => deger("%", v), puan = (x, y) => `${y >= x ? "+" : "−"}${trNum(Math.abs(y - x), 1)} puan`;
  const tl = (v) => `${trNum(v, v < 100 ? 2 : 0)} TL`, md = (v) => eksi(v, (x) => `${trNum(x, 1)} mlr $`), mf = (x, y) => `${y >= x ? "+" : "−"}${trNum(Math.abs(y - x), 1)} mlr $`;

  // Ay içindeki karardan önceki günlerde bir önceki ayın faizi geçerlidir
  const pol = karar && karar.tarih.slice(0, 7) === a ? a : karar ? ayEkle(a, -1) : ayEkle(a, -1);
  const fz = ayDeger("faiz", pol);
  ekle("usd", "Dolar/TL", "piyasa", tl, o.usd, b.usd, kat, "usd");
  ekle("eur", "Euro/TL", "piyasa", tl, o.eur, b.eur, kat);
  ekle("faiz", "Politika faizi", "para", yz, fz, son("faiz"), puan, "faiz");
  ekle("aofm", "TCMB ortalama fonlama maliyeti", "para", yz, o.aofm, b.aofm, puan, "aofm");
  ekle("tufe", "Yıllık enflasyon (TÜFE)", "fiyat", yz, ayDeger("tufe", bilinenAy("tufe", tarih)), son("tufe"), puan, "tufe");
  ekle("gram", "Gram altın", "piyasa", tl, ayDeger("gram", a, 1), son("gram"), kat, "gram");
  ekle("bist", "BIST 100", "piyasa", (v) => trNum(v, v < 100 ? 2 : 0), o.bist, b.bist, kat, "bist");
  ekle("rezerv", "TCMB brüt rezerv", "dis", md, o.rezerv, b.rezerv, mf, "rezerv");
  ekle("cari12", "12 aylık cari denge", "dis", md, ayDeger("cari12", bilinenAy("cari12", tarih)), son("cari12"), mf, "cari12");
  ekle("kredi", "Yıllık kredi büyümesi", "para", yz1, ayDeger("kredi", bilinenAy("kredi", tarih), 1), son("kredi"), puan, "kredi");
  ekle("gsyh", "Yıllık büyüme (GSYH)", "faaliyet", yz1, ayDeger("gsyh", bilinenAy("gsyh", tarih), 0), son("gsyh"), puan);
  ekle("issizlik", "İşsizlik", "faaliyet", yz1, ayDeger("issizlik", bilinenAy("issizlik", tarih)), son("issizlik"), puan, "issizlik");
  for (const k of kartlar) if (k.id === "gsyh") for (const x of ["o_tarih", "b_tarih"]) if (k[x]) { const [m, y] = k[x].split(" "); k[x] = `${Math.ceil((AY_UZUN.indexOf(m) + 1) / 3)}. çeyrek ${y}`; }

  // Alım gücü: net asgari ücretin dolar, gram altın ve bugünkü fiyatlarla karşılığı
  const uo = asgariUcret(a), ub = asgariUcret(bugun), go = ayDeger("gram", a, 1), gb = son("gram"), eo = ayDeger("endeks", a, 2), eb = son("endeks");
  const alim = uo && ub && o.usd && b.usd ? {
    ucret: { o: `${trNum(uo.deger, 0)} TL`, b: `${trNum(ub.deger, 0)} TL` },
    dolar: { o: `${trNum(uo.deger / o.usd.v, 0)} $`, b: `${trNum(ub.deger / b.usd.v, 0)} $` },
    ...(go && gb ? { altin: { o: `${trNum(uo.deger / go.v, 1)} gram`, b: `${trNum(ub.deger / gb.v, 1)} gram`, ay: ayUzun(go.t), hesap: !!(s._gramHesap && s._gramHesap[gb.t]) } } : {}),
    ...(eo && eb ? { bugunku: `${trNum((uo.deger * eb.v) / eo.v, 0)} TL`, sepet: `${trNum((100 * eb.v) / eo.v, 0)} TL` } : {}),
  } : null;

  const olc = olcekler(u), bz = benzerlik(durum(u, u.son, true), durum(u, a, false), olc);
  return {
    tarih, ad: gunUzun(tarih), ay: ayUzun(a), kartlar, alim, karar,
    benzerlik: bz, sonra: ayEkle(a, 3) <= u.son ? sonrasi(u, a) : null, not: BENZER_NOT,
    aciklama: "Aylık verilerde, yayım takvimine göre o gün açıklanmış olan son ay gösterilir. Değerler bugün yayımlanan serilerdir; sonradan revize edilenler (büyüme, işsizlik, cari denge) o gün açıklanan rakamdan farklı olabilir. Uygulamanın kendi arşivi Aralık 2026'da başladı; bu tarihten sonrası için ilk açıklanan değerler de saklanıyor.",
  };
}

export async function handleZaman(env, url) {
  const t = url.searchParams.get("tarih") || "", now = new Date();
  const son = new Date(now.getTime() - 30 * 86400000).toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(t) || Number.isNaN(Date.parse(t)) || new Date(t).toISOString().slice(0, 10) !== t || t < "2006-02-01" || t > son)
    return Response.json({ hata: "Şubat 2006 ile geçen ay arasında bir tarih seç." }, { status: 400 });
  const k = `zaman-v2:${t}:${todayTR(now)}`;
  const c = env.CHAT ? await env.CHAT.get(k) : null;
  if (c) return new Response(c, { headers: { "content-type": "application/json; charset=utf-8" } });
  const v = JSON.stringify(await zamanMakinesi(env, t, now));
  if (env.CHAT) await env.CHAT.put(k, v, { expirationTtl: 86400 }).catch(() => {});
  return new Response(v, { headers: { "content-type": "application/json; charset=utf-8" } });
}
