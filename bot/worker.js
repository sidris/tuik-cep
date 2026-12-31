// Veri Merkezi (eski adıyla TÜİK Cep) — soru-cevap botu (Cloudflare Worker)
// Telegram'dan (ve ileride uygulamadan) gelen soruları Gemini + EVDS + TÜİK özet arşivi ile yanıtlar.
//
// Ortam (wrangler secret / vars):
//   GEMINI_API_KEY, TELEGRAM_BOT_TOKEN, EVDS_API_KEY, FRED_API_KEY   (secret)
//   ALLOWED_TG_IDS   virgülle ayrılmış Telegram kullanıcı kimlikleri (var)
//   GEMINI_MODEL     (var, isteğe bağlı)
//   GITHUB_REPO      sidris/tuik-cep (var)
//   CHAT             KV namespace (sohbet geçmişi)

import { MINI_HTML } from "./mini.js";
import { KATALOG, ERISILEMEYEN, KATEGORILER } from "./katalog.js";
import { ucDeger, hesapla, enflasyonPatikasi, gerekliAylik, reelFaiz } from "./hesap.js";
import { ANLIK, anlikFiyatlar, anlikUygula, yahooGecmis } from "./anlik.js";
import { BANKALAR, kararIsle, kararlar, ozetKayit, kararTelegram } from "./karar.js";
import { gundemOlustur } from "./gundem.js";
import { ortam, kimlikCoz, deviceAllowed, pushAll, pushAdresi, pushGonder, pushKuyrugu, tgIds, yonetici, cihazKaydi, tgErisimIstegi, uyelikDugmesi, kullaniciListesi } from "./uyelik.js";
import { handleZaman, handleBenzer, uzunTazele, uzunVeri, zamanMakinesi, benzerDonemler } from "./zaman.js";
import { brifingGonder, brifingKomutu, handleTercih, handlePpk, handleYokken, handleSenaryo, ppkOncesi } from "./gunluk.js";
import { handleIddia, iddiaKontrol, iddiaMetni } from "./iddia.js";
import { menuMu, menuMesaji, ORNEKLER } from "./komutlar.js";
import { akisli, aracAdimi, ADIMSIZ } from "./adimlar.js";
import { handleYarisma, soruHavuzu } from "./yarisma.js";

const SHORT = [["Tüketici Fiyat Endeksi", "TÜFE"], ["Yurt İçi Üretici Fiyat Endeksi", "Yİ-ÜFE"], ["Dönemsel Gayrisafi Yurt İçi Hasıla", "GSYH"]];
export const shortTitle = (t) => SHORT.reduce((a, [x, y]) => a.replace(x, y), String(t || ""));

// EVDS 2025'te evds3'e taşındı; eski adres yedek olarak denenir. Çalışan adres hatırlanır.
const EVDS_BASES = ["https://evds3.tcmb.gov.tr/igmevdsms-dis/", "https://evds2.tcmb.gov.tr/service/evds/"];
let evdsBase = null;
const GEMINI = "https://generativelanguage.googleapis.com/v1beta/models/{m}:generateContent";
const MAX_ROUNDS = 7;
const TIME_BUDGET_MS = 22000; // Telegram arka plan işi ~30 sn ile sınırlı
const HISTORY_TURNS = 6;

// ------------------------------------------------------------ seri kataloğu (EVDS'de doğrulandı)
export const CATALOG = [
  ["TP.TUKFIY2025.GENEL", "TÜFE genel endeks (2025=100), aylık. Yıllık enflasyon için formula=3, aylık değişim için formula=1"],
  ["TP.TUFE1YI.T1", "Yİ-ÜFE genel endeks (2003=100), aylık. Yıllık için formula=3, aylık için formula=1"],
  ["TP.BISPOLFAIZ.TUR", "TCMB politika faizi (%), aylık, BIS kaynağı; ay sonu değeri, birkaç ay gecikmeli olabilir"],
  ["TP.DK.USD.A.YTL", "ABD doları döviz alış kuru (TCMB), günlük"],
  ["TP.DK.EUR.A.YTL", "Euro döviz alış kuru (TCMB), günlük"],
  ["TP.AB.TOPLAM", "TCMB brüt rezervleri toplam (milyon ABD doları), haftalık (Cuma)"],
  ["TP.AB.C1", "TCMB altın rezervi (milyon ABD doları), haftalık"],
  ["TP.AB.C2", "TCMB döviz rezervi (milyon ABD doları), haftalık"],
  ["TP.ODANA6.Q01", "Cari işlemler hesabı (milyon ABD doları), aylık; 12 aylık toplam için formula=8"],
  ["TP.GSYIH50.HY.B1GQ", "GSYH zincirlenmiş endeks (harcama yöntemi, arındırılmamış), çeyreklik. TÜİK'in manşet YILLIK büyümesi: formula=3"],
  ["TP.GSYIH30.HY.B1GQ", "GSYH mevsim ve takvim etkisinden arındırılmış zincirlenmiş hacim endeksi, çeyreklik. TÜİK'in ÇEYREKLİK büyümesi (önceki çeyreğe göre): formula=1"],
  ["TP.MEA.TOPLAM.TIG08", "İşsizlik oranı (%, mevsimsellikten arındırılmış), aylık"],
  ["TP.MEA.TOPLAM.TIG06", "İşgücüne katılma oranı (%, MA), aylık"],
  ["TP.MEA.TOPLAM.TIG07", "İstihdam oranı (%, MA), aylık"],
  ["TP.TSANAYTKVM2021.BCD", "Sanayi üretim endeksi, toplam sanayi, takvim etkisinden arındırılmış (2021=100), aylık. Yıllık için formula=3"],
  ["TP.KKO.MA", "İmalat sanayi kapasite kullanım oranı (%, MA), aylık"],
  ["TP.PKAUO.S01.D.U", "Piyasa Katılımcıları Anketi: cari yıl sonu yıllık TÜFE beklentisi (%)"],
  ["TP.PKAUO.S01.E.U", "Piyasa Katılımcıları Anketi: 12 ay sonrası yıllık TÜFE beklentisi (%)"],
  ["TP.PKAUO.S01.I.U", "Piyasa Katılımcıları Anketi: gelecek yıl sonu yıllık TÜFE beklentisi (%)"],
  ["TP.PKAUO.S01.A.U", "Piyasa Katılımcıları Anketi: cari ayın aylık TÜFE beklentisi (%)"],
  ["TP.PKAUO.S04.H.U", "Piyasa Katılımcıları Anketi: cari yıl sonu politika faizi beklentisi (%)"],
  ["TP.PKAUO.S04.D.U", "Piyasa Katılımcıları Anketi: 12 ay sonrası politika faizi beklentisi (%)"],
  ["TP.PKAUO.S05.B.U", "Piyasa Katılımcıları Anketi: cari yıl sonu USD/TL beklentisi"],
  ["TP.PKAUO.S04.C.U", "Piyasa Katılımcıları Anketi: ilk PPK toplantısı için politika faizi beklentisi (%). İlk toplantı, anket ayındaki toplantıdır; o ay toplantı yoksa sonraki ilk toplantıdır"],
  ["TP.PKAUO.S04.F.U", "Piyasa Katılımcıları Anketi: ikinci PPK toplantısı için politika faizi beklentisi (%). Anket ayındaki karar açıklandıysa bir sonraki toplantının beklentisi budur"],
  ["TP.PKAUO.S04.I.U", "Piyasa Katılımcıları Anketi: gelecek yıl sonu politika faizi beklentisi (%)"],
  ["TP.ALTINPIYASA.KAP03", "Altın kapanış fiyatı, ABD doları/ons (Borsa İstanbul), iş günü"],
  ["TP.BRENTPETROL.EUBP", "Brent petrol spot fiyatı (varil başına $), iş günü"],
  ["TP.BISPOLFAIZ.USA", "ABD politika faizi (BIS, aylık, birkaç ay gecikmeli: güncel değer için FRED DFEDTARU, Euro Bölgesi için FRED ECBDFR kullan). Diğer ülkeler: TP.BISPOLFAIZ.XM (Euro Bölgesi), .BRA, .MEX, .ZAF, .IND, .POL"],
];

// FRED seri kataloğu (doğrulandı). birim: lin=düzey, pc1=yıllık % değişim, pch=dönemsel % değişim, chg=fark
export const FRED_CATALOG = [
  ["DFEDTARU", "Fed politika faizi hedef aralığı üst sınırı (%), günlük"],
  ["FEDFUNDS", "Fed fonları efektif faizi (%), aylık"],
  ["CPIAUCSL", "ABD TÜFE endeksi, aylık; yıllık enflasyon için birim=pc1"],
  ["CPILFESL", "ABD çekirdek TÜFE endeksi, aylık; yıllık için birim=pc1"],
  ["PCEPILFE", "ABD çekirdek PCE fiyat endeksi, aylık; yıllık için birim=pc1"],
  ["UNRATE", "ABD işsizlik oranı (%), aylık"],
  ["PAYEMS", "ABD tarım dışı istihdam (bin kişi), aylık; aylık artış için birim=chg"],
  ["GDPC1", "ABD reel GSYH, çeyreklik; yıllık büyüme için birim=pc1"],
  ["DGS10", "ABD 10 yıllık tahvil faizi (%), günlük"],
  ["DGS2", "ABD 2 yıllık tahvil faizi (%), günlük"],
  ["ECBDFR", "ECB mevduat faizi (%), günlük"],
  ["CP0000EZ19M086NEST", "Euro bölgesi HICP endeksi, aylık; yıllık enflasyon için birim=pc1"],
  ["DEXUSEU", "EUR/USD paritesi (1 euro kaç dolar), günlük"],
  ["DCOILBRENTEU", "Brent petrol ($/varil), günlük"],
  ["DCOILWTICO", "WTI petrol ($/varil), günlük"],
  ["VIXCLS", "VIX oynaklık endeksi, günlük"],
  ["DTWEXBGS", "Doların geniş ticaret ağırlıklı değeri (endeks), günlük"],
];

export const CATEGORIES = "10 Beklenti ve eğilim anketleri; 15 Büyüme, istihdam, kamu maliyesi; 20 Fiyat endeksleri; " +
  "25 Döviz kurları ve kıymetli madenler; 30 Merkez Bankası bilanço ve piyasa verileri; 35 Ödeme sistemleri; " +
  "40 Ödemeler dengesi ve dış istatistikler; 45 Parasal ve finansal istatistikler; 50 Reel sektör; 55 Uluslararası (IMF, BIS, OECD)";

// ------------------------------------------------------------ yardımcılar

const trLower = (s) => String(s || "").replace(/I/g, "ı").replace(/İ/g, "i").toLowerCase();

export function todayTR(now = new Date()) {
  const d = new Date(now.getTime() + 3 * 3600 * 1000);
  return d.toISOString().slice(0, 10);
}

export function toEvdsDate(s) {
  // YYYY-MM-DD | DD-MM-YYYY | YYYY-MM -> DD-MM-YYYY
  s = String(s || "").trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  m = s.match(/^(\d{4})-(\d{2})$/);
  if (m) return `01-${m[2]}-${m[1]}`;
  m = s.match(/^(\d{2})-(\d{2})-(\d{4})$/);
  if (m) return s;
  throw new Error(`Tarih biçimi anlaşılamadı: ${s}`);
}

export async function evdsFetch(env, path) {
  const bases = env.EVDS_BASE ? [env.EVDS_BASE] : evdsBase ? [evdsBase, ...EVDS_BASES.filter((b) => b !== evdsBase)] : EVDS_BASES;
  const notes = [];
  for (const base of bases) {
    let r, text;
    try {
      r = await fetch(base + path, { headers: { key: env.EVDS_API_KEY, Accept: "application/json" } });
      text = await r.text();
    } catch (e) {
      notes.push(`${base}: ${e.message}`);
      continue;
    }
    if (text.trim().startsWith("<")) {
      notes.push(`${base}: HTTP ${r.status} HTML`);
      continue;
    }
    if (!r.ok) {
      notes.push(`${base}: HTTP ${r.status} ${text.slice(0, 160)}`);
      continue;
    }
    try {
      const j = JSON.parse(text);
      evdsBase = base;
      return j;
    } catch {
      notes.push(`${base}: JSON değil`);
    }
  }
  throw new Error(`EVDS'ye ulaşılamadı (${notes.join(" | ")})`);
}

export const _evdsBase = () => evdsBase;

export function parseSeriesItems(json, maxRows = 120) {
  const items = (json && json.items) || [];
  const rows = [];
  let col = null;
  for (const it of items) {
    if (!col) col = Object.keys(it).find((k) => !["Tarih", "UNIXTIME", "YEARWEEK"].includes(k));
    const v = it[col];
    if (v === null || v === undefined || v === "") continue;
    const num = Number(v);
    rows.push([it.Tarih, Number.isFinite(num) ? Math.round(num * 10000) / 10000 : v]);
  }
  const trimmed = rows.length > maxRows ? rows.slice(-maxRows) : rows;
  return { column: col, rows: trimmed, total: rows.length, truncated: rows.length > maxRows };
}

// ------------------------------------------------------------ araçlar

export const TOOL_DECLS = [
  {
    name: "evds_seri_verisi",
    description: "EVDS'den bir serinin verisini getirir. Önce katalogdaki kodları kullan; katalogda yoksa evds_veri_gruplari/evds_seri_listesi ile bul.",
    parameters: {
      type: "OBJECT",
      properties: {
        seri_kodu: { type: "STRING", description: "Ör. TP.TUKFIY2025.GENEL" },
        baslangic: { type: "STRING", description: "YYYY-MM-DD" },
        bitis: { type: "STRING", description: "YYYY-MM-DD" },
        formul: { type: "STRING", description: "Boş=düzey, 1=yüzde değişim (önceki döneme göre), 3=yıllık yüzde değişim, 8=hareketli toplam" },
        frekans: { type: "STRING", description: "Boş=orijinal, 5=aylık, 6=3 aylık, 8=yıllık" },
      },
      required: ["seri_kodu", "baslangic", "bitis"],
    },
  },
  {
    name: "evds_veri_gruplari",
    description: "Bir EVDS kategorisindeki veri gruplarını anahtar kelimeyle arar. Kategoriler: " + CATEGORIES,
    parameters: {
      type: "OBJECT",
      properties: {
        kategori_id: { type: "INTEGER" },
        anahtar_kelimeler: { type: "STRING", description: "Virgülle ayrılmış genel terimler (ör. 'kredi,mevduat')" },
      },
      required: ["kategori_id"],
    },
  },
  {
    name: "evds_seri_listesi",
    description: "Bir veri grubundaki serileri listeler (kod, ad, frekans, tarih aralığı).",
    parameters: {
      type: "OBJECT",
      properties: {
        veri_grubu_kodu: { type: "STRING", description: "Ör. bie_tukfiy2025" },
        anahtar_kelimeler: { type: "STRING" },
      },
      required: ["veri_grubu_kodu"],
    },
  },
  {
    name: "fred_seri_verisi",
    description: "FRED'den (ABD Merkez Bankası St. Louis şubesi veri sistemi) küresel bir serinin verisini getirir: ABD, Euro Bölgesi, emtia, piyasa göstergeleri. FRED kataloğundaki kodları kullan.",
    parameters: {
      type: "OBJECT",
      properties: {
        seri_kodu: { type: "STRING", description: "Ör. CPIAUCSL" },
        baslangic: { type: "STRING", description: "YYYY-MM-DD" },
        bitis: { type: "STRING", description: "YYYY-MM-DD" },
        birim: { type: "STRING", description: "lin=düzey (varsayılan), pc1=yıllık % değişim, pch=dönemsel % değişim, chg=fark" },
      },
      required: ["seri_kodu", "baslangic", "bitis"],
    },
  },
  {
    name: "merkez_bankasi_takvimi",
    description: "TCMB PPK, Fed ve ECB faiz kararı toplantı tarihlerini ve son PPK kararlarını verir.",
    parameters: { type: "OBJECT", properties: {} },
  },
  {
    name: "katalog_gostergesi",
    description: "Veri Merkezi kataloğundaki bir göstergenin doğrulanmış geçmişini veri deposundan getirir (en fazla 10 yıl) ve tarihsel uç değer analizini ekler: 'X'ten bu yana en yüksek', kayıt, yüzdelik, üst üste artış/düşüş. Katalogdaki göstergeler için evds_seri_verisi yerine ÖNCE bunu kullan.",
    parameters: {
      type: "OBJECT",
      properties: {
        id: { type: "STRING", description: "Gösterge kimliği (GÖSTERGE KİMLİKLERİ listesinden, ör. tufe, usd, reel_faiz_bek)" },
        baslangic: { type: "STRING", description: "YYYY-MM-DD; boşsa günlük 1 ay, aylık 12 ay, çeyreklik 2 yıl" },
      },
      required: ["id"],
    },
  },
  {
    name: "hesapla",
    description: "Kesin hesap makinesi. Yanıtta kullanacağın HER türetilmiş sayıyı (reel faiz, yıllıklandırma, bileşik değişim, yüzde değişim, fark, ortalama) bununla hesapla; kafadan hesap yapma.",
    parameters: {
      type: "OBJECT",
      properties: {
        islem: { type: "STRING", description: "reel_faiz (a=nominal %, b=enflasyon %) | yillik_bilesik (a=aylık %) | donem_yillik (a=toplam değişim %, b=ay sayısı) | aylik_esdeger (a=toplam değişim %, b=ay sayısı) | bilesik (liste=dönemsel % değerleri) | yuzde_degisim (a=eski, b=yeni) | fark (a=eski, b=yeni; baz puan da döner) | ortalama (liste)" },
        a: { type: "NUMBER" },
        b: { type: "NUMBER" },
        liste: { type: "STRING", description: "Boşlukla ayrılmış sayılar, ondalık ayırıcı nokta (ör. '2.1 1.8 1.5')" },
      },
      required: ["islem"],
    },
  },
  {
    name: "enflasyon_senaryosu",
    description: "Aylık enflasyon varsayımına göre yıllık TÜFE patikasını baz etkisiyle hesaplar ('aylık %1,5 gelirse yıl sonu yıllık ne olur'). hedef_yillik verilirse o orana ulaşmak için gereken sabit aylık oranı da verir. Gerçekleşmeleri veri deposundan alır.",
    parameters: {
      type: "OBJECT",
      properties: {
        aylik_varsayim: { type: "STRING", description: "Tek değer (her ay aynı) ya da ay ay boşlukla ayrılmış değerler, ör. '1.5' veya '2 1.8 1.6'" },
        ay_sayisi: { type: "INTEGER", description: "Kaç ay ileri; boşsa yıl sonuna kadar (Aralık verisi açıklandıysa gelecek yıl sonuna)" },
        hedef_yillik: { type: "NUMBER", description: "İsteğe bağlı hedef yıllık oran (%)" },
        seri: { type: "STRING", description: "aylik_tufe (varsayılan) | aylik_ufe" },
      },
    },
  },
  {
    name: "karar_metinleri",
    description: "TCMB, Fed ve ECB'nin son faiz kararı metinlerini, Türkçe özetlerini ve önceki karara göre değişen ifadeleri getirir. 'Son Fed kararında ne değişti', 'PPK metninde ne dedi' gibi sorular için.",
    parameters: { type: "OBJECT", properties: { banka: { type: "STRING", description: "TCMB | Fed | ECB; boşsa üçü de" } } },
  },
  {
    name: "analiz",
    description: "Kesin istatistik hesapları (veri deposundaki katalog göstergeleriyle): korelasyon (iki göstergenin aylık değişimleri arasında), gecikmeli_korelasyon (id1'deki değişimin id2'ye kaç ay gecikmeyle yansıdığı), trend (doğrusal eğilim: yıllık eğim ve uyum), mevsimsellik (aylık değişimlerin takvim aylarına göre ortalaması). 'X ile Y arasındaki ilişki', 'kur TÜFE'ye kaç ayda yansıyor', 'mevsimsel kalıp' soruları için kullan.",
    parameters: {
      type: "OBJECT",
      properties: {
        islem: { type: "STRING", description: "korelasyon | gecikmeli_korelasyon | trend | mevsimsellik" },
        id1: { type: "STRING", description: "Gösterge kimliği (GÖSTERGE KİMLİKLERİ listesinden)" },
        id2: { type: "STRING", description: "İkinci gösterge (korelasyon ve gecikmeli_korelasyon için)" },
        yil: { type: "INTEGER", description: "Kaç yıllık veriyle; varsayılan 3 (mevsimsellikte 5), en fazla 10" },
        olcu: { type: "STRING", description: "degisim (varsayılan; aylık değişimler) | seviye (yalnızca açıkça istenirse)" },
      },
      required: ["islem", "id1"],
    },
  },
  {
    name: "tuik_bultenleri",
    description: "TÜİK Cep arşivindeki son TÜİK bülten özetlerini (başlık, dönem, tarih, özet, temel rakamlar) getirir. Bülten içeriği, manşet rakamı veya 'bugün ne açıklandı' soruları için kullan.",
    parameters: {
      type: "OBJECT",
      properties: { arama: { type: "STRING", description: "Başlıkta aranacak kelime (ör. 'işgücü'); boşsa en son bültenler" } },
    },
  },
];

const matchesAny = (text, kw) => {
  const words = String(kw || "").split(",").map((w) => trLower(w.trim())).filter(Boolean);
  if (!words.length) return true;
  const t = trLower(text);
  return words.some((w) => t.includes(w));
};

export async function runTool(env, name, args) {
  if (name === "evds_seri_verisi") {
    const code = String(args.seri_kodu || "").trim();
    if (!/^[A-Za-z0-9_.-]{3,80}$/.test(code)) throw new Error("Geçersiz seri kodu");
    let path = `series=${code}&startDate=${toEvdsDate(args.baslangic)}&endDate=${toEvdsDate(args.bitis)}&type=json`;
    if (args.formul && /^\d$/.test(String(args.formul))) path += `&formulas=${args.formul}`;
    if (args.frekans && /^\d$/.test(String(args.frekans))) path += `&frequency=${args.frekans}`;
    const full = parseSeriesItems(await evdsFetch(env, path), 5000);
    const rows = full.rows.length > 120 ? full.rows.slice(-120) : full.rows;
    const out = { seri_kodu: code, formul: args.formul || "duzey", column: full.column, rows, total: full.total, truncated: full.rows.length > 120 };
    // Grafik ve tablo için tüm gözlemler (modele gönderilmez: JSON'a girmez)
    Object.defineProperty(out, "_tum", { value: full.rows, enumerable: false });
    return out;
  }
  if (name === "evds_veri_gruplari") {
    const j = await evdsFetch(env, `datagroups/mode=2&code=${Number(args.kategori_id)}&type=json`);
    const list = (Array.isArray(j) ? j : j.items || [])
      .filter((g) => matchesAny(`${g.DATAGROUP_NAME} ${g.DATAGROUP_NAME_ENG || ""}`, args.anahtar_kelimeler))
      .slice(0, 25)
      .map((g) => ({ kod: g.DATAGROUP_CODE, ad: g.DATAGROUP_NAME, frekans: g.FREQUENCY_STR, bitis: g.END_DATE }));
    return { veri_gruplari: list };
  }
  if (name === "evds_seri_listesi") {
    const code = String(args.veri_grubu_kodu || "").trim();
    if (!/^[A-Za-z0-9_.-]{2,64}$/.test(code)) throw new Error("Geçersiz veri grubu kodu");
    const j = await evdsFetch(env, `serieList/type=json&code=${code}`);
    const list = (Array.isArray(j) ? j : j.items || [])
      .filter((s) => matchesAny(s.SERIE_NAME, args.anahtar_kelimeler))
      .slice(0, 30)
      .map((s) => ({ kod: s.SERIE_CODE, ad: s.SERIE_NAME, frekans: s.FREQUENCY_STR, baslangic: s.START_DATE, bitis: s.END_DATE }));
    return { seriler: list };
  }
  if (name === "fred_seri_verisi") {
    const code = String(args.seri_kodu || "").trim().toUpperCase();
    const units = String(args.birim || "lin");
    const all = await fredSeries(env, code, isoDate(toEvdsDate(args.baslangic).split("-").reverse().join("-")), isoDate(toEvdsDate(args.bitis).split("-").reverse().join("-")), units);
    const rows = all.length > 120 ? all.slice(-120) : all;
    const out = { seri_kodu: code, kaynak: "FRED", formul: units === "lin" ? "duzey" : units, rows, total: all.length, truncated: all.length > 120 };
    Object.defineProperty(out, "_tum", { value: all, enumerable: false });
    return out;
  }
  if (name === "merkez_bankasi_takvimi") {
    const now = Date.now();
    return {
      gelecek_toplantilar: CB_MEETINGS.filter((m) => new Date(m.zaman).getTime() > now).sort((a, b) => a.zaman.localeCompare(b.zaman))
        .map((m) => ({ banka: m.banka, karar: m.ad, tarih_saat_istanbul: new Date(new Date(m.zaman).getTime() + 3 * 3600000).toISOString().slice(0, 16).replace("T", " ") })),
      son_ppk_kararlari: (await ppkDecisions(env)).slice(-6).map(([t, v]) => ({ tarih: t, politika_faizi: v })),
    };
  }
  if (name === "tuik_bultenleri") {
    const repo = env.GITHUB_REPO || "sidris/tuik-cep";
    const r = await fetch(`https://raw.githubusercontent.com/${repo}/main/data/feed.json?t=${Date.now()}`);
    if (!r.ok) throw new Error(`feed alınamadı: HTTP ${r.status}`);
    const feed = await r.json();
    const q = trLower(args.arama || "");
    const hits = (q ? feed.filter((x) => trLower(`${x.title} ${x.period}`).includes(q)) : feed).slice(0, q ? 3 : 6);
    return {
      bultenler: hits.map((x) => ({
        baslik: x.title, donem: x.period, tarih: x.date, url: x.url,
        manset: x.headline || (x.ai && x.ai.baslik) || "",
        ozet: x.ai ? x.ai.ozet : "", one_cikanlar: x.ai ? x.ai.one_cikanlar : [],
        rakamlar: x.ai ? x.ai.rakamlar : [], sonraki_yayim: x.next_release,
      })),
    };
  }
  if (name === "katalog_gostergesi") return katalogGostergesi(env, args);
  if (name === "karar_metinleri") {
    const b = BANKALAR[args.banka] ? [args.banka] : Object.keys(BANKALAR);
    const l = await kararlar(env);
    return { kararlar: b.flatMap((x) => l.filter((k) => k.banka === x).slice(0, 2)).map((k) => ({ banka: k.banka, tarih: k.tarih, baslik: k.baslik, ozet: k.ozet, one_cikanlar: k.one_cikanlar, degisen_ifadeler: k.degisen_ifadeler, kaynak: k.url, metin: String(k.metin || "").slice(0, 3000) })) };
  }
  if (name === "hesapla") return hesapla(args || {});
  if (name === "analiz") return analiz(env, args || {});
  if (name === "enflasyon_senaryosu") return enflasyonSenaryosu(env, args || {});
  throw new Error(`Bilinmeyen araç: ${name}`);
}

// ------------------------------------------------------------ grafikler

const AY = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"];
const FORMUL_ETIKET = { "1": "aylık/dönemsel %", "3": "yıllık %", "8": "hareketli toplam", "2": "fark", "4": "yıllık fark", pc1: "yıllık %", pch: "dönemsel %", chg: "fark", ch1: "yıllık fark" };
const CHART_MAX_POINTS = 400;

// Çok uzun günlük serileri grafiği bozmadan seyrelt (ilk ve son gözlem her zaman kalır)
export function thin(rows, max = CHART_MAX_POINTS) {
  if (rows.length <= max) return rows;
  const step = (rows.length - 1) / (max - 1);
  const out = [];
  for (let i = 0; i < max; i++) out.push(rows[Math.round(i * step)]);
  return out;
}

export function fmtLabel(t, monthly = false) {
  t = String(t || "");
  let m = t.match(/^(\d{4})-(\d{1,2})$/); // aylık
  if (m) return `${AY[Number(m[2]) - 1] || m[2]} ${m[1].slice(2)}`;
  m = t.match(/^(\d{4})-Q(\d)$/); // çeyreklik
  if (m) return `${m[1]}-Ç${m[2]}`;
  m = t.match(/^(\d{2})-(\d{2})-(\d{4})$/); // günlük/haftalık
  if (m) return `${m[1]}.${m[2]}.${m[3].slice(2)}`;
  m = t.match(/^(\d{4})-(\d{2})-(\d{2})$/); // FRED (ISO)
  if (m) return monthly ? `${AY[Number(m[2]) - 1]} ${m[1].slice(2)}` : `${m[3]}.${m[2]}.${m[1].slice(2)}`;
  return t;
}

export function shortName(code, names) {
  if (names[code]) return names[code];
  const cat = CATALOG.find(([c]) => c === code) || FRED_CATALOG.find(([c]) => c === code);
  if (cat) return cat[1].split(/[(,.]/)[0].trim();
  return code;
}

export function buildCharts(outputs) {
  const names = {};
  const tamAd = {}; // katalogdan gelen, formüle özgü ad (ör. "Yıllık TÜFE" / "Aylık TÜFE")
  for (const o of outputs) for (const s of (o && o.seriler) || []) {
    if (!s.kod || !s.ad) continue;
    if (s.formul) tamAd[`${s.kod}|${s.formul}`] = String(s.ad).slice(0, 60);
    else names[s.kod] = String(s.ad).slice(0, 60);
  }
  const series = [];
  for (const o of outputs) {
    if (!o || !o.seri_kodu || !Array.isArray(o.rows)) continue;
    const rows = thin((o._tum || o.rows).filter((r) => typeof r[1] === "number"));
    if (rows.length < 4) continue;
    const f = FORMUL_ETIKET[String(o.formul)] || "";
    const label = tamAd[`${o.seri_kodu}|${o.formul}`] || (shortName(o.seri_kodu, names) + (f ? ` · ${f}` : ""));
    if (series.some((s) => s.label === label)) continue;
    series.push({ label, dates: rows.map((r) => r[0]), data: rows.map((r) => r[1]), formul: String(o.formul), code: o.seri_kodu, kaynak: o.kaynak || "TCMB EVDS" });
  }
  // Aynı tarihlere sahip serileri tek grafikte birleştir (en fazla 3)
  const charts = [];
  for (const s of series) {
    const key = s.dates.join("|");
    const c = charts.find((c) => c._key === key && c.series.length < 3);
    if (c) c.series.push({ label: s.label, data: s.data });
    else {
      const monthly = s.dates.every((d) => /^\d{4}-\d{2}-01$/.test(d));
      const isoD = s.dates.map(isoDate);
      const ceyrek = isoD.length > 1 && isoD.every((d) => /-(01|04|07|10)-01$/.test(d)) && isoD.slice(1).every((d, i) => (Date.parse(d) - Date.parse(isoD[i])) / 864e5 > 80);
      const birim = ["1", "3", "pc1", "pch"].includes(s.formul) || /faiz|oran[ıi]|%/i.test(s.label) ? "%" : undefined;
      charts.push({ _key: key, title: s.label, type: s.formul === "1" || s.formul === "pch" || s.formul === "chg" ? "bar" : "line", labels: s.dates.map((d) => (ceyrek ? `${isoDate(d).slice(0, 4)}-Ç${Math.floor((Number(isoDate(d).slice(5, 7)) - 1) / 3) + 1}` : fmtLabel(d, monthly))), series: [{ label: s.label, data: s.data }], kaynak: s.code, kaynak_adi: s.kaynak, dates: s.dates.map(isoDate), birim });
    }
    if (charts.length >= 3 && !c) break;
  }
  return charts.map(({ _key, ...c }) => {
    const out = { ...c, title: c.series.length > 1 ? c.series.map((x) => x.label.split(" · ")[0]).join(" / ") : c.title };
    out.tablo = buildTable(out);
    return out;
  });
}

// Grafiğin verisinden tablo: en yeni üstte. Uzun günlük serilerde ay sonu değerleri.
export function buildTable(chart) {
  const dates = chart.dates || [];
  const n = dates.length;
  if (!n) return null;
  const monthlyData = dates.every((d) => /-01$/.test(d)) || n <= 40;
  let idx = dates.map((_, i) => i);
  let ayliK = false;
  if (!monthlyData) {
    const lastOf = new Map();
    dates.forEach((d, i) => lastOf.set(d.slice(0, 7), i));
    idx = [...lastOf.values()];
    ayliK = true;
  }
  const single = chart.series.length === 1;
  const pct = chart.birim === "%";
  const f = (v) => (v == null ? "–" : `${pct ? "%" : ""}${Number(v).toLocaleString("tr-TR", { minimumFractionDigits: pct ? 2 : 0, maximumFractionDigits: Math.abs(v) >= 1000 ? 1 : pct ? 2 : 4 })}`);
  const rows = idx.map((i, k) => {
    const cells = [ayliK ? `${fmtLabel(dates[i], true)}` : chart.labels[i], ...chart.series.map((s) => f(s.data[i]))];
    if (single) {
      const prev = k > 0 ? chart.series[0].data[idx[k - 1]] : null, cur = chart.series[0].data[i];
      if (prev == null || cur == null) cells.push("");
      else if (pct) { const d = cur - prev; cells.push(`${d > 0 ? "+" : d < 0 ? "−" : ""}${Math.abs(d).toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`); }
      else { const d = ((cur - prev) / prev) * 100; cells.push(`${d > 0 ? "+" : d < 0 ? "−" : ""}%${Math.abs(d).toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`); }
    }
    return cells;
  }).reverse();
  const basliklar = [ayliK ? "Ay (ay sonu)" : "Dönem", ...chart.series.map((s) => s.label.split(" · ")[0]), ...(single ? [pct ? "Fark (puan)" : "Değişim"] : [])];
  return { basliklar, satirlar: rows, not: ayliK ? "Günlük seride her ayın son gözlemi gösteriliyor." : "" };
}

// Telegram için eş aralıklı metin tablosu (<pre>)
export function tableText(t, max = 40) {
  if (!t) return "";
  const rows = [t.basliklar, ...t.satirlar.slice(0, max)];
  const w = t.basliklar.map((_, j) => Math.min(16, Math.max(...rows.map((r) => String(r[j] ?? "").length))));
  const line = (r) => r.map((c, j) => (j === 0 ? String(c).slice(0, w[j]).padEnd(w[j]) : String(c).slice(0, w[j]).padStart(w[j]))).join("  ");
  return [line(rows[0]), w.map((x) => "─".repeat(x)).join("  "), ...rows.slice(1).map(line)].join("\n") + (t.satirlar.length > max ? `\n… (${t.satirlar.length - max} satır daha)` : "");
}

// Telegram için grafik resmi (QuickChart; yalnızca grafik verisi gönderilir)
// Telegram için grafik resmi (QuickChart, Chart.js 4). Uygulamadaki tasarıma yakın: yumuşak eğri, kırmızı dolgu, sade ızgara.
// Not: PNG'yi Worker içinde çizmek ücretsiz plandaki 10 ms CPU sınırını aşar; bu yüzden çizim QuickChart'ta yapılır.
export function chartConfig(chart) {
  const colors = ["#D50032", "#2F6FD0", "#1F9D74", "#E08A00", "#7A5AE0"];
  const multi = chart.series.length > 1;
  const bar = chart.type === "bar";
  const last = chart.series[0].data.filter((v) => typeof v === "number").pop();
  const fmt = (v) => (chart.birim === "%" ? "%" : "") + Number(v).toLocaleString("tr-TR", { maximumFractionDigits: 2 });
  return {
    type: bar ? "bar" : "line",
    data: {
      labels: chart.labels,
      datasets: chart.series.slice(0, 5).map((s, i) => ({
        label: s.label, data: s.data, borderColor: colors[i],
        backgroundColor: bar ? chart.labels.map((_, j) => (j === chart.labels.length - 1 ? colors[0] : "rgba(110,115,123,0.38)"))
          : !multi ? "__GRADIENT__" : "transparent",
        fill: !bar && !multi ? "start" : false,
        borderWidth: i === 0 ? 4 : 3, borderRadius: bar ? 4 : 0, pointRadius: 0, tension: 0.4, cubicInterpolationMode: "monotone",
      })),
    },
    options: {
      layout: { padding: { left: 18, right: 18, top: 10, bottom: 8 } },
      plugins: {
        title: { display: true, text: multi || typeof last !== "number" ? chart.title : [chart.title, fmt(last)], align: "start", color: "#121417", font: { size: multi ? 22 : 26, weight: "bold" }, padding: { bottom: 14 } },
        legend: { display: multi, position: "top", align: "start", labels: { usePointStyle: true, pointStyle: "circle", boxWidth: 10, color: "#121417", font: { size: 14 } } },
        subtitle: { display: true, text: `Veri Merkezi · Kaynak: ${chart.kaynak_adi || "TCMB EVDS"}${chart.kaynak ? ` (${chart.kaynak})` : ""}`, position: "bottom", align: "start", color: "#A5AAB1", font: { size: 12 }, padding: { top: 12 } },
      },
      scales: {
        x: { grid: { display: false }, border: { display: false }, ticks: { color: "#6E737B", maxTicksLimit: 6, maxRotation: 0, font: { size: 13 } } },
        y: { position: "right", grid: { color: "#E8E9E5", borderDash: [3, 6] }, border: { display: false }, ticks: { color: "#A5AAB1", maxTicksLimit: 4, font: { size: 13 } } },
      },
    },
  };
}

export async function chartPng(chart) {
  const json = JSON.stringify(chartConfig(chart)).replace('"__GRADIENT__"', 'getGradientFillHelper("vertical", ["rgba(213,0,50,0.28)", "rgba(213,0,50,0)"])');
  const r = await fetch("https://quickchart.io/chart", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ chart: json, width: 900, height: 560, format: "png", version: "4", backgroundColor: "white", devicePixelRatio: 2 }),
  });
  if (!r.ok) throw new Error(`grafik HTTP ${r.status}`);
  return await r.arrayBuffer();
}

// ------------------------------------------------------------ Gemini döngüsü

export function systemPrompt(today) {
  const cat = CATALOG.map(([c, d]) => `- ${c}: ${d}`).join("\n");
  const fred = FRED_CATALOG.map(([c, d]) => `- ${c}: ${d}`).join("\n");
  return `Sen "Veri Merkezi" asistanısın: Türkiye ekonomisi verilerini TCMB EVDS'den, FRED'den (küresel veriler) ve TÜİK bülten özetlerinden çekip kısa, net Türkçe yanıtlar verirsin.
Bugün: ${today} (İstanbul).

KURALLAR
- Her rakam bir araç çıktısından gelmeli. Kendi bilginden rakam yazma; veri bulamazsan açıkça söyle.
- Yanıtın sonunda kaynağı belirt: EVDS seri kodu ve son veri tarihi, ya da TÜİK bülteni.
- Formülle hesaplanan değerleri (ör. yıllık değişim) "EVDS üzerinden hesaplanan" diye belirt; resmî açıklanan oranla ondalıkta fark olabilir.
- Para politikası, faiz kararı tahmini, piyasa yönü, yatırım tavsiyesi veya kurum görüşü gibi yorum YAPMA. Yalnızca veriyi ve verideki değişimi anlat.
  Piyasa Katılımcıları Anketi beklentileri birer veridir; "anket katılımcılarının beklentisi" diye aktarabilirsin.
- Rakamları Türkçe biçimde yaz (ör. %29,73; 50,98 TL). Yuvarlarken en fazla 2 ondalık kullan.
- Önce doğrudan cevap (1-3 cümle), sonra veriler. Gözlem sayısı 12 veya azsa dönemin TÜM gözlemlerini sırayla, her biri ayrı satırda listele. 12'den fazlaysa (ör. 'son 2 yıl') listeyi yazma; başlangıç, en yüksek, en düşük ve son değeri tarihleriyle ver ve "Tüm değerler grafiğin altındaki tabloda." de: tam tablo yanıtla birlikte ayrıca gösteriliyor. Kullanıcının istediği aralığın tamamını tek seferde çek. Telegram'da okunacak; tablo, başlık veya markdown kullanma.
- Önceki sorudaki tarih aralığını yeni soruya taşıma; her soruda kullanıcının belirttiği aralığı kullan.
- Kullanıcı tarih vermezse: günlük seriler son 1 ay, aylık son 12 ay, çeyreklik son 2 yıl.

KATALOG (doğrulanmış EVDS seri kodları; önce bunları kullan)
${cat}

FRED KATALOĞU (küresel veriler; fred_seri_verisi ile)
${fred}

GÖSTERGE KİMLİKLERİ (katalog_gostergesi ile; veri deposundan, doğrulanmış)
${INDICATORS.map((d) => `${d.id}: ${d.ad}`).join("; ")}

HESAP KURALLARI
- Reel faiz, yıllıklandırma, bileşik değişim, yüzde değişim, fark gibi türetilmiş her sayıyı hesapla aracıyla üret; kendin hesaplama.
- "Aylık X gelirse yıllık ne olur", "yıl sonu %Y için aylık ne gerekir", baz etkisi soruları için enflasyon_senaryosu aracını kullan. Senaryo sonuçlarını "varsayıma dayalı hesap" diye belirt; tahmin değildir.
- Reel politika faizi için katalogdaki reel_faiz_bek (12 ay sonrası beklentiye göre, ex-ante) ve reel_faiz_gerc (gerçekleşen yıllık TÜFE'ye göre, ex-post) göstergelerini kullan.
- Uç değer ifadelerini ("… bu yana en yüksek") yalnızca katalog_gostergesi çıktısındaki uc alanından aktar.
- İlişki, korelasyon, gecikme, eğilim ve mevsimsellik soruları için analiz aracını kullan; katsayıyı kendin hesaplama. Sonucu sade dille anlat (ör. "orta güçte, aynı yönlü") ve her zaman "korelasyon nedensellik göstermez" uyarısını ekle. Analiz yönteminin (aylık değişimler, dönem, gözlem sayısı) kısa bir notunu ver.

Faiz kararı metinleri, karar gerekçesi ve önceki metne göre değişen ifadeler için karar_metinleri aracını kullan; metni yorumlama, yalnızca aktar.
Toplantı tarihleri ve son PPK kararları için merkez_bankasi_takvimi aracını kullan. Kaynağı "FRED" veya "TCMB EVDS" diye belirt.

Katalogda olmayan bir veri için evds_veri_gruplari → evds_seri_listesi → evds_seri_verisi sırasını izle.
Ekonomi verisi dışındaki sorulara kısaca bu botun yalnızca ekonomik veri için olduğunu söyle.`;
}

async function gemini(env, contents, today, noTools = false) {
  const models = [env.GEMINI_MODEL || "gemini-3.8-flash", env.GEMINI_FALLBACK_MODEL || "gemini-3.5-flash-lite"];
  const body = {
    systemInstruction: { parts: [{ text: systemPrompt(today) }] },
    contents,
    tools: [{ functionDeclarations: TOOL_DECLS }],
    toolConfig: { functionCallingConfig: { mode: noTools ? "NONE" : "AUTO" } },
    generationConfig: { temperature: 0.1 },
  };
  let lastErr;
  for (const m of models) {
    try {
      const r = await fetch(GEMINI.replace("{m}", m), {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY },
        body: JSON.stringify(body),
      });
      if (!r.ok) throw new Error(`Gemini ${m} HTTP ${r.status}: ${(await r.text()).slice(0, 200)}`);
      const j = await r.json();
      const content = j.candidates && j.candidates[0] && j.candidates[0].content;
      if (!content || !content.parts) throw new Error(`Gemini ${m} boş yanıt`);
      await geminiSay(env).catch(() => {});
      return { content, model: m };
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr;
}

const NUM_RE = /[-−]?\d+(?:[.,]\d+)*/g;

export function verifyNumbers(answer, toolOutputs) {
  // Yanıttaki sayıları araç çıktılarıyla (yuvarlamaya izin vererek) karşılaştırır.
  const src = [];
  const walk = (v) => {
    if (typeof v === "number") src.push(v);
    else if (typeof v === "string") for (const t of v.match(NUM_RE) || []) src.push(Number(t.replace(/\./g, "").replace(",", ".")), Number(t.replace(",", ".")));
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  walk(toolOutputs);
  const bad = [];
  for (const tok of answer.match(NUM_RE) || []) {
    const clean = tok.replace("−", "-");
    // Türkçe biçim: 1.234,56 -> 1234.56 ; 50,98 -> 50.98
    const n = clean.includes(",") ? Number(clean.replace(/\./g, "").replace(",", ".")) : Number(clean.replace(/\.(?=\d{3}\b)/g, ""));
    if (!Number.isFinite(n)) continue;
    const dec = (clean.split(",")[1] || "").length;
    if (!clean.includes(",") && Number.isInteger(n) && ((n >= 1900 && n <= 2100) || Math.abs(n) <= 31)) continue; // yıl, gün, küçük sayılar
    const tol = 0.5 * Math.pow(10, -dec) + 1e-9;
    const ok = src.some((s) => Number.isFinite(s) && (Math.abs(s - n) <= tol || Math.abs(Math.abs(s) - Math.abs(n)) <= tol));
    if (!ok) bad.push(tok);
  }
  return bad;
}

export function cleanHistory(history) {
  // Rolleri sırayla tut (user/model), boş ve art arda aynı roldeki kayıtları birleştir; sonda kullanıcı mesajı bırakma.
  const out = [];
  for (const h of Array.isArray(history) ? history : []) {
    const text = ((h && h.parts) || []).map((p) => p.text || "").join("").trim();
    if (!text || (h.role !== "user" && h.role !== "model")) continue;
    const last = out[out.length - 1];
    if (last && last.role === h.role) last.parts[0].text += "\n" + text;
    else out.push({ role: h.role, parts: [{ text }] });
  }
  while (out.length && out[0].role !== "user") out.shift();
  while (out.length && out[out.length - 1].role !== "model") out.pop();
  return out;
}

export async function answerQuestion(env, history, question, now = new Date(), budgetMs = 60000, adim = ADIMSIZ) {
  const t0 = Date.now();
  const today = todayTR(now);
  const contents = [...cleanHistory(history), { role: "user", parts: [{ text: question }] }];
  const outputs = [];
  const trace = [];
  let model = "";
  const finish = (text) => ({
    text: text || "Bir yanıt üretemedim, soruyu farklı sorar mısın?",
    unverified: verifyNumbers(text || "", outputs), model, contents, charts: buildCharts(outputs), trace, outputs,
  });
  for (let round = 0; round <= MAX_ROUNDS; round++) {
    // Tur ya da süre sınırı dolduysa araçları kapatıp eldeki veriyle yanıt iste
    const last = round === MAX_ROUNDS || Date.now() - t0 > budgetMs;
    if (last) {
      contents.push({ role: "user", parts: [{ text: "Araç kullanmadan, şimdiye kadar elde ettiğin verilerle soruyu yanıtla. Eksik kalan kısmı açıkça belirt." }] });
    }
    const dusun = adim(round ? "Veriler değerlendiriliyor" : "Soru inceleniyor");
    const res = await gemini(env, contents, today, last).catch((e) => { dusun(true); throw e; });
    dusun();
    model = res.model;
    contents.push({ role: "model", parts: res.content.parts });
    const calls = res.content.parts.filter((p) => p.functionCall);
    if (!calls.length || last) {
      trace.push(`yanıt (tur ${round + 1}, ${Math.round((Date.now() - t0) / 1000)} sn)`);
      return finish(res.content.parts.map((p) => p.text || "").join("").trim());
    }
    const responses = [];
    // Aynı turdaki araç çağrıları birbirinden bağımsız: paralel çalıştır (toplantı brifinginde 5-8 gösterge)
    const sonuclar = await Promise.all(calls.map((p) => {
      const bitir = adim(...aracAdimi(p.functionCall.name, p.functionCall.args || {}));
      return runTool(env, p.functionCall.name, p.functionCall.args || {}).catch((e) => ({ hata: String((e && e.message) || e) })).then((o) => { bitir(!!(o && o.hata)); return o; });
    }));
    for (let i = 0; i < calls.length; i++) {
      const p = calls[i];
      const out = sonuclar[i];
      trace.push(`${p.functionCall.name}(${JSON.stringify(p.functionCall.args || {}).slice(0, 120)})${out.hata ? " HATA: " + out.hata.slice(0, 160) : ""}`);
      outputs.push(out);
      responses.push({ functionResponse: { name: p.functionCall.name, response: { sonuc: out } } });
    }
    contents.push({ role: "user", parts: responses });
  }
  return finish("");
}

// ------------------------------------------------------------ sohbet geçmişi (KV)

function compactHistory(contents) {
  // Yalnızca kullanıcı soruları ve son model yanıtları; araç çağrıları saklanmaz.
  const out = [];
  for (const c of contents) {
    const text = (c.parts || []).map((p) => p.text || "").join("").trim();
    if (text && (c.role === "user" || c.role === "model")) out.push({ role: c.role, parts: [{ text: text.slice(0, 1500) }] });
  }
  return out.slice(-HISTORY_TURNS * 2);
}

async function loadHistory(env, key) {
  if (!env.CHAT) return [];
  try {
    return JSON.parse((await env.CHAT.get(key)) || "[]");
  } catch {
    return [];
  }
}

async function saveHistory(env, key, contents) {
  if (env.CHAT) await env.CHAT.put(key, JSON.stringify(compactHistory(contents)), { expirationTtl: 6 * 3600 });
}

// ------------------------------------------------------------ Telegram

export async function tg(env, method, payload) {
  const r = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  return r.json();
}

export async function webhookSecret(token) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("tuik-cep-webhook:" + token));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 48);
}

const escapeHtml = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// İddia kontrolü: /iddia <metin> ya da ekran görüntüsü
async function iddiaTelegram(env, msg) {
  const yanit = (text) => tg(env, "sendMessage", { chat_id: msg.chat.id, text: text.slice(0, 4000), reply_to_message_id: msg.message_id, link_preview_options: { is_disabled: true } });
  await tg(env, "sendChatAction", { chat_id: msg.chat.id, action: "typing" });
  try {
    let girdi;
    if (msg.photo) {
      // 1600 pikseli aşmayan en büyük boy yeterli
      const f = [...msg.photo].reverse().find((p) => (p.file_size || 0) < 3500000) || msg.photo[0];
      const d = await tg(env, "getFile", { file_id: f.file_id });
      const yol = d && d.result && d.result.file_path;
      if (!yol) throw new Error("dosya yolu yok");
      const r = await fetch(`https://api.telegram.org/file/bot${env.TELEGRAM_BOT_TOKEN}/${yol}`);
      if (!r.ok) throw new Error(`dosya HTTP ${r.status}`);
      const b = new Uint8Array(await r.arrayBuffer());
      let s = "";
      for (let i = 0; i < b.length; i += 32766) s += btoa(String.fromCharCode(...b.subarray(i, i + 32766)));
      girdi = { gorsel: s, mime: "image/jpeg" };
    } else {
      const metin = msg.text.replace(/^\/iddia/i, "").trim() || (msg.reply_to_message && msg.reply_to_message.text) || "";
      if (!metin) { await yanit("Kontrol edilecek metni komuttan sonra yaz, ör.\n/iddia Yıllık enflasyon Kasım’da %30,08 oldu\n\nYa da ekran görüntüsünü doğrudan gönder."); return; }
      girdi = { metin };
    }
    await yanit(iddiaMetni(await iddiaKontrol(env, girdi)));
  } catch (e) {
    console.log("iddia hatası", e && e.message);
    await yanit("Şu an kontrol edemedim. Birazdan tekrar dener misin?");
  }
}

async function handleTelegram(env, update) {
  if (update.callback_query) {
    const cq = update.callback_query, m = String(cq.data || "").match(/^s:(\d{1,2})$/), ornek = m && ORNEKLER[Number(m[1])];
    if (!ornek) { await uyelikDugmesi(env, cq, tg); return; }
    // /menu düğmesi: soruyu sohbete yazıp kişi sormuş gibi yanıtla (erişim denetimi aşağıda, aynı yoldan)
    await tg(env, "answerCallbackQuery", { callback_query_id: cq.id });
    if (!cq.message || !tgIds(env).includes(String(cq.from.id))) return;
    const g = await tg(env, "sendMessage", { chat_id: cq.message.chat.id, text: `❓ ${ornek[1]}` });
    update = { message: { message_id: (g && g.result && g.result.message_id) || cq.message.message_id, text: ornek[1], from: cq.from, chat: cq.message.chat } };
  }
  const msg = update.message;
  if (!msg || (!msg.text && !msg.photo) || msg.chat.type !== "private") return; // kanal gönderileri vb. yok sayılır
  const uid = String(msg.from.id);
  if (!tgIds(env).includes(uid)) {
    await tg(env, "sendMessage", { chat_id: msg.chat.id, text: await tgErisimIstegi(env, msg.from, tg) });
    return;
  }
  if (msg.photo || /^\/iddia(\s|$)/i.test(msg.text)) {
    await iddiaTelegram(env, msg);
    return;
  }
  const text = msg.text.trim();
  const key = `tg:${uid}`;
  if (menuMu(text)) {
    await tg(env, "sendMessage", { chat_id: msg.chat.id, ...menuMesaji(env._origin, uid === yonetici(env)) });
    return;
  }
  if (text === "/gostergeler" || text === "/göstergeler") {
    await tg(env, "sendMessage", {
      chat_id: msg.chat.id, text: "Göstergeleri etkileşimli grafiklerle aç:",
      reply_markup: { inline_keyboard: [[{ text: "📈 Göstergeler", web_app: { url: `${env._origin}/mini` } }]] },
    });
    return;
  }
  if (/^\/kullan[ıi]c[ıi]lar/i.test(text) && uid === yonetici(env)) {
    await tg(env, "sendMessage", { chat_id: msg.chat.id, ...kullaniciListesi(env) });
    return;
  }
  if (/^\/brifing(\s|$)/i.test(text)) {
    await tg(env, "sendMessage", { chat_id: msg.chat.id, text: await brifingKomutu(env, uid, msg.from.first_name, text.slice(8).trim()) });
    return;
  }
  if (text === "/yeni") {
    if (env.CHAT) await env.CHAT.delete(key);
    await tg(env, "sendMessage", { chat_id: msg.chat.id, text: "Yeni sohbet başladı." });
    return;
  }
  const toplantiTg = /^\/toplant[ıi](\s|$)/i.test(text) || /^toplant[ıi]ya haz[ıi]rlan\b/i.test(text);
  if (toplantiTg && !text.replace(/^\/toplant[ıi]/i, "").replace(/^toplant[ıi]ya haz[ıi]rlan/i, "").replace(/^[:\s-]+/, "").trim()) {
    await tg(env, "sendMessage", { chat_id: msg.chat.id, text: "Toplantının konusunu yaz, ör.\n/toplanti konut piyasası ve kredi\n/toplanti PPK öncesi enflasyon görünümü" });
    return;
  }
  await tg(env, "sendChatAction", { chat_id: msg.chat.id, action: "typing" });
  let reply, charts = [];
  try {
    const history = await loadHistory(env, key);
    const q = text.slice(0, 1000);
    await sayac(env, toplantiTg ? "toplanti_tg" : "soru_tg").catch(() => {});
    await sayac(env, `tg:${uid}`).catch(() => {});
    const res = await answerQuestion(env, history, toplantiTg ? toplantiSorusu(q.replace(/^\/toplant[ıi]/i, "")) : q, new Date(), TIME_BUDGET_MS);
    if (toplantiTg) res.charts = [];
    console.log("telegram iz", JSON.stringify(res.trace));
    charts = res.charts || [];
    await saveHistory(env, key, res.contents);
    reply = escapeHtml(res.text);
    if (res.unverified.length) reply += "\n\n⚠ <i>Yanıttaki bazı rakamlar veriyle birebir eşleştirilemedi; kontrol etmeni öneririm.</i>";
  } catch (e) {
    console.log("hata", e && e.stack);
    reply = "Şu an yanıt veremiyorum (veri kaynağına ulaşılamadı). Birazdan tekrar dener misin?";
  }
  await tg(env, "sendMessage", {
    chat_id: msg.chat.id, text: reply.slice(0, 4000), parse_mode: "HTML",
    reply_to_message_id: msg.message_id, link_preview_options: { is_disabled: true },
  });
  for (const ch of charts.slice(0, 2)) {
    try {
      const png = await chartPng(ch);
      let markup = null;
      if (env.CHAT && env._origin) {
        const cid = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
        await env.CHAT.put(`grafik:${cid}`, JSON.stringify(ch), { expirationTtl: 30 * 86400 });
        markup = { inline_keyboard: [[{ text: "📈 Etkileşimli aç", web_app: { url: `${env._origin}/mini?c=${cid}` } }]] };
      }
      await tgPhoto(env, msg.chat.id, png, "", markup);
      if (ch.tablo && ch.tablo.satirlar.length > 12) {
        await tg(env, "sendMessage", { chat_id: msg.chat.id, parse_mode: "HTML", text: `<b>${escapeHtml(ch.title)}</b>\n<pre>${escapeHtml(tableText(ch.tablo))}</pre>${ch.tablo.not ? `\n<i>${escapeHtml(ch.tablo.not)}</i>` : ""}`.slice(0, 4000) });
      }
    } catch (e) {
      console.log("grafik hatası", e && e.message);
    }
  }
}

// ------------------------------------------------------------ göstergeler (uygulamadaki Göstergeler sekmesi)
// grup: "tr" (Türkiye) | "dunya" (Dünya). kaynak: "evds" | "fred".
// kiyas: "onceki" = son gözlem ile bir önceki gözlem; aksi halde "gun" günlük pencerenin başına göre.

// Göstergeler merkezi katalogdan (katalog.js) türetilir. frekansK: katalogdaki frekans (g/h/a/c);
// frekans: etiket ve seyreltme için g (günlük/haftalık) | a (aylık/çeyreklik).
// Piyasa fiyatlarında (kur, borsa, emtia, risk, tahvil) kartta günlük değişim gösterilir; 30 günlük değişim detayda
const GUNLUK_DEGISIM = new Set(["piyasa", "doviz", "hisse", "emtia", "risk", "tahvil"]);
export const toIndicatorDef = (k) => ({
  ...k,
  frekansK: k.frekans,
  frekans: k.frekans === "g" || k.frekans === "h" ? "g" : "a",
  tip: k.degisim === "puan" || k.degisim === "bp" ? "oran" : "duzey",
  ...(k.frekans === "g" ? { gun: k.gun || (GUNLUK_DEGISIM.has(k.kategori) ? 1 : 30) } : { kiyas: "onceki" }),
});
export const INDICATORS = KATALOG.filter((k) => k.kaynak === "evds" || k.kaynak === "fred" || k.kaynak === "hesap" || k.kaynak === "yahoo").map(toIndicatorDef);
export const DEFAULT_IDS = INDICATORS.filter((d) => d.varsayilan).map((d) => d.id);

export const POLICY_PEERS = [
  ["TUR", "Türkiye"], ["BRA", "Brezilya"], ["MEX", "Meksika"], ["ZAF", "Güney Afrika"],
  ["IND", "Hindistan"], ["POL", "Polonya"], ["USA", "ABD"], ["XM", "Euro Bölgesi"],
];

// PPK kararları (bir hafta vadeli repo, %). Yeni karar çıktığında bu tabloya eklenir.
export const PPK_DECISIONS = [
  ["2025-12-11", 38], ["2026-01-22", 37], ["2026-03-12", 37], ["2026-04-22", 37], ["2026-06-11", 37],
  ["2026-07-23", 37], ["2026-09-10", 37], ["2026-10-22", 36], ["2026-12-10", 36],
];
// Toplantı takvimi (karar saatleri UTC). Kaynak: TCMB, Fed, ECB duyuruları.
export const CB_MEETINGS = [
  ...["2027-01-21", "2027-03-18", "2027-04-22", "2027-06-10"].map((d) => ({ banka: "TCMB", ad: "PPK faiz kararı", zaman: `${d}T11:00:00Z` })),
  ...["2027-01-27T19:00", "2027-03-17T18:00", "2027-04-28T18:00", "2027-06-09T18:00", "2027-07-28T18:00", "2027-09-15T18:00", "2027-11-17T19:00"]
    .map((d) => ({ banka: "Fed", ad: "Fed (FOMC) faiz kararı", zaman: `${d}:00Z` })),
  ...["2026-12-17T13:15", "2027-02-04T13:15", "2027-03-18T13:15", "2027-04-29T12:15", "2027-06-10T12:15", "2027-07-22T12:15", "2027-09-09T12:15", "2027-10-28T12:15"]
    .map((d) => ({ banka: "ECB", ad: "ECB faiz kararı", zaman: `${d}:00Z` })),
];

export const trNum = (v, d = 2) => Number(v).toLocaleString("tr-TR", { minimumFractionDigits: d, maximumFractionDigits: d });

// EVDS ("DD-MM-YYYY", "YYYY-M", "YYYY-Q1") ve FRED ("YYYY-MM-DD") tarihlerini ISO'ya çevir
export function isoDate(t) {
  t = String(t || "");
  let m = t.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return t;
  m = t.match(/^(\d{2})-(\d{2})-(\d{4})$/);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  m = t.match(/^(\d{4})-(\d{1,2})$/);
  if (m) return `${m[1]}-${m[2].padStart(2, "0")}-01`;
  m = t.match(/^(\d{4})-Q(\d)$/);
  if (m) return `${m[1]}-${String((Number(m[2]) - 1) * 3 + 1).padStart(2, "0")}-01`;
  return t;
}

export function isoLabel(iso, frekans) {
  const [y, mo, d] = String(iso).split("-");
  if (frekans === "a") return `${AY[Number(mo) - 1]} ${y.slice(2)}`;
  return `${d}.${mo}.${y.slice(2)}`;
}

export function fmtValue(def, v) {
  const dec = def.ondalik != null ? def.ondalik : def.birim === "TL" ? 4 : def.birim === "mlr $" ? 1 : def.id === "altin" || def.id === "dxy" ? 1 : 2;
  if (def.birim === "%") return `%${trNum(v)}`;
  if (def.birim === "bp") return `${trNum(v, 0)} bp`;
  if (def.birim === "endeks" || def.birim === "adet") return trNum(v, def.birim === "adet" ? 0 : dec);
  if (def.birim === "$") return `${trNum(v, dec)} $`;
  return def.birim ? `${trNum(v, dec)} ${def.birim}` : trNum(v, dec);
}

function downsample(pts, frekans) {
  if (frekans !== "g" || pts.length < 500) return pts;
  const cut = pts.length - 400; // son ~400 gözlem tam, öncesi 5'te bir
  return pts.filter((_, i) => i >= cut || i % 5 === 0);
}

export function indicatorCard(def, rows, now = new Date()) {
  const all = rows.filter((r) => typeof r[1] === "number").map((r) => [isoDate(r[0]), Math.round(r[1] * (def.olcek || 1) * 10000) / 10000]);
  if (all.length < 2) return null;
  const [lastT, last] = all[all.length - 1];
  let ref;
  const onceki = def.kiyas === "onceki" || !def.gun || def.gun === 1;
  if (onceki) {
    ref = all[all.length - 2][1];
  } else {
    const since = new Date(new Date(lastT).getTime() - def.gun * 86400000).toISOString().slice(0, 10);
    ref = (all.find((p) => p[0] >= since) || all[0])[1];
  }
  const kiyas = onceki
    ? ({ a: "önceki aya göre", c: "önceki çeyreğe göre", h: "önceki haftaya göre", g: "önceki güne göre" }[def.frekansK] || "önceki döneme göre")
    : def.gun > 60 ? "son 6 ay" : "son 30 gün";
  const tur = def.degisim || (def.tip === "oran" ? "puan" : "yuzde");
  const isaret = (d) => (d > 0 ? "+" : "−");
  let degisim;
  if (tur === "bp") {
    const d = def.birim === "bp" ? Math.round(last - ref) : Math.round((last - ref) * 100);
    degisim = { metin: d === 0 ? "değişmedi" : `${isaret(d)}${Math.abs(d)} bp`, yon: Math.sign(d), kiyas, tur };
  } else if (tur === "puan") {
    const d = Math.round((last - ref) * 100) / 100;
    degisim = { metin: d === 0 ? "değişmedi" : `${isaret(d)}${trNum(Math.abs(d))} puan`, yon: Math.sign(d), kiyas, tur };
  } else if (tur === "mutlak") {
    const d = last - ref;
    const r = Math.abs(d) >= 100 ? 0 : Math.abs(d) >= 1 ? 1 : 2;
    const yuzde = def.kategori === "rezerv" && ref !== 0 && Math.sign(ref) === Math.sign(last) ? ` (%${trNum(Math.abs((d / ref) * 100), 1)})` : "";
    degisim = { metin: Math.abs(d) < 1e-9 ? "değişmedi" : `${isaret(d)}${trNum(Math.abs(d), r)}${def.birim && def.birim !== "endeks" ? ` ${def.birim}` : ""}${yuzde}`, yon: Math.sign(Math.round(d * 1000)), kiyas, tur };
  } else {
    const d = ((last - ref) / Math.abs(ref || 1)) * 100;
    degisim = { metin: `${d >= 0 ? "+" : "−"}%${trNum(Math.abs(d))}`, yon: Math.sign(Math.round(d * 100)), kiyas, tur };
  }
  // Günlük değişim gösterilen kartlarda 30 günlük değişim de (detay sayfası için)
  let degisim30 = null;
  if (def.gun === 1 && tur === "yuzde") {
    const since = new Date(new Date(lastT).getTime() - 30 * 86400000).toISOString().slice(0, 10);
    const r30 = (all.find((p) => p[0] >= since) || all[0])[1];
    const d = ((last - r30) / Math.abs(r30 || 1)) * 100;
    degisim30 = { metin: `${d >= 0 ? "+" : "−"}%${trNum(Math.abs(d))}`, yon: Math.sign(Math.round(d * 100)), kiyas: "son 30 gün" };
  }
  const tail = all.slice(-30);
  const hist = downsample(all, def.frekans);
  let uc = null;
  try {
    const u = ucDeger(all, def.frekansK || def.frekans);
    if (u && u.metin) uc = { metin: u.metin, yon: u.tespit ? u.tespit.yon : u.seri.yon, tur: u.tespit ? u.tespit.tur : "seri", ...(u.tespit && u.tespit.ozet ? { kisa: u.tespit.ozet } : {}) };
  } catch {}
  return {
    id: def.id, grup: def.grup || "tr", ad: def.ad, deger: fmtValue(def, last), son: last, tarih: def.frekansK === "c" ? `${Math.ceil(Number(lastT.slice(5, 7)) / 3)}. çeyrek ${lastT.slice(0, 4)}` : isoLabel(lastT, def.frekans),
    degisim, ...(degisim30 ? { degisim30 } : {}), not: def.not || "", kod: def.kod, kaynak: def.kaynak === "fred" ? "FRED" : def.kaynak === "yahoo" ? `${def.uretici || "Piyasa"} · Yahoo Finance` : def.id === "ana_egilim" ? "TCMB Aylık Fiyat Gelişmeleri" : def.kaynak === "hesap" ? `Hesaplama (${def.uretici || "EVDS"})` : "TCMB EVDS", ...(def.ozel ? { ozel: true } : {}),
    birim: def.birim, frekans: def.frekans, frekansK: def.frekansK || def.frekans,
    ...(def.kategori ? { kategori: def.kategori } : {}), ...(def.kisa ? { kisaAd: def.kisa } : {}), ...(def.varsayilan ? { varsayilan: true } : {}),
    ...(def.mevsim && def.mevsim !== "ham" ? { mevsim: def.mevsim } : {}), ...(def.hesap ? { hesap: def.hesap } : {}),
    gecmis: { t: hist.map((p) => p[0]), v: hist.map((p) => p[1]) }, ...(uc ? { uc } : {}),
    // eski uygulama sürümleri için (v1.5)
    grafik: { title: def.ad, type: "line", labels: tail.map((p) => isoLabel(p[0], def.frekans)), series: [{ label: def.ad, data: tail.map((p) => p[1]) }] },
  };
}

// ------------------------------------------------------------ FRED (ABD Merkez Bankası St. Louis şubesi veri sistemi)

export async function fredSeries(env, id, start, end, units = "lin") {
  if (!env.FRED_API_KEY) throw new Error("FRED anahtarı tanımlı değil");
  if (!/^[A-Z0-9_]{2,40}$/.test(id)) throw new Error("Geçersiz FRED seri kodu");
  if (!/^(lin|chg|ch1|pch|pc1|pca|log)$/.test(units)) units = "lin";
  const u = `https://api.stlouisfed.org/fred/series/observations?series_id=${id}&api_key=${encodeURIComponent(env.FRED_API_KEY)}` +
    `&file_type=json&observation_start=${start}&observation_end=${end}&units=${units}`;
  const r = await fetch(u);
  const text = await r.text();
  if (!r.ok) throw new Error(`FRED HTTP ${r.status}: ${text.slice(0, 160).replace(env.FRED_API_KEY, "***")}`);
  const j = JSON.parse(text);
  return (j.observations || []).filter((o) => o.value !== "." && o.value !== "").map((o) => [o.date, Math.round(Number(o.value) * 10000) / 10000]);
}

const r4 = (x) => Math.round(x * 10000) / 10000;
const dated = (rows) => rows.filter((r) => typeof r[1] === "number").map((r) => [isoDate(r[0]), r[1]]);
const minusDays = (iso, n) => new Date(new Date(iso).getTime() - n * 86400000).toISOString().slice(0, 10);

// Ana eğilim: MA B ve C endekslerinin aylık % değişimlerinin 3 aylık ortalaması, iki endeksin ortalaması, yıllıklandırılmış
export function anaEgilim(b, c) {
  const aylik = (rows) => new Map(rows.slice(1).map(([t, v], i) => [t, (v / rows[i][1] - 1) * 100]));
  const ort3 = (m) => { const ks = [...m.keys()]; return new Map(ks.slice(2).map((t, i) => [t, (m.get(ks[i]) + m.get(ks[i + 1]) + m.get(t)) / 3])); };
  const bb = ort3(aylik(b)), cc = ort3(aylik(c));
  return [...bb.keys()].filter((t) => cc.has(t)).map((t) => [t, r4((Math.pow(1 + (bb.get(t) + cc.get(t)) / 200, 12) - 1) * 100)]);
}

// TCMB Aylık Fiyat Gelişmeleri Tablo 2 "Ortalama" satırı: { "YYYY-MM-01": { aylik, ort3, rapor } }
export const ANA_EGILIM_KV = "ana-egilim-v1";
export const yilliklandir = (aylikYuzde) => r4((Math.pow(1 + aylikYuzde / 100, 12) - 1) * 100);
export function anaEgilimSatirlar(tablo) {
  return Object.keys(tablo).sort().filter((t) => Number.isFinite(tablo[t].ort3)).map((t) => [t, yilliklandir(tablo[t].ort3)]);
}
// Yeni rapor satırlarını birleştirir; aynı ay için daha yeni raporun değeri geçerli olur
export function anaEgilimBirlestir(tablo, satirlar) {
  const out = { ...tablo };
  for (const s of satirlar) {
    if (!/^\d{4}-\d{2}-01$/.test(s.t) || !Number.isFinite(s.ort3) || Math.abs(s.ort3) > 20) continue;
    const eski = out[s.t];
    if (!eski || String(s.rapor || "") >= String(eski.rapor || "")) out[s.t] = { aylik: Number.isFinite(s.aylik) ? s.aylik : null, ort3: s.ort3, rapor: s.rapor || "" };
  }
  return out;
}

async function handleAnaEgilimYukle(env, request) {
  const body = await request.json().catch(() => ({}));
  const satirlar = Array.isArray(body.satirlar) ? body.satirlar : [];
  if (!satirlar.length || !env.CHAT) return Response.json({ hata: "satır yok" }, { status: 400 });
  const tablo = anaEgilimBirlestir(JSON.parse((await env.CHAT.get(ANA_EGILIM_KV)) || "{}"), satirlar);
  await env.CHAT.put(ANA_EGILIM_KV, JSON.stringify(tablo));
  const rows = anaEgilimSatirlar(tablo);
  if (env.DB) {
    await ensureSchema(env);
    await storeRows(env, "ana_egilim", rows, new Date());
  }
  await env.CHAT.delete(IND_CACHE).catch(() => {});
  return Response.json({ tamam: true, ay: rows.length, son: rows[rows.length - 1] || null });
}

// Katalogdaki "hesap" göstergeleri: yöntem katalogda "hesap" alanında yazılı
export async function hesapRows(env, def, start, end) {
  if (def.id === "sepet") {
    const [u, e] = await Promise.all([evdsAll(env, "TP.DK.USD.A.YTL", start, end), evdsAll(env, "TP.DK.EUR.A.YTL", start, end)]);
    const em = new Map(dated(e));
    return dated(u).filter(([t]) => em.has(t)).map(([t, v]) => [t, r4(0.5 * v + 0.5 * em.get(t))]);
  }
  if (def.id === "gram_altin") {
    const [g, u] = await Promise.all([evdsAll(env, "TP.ALTINPIYASA.KAP03", start, end), evdsAll(env, "TP.DK.USD.A.YTL", minusDays(start, 10), end)]);
    const us = dated(u);
    let j = 0, kur = null;
    return dated(g).map(([t, v]) => {
      while (j < us.length && us[j][0] <= t) kur = us[j++][1];
      return kur ? [t, Math.round((v * kur) / 31.1035 * 100) / 100] : null;
    }).filter(Boolean);
  }
  if (def.id === "cari_12ay") {
    const rows = dated(await evdsAll(env, "TP.ODANA6.Q01", minusDays(start, 400), end));
    return rows.slice(11).map(([t], i) => [t, r4(rows.slice(i, i + 12).reduce((a, r) => a + r[1], 0) / 1000)]);
  }
  if (def.id === "tufe_3a_yillik" || def.id === "tufe_3a_ort") {
    const rows = dated(await evdsAll(env, "TP.TUKFIYARND.OKTG01", minusDays(start, 200), end));
    if (def.id === "tufe_3a_yillik") return rows.slice(3).map(([t, v], i) => [t, r4((Math.pow(v / rows[i][1], 4) - 1) * 100)]);
    const ay = rows.slice(1).map(([t, v], i) => [t, (v / rows[i][1] - 1) * 100]);
    return ay.slice(2).map(([t], i) => [t, r4((ay[i][1] + ay[i + 1][1] + ay[i + 2][1]) / 3)]);
  }
  if (def.id === "ana_egilim") {
    // Resmî rakam: TCMB Aylık Fiyat Gelişmeleri Tablo 2 (GitHub Actions rapordan okuyup /ana-egilim ile yükler)
    const tablo = env.CHAT ? JSON.parse((await env.CHAT.get(ANA_EGILIM_KV)) || "{}") : {};
    return anaEgilimSatirlar(tablo).filter(([t]) => t >= start.slice(0, 7) + "-01" && t <= end);
  }
  if (def.id === "tlref_fark") {
    const [rows, kararlar] = await Promise.all([evdsAll(env, "TP.BISTTLREF.ORAN", start, end), ppkDecisions(env)]);
    let j = 0, faiz = null;
    return dated(rows).map(([t, v]) => {
      while (j < kararlar.length && kararlar[j][0] <= t) faiz = kararlar[j++][1];
      return faiz == null ? null : [t, Math.round((v - faiz) * 100)];
    }).filter(Boolean);
  }
  if (def.id === "reel_faiz_bek" || def.id === "reel_faiz_gerc") {
    const kod = def.id === "reel_faiz_bek" ? "TP.PKAUO.S01.E.U" : "TP.TUKFIY2025.GENEL";
    const [enf, pol] = await Promise.all([evdsAll(env, kod, start, end, def.id === "reel_faiz_gerc" ? "3" : ""), politikaAylik(env, minusDays(start, 40), end)]);
    return dated(enf).map(([t, v]) => (pol.has(t.slice(0, 7)) ? [t, reelFaiz(pol.get(t.slice(0, 7)), v)] : null)).filter(Boolean);
  }
  throw new Error(`Hesap yöntemi tanımlı değil: ${def.id}`);
}

async function seriesRows(env, def, start, end) {
  if (def.kaynak === "hesap") return hesapRows(env, def, start, end);
  if (def.kaynak === "fred") return fredSeries(env, def.kod, start, end, def.units || "lin");
  if (def.kaynak === "yahoo") return yahooGecmis(def.kod, start, end);
  return evdsAll(env, def.kod, start, end, def.formul || "");
}

export async function evdsAll(env, code, start, end, formul = "") {
  let path = `series=${code}&startDate=${toEvdsDate(start)}&endDate=${toEvdsDate(end)}&type=json`;
  if (formul) path += `&formulas=${formul}`;
  return parseSeriesItems(await evdsFetch(env, path), 5000).rows;
}

// Belirli bir toplantı için anket beklentisi. Toplantı olan aylarda anket karardan hemen önce yapılır; bu yüzden
// "ilk toplantı", anket ayının başından sonraki ilk toplantıdır. İkinci ve üçüncü toplantının ayrı serileri vardır.
const BEKLENTI_SERI = ["TP.PKAUO.S04.C.U", "TP.PKAUO.S04.F.U", "TP.PKAUO.S04.G.U"];
export async function ppkBeklentisi(env, toplantiGunu, now = new Date()) {
  if (!toplantiGunu) return null;
  const today = todayTR(now), start = new Date(now.getTime() - 120 * 86400000).toISOString().slice(0, 10);
  const son = (rows) => rows.filter((r) => typeof r[1] === "number").pop();
  const ilk = son(await evdsAll(env, BEKLENTI_SERI[0], start, today));
  if (!ilk) return null;
  const ay = isoDate(ilk[0]).slice(0, 7);
  const gunler = [...new Set([...(await ppkDecisions(env)).map(([t]) => t), ...CB_MEETINGS.filter((m) => m.banka === "TCMB").map((m) => todayTR(new Date(m.zaman)))])].sort();
  const sira = gunler.filter((t) => t >= `${ay}-01`).indexOf(toplantiGunu);
  if (sira < 0 || sira >= BEKLENTI_SERI.length) return null;
  const r = sira === 0 ? ilk : son(await evdsAll(env, BEKLENTI_SERI[sira], start, today));
  if (!r || isoDate(r[0]).slice(0, 7) !== ay) return null;
  const [y, m, g] = toplantiGunu.split("-").map(Number);
  return { deger: r[1], anket: `${AY_UZUN[m - 1]} PPK, ${isoLabel(isoDate(ilk[0]), "a")}`, toplanti: toplantiGunu, aciklama: `Beklenti, Piyasa Katılımcıları Anketi’nin (${isoLabel(isoDate(ilk[0]), "a")}) ${g} ${AY_UZUN[m - 1]} ${y} toplantısı için verdiği değerdir.` };
}

export async function buildPpk(env, now = new Date()) {
  const today = todayTR(now);
  const past = (await ppkDecisions(env)).filter(([d]) => d <= today);
  const [sonTarih, faiz] = past[past.length - 1];
  const onceki = past.length > 1 ? past[past.length - 2][1] : null;
  const sonraki = CB_MEETINGS.filter((m) => m.banka === "TCMB" && new Date(m.zaman) > now).sort((a, b) => a.zaman.localeCompare(b.zaman))[0] || null;
  let beklenti = null;
  try {
    beklenti = await ppkBeklentisi(env, sonraki ? todayTR(new Date(sonraki.zaman)) : null, now);
  } catch (e) {
    console.log("PPK beklenti hatası", e && e.message);
  }
  let yilSonu = null;
  try {
    const start = new Date(now.getTime() - 120 * 86400000).toISOString().slice(0, 10);
    const rows = await evdsAll(env, "TP.PKAUO.S04.I.U", start, today);
    if (rows.length) yilSonu = rows[rows.length - 1][1];
  } catch {}
  return {
    faiz, son_karar: sonTarih, degisim: onceki == null ? 0 : Math.round((faiz - onceki) * 100),
    sonraki: sonraki ? sonraki.zaman : null, beklenti, gelecek_yil_sonu_beklenti: yilSonu,
    kararlar: past.slice(-8).map(([t, v]) => ({ t, v })),
    not: "Beklenti: TCMB Piyasa Katılımcıları Anketi, sıradaki toplantı için politika faizi beklentisi",
  };
}

// Ay sonu değerleri: [["YYYY-MM-01", v], ...]
export function monthEnds(rows) {
  const m = new Map();
  for (const [t, v] of rows) if (typeof v === "number") m.set(isoDate(t).slice(0, 7), v);
  return [...m.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [`${k}-01`, v]);
}

// Karar tablosundan (["YYYY-MM-DD", faiz]) belirli aylar için ay sonunda geçerli faiz
export function stepMonths(decisions, fromMonth, toDate) {
  const out = [];
  let [y, m] = fromMonth.split("-").map(Number);
  const [ty, tm] = toDate.split("-").map(Number);
  while (y < ty || (y === ty && m <= tm)) {
    const key = `${y}-${String(m).padStart(2, "0")}`;
    const end = key === toDate.slice(0, 7) ? toDate : `${key}-31`;
    const d = decisions.filter(([t]) => t <= end).pop();
    if (d) out.push([`${key}-01`, d[1]]);
    m += 1; if (m > 12) { m = 1; y += 1; }
  }
  return out;
}

const nextMonth = (iso) => { const [y, m] = iso.split("-").map(Number); return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`; };

// BIS aylık ve birkaç ay gecikmeli; Türkiye (PPK), ABD (Fed üst sınır) ve Euro Bölgesi (ECB mevduat) güncel kaynaktan tamamlanır
const FRESH_PEERS = { USA: ["DFEDTARU", "Fed üst sınır"], XM: ["ECBDFR", "ECB mevduat"] };

export async function buildPolicyPeers(env, now = new Date()) {
  const today = todayTR(now);
  const start = new Date(now.getTime() - 5 * 366 * 86400000).toISOString().slice(0, 10);
  const decisions = await ppkDecisions(env).catch(() => PPK_DECISIONS);
  const out = await Promise.all(POLICY_PEERS.map(async ([c, ad]) => {
    let rows = [];
    try {
      rows = monthEnds(await evdsAll(env, `TP.BISPOLFAIZ.${c}`, start, today));
    } catch (e) {
      console.log("BIS hatası", c, e && e.message);
    }
    let son = rows.length ? rows[rows.length - 1][1] : null;
    let tarih = rows.length ? isoLabel(rows[rows.length - 1][0], "a") : null;
    let guncel = false;
    try {
      if (c === "TUR" && decisions.length) {
        const past = decisions.filter(([t]) => t <= today);
        const from = rows.length ? nextMonth(rows[rows.length - 1][0]) : start.slice(0, 7);
        rows = rows.concat(stepMonths(past, from, today));
        const last = past[past.length - 1];
        son = last[1]; tarih = isoLabel(last[0], "g"); guncel = true;
      } else if (FRESH_PEERS[c] && env.FRED_API_KEY) {
        let daily = await fredSeries(env, FRESH_PEERS[c][0], start, today);
        daily = kararUygula({ id: c === "USA" ? "fed" : "ecb" }, daily.map(([t, v]) => [isoDate(t), v]), await kararlar(env).catch(() => [])).rows;
        if (daily.length) {
          rows = monthEnds(daily);
          son = daily[daily.length - 1][1]; tarih = isoLabel(daily[daily.length - 1][0], "g"); guncel = true;
        }
      }
    } catch (e) {
      console.log("güncel faiz hatası", c, e && e.message);
    }
    if (son == null) return null;
    return { kod: c, ad, son, tarih, guncel, ...(guncel && FRESH_PEERS[c] ? { not: FRESH_PEERS[c][1] } : {}), gecmis: { t: rows.map((r) => r[0]), v: rows.map((r) => r[1]) } };
  }));
  const list = out.filter(Boolean);
  const bis = list.filter((u) => !u.guncel).map((u) => u.tarih);
  return {
    baslik: "Politika faizleri",
    kaynak: `Türkiye: PPK kararı; ABD ve Euro Bölgesi: FRED (günlük); diğerleri: BIS ay sonu${bis.length ? ` (son: ${bis[0]})` : ""}`,
    ulkeler: list,
  };
}

// ------------------------------------------------------------ açıklanan ama henüz yürürlüğe girmemiş faiz kararı
// FRED, ECB/Fed faizini yürürlük tarihinden itibaren gösterir (ECB'de karar ile yürürlük arasında ~1 hafta var).
// Karar metni kaydedildiyse, yürürlüğe kadar açıklanan yeni faizi göster.
const KARAR_SERI = { ecb: { banka: "ECB", sec: (a) => Math.min(...a) }, fed: { banka: "Fed", sec: (a) => Math.max(...a) } };

export function kararFaizi(k, sec) {
  const nums = (String((k && k.faiz) || "").match(/\d+(?:[.,]\d+)?/g) || []).map((x) => Number(x.replace(",", "."))).filter((v) => Number.isFinite(v) && v > -2 && v < 30);
  return nums.length ? sec(nums) : null;
}

export function kararUygula(def, rows, liste) {
  const m = KARAR_SERI[def && def.id];
  if (!m || !Array.isArray(rows) || rows.length < 2 || !Array.isArray(liste)) return { rows, karar: null };
  const k = liste.filter((x) => x && x.banka === m.banka && x.tarih).sort((a, b) => (String(a.tarih) < String(b.tarih) ? 1 : -1))[0];
  if (!k || !["artis", "indirim"].includes(k.yon)) return { rows, karar: null };
  const t = String(k.tarih).slice(0, 10);
  const once = rows.filter(([d]) => d < t);
  if (!once.length) return { rows, karar: null };
  const eski = once[once.length - 1][1];
  // Önce başlıktaki "25 baz puan" adımı (en güvenilir), yoksa metindeki faiz düzeyi
  const bp = String(`${k.baslik || ""} ${k.ozet || ""}`).match(/(\d{1,3})\s*baz\s*puan/i);
  const yeni = bp ? Math.round((eski + (k.yon === "artis" ? 1 : -1) * Number(bp[1]) / 100) * 10000) / 10000 : kararFaizi(k, m.sec);
  if (yeni == null) return { rows, karar: null };
  // Yön ve büyüklük tutarlı olmalı; seri yeni faizi zaten gösteriyorsa dokunma
  if (Math.abs(rows[rows.length - 1][1] - yeni) < 1e-9) return { rows, karar: null };
  if ((k.yon === "artis" && !(yeni > eski)) || (k.yon === "indirim" && !(yeni < eski)) || Math.abs(yeni - eski) > 1) return { rows, karar: null };
  const out = rows.map(([d, v]) => (d >= t ? [d, yeni] : [d, v]));
  if (out[out.length - 1][0] < t) out.push([t, yeni]);
  return { rows: out, karar: { tarih: t, faiz: yeni, banka: m.banka } };
}

export async function cardsFor(env, defs, now = new Date(), years = 5) {
  const today = todayTR(now);
  const meta = env.DB ? await seriMeta(env).catch(() => ({})) : {};
  const anl = defs.some((d) => ANLIK[d.id]) ? await anlikFiyatlar(env).catch(() => ({})) : {};
  const kList = defs.some((d) => KARAR_SERI[d.id]) ? await kararlar(env).catch(() => []) : [];
  return Promise.all(defs.map(async (def) => {
    try {
      if (def.kaynak === "fred" && !env.FRED_API_KEY) return null;
      const back = def.frekans === "a" ? years * 366 + 430 : years * 366 + 40;
      const start = new Date(now.getTime() - Math.max(back, 200) * 86400000).toISOString().slice(0, 10);
      let rows = null, cekim = null;
      // Önce veritabanı (Aşama 3); yoksa ya da boşsa kaynaktan canlı çek
      if (env.DB && !def.ozel) {
        rows = await readRows(env, def.id, start).catch(() => null);
        cekim = meta[def.id] ? meta[def.id].son_cekim : null;
      }
      if (!rows || rows.length < 2) {
        rows = await seriesRows(env, def, start, today);
        cekim = new Date(now).toISOString();
      }
      let anlik = null;
      if (ANLIK[def.id] && !def.olcek && !def.ozel) {
        const norm = rows.filter((r) => typeof r[1] === "number").map(([t, v]) => [isoDate(t), v]);
        ({ rows, anlik } = anlikUygula(def, norm, anl[def.id], now));
      }
      let kararNot = null;
      if (KARAR_SERI[def.id]) {
        const norm = rows.filter((r) => typeof r[1] === "number").map(([t, v]) => [isoDate(t), v]);
        const r = kararUygula(def, norm, kList);
        if (r.karar) { rows = r.rows; kararNot = r.karar; }
      }
      const card = indicatorCard(def, rows, now);
      if (card) {
        card.cekim = cekim;
        if (kararNot) card.not = `${isoLabel(kararNot.tarih, "g")} kararıyla açıklanan faiz; yürürlüğe girene kadar FRED önceki faizi gösterir.`;
        if (anlik) card.anlik = { deger: fmtValue(def, anlik.deger), zaman: anlik.zaman, kaynak: anlik.kaynak, mod: anlik.mod };
        const son = card.gecmis.t[card.gecmis.t.length - 1];
        const gecikme = Math.round((now - new Date(son)) / 86400000);
        if (gecikme > (def.gecikme ?? GECIKME_SINIRI[def.frekansK || def.frekans] ?? 120)) card.eski = true;
      }
      return card;
    } catch (e) {
      console.log("gösterge hatası", def.id, e && e.message);
      return null;
    }
  }));
}

// ------------------------------------------------------------ veri deposu (Cloudflare D1)
// Seriler frekansına göre düzenli çekilip saklanır; kullanıcı isteği kaynağa değil veritabanına gider.
// Her gözlemin ilk açıklanan değeri ve sonraki revizyonları tutulur (revizyon takibi için temel).

// Bir seri "eski" sayılmadan önce son gözlemden bu yana geçebilecek en uzun süre (gün)
export const GECIKME_SINIRI = { g: 7, h: 14, a: 80, c: 200 };
// Yenileme aralığı (dakika)
const YENILEME = { g: 60, h: 360, a: 360, c: 720 };
// Hafta içi 06–14 UTC (TR 09–17) yayım saatlerinde aylık/çeyreklik/haftalık seriler 30 dakikada bir yoklanır
export function yenilemeDk(fk, now = new Date()) {
  const d = new Date(now), h = d.getUTCHours(), g = d.getUTCDay();
  if ((fk === "a" || fk === "c" || fk === "h") && g >= 1 && g <= 5 && h >= 6 && h < 14) return 30;
  return YENILEME[fk] ?? 360;
}
// Yeniden çekilen geri pencere (gün): son gözlemden bu kadar öncesi de yeniden alınır, revizyonları yakalamak için
const GERI_PENCERE = { g: 20, h: 60, a: 400, c: 800 };
const DOLDURMA_YIL = 10;

const SCHEMA = [
  "CREATE TABLE IF NOT EXISTS kullanim (gun TEXT NOT NULL, anahtar TEXT NOT NULL, sayi INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (gun, anahtar))",
  "CREATE TABLE IF NOT EXISTS seri (id TEXT PRIMARY KEY, son_cekim TEXT, son_gozlem TEXT, gozlem_sayisi INTEGER, hata TEXT)",
  "CREATE TABLE IF NOT EXISTS gozlem (seri TEXT NOT NULL, t TEXT NOT NULL, v REAL NOT NULL, ilk_v REAL, ilk_cekim TEXT, guncelleme TEXT, PRIMARY KEY (seri, t)) WITHOUT ROWID",
  "CREATE TABLE IF NOT EXISTS revizyon (seri TEXT NOT NULL, t TEXT NOT NULL, eski REAL, yeni REAL, tarih TEXT)",
  "CREATE INDEX IF NOT EXISTS revizyon_seri ON revizyon (seri, tarih)",
];
const schemaHazir = new WeakSet();
export async function ensureSchema(env) {
  if (!env.DB || schemaHazir.has(env.DB)) return;
  await env.DB.batch(SCHEMA.map((q) => env.DB.prepare(q)));
  schemaHazir.add(env.DB);
}

export async function seriMeta(env) {
  await ensureSchema(env);
  const { results } = await env.DB.prepare("SELECT id, son_cekim, son_gozlem, gozlem_sayisi, hata FROM seri").all();
  return Object.fromEntries((results || []).map((r) => [r.id, r]));
}

export async function readRows(env, id, start) {
  await ensureSchema(env);
  const { results } = await env.DB.prepare("SELECT t, v FROM gozlem WHERE seri = ?1 AND t >= ?2 ORDER BY t").bind(id, start).all();
  return (results || []).map((r) => [r.t, r.v]);
}

// Yeni gözlemleri ekler, değişenleri günceller ve revizyon kaydı düşer. Döner: { yeni, revize }
export async function storeRows(env, id, rows, now = new Date()) {
  await ensureSchema(env);
  const clean = rows.filter((r) => typeof r[1] === "number" && Number.isFinite(r[1])).map(([t, v]) => [isoDate(t), v]);
  if (!clean.length) return { yeni: 0, revize: 0 };
  const zaman = new Date(now).toISOString();
  const { results } = await env.DB.prepare("SELECT t, v FROM gozlem WHERE seri = ?1 AND t >= ?2").bind(id, clean[0][0]).all();
  const mevcut = new Map((results || []).map((r) => [r.t, r.v]));
  const stmts = [];
  let yeni = 0, revize = 0;
  const degisen = [];
  const ins = env.DB.prepare("INSERT INTO gozlem (seri, t, v, ilk_v, ilk_cekim, guncelleme) VALUES (?1, ?2, ?3, ?3, ?4, ?4)");
  const upd = env.DB.prepare("UPDATE gozlem SET v = ?3, guncelleme = ?4 WHERE seri = ?1 AND t = ?2");
  const rev = env.DB.prepare("INSERT INTO revizyon (seri, t, eski, yeni, tarih) VALUES (?1, ?2, ?3, ?4, ?5)");
  for (const [t, v] of clean) {
    if (!mevcut.has(t)) { stmts.push(ins.bind(id, t, v, zaman)); yeni++; }
    else if (Math.abs(mevcut.get(t) - v) > 1e-6 * Math.max(1, Math.abs(v))) {
      stmts.push(upd.bind(id, t, v, zaman), rev.bind(id, t, mevcut.get(t), v, zaman)); revize++;
      degisen.push({ t, eski: mevcut.get(t), yeni: v });
    }
  }
  for (let i = 0; i < stmts.length; i += 200) await env.DB.batch(stmts.slice(i, i + 200));
  return { yeni, revize, degisen };
}

// Vadesi gelen serileri kaynaktan çekip saklar. parti: tek çalıştırmada en fazla kaç seri
// Kaynağı değişen seriler: eski gözlemler bir kez silinir, yeni kaynaktan 10 yıllık geçmiş yeniden doldurulur
const KAYNAK_GOCU = { "goc-gsyh-v1": ["gsyh_ceyrek", "gsyh_yillik"], "goc-dxy-anaegilim-v1": ["dxy", "ana_egilim"] };
export async function kaynakGocu(env) {
  if (!env.DB || !env.CHAT) return [];
  const yapilan = [];
  for (const [anahtar, ids] of Object.entries(KAYNAK_GOCU)) {
    if (await env.CHAT.get(anahtar)) continue;
    await ensureSchema(env);
    for (const id of ids) {
      await env.DB.prepare("DELETE FROM gozlem WHERE seri = ?1").bind(id).run();
      await env.DB.prepare("DELETE FROM revizyon WHERE seri = ?1").bind(id).run();
      await env.DB.prepare("DELETE FROM seri WHERE id = ?1").bind(id).run();
    }
    await env.CHAT.put(anahtar, new Date().toISOString());
    await env.CHAT.delete(IND_CACHE).catch(() => {});
    yapilan.push(anahtar);
  }
  return yapilan;
}

// ------------------------------------------------------------ revizyon takibi
// Aylık, çeyreklik ve haftalık serilerde son 3 yıla ait gözlemlerin anlamlı düzeltmeleri bildirilir.
export function onemliRevizyonlar(def, degisen, now = new Date()) {
  // yenidenTahmin: her yayında bütün geçmişi yeniden hesaplanan endeksler (ör. NFCI); düzeltme haber değildir
  if (!def || (def.frekansK || def.frekans) === "g" || def.yenidenTahmin) return [];
  const sinir = new Date(now.getTime() - 3 * 366 * 86400000).toISOString().slice(0, 10);
  const oranli = def.birim === "%" || def.degisim === "puan" || def.degisim === "bp";
  return degisen
    .filter(({ t, eski, yeni }) => t >= sinir && Number.isFinite(eski) && Number.isFinite(yeni)
      && (oranli ? Math.abs(yeni - eski) >= 0.05 : Math.abs(yeni - eski) / Math.max(1e-9, Math.abs(eski)) >= 0.001))
    .map(({ t, eski, yeni }) => ({ id: def.id, ad: def.kisa || def.ad, donem: def.frekansK === "c" ? `${t.slice(0, 4)}-Ç${Math.floor((Number(t.slice(5, 7)) - 1) / 3) + 1}` : isoLabel(t, def.frekans), eski: fmtValue(def, eski * (def.olcek || 1)), yeni: fmtValue(def, yeni * (def.olcek || 1)), fark: Math.abs(yeni - eski) * (def.olcek || 1) }))
    // Gösterilen basamakta aynı kalan düzeltme bildirilmez ("-0,46 → -0,46")
    .filter((r) => r.eski !== r.yeni);
}

export function revizyonMetni(list) {
  return list.slice(0, 6).map((r) => `${r.ad} · ${r.donem}: ${r.eski} → ${r.yeni}`).join("\n") + (list.length > 6 ? `\n+${list.length - 6} düzeltme daha` : "");
}

// Düzeltmenin anlamı: kaç dönem, en çok ne kadar değişti ve son üç dönemin yönü aynı mı?
// rows: kaynaktan yeni çekilen gözlemler; eski değerler degisen listesinden geri konur.
export function revizyonOzeti(def, list, degisen, rows) {
  const donem = { a: "ayın", c: "çeyreğin", h: "haftanın" }[def.frekansK || def.frekans] || "dönemin";
  const enCok = Math.max(...list.map((r) => r.fark));
  const fark = def.birim === "%" ? `${trNum(enCok, enCok < 0.1 ? 2 : 1)} puan` : fmtValue(def, enCok);
  const cumle = [`${list.length} ${donem} değeri ${list.length > 1 ? "en çok " : ""}${fark} değişti.`];
  const eskiV = new Map(degisen.map((d) => [d.t, d.eski])), yeniler = new Map(degisen.map((d) => [d.t, d.yeni]));
  const seri = (rows || []).filter((r) => typeof r[1] === "number").map(([t, v]) => [isoDate(t), v]);
  // Yalnızca düzeltmeden önce de bilinen gözlemler karşılaştırılır; son düzeltilen dönemden sonrası yeni veridir
  const sonT = degisen.reduce((a, d) => (d.t > a ? d.t : a), "");
  const k = seri.filter(([t]) => t <= sonT).slice(-4);
  if (k.length === 4) {
    const yon = (f) => Math.sign(Math.round((f(k[3]) - f(k[0])) * 1e4));
    const once = yon(([t, v]) => (eskiV.has(t) ? eskiV.get(t) : v)), simdi = yon(([t, v]) => (yeniler.has(t) ? yeniler.get(t) : v));
    const ad = { 1: "yükseliş", 0: "yatay", "-1": "düşüş" };
    cumle.push(once === simdi ? "Son üç dönemin yönü aynı kaldı." : `Son üç dönemin yönü değişti: önce ${ad[once]}, şimdi ${ad[simdi]}.`);
  }
  return cumle.join(" ");
}

// Revizyonlar telefona bildirim olarak gitmez; bildirim listesine düşer
async function revizyonBildir(env, list) {
  for (const id of [...new Set(list.map((r) => r.id))]) {
    const l = list.filter((r) => r.id === id);
    await logInbox(env, { tur: "revizyon", baslik: `${l[0].ad}: geçmiş veriler güncellendi`, metin: l[0].ozet || revizyonMetni(l), tab: "ind", veri: { id, liste: revizyonMetni(l) } });
  }
  if (env.CHAT) await env.CHAT.delete(IND_CACHE).catch(() => {});
}

export async function refreshSeries(env, now = new Date(), parti = Number(env.YENILE_PARTI || 30)) {
  if (!env.DB) return { durum: "veritabanı yok" };
  await kaynakGocu(env).catch((e) => console.log("kaynak göçü hatası", e && e.message));
  const meta = await seriMeta(env);
  const today = todayTR(now);
  const defs = INDICATORS.filter((d) => !(d.kaynak === "fred" && !env.FRED_API_KEY));
  const due = defs.map((d) => ({ d, m: meta[d.id] }))
    .filter(({ d, m }) => !m || !m.son_cekim || (now - new Date(m.son_cekim)) / 60000 >= yenilemeDk(d.frekansK, now) - 5)
    .sort((a, b) => String(a.m?.son_cekim || "").localeCompare(String(b.m?.son_cekim || "")));
  const secilen = due.slice(0, parti);
  const sonuc = { vadesi_gelen: due.length, islenen: 0, yeni: 0, revize: 0, hata: [] };
  const upsertMeta = env.DB.prepare("INSERT INTO seri (id, son_cekim, son_gozlem, gozlem_sayisi, hata) VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT(id) DO UPDATE SET son_cekim = excluded.son_cekim, son_gozlem = COALESCE(excluded.son_gozlem, seri.son_gozlem), gozlem_sayisi = COALESCE(excluded.gozlem_sayisi, seri.gozlem_sayisi), hata = excluded.hata");
  for (let i = 0; i < secilen.length; i += 6) {
    await Promise.all(secilen.slice(i, i + 6).map(async ({ d, m }) => {
      const zaman = new Date(now).toISOString();
      try {
        const gun = m && m.son_gozlem ? GERI_PENCERE[d.frekansK] ?? 400 : DOLDURMA_YIL * 366;
        const ref = m && m.son_gozlem ? m.son_gozlem : today;
        const start = new Date(new Date(ref).getTime() - gun * 86400000).toISOString().slice(0, 10);
        const rows = await seriesRows(env, d, start, today);
        const r = await storeRows(env, d.id, rows, now);
        const last = rows.filter((x) => typeof x[1] === "number").map((x) => isoDate(x[0])).pop() || null;
        const say = (m && m.gozlem_sayisi ? m.gozlem_sayisi : 0) + r.yeni;
        await upsertMeta.bind(d.id, zaman, last, say, null).run();
        sonuc.islenen++; sonuc.yeni += r.yeni; sonuc.revize += r.revize;
        const onemli = onemliRevizyonlar(d, r.degisen || [], now);
        if (onemli.length) onemli[0].ozet = revizyonOzeti(d, onemli, r.degisen, rows);
        if (onemli.length && m && m.son_gozlem) sonuc.revizyonlar = [...(sonuc.revizyonlar || []), ...onemli];
        if (r.yeni && d.frekansK !== "g") sonuc.yeni_seri = [...(sonuc.yeni_seri || []), d.id];
      } catch (e) {
        const msg = String(e && e.message).slice(0, 200);
        await upsertMeta.bind(d.id, zaman, null, null, msg).run().catch(() => {});
        sonuc.hata.push(`${d.id}: ${msg}`);
      }
    }));
  }
  sonuc.kalan = Math.max(0, due.length - secilen.length);
  if (sonuc.revizyonlar && sonuc.revizyonlar.length) await revizyonBildir(env, sonuc.revizyonlar).catch((e) => console.log("revizyon bildirimi hatası", e && e.message));
  // Yeni açıklanan veri: gündem ve soru önerileri bir sonraki istekte yeniden üretilir
  if (sonuc.yeni_seri && env.CHAT) await env.CHAT.delete(GUNDEM_KV).catch(() => {});
  return sonuc;
}

// ------------------------------------------------------------ Aşama 4–5: tam seri ve "… bu yana" karşılaştırması

// Enflasyon Raporu bilgilendirme toplantıları (TCMB, Basın Bilgilendirme Toplantıları sayfası)
export const ER_TARIHLERI = ["2025-02-07", "2025-08-14", "2025-11-07", "2026-02-12", "2026-05-14", "2026-08-13", "2026-11-12"];

async function defFor(env, device, id) {
  if (String(id).startsWith("oz_")) return (await loadCustom(env, device)).find((d) => d.id === id) || null;
  return INDICATORS.find((d) => d.id === id) || null;
}

export async function rowsFor(env, def, start, now = new Date()) {
  let rows = null;
  if (env.DB && !def.ozel) rows = await readRows(env, def.id, start).catch(() => null);
  if (!rows || rows.length < 2) rows = (await seriesRows(env, def, start, todayTR(now))).map(([t, v]) => [isoDate(t), v]);
  let out = rows.filter((r) => typeof r[1] === "number").map(([t, v]) => [t, Math.round(v * (def.olcek || 1) * 10000) / 10000]);
  let anlik = null;
  if (ANLIK[def.id] && !def.olcek && !def.ozel) {
    const anl = await anlikFiyatlar(env).catch(() => ({}));
    ({ rows: out, anlik } = anlikUygula(def, out, anl[def.id], now));
  }
  if (KARAR_SERI[def.id]) out = kararUygula(def, out, await kararlar(env).catch(() => [])).rows;
  // Kullanılan anlık fiyat bilgisi (JSON'a girmez)
  Object.defineProperty(out, "_anlik", { value: anlik, enumerable: false });
  return out;
}

// ------------------------------------------------------------ Aşama 6: asistan araçları (veri deposu + hesaplama motoru)

const VARSAYILAN_GERI = { g: 31, h: 92, a: 366, c: 731, karar: 731 };

// Tek seriyi kaynaktan tazeler (son çekim 20 dakikadan eskiyse). Asistan soru sorulduğunda güncel veri görsün diye.
export async function seriTazele(env, def, now = new Date(), esikDk = 20) {
  if (!env.DB || def.ozel) return null;
  const row = await env.DB.prepare("SELECT son_cekim, son_gozlem, gozlem_sayisi FROM seri WHERE id = ?1").bind(def.id).first().catch(() => null);
  if (row && row.son_cekim && (now - new Date(row.son_cekim)) / 60000 < esikDk) return { durum: "taze" };
  const fk = def.frekansK || def.frekans;
  const ref = row && row.son_gozlem ? row.son_gozlem : todayTR(now);
  const start = new Date(new Date(ref).getTime() - (GERI_PENCERE[fk] ?? 400) * 86400000).toISOString().slice(0, 10);
  const rows = await seriesRows(env, def, start, todayTR(now));
  const r = await storeRows(env, def.id, rows, now);
  const last = rows.filter((x) => typeof x[1] === "number").map((x) => isoDate(x[0])).pop() || null;
  await env.DB.prepare("INSERT INTO seri (id, son_cekim, son_gozlem, gozlem_sayisi, hata) VALUES (?1, ?2, ?3, ?4, NULL) ON CONFLICT(id) DO UPDATE SET son_cekim = excluded.son_cekim, son_gozlem = COALESCE(excluded.son_gozlem, seri.son_gozlem), gozlem_sayisi = COALESCE(excluded.gozlem_sayisi, seri.gozlem_sayisi), hata = NULL")
    .bind(def.id, new Date(now).toISOString(), last, (row && row.gozlem_sayisi ? row.gozlem_sayisi : 0) + r.yeni).run();
  if (r.yeni && env.CHAT) await env.CHAT.delete(IND_CACHE).catch(() => {});
  return { durum: "tazelendi", yeni: r.yeni, son_gozlem: last };
}

export async function katalogGostergesi(env, args, now = new Date()) {
  const id = String(args.id || "").trim();
  const def = INDICATORS.find((d) => d.id === id) || INDICATORS.find((d) => d.kod === id);
  if (!def) throw new Error(`Katalogda yok: ${id}. GÖSTERGE KİMLİKLERİ listesinden seç.`);
  if (def.kaynak === "fred" && !env.FRED_API_KEY) throw new Error("FRED anahtarı tanımlı değil");
  const fk = def.frekansK || def.frekans;
  const on = new Date(now.getTime() - 10 * 366 * 86400000).toISOString().slice(0, 10);
  const tazelik = await seriTazele(env, def, now).catch((e) => ({ hata: String(e && e.message).slice(0, 120) }));
  const all = await rowsFor(env, def, on, now);
  if (!all.length) throw new Error("Veri yok");
  const bas = /^\d{4}-\d{2}-\d{2}$/.test(String(args.baslangic || "")) ? args.baslangic
    : new Date(now.getTime() - (VARSAYILAN_GERI[fk] || 366) * 86400000).toISOString().slice(0, 10);
  const sonN = { a: 12, c: 8, h: 13 }[fk];
  const secili = !args.baslangic && sonN ? all.slice(-sonN) : all.filter(([t]) => t >= bas);
  const rows = secili.length > 120 ? secili.slice(-120) : secili;
  const uc = ucDeger(all, fk);
  const out = {
    id: def.id, ad: def.ad, birim: def.birim, frekans: { g: "günlük", h: "haftalık", a: "aylık", c: "çeyreklik" }[fk] || fk,
    kaynak: def.kaynak === "fred" ? "FRED" : def.kaynak === "yahoo" ? "Yahoo Finance" : def.kaynak === "hesap" ? `Hesaplama: ${def.hesap || ""}` : "TCMB EVDS",
    seri_kodu: def.kod, formul: def.formul || def.units || "duzey", ...(def.mevsim && def.mevsim !== "ham" ? { mevsim: def.mevsim } : {}),
    rows, total: secili.length, truncated: secili.length > 120,
    uc: uc ? {
      degerlendirme: uc.tespit ? uc.tespit.metin : "Belirgin bir uç değer yok",
      ...(uc.seri ? { ust_uste: uc.seri.metin } : {}),
      veri_baslangici: uc.kapsam_baslangic, en_yuksek: uc.en_yuksek, en_dusuk: uc.en_dusuk,
      yuzdelik: `Son değer, ${uc.kapsam_baslangic} sonrasındaki gözlemlerin %${uc.yuzdelik}'inden yüksek`,
    } : null,
    seriler: [{ kod: def.kod, ad: def.kisa || def.ad, formul: def.formul || def.units || "duzey" }],
    ...(tazelik && tazelik.yeni ? { not_tazelik: `Kaynaktan az önce ${tazelik.yeni} yeni gözlem alındı.` } : {}),
    ...(all._anlik ? { anlik_fiyat: { deger: all._anlik.deger, zaman_utc: all._anlik.zaman, kaynak: all._anlik.kaynak,
      not: all._anlik.mod === "yan" ? "Resmî seri TCMB kurudur; bu, piyasadaki anlık kurdur." : "Son satır resmî seri değil, anlık piyasa fiyatıdır (yetkili kaynak değil)." } } : {}),
  };
  Object.defineProperty(out, "_tum", { value: secili, enumerable: false });
  return out;
}

export async function enflasyonSenaryosu(env, args, now = new Date()) {
  const id = args.seri === "aylik_ufe" ? "aylik_ufe" : "aylik_tufe";
  const def = INDICATORS.find((d) => d.id === id);
  const start = new Date(now.getTime() - 3 * 366 * 86400000).toISOString().slice(0, 10);
  const rows = await rowsFor(env, def, start, now);
  const vs = String(args.aylik_varsayim ?? "").split(/[;\s]+/).filter(Boolean).map((x) => Number(x.replace(",", ".")));
  const ufuk = Number(args.ay_sayisi) > 0 ? Math.min(36, Math.round(Number(args.ay_sayisi))) : null;
  const out = { seri: def.ad, kaynak: `TCMB EVDS ${def.kod} (aylık % değişim)` };
  if (vs.length && vs.every(Number.isFinite)) Object.assign(out, enflasyonPatikasi(rows, vs, ufuk));
  if (Number.isFinite(Number(args.hedef_yillik)) && args.hedef_yillik !== null && args.hedef_yillik !== undefined && args.hedef_yillik !== "") {
    const p = enflasyonPatikasi(rows, 0, ufuk).patika;
    out.hedef = { yillik: Number(args.hedef_yillik), hedef_ay: p[p.length - 1].ay, gereken_sabit_aylik: gerekliAylik(rows, Number(args.hedef_yillik), ufuk) };
  }
  if (!out.patika && !out.hedef) throw new Error("aylik_varsayim ya da hedef_yillik gerekli");
  return out;
}

// Politika faizi, ay sonu (BIS aylık serisi; PPK karar tablosunun kapsadığı aylar kararlardan)
export async function politikaAylik(env, start, end) {
  const [bis, kararlar] = await Promise.all([evdsAll(env, "TP.BISPOLFAIZ.TUR", start, end).catch(() => []), ppkDecisions(env)]);
  const m = new Map(dated(bis).map(([t, v]) => [t.slice(0, 7), v]));
  if (kararlar.length) for (const [t, v] of stepMonths(kararlar, kararlar[0][0].slice(0, 7), end)) m.set(t.slice(0, 7), v);
  return m;
}

// Bir göstergenin tüm geçmişi (en fazla 10 yıl) ve grafik üzerinde işaretlenecek olaylar
async function handleSeri(env, request, url) {
  const device = String(request.headers.get("x-device") || "").trim();
  if (!deviceAllowed(env, device)) return Response.json({ hata: "Bu cihaz yetkili değil." }, { status: 403 });
  const def = await defFor(env, device, url.searchParams.get("id"));
  if (!def) return Response.json({ hata: "Gösterge bulunamadı" }, { status: 404 });
  const now = new Date();
  const start = new Date(now.getTime() - 10 * 366 * 86400000).toISOString().slice(0, 10);
  try {
    const rows = await rowsFor(env, def, start, now);
    const ppk = (await ppkDecisions(env)).map(([t]) => t).filter((t) => t >= start && t <= todayTR(now));
    return Response.json({
      id: def.id, ad: def.ad, birim: def.birim, frekans: def.frekansK || def.frekans,
      t: rows.map((r) => r[0]), v: rows.map((r) => r[1]),
      olaylar: { ppk, er: ER_TARIHLERI.filter((t) => t >= start) },
    });
  } catch (e) {
    return Response.json({ hata: String(e && e.message).slice(0, 200) }, { status: 502 });
  }
}

export const KARSILASTIR_IDS = ["usd", "eur", "sepet", "tlref", "aofm", "bist100", "rezerv", "rezerv_doviz", "mevduat_faiz", "ticari_faiz", "ihtiyac_faiz", "konut_faiz",
  "bek_12ay", "brent", "altin", "dxy", "vix", "abd2", "abd10", "fed", "ecb"];

export function degisimMetni(def, from, to) {
  const tur = def.degisim || (def.tip === "oran" ? "puan" : "yuzde");
  const isaret = (d) => (d > 0 ? "+" : "−");
  if (tur === "bp") { const d = def.birim === "bp" ? Math.round(to - from) : Math.round((to - from) * 100); return { metin: d === 0 ? "değişmedi" : `${isaret(d)}${Math.abs(d)} bp`, yon: Math.sign(d) }; }
  if (tur === "puan") { const d = Math.round((to - from) * 100) / 100; return { metin: d === 0 ? "değişmedi" : `${isaret(d)}${trNum(Math.abs(d))} puan`, yon: Math.sign(d) }; }
  if (tur === "mutlak") {
    const d = to - from, r = Math.abs(d) >= 100 ? 0 : Math.abs(d) >= 1 ? 1 : 2;
    const y = from !== 0 && Math.sign(from) === Math.sign(to) ? ` (%${trNum(Math.abs((d / from) * 100), 1)})` : "";
    return { metin: Math.abs(d) < 1e-9 ? "değişmedi" : `${isaret(d)}${trNum(Math.abs(d), r)}${def.birim && def.birim !== "endeks" ? ` ${def.birim}` : ""}${y}`, yon: Math.sign(Math.round(d * 1000)) };
  }
  const d = ((to - from) / Math.abs(from || 1)) * 100;
  return { metin: `${d >= 0 ? "+" : "−"}%${trNum(Math.abs(d))}`, yon: Math.sign(Math.round(d * 100)) };
}

// Referans tarih: ppk (son PPK kararı), er (son Enflasyon Raporu), yilbasi, ya da YYYY-AA-GG
export async function referansTarih(env, ref, now = new Date()) {
  const today = todayTR(now);
  if (ref === "ppk") {
    const d = (await ppkDecisions(env)).filter(([t]) => t <= today).pop();
    return { tur: "ppk", tarih: d[0], ad: "Son PPK kararı" };
  }
  if (ref === "er") return { tur: "er", tarih: ER_TARIHLERI.filter((t) => t <= today).pop(), ad: "Son Enflasyon Raporu" };
  if (ref === "yilbasi") return { tur: "yilbasi", tarih: `${Number(today.slice(0, 4)) - 1}-12-31`, ad: "Yılbaşı (önceki yılın son gözlemi)" };
  if (/^\d{4}-\d{2}-\d{2}$/.test(ref) && ref < today) return { tur: "tarih", tarih: ref, ad: "Seçilen tarih" };
  throw new Error("Geçersiz referans");
}

export async function buildKarsilastirma(env, ref, ids = KARSILASTIR_IDS, now = new Date(), device = "") {
  const r = await referansTarih(env, ref, now);
  const start = new Date(new Date(r.tarih).getTime() - 120 * 86400000).toISOString().slice(0, 10);
  const satirlar = (await Promise.all(ids.map(async (id) => {
    const def = await defFor(env, device, id);
    if (!def || (def.kaynak === "fred" && !env.FRED_API_KEY)) return null;
    try {
      const rows = await rowsFor(env, def, start, now);
      const once = rows.filter(([t]) => t <= r.tarih);
      if (!once.length || !rows.length) return null;
      const [rt, rv] = once[once.length - 1];
      const [st, sv] = rows[rows.length - 1];
      if (st <= rt) return null; // referanstan sonra yeni gözlem yok
      return {
        id, ad: def.ad, kisa: def.kisa || def.ad, birim: def.birim, kategori: def.kategori,
        ref_tarih: rt, ref_deger: fmtValue(def, rv), son_tarih: st, son_deger: fmtValue(def, sv),
        ref_ham: rv, son_ham: sv, degisim: degisimMetni(def, rv, sv),
        ...(rt < r.tarih ? { not: "Referans tarihinde gözlem yok; en yakın önceki gözlem kullanıldı" } : {}),
      };
    } catch (e) {
      console.log("karşılaştırma hatası", id, e && e.message);
      return null;
    }
  }))).filter(Boolean);
  return { referans: r, satirlar, olusturma: new Date(now).toISOString() };
}

async function handleKarsilastir(env, request, url) {
  const device = String(request.headers.get("x-device") || "").trim();
  if (!deviceAllowed(env, device)) return Response.json({ hata: "Bu cihaz yetkili değil." }, { status: 403 });
  const ref = url.searchParams.get("ref") || "ppk";
  const ek = String(url.searchParams.get("ids") || "").split(",").map((x) => x.trim()).filter(Boolean).slice(0, 20);
  const ids = [...new Set([...KARSILASTIR_IDS, ...ek])];
  try {
    return Response.json(await buildKarsilastirma(env, ref, ids, new Date(), device));
  } catch (e) {
    return Response.json({ hata: String(e && e.message) }, { status: 400 });
  }
}

// Veri güncelliği raporu (uygulama ve kurulum özeti için)
async function handleVeriDurumu(env, request) {
  const device = String(request.headers.get("x-device") || "").trim();
  const secret = await webhookSecret(env.TELEGRAM_BOT_TOKEN || "");
  if (!deviceAllowed(env, device) && request.headers.get("x-kart") !== secret) return Response.json({ hata: "Yetkisiz" }, { status: 403 });
  if (!env.DB) return Response.json({ veritabani: false });
  const meta = await seriMeta(env);
  const now = new Date();
  const seriler = INDICATORS.map((d) => {
    const m = meta[d.id] || {};
    const gecikme = m.son_gozlem ? Math.round((now - new Date(m.son_gozlem)) / 86400000) : null;
    return { id: d.id, ad: d.ad, son_gozlem: m.son_gozlem || null, son_cekim: m.son_cekim || null, gozlem: m.gozlem_sayisi || 0, hata: m.hata || null,
      eski: gecikme != null && gecikme > (d.gecikme ?? GECIKME_SINIRI[d.frekansK] ?? 120) };
  });
  const { results } = await env.DB.prepare("SELECT seri, t, eski, yeni, tarih FROM revizyon ORDER BY tarih DESC LIMIT 20").all();
  const anl = await anlikFiyatlar(env, { zorla: new URL(request.url).searchParams.get("anlik") === "1" }).catch((e) => ({ _hata: String(e && e.message) }));
  return Response.json({ anlik: anl, veritabani: true, toplam: seriler.length, dolu: seriler.filter((x) => x.gozlem > 0).length, eski: seriler.filter((x) => x.eski).map((x) => x.id), hatali: seriler.filter((x) => x.hata).map((x) => `${x.id}: ${x.hata}`), son_revizyonlar: results || [], seriler });
}

async function handleVeriYenile(env, request) {
  const secret = await webhookSecret(env.TELEGRAM_BOT_TOKEN || "");
  if (request.headers.get("x-kart") !== secret) return new Response("yetkisiz", { status: 403 });
  const parti = Number(new URL(request.url).searchParams.get("parti") || env.YENILE_PARTI || 30);
  const r = await refreshSeries(env, new Date(), parti);
  if (env.CHAT && r.yeni) await env.CHAT.delete(IND_CACHE).catch(() => {});
  return Response.json(r);
}

// Gösterge ekranındaki sıra: önce faizler, ortada enflasyon, sonra faaliyet, dış denge, piyasalar
const KATEGORI_SIRA = ["para", "banka", "enflasyon", "beklenti", "faaliyet", "dis", "kamu", "rezerv", "piyasa", "mb", "tahvil", "kenf", "kfaaliyet", "doviz", "hisse", "risk", "emtia"];
export function kartSirala(cards) {
  const s = (c) => { const i = KATEGORI_SIRA.indexOf(c.kategori); return i < 0 ? 99 : i; };
  return cards.map((c, i) => [c, i]).sort((a, b) => s(a[0]) - s(b[0]) || a[1] - b[1]).map((x) => x[0]);
}

// Birlikte okunan seriler (ör. GSYH çeyreklik ↔ yıllık): her kart diğerinin son değerini de taşır
export function esliEkle(cards, defs) {
  const byId = new Map(cards.map((c) => [c.id, c]));
  for (const c of cards) {
    const def = defs.find((d) => d.id === c.id);
    const o = def && def.esli ? byId.get(def.esli) : null;
    if (o) c.esli = { id: o.id, ad: o.ad, kisaAd: o.kisaAd || o.ad, deger: o.deger, tarih: o.tarih, degisim: o.degisim ? o.degisim.metin : "" };
  }
  return cards;
}

export async function buildIndicators(env, now = new Date(), only = null) {
  const defs = only ? INDICATORS.filter((d) => only.includes(d.id)) : INDICATORS.filter((d) => d.varsayilan);
  const cards = await cardsFor(env, defs, now, only ? 0.25 : 5);
  esliEkle(cards.filter(Boolean), defs);
  if (only) return { guncelleme: new Date(now).toISOString(), kartlar: cards.filter(Boolean) };
  const [ppk, faizler] = await Promise.all([buildPpk(env, now).catch(() => null), buildPolicyPeers(env, now).catch(() => null)]);
  const ae = cards.find((c) => c && c.id === "ana_egilim");
  if (ppk && ae && typeof ae.son === "number") ppk.ana_egilim = { deger: ae.son, tarih: ae.tarih };
  return { surum: 2, guncelleme: new Date(now).toISOString(), kartlar: kartSirala(cards.filter(Boolean)), ppk, faizler, takvim: CB_MEETINGS };
}

export const IND_CACHE = "gostergeler-v10";

// ------------------------------------------------------------ ekonomik gündem ve akıllı soru önerileri

const GUNDEM_KV = "gundem-v1";
const TAKVIM_KV = "tuik-takvim-v1";

// Son günlerde ilk kez açıklanan son gözlemler (günlük piyasa serileri hariç)
export async function yeniAciklananlar(env, now = new Date(), gun = 7) {
  if (!env.DB) return [];
  await ensureSchema(env);
  const sinir = new Date(now.getTime() - gun * 86400000).toISOString();
  const { results } = await env.DB.prepare(
    "SELECT g.seri, g.t, g.v, g.ilk_cekim FROM gozlem g JOIN (SELECT seri, MAX(t) AS mt FROM gozlem GROUP BY seri) m ON g.seri = m.seri AND g.t = m.mt WHERE g.ilk_cekim >= ?1"
  ).bind(sinir).all();
  const out = [];
  for (const r of results || []) {
    const def = INDICATORS.find((d) => d.id === r.seri);
    if (!def || def.frekansK === "g") continue;
    const p = await env.DB.prepare("SELECT t, v, ilk_cekim FROM gozlem WHERE seri = ?1 AND t < ?2 ORDER BY t DESC LIMIT 1").bind(r.seri, r.t).first();
    // Toplu doldurma/göç sonrası tüm geçmiş aynı anda girer: önceki gözlem açıkça daha önce alınmış olmalı
    if (!p || !p.ilk_cekim || Date.parse(r.ilk_cekim) - Date.parse(p.ilk_cekim) < 3600000) continue;
    const olc = def.olcek || 1;
    out.push({
      id: def.id, t: isoDate(r.t), deger: fmtValue(def, r.v * olc), onceki_t: isoDate(p.t), onceki_deger: fmtValue(def, p.v * olc), ilk_cekim: r.ilk_cekim,
      resmiSaat: /TÜİK/.test(def.uretici || "") ? "10:00" : null,
    });
  }
  return out;
}

export async function tuikTakvim(env) {
  const c = env.CHAT ? await env.CHAT.get(TAKVIM_KV) : null;
  if (c) return JSON.parse(c);
  const repo = env.GITHUB_REPO || "sidris/tuik-cep";
  const r = await fetch(`https://raw.githubusercontent.com/${repo}/main/data/calendar.json`);
  if (!r.ok) throw new Error(`takvim alınamadı: HTTP ${r.status}`);
  const cal = (await r.json()).map((x) => ({ title: x.title, date: x.date }));
  if (env.CHAT) await env.CHAT.put(TAKVIM_KV, JSON.stringify(cal), { expirationTtl: 6 * 3600 });
  return cal;
}

// Gündem + 4 kategoride soru havuzu; 15 dk önbellek, yeni veri gelince yenilenir. LLM çağrısı yok.
export async function gundemHazirla(env, now = new Date(), { zorla = false } = {}) {
  if (!zorla && env.CHAT) {
    const c = await env.CHAT.get(GUNDEM_KV);
    if (c) return JSON.parse(c);
  }
  const ind = env.CHAT ? await env.CHAT.get(IND_CACHE) : null;
  const gosterge = ind ? JSON.parse(ind) : await buildIndicators(env, now);
  const kartlar = gosterge.kartlar || [], pb = gosterge.ppk && gosterge.ppk.beklenti;
  const [yeniler, takvim, kl, tb] = await Promise.all([
    yeniAciklananlar(env, now).catch((e) => { console.log("gündem: yeni veri", e && e.message); return []; }),
    tuikTakvim(env).catch((e) => { console.log("gündem: takvim", e && e.message); return []; }),
    kararlar(env).catch(() => []),
    evdsAll(env, "TP.PKAUO.S01.A.U", new Date(now.getTime() - 100 * 86400000).toISOString().slice(0, 10), todayTR(now)).catch(() => []),
  ]);
  const beklentiler = {
    tufe: Object.fromEntries(tb.filter((r) => typeof r[1] === "number").map(([t, v]) => [isoDate(t).slice(0, 7), `%${trNum(v)}`])),
    ...(pb && pb.toplanti ? { ppk: { toplanti: pb.toplanti, metin: `%${trNum(pb.deger)}` } } : {}),
  };
  const g = gundemOlustur({ kartlar, mevcut: new Set(INDICATORS.map((d) => d.id)), yeniler, takvim, toplantilar: CB_MEETINGS, kararlar: kl, beklentiler, now });
  if (env.CHAT) await env.CHAT.put(GUNDEM_KV, JSON.stringify(g), { expirationTtl: 900 });
  return g;
}

async function handleGundem(env, request) {
  const device = String(request.headers.get("x-device") || "").trim();
  if (!deviceAllowed(env, device)) return Response.json({ hata: "Bu cihaz yetkili değil." }, { status: 403 });
  return Response.json(await gundemHazirla(env));
}

async function handleIndicators(env, request) {
  const device = String(request.headers.get("x-device") || "").trim();
  if (!deviceAllowed(env, device)) return Response.json({ hata: "Bu cihaz yetkili değil." }, { status: 403 });
  const url = new URL(request.url);
  const fresh = url.searchParams.get("yenile") === "1";
  const lite = url.searchParams.get("ozet") === "1"; // widget için: geçmiş olmadan
  let body = null;
  if (env.CHAT && !fresh) body = await env.CHAT.get(IND_CACHE);
  if (!body) {
    const data = await buildIndicators(env);
    body = JSON.stringify(data);
    if (env.CHAT && data.kartlar.length) await env.CHAT.put(IND_CACHE, body, { expirationTtl: env.DB ? 300 : 3 * 3600 });
  }
  const d = JSON.parse(body);
  const mine = await customCards(env, device, fresh);
  if (mine.length) d.kartlar = d.kartlar.concat(mine);
  if (lite) {
    const gd = await gundemHazirla(env).catch(() => null);
    return Response.json({
      guncelleme: d.guncelleme, ppk: d.ppk ? { faiz: d.ppk.faiz, sonraki: d.ppk.sonraki } : null, ...(gd ? { gundem: gd.gundem } : {}),
      kartlar: d.kartlar.map(({ gecmis, grafik, ...k }) => ({ ...k, kisa: grafik ? grafik.series[0].data : [], ...(gd && gd.yeniler && gd.yeniler[k.id] ? { yeni: gd.yeniler[k.id] } : {}) })),
    });
  }
  return Response.json(d);
}

// ------------------------------------------------------------ kullanıcının eklediği göstergeler (EVDS / FRED kodu ile)

const CUSTOM_KEY = (device) => `ozel-v1:${device}`;
const CUSTOM_CARDS = (device) => `ozel-kart-v2:${device}`;
const SECIM_KEY = (device) => `secim-v1:${device}`;
export const loadSecim = async (env, device) => (env.CHAT && device ? JSON.parse((await env.CHAT.get(SECIM_KEY(device))) || "[]") : []);
// Ücretsiz Workers planında istek başına alt istek sınırı (50) nedeniyle cihaz başına ek gösterge sayısı sınırlı
const maxEkstra = (env) => Number(env.MAX_EKSTRA || (env.DB ? 60 : 15));
export const loadCustom = async (env, device) => (env.CHAT && device ? JSON.parse((await env.CHAT.get(CUSTOM_KEY(device))) || "[]") : []);

// donusum: "duzey" | "aylik" (önceki döneme göre %) | "yillik" (yıllık %)
export function normalizeCode(kaynak, kod) {
  const k = String(kod || "").trim().toUpperCase().replace(/\s+/g, "");
  if (kaynak === "fred") return /^[A-Z0-9_]{2,40}$/.test(k) ? k : null;
  return /^[A-Z0-9_]+(\.[A-Z0-9_]+){1,8}$/.test(k) && k.length <= 80 ? k : null;
}

export function inferFreq(rows) {
  const ds = rows.slice(-30).map((r) => new Date(isoDate(r[0])).getTime()).filter(Number.isFinite);
  if (ds.length < 2) return "a";
  const gaps = ds.slice(1).map((t, i) => (t - ds[i]) / 86400000).sort((x, y) => x - y);
  return gaps[Math.floor(gaps.length / 2)] <= 8 ? "g" : "a";
}

export function customDef(inp, meta, rows) {
  const kaynak = inp.kaynak === "fred" ? "fred" : "evds";
  const donusum = ["aylik", "yillik"].includes(inp.donusum) ? inp.donusum : "duzey";
  const frekans = inferFreq(rows);
  const yuzde = donusum !== "duzey";
  const birimIn = String(inp.birim ?? "").trim().slice(0, 8);
  const birim = yuzde ? "%" : birimIn || (meta.birim === "%" ? "%" : "");
  const ad = (String(inp.ad || "").trim() || meta.ad || inp.kod).slice(0, 60);
  const etiket = donusum === "aylik" ? "önceki döneme göre % değişim" : donusum === "yillik" ? "yıllık % değişim" : "";
  const vals = rows.map((r) => r[1]).filter((v) => typeof v === "number");
  const big = vals.length ? Math.abs(vals[vals.length - 1]) : 0;
  return {
    id: inp.id || `oz_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`,
    ozel: true, grup: inp.grup === "dunya" || inp.grup === "tr" ? inp.grup : kaynak === "fred" ? "dunya" : "tr",
    kaynak, kod: inp.kod, ad, birim, donusum, frekans,
    ...(kaynak === "fred" ? { units: donusum === "aylik" ? "pch" : donusum === "yillik" ? "pc1" : "lin" } : donusum !== "duzey" ? { formul: donusum === "aylik" ? "1" : "3" } : {}),
    tip: birim === "%" ? "oran" : "duzey",
    ...(frekans === "a" ? { kiyas: "onceki" } : { gun: 30 }),
    ...(birim === "%" ? {} : { ondalik: big >= 1000 ? 0 : big >= 100 ? 1 : big >= 1 ? 2 : 4 }),
    not: [meta.ad && meta.ad !== ad ? meta.ad : "", etiket, meta.frekans || ""].filter(Boolean).join(" · "),
  };
}

async function seriesMeta(env, kaynak, kod) {
  try {
    if (kaynak === "fred") {
      const r = await fetch(`https://api.stlouisfed.org/fred/series?series_id=${kod}&api_key=${encodeURIComponent(env.FRED_API_KEY)}&file_type=json`);
      const s = (await r.json()).seriess?.[0];
      if (!s) return {};
      return { ad: s.title, frekans: s.frequency, birim: /percent/i.test(s.units || "") ? "%" : "", birimMetin: s.units };
    }
    const j = await evdsFetch(env, `serieList/type=json&code=${kod}`);
    const s = (Array.isArray(j) ? j : j?.items || []).find((x) => String(x.SERIE_CODE || "").toUpperCase() === kod) || (Array.isArray(j) ? j[0] : null);
    if (!s) return {};
    return { ad: s.SERIE_NAME, frekans: s.FREQUENCY_STR, birim: /\(%\)|yüzde/i.test(s.SERIE_NAME || "") ? "%" : "" };
  } catch {
    return {};
  }
}

// Kodu dener: veri geliyor mu, adı ne, son değer ne
export async function probeCustom(env, inp, now = new Date()) {
  const kaynak = inp.kaynak === "fred" ? "fred" : "evds";
  const kod = normalizeCode(kaynak, inp.kod);
  if (!kod) throw new Error(kaynak === "fred" ? "FRED kodu harf/rakamdan oluşur (ör. UNRATE)" : "EVDS kodu noktalı olur (ör. TP.DK.USD.A.YTL)");
  if (kaynak === "fred" && !env.FRED_API_KEY) throw new Error("Sunucuda FRED anahtarı yok");
  const draft = { ...inp, kaynak, kod };
  const tmp = customDef(draft, {}, []);
  const start = new Date(now.getTime() - 3 * 366 * 86400000).toISOString().slice(0, 10);
  let rows;
  try {
    rows = await seriesRows(env, tmp, start, todayTR(now));
  } catch (e) {
    throw new Error(`Bu kodla veri alınamadı (${String(e && e.message).slice(0, 120)})`);
  }
  rows = rows.filter((r) => typeof r[1] === "number");
  if (rows.length < 2) throw new Error("Bu kodla son 3 yılda yeterli veri yok. Kodu ve kaynağı kontrol et.");
  const meta = await seriesMeta(env, kaynak, kod);
  const def = customDef(draft, meta, rows);
  const card = indicatorCard(def, rows, now);
  return { def, kart: card ? { ad: card.ad, deger: card.deger, tarih: card.tarih, degisim: card.degisim, kaynakAd: meta.ad || "" } : null };
}

async function customCards(env, device, fresh = false) {
  if (!env.CHAT || !device) return [];
  const [custom, secim] = await Promise.all([loadCustom(env, device), loadSecim(env, device)]);
  const defs = [...INDICATORS.filter((d) => !d.varsayilan && secim.includes(d.id)), ...custom];
  if (!defs.length) return [];
  if (!fresh) {
    const c = await env.CHAT.get(CUSTOM_CARDS(device));
    if (c) return JSON.parse(c);
  }
  const cards = (await cardsFor(env, defs)).filter(Boolean).map((k) => (secim.includes(k.id) ? { ...k, secili: true } : k));
  await env.CHAT.put(CUSTOM_CARDS(device), JSON.stringify(cards), { expirationTtl: env.DB ? 900 : 3 * 3600 });
  return cards;
}

// Katalog: tüm göstergeler, cihazın seçtikleri ve erişilemeyen talepler
async function handleKatalog(env, request) {
  const device = String(request.headers.get("x-device") || "").trim();
  if (!deviceAllowed(env, device)) return Response.json({ hata: "Bu cihaz yetkili değil." }, { status: 403 });
  let secim = await loadSecim(env, device);
  if (request.method === "POST") {
    let b;
    try { b = await request.json(); } catch { return Response.json({ hata: "Geçersiz istek" }, { status: 400 }); }
    const gecerli = (id) => INDICATORS.some((d) => d.id === id && !d.varsayilan);
    const ekle = (Array.isArray(b.ids) ? b.ids : b.ekle === false ? [] : [b.id]).filter(gecerli);
    if (b.ekle === false) secim = secim.filter((x) => x !== b.id);
    const custom = await loadCustom(env, device);
    for (const id of ekle) {
      if (secim.includes(id)) continue;
      if (secim.length + custom.length >= maxEkstra(env)) return Response.json({ hata: `Şimdilik en fazla ${maxEkstra(env)} ek gösterge eklenebiliyor (varsayılanlar hariç).`, secim }, { status: 400 });
      secim.push(id);
    }
    await env.CHAT.put(SECIM_KEY(device), JSON.stringify(secim));
    await env.CHAT.delete(CUSTOM_CARDS(device));
    return Response.json({ secim });
  }
  return Response.json({
    kategoriler: KATEGORILER,
    katalog: KATALOG.filter((k) => k.kaynak !== "tcmb").map((k) => ({
      id: k.id, ad: k.ad, kisa: k.kisa, kategori: k.kategori, grup: k.grup, kaynak: k.kaynak, uretici: k.uretici, kod: k.kod,
      birim: k.birim, frekans: k.frekans, mevsim: k.mevsim, varsayilan: !!k.varsayilan, secili: secim.includes(k.id),
      not: k.not || "", hesap: k.hesap || "", lisans: k.lisans, baglanti: k.baglanti,
    })),
    erisilemeyen: ERISILEMEYEN,
    sinir: maxEkstra(env),
  });
}

async function handleCustom(env, request) {
  const device = String(request.headers.get("x-device") || "").trim();
  if (!deviceAllowed(env, device)) return Response.json({ hata: "Bu cihaz yetkili değil." }, { status: 403 });
  let list = await loadCustom(env, device);
  const save = async () => {
    await env.CHAT.put(CUSTOM_KEY(device), JSON.stringify(list));
    await env.CHAT.delete(CUSTOM_CARDS(device));
  };
  if (request.method === "POST") {
    let b;
    try { b = await request.json(); } catch { return Response.json({ hata: "Geçersiz istek" }, { status: 400 }); }
    try {
      const p = await probeCustom(env, b);
      if (b.onizleme) return Response.json(p);
      if (list.length + (await loadSecim(env, device)).length >= maxEkstra(env)) return Response.json({ hata: `Şimdilik en fazla ${maxEkstra(env)} ek gösterge eklenebiliyor (varsayılanlar hariç).` }, { status: 400 });
      if (list.some((d) => d.kaynak === p.def.kaynak && d.kod === p.def.kod && d.donusum === p.def.donusum)) return Response.json({ hata: "Bu gösterge zaten ekli" }, { status: 400 });
      list.push(p.def);
      await save();
      return Response.json({ eklendi: p.def, liste: list });
    } catch (e) {
      return Response.json({ hata: e.message }, { status: 400 });
    }
  }
  if (request.method === "DELETE") {
    const id = new URL(request.url).searchParams.get("id");
    list = list.filter((d) => d.id !== id);
    await save();
    // bu göstergeye kurulu alarmları da sil
    const alarms = await loadAlarms(env);
    const keep = alarms.filter((a) => !(a.cihaz === device && a.id === id));
    if (keep.length !== alarms.length) await saveAlarms(env, keep);
  }
  return Response.json({ liste: list });
}

// ------------------------------------------------------------ alarmlar (eşik aşılınca bildirim)

const ALARM_KEY = "alarmlar-v1";
const loadAlarms = async (env) => (env.CHAT ? JSON.parse((await env.CHAT.get(ALARM_KEY)) || "[]") : []);
const saveAlarms = async (env, list) => env.CHAT && env.CHAT.put(ALARM_KEY, JSON.stringify(list));

async function handleAlarms(env, request) {
  const device = String(request.headers.get("x-device") || "").trim();
  if (!deviceAllowed(env, device)) return Response.json({ hata: "Bu cihaz yetkili değil." }, { status: 403 });
  let list = await loadAlarms(env);
  if (request.method === "POST") {
    let b;
    try { b = await request.json(); } catch { return Response.json({ hata: "Geçersiz istek" }, { status: 400 }); }
    const custom = String(b.id || "").startsWith("oz_") ? (await loadCustom(env, device)).find((d) => d.id === b.id) : null;
    const def = custom || INDICATORS.find((d) => d.id === b.id);
    const tur = ["seviye", "hareket", "uc"].includes(b.tur) ? b.tur : "seviye";
    const esik = Number(String(b.esik ?? "").replace(",", "."));
    if (!def || (tur !== "uc" && !Number.isFinite(esik)) || (tur === "hareket" && !(esik > 0))) return Response.json({ hata: "Gösterge veya eşik geçersiz" }, { status: 400 });
    const son = Number(b.son);
    let yon;
    if (tur === "seviye") yon = b.yon === "asagi" || b.yon === "yukari" ? b.yon : Number.isFinite(son) && esik < son ? "asagi" : "yukari";
    else yon = b.yon === "asagi" || b.yon === "yukari" ? b.yon : "ikisi";
    const mine = list.filter((a) => a.cihaz === device);
    if (mine.length >= 20) return Response.json({ hata: "En fazla 20 alarm kurabilirsin" }, { status: 400 });
    if (tur !== "seviye" && mine.some((a) => a.id === def.id && a.tur === tur && a.yon === yon)) return Response.json({ hata: "Bu gösterge için aynı alarm zaten kurulu" }, { status: 400 });
    const no = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    list.push({ no, cihaz: device, id: def.id, ad: def.ad, tur, ...(tur !== "uc" ? { esik } : {}), ...(tur === "hareket" ? { birim: alarmBirim(def) } : {}), yon, kuruldu: new Date().toISOString(), ...(custom ? { def: custom } : {}) });
    await saveAlarms(env, list);
  } else if (request.method === "DELETE") {
    const no = new URL(request.url).searchParams.get("no");
    list = list.filter((a) => !(a.cihaz === device && a.no === no));
    await saveAlarms(env, list);
  }
  return Response.json({ alarmlar: list.filter((a) => a.cihaz === device).map(({ cihaz, def, ...a }) => a) });
}

// Hareket alarmının birimi: göstergenin değişim türüne göre
export function alarmBirim(def) {
  const tur = def.degisim || (def.tip === "oran" ? "puan" : "yuzde");
  return tur === "yuzde" ? "%" : tur === "bp" ? "bp" : tur === "puan" ? "puan" : def.birim || "";
}

// Son iki gözlem arasındaki değişim, alarm biriminde
export function alarmDegisim(def, onceki, son) {
  const tur = def.degisim || (def.tip === "oran" ? "puan" : "yuzde");
  if (tur === "yuzde") return onceki ? ((son - onceki) / Math.abs(onceki)) * 100 : 0;
  if (tur === "bp") return def.birim === "bp" ? son - onceki : (son - onceki) * 100;
  return son - onceki;
}

const DONEM = { g: "1 günde", h: "1 haftada", a: "1 ayda", c: "1 çeyrekte" };

// Bir alarmın tetiklenip tetiklenmediği. Döner: { metin } ya da null
export function alarmTetik(a, k, def) {
  const tur = a.tur || "seviye";
  if (tur === "seviye") {
    if ((a.yon === "yukari" && k.son >= a.esik) || (a.yon === "asagi" && k.son <= a.esik)) {
      return { metin: `${fmtValue(def, a.esik)} ${a.yon === "yukari" ? "üstüne çıktı" : "altına indi"} · şu an ${k.deger} (${k.tarih})` };
    }
    return null;
  }
  const t = (k.gecmis && k.gecmis.t) || [], v = (k.gecmis && k.gecmis.v) || [];
  const sonT = t[t.length - 1];
  if (!sonT || a.son_tetik === sonT) return null; // aynı gözlem için bir kez
  if (tur === "hareket") {
    if (v.length < 2) return null;
    const d = alarmDegisim(def, v[v.length - 2], v[v.length - 1]);
    if (Math.abs(d) < a.esik || (a.yon === "yukari" && d < 0) || (a.yon === "asagi" && d > 0)) return null;
    const dm = degisimMetni(def, v[v.length - 2], v[v.length - 1]);
    return { metin: `${DONEM[def.frekansK || def.frekans] || "Son dönemde"} ${dm.metin} · şu an ${k.deger} (${k.tarih})`, sonT };
  }
  if (tur === "uc") {
    const u = k.uc;
    if (!u || u.tur === "seri") return null;
    const yukari = u.tur === "zirve" || u.tur === "yuksek";
    if ((a.yon === "yukari" && !yukari) || (a.yon === "asagi" && yukari)) return null;
    return { metin: `${u.metin} · ${k.deger} (${k.tarih})`, sonT };
  }
  return null;
}

export async function checkAlarms(env, now = new Date(), { kuru = false } = {}) {
  const list = await loadAlarms(env);
  if (!list.length) return { kontrol: 0, tetiklenen: 0 };
  // Uç değer için 5 yıllık geçmiş gerekir; veriler veri deposundan okunur
  const ids = [...new Set(list.filter((a) => !a.def).map((a) => a.id))];
  const defs = INDICATORS.filter((d) => ids.includes(d.id));
  const kartlar = defs.length ? (await cardsFor(env, defs, now, 5)).filter(Boolean) : [];
  const customDefs = [...new Map(list.filter((a) => a.def).map((a) => [a.def.id, a.def])).values()];
  const customK = customDefs.length ? (await cardsFor(env, customDefs, now, 5)).filter(Boolean) : [];
  const val = Object.fromEntries(kartlar.concat(customK).map((k) => [k.id, k]));
  const defOf = (a) => a.def || INDICATORS.find((d) => d.id === a.id);
  const fired = [];
  for (const a of list) {
    const k = val[a.id];
    const t = k ? alarmTetik(a, k, defOf(a)) : null;
    if (t) fired.push({ a, t });
  }
  if (fired.length && !kuru) {
    const adresli = fired.filter(({ a }) => pushAdresi(env, a.cihaz));
    const sonuc = adresli.length ? await pushGonder(env, adresli.map(({ a, t }) => ({
      to: pushAdresi(env, a.cihaz), sound: "default", priority: "high", channelId: "tuik", data: { tab: "ind" }, title: `Alarm: ${a.ad}`, body: t.metin,
    })), { now }) : [];
    // Bildirim ne iletildi ne de kuyruğa alındıysa alarm olduğu gibi kalır; sonraki kontrolde yeniden denenir
    const tamam = new Map(fired.filter((f) => { const i = adresli.indexOf(f); return i < 0 || sonuc[i] !== "hata"; }).map((f) => [f.a.no, f]));
    const guncel = await loadAlarms(env); // bu arada eklenen ya da silinen alarmlar korunur
    await saveAlarms(env, guncel.flatMap((a) => {
      const f = tamam.get(a.no);
      if (!f) return [a];
      return (a.tur || "seviye") === "seviye" ? [] : [{ ...a, son_tetik: f.t.sonT }];
    }));
    for (const { a, t } of tamam.values()) await logInbox(env, { tur: "alarm", cihaz: a.cihaz, baslik: `Alarm: ${a.ad}`, metin: t.metin, tab: "ind" });
  }
  return { kontrol: list.length, tetiklenen: fired.length };
}

// ------------------------------------------------------------ uygulama (Sor sekmesi)

export { deviceAllowed };

// ------------------------------------------------------------ toplantıya hazırlan

export function toplantiSorusu(konu) {
  const k = String(konu || "").replace(/^\s*(toplant[ıi]ya haz[ıi]rlan[:\s-]*)/i, "").trim().slice(0, 300);
  return `TOPLANTIYA HAZIRLAN. Konu: «${k}».
Bu konuda yapılacak bir toplantı için kısa bir brifing hazırla:
1. Konuyla en ilgili 5-8 göstergeyi GÖSTERGE KİMLİKLERİ listesinden seç ve hepsini aynı turda katalog_gostergesi ile getir. Konu bir merkez bankası ya da faiz kararıysa merkez_bankasi_takvimi ve karar_metinleri; bir TÜİK verisiyse tuik_bultenleri de kullan.
2. Yanıtı şu başlıklarla, kısa ve sade ver:
Özet: 2-3 cümle.
Göstergeler: her gösterge tek satır; son değer ve dönemi, önceki döneme göre değişim, varsa uç değer ifadesi.
Dikkat çeken noktalar: 2-3 madde.
Yaklaşan veriler ve toplantılar: biliniyorsa tarihleriyle.
Gelebilecek sorular: toplantıda sorulabilecek 3 soru.
Yalnızca araçlardan gelen verilere dayan; tahmin, tavsiye veya kurum görüşü ekleme. Markdown işareti (#, **) kullanma.`;
}

export function toplantiKartlari(outputs, now = new Date()) {
  const out = [];
  for (const o of outputs) {
    if (!o || !o.id || !o._tum || out.some((k) => k.id === o.id)) continue;
    const def = INDICATORS.find((d) => d.id === o.id);
    if (!def) continue;
    const card = indicatorCard(def, o._tum, now);
    if (!card) continue;
    out.push({ id: card.id, ad: card.ad, deger: card.deger, tarih: card.tarih, degisim: card.degisim, kaynak: card.kaynak,
      ...(card.uc ? { uc: card.uc.kisa || card.uc.metin } : {}), spark: card.gecmis.v.slice(-24) });
  }
  return out.slice(0, 10);
}

export function tohumGecmis(gecmis) {
  const c = [];
  for (const m of gecmis.slice(-8)) {
    const t = String((m && m.metin) || "").slice(0, 1500).trim();
    if (!t) continue;
    const role = m.rol === "bot" ? "model" : "user";
    if (c.length && c[c.length - 1].role === role) c[c.length - 1].parts[0].text += "\n" + t;
    else c.push({ role, parts: [{ text: t }] });
  }
  while (c.length && c[0].role !== "user") c.shift();
  if (c.length && c[c.length - 1].role === "user") c.pop();
  return c;
}

// ------------------------------------------------------------ kullanım sayacı (D1; KV yazma kotasını harcamaz)
export async function sayac(env, anahtar, now = new Date()) {
  if (!env.DB) return 0;
  await ensureSchema(env);
  const r = await env.DB.prepare("INSERT INTO kullanim (gun, anahtar, sayi) VALUES (?1, ?2, 1) ON CONFLICT(gun, anahtar) DO UPDATE SET sayi = sayi + 1 RETURNING sayi")
    .bind(todayTR(now), String(anahtar).slice(0, 60)).first();
  return r ? r.sayi : 0;
}

// Gemini çağrısı sayılır; günlük eşik aşılınca yöneticiye bir kez Telegram uyarısı
export async function geminiSay(env, now = new Date()) {
  const n = await sayac(env, "gemini", now);
  const esik = Number(env.GEMINI_GUNLUK_UYARI || 400);
  if (n === esik && tgIds(env)[0] && env.TELEGRAM_BOT_TOKEN) {
    await tg(env, "sendMessage", { chat_id: tgIds(env)[0], text: `⚠ Veri Merkezi bugün ${esik} Gemini çağrısına ulaştı. Ücretsiz kota sınırına yaklaşılıyor olabilir; Google AI Studio'da kullanım ekranına bakmanı öneririm.` }).catch(() => {});
  }
}

export async function kullanimOzeti(env, now = new Date(), gun = 7) {
  if (!env.DB) return null;
  await ensureSchema(env);
  const bas = new Date(now.getTime() - (gun - 1) * 86400000).toISOString().slice(0, 10);
  const { results } = await env.DB.prepare("SELECT gun, anahtar, sayi FROM kullanim WHERE gun >= ?1 ORDER BY gun").bind(bas).all();
  const rows = results || [];
  const topla = (f) => rows.filter((r) => f(r.anahtar)).reduce((a, r) => a + r.sayi, 0);
  const bugun = todayTR(now);
  const kisi = new Set(rows.filter((r) => /^(cihaz|tg):/.test(r.anahtar)).map((r) => r.anahtar));
  return {
    donem: `son ${gun} gün`,
    soru: topla((a) => a.startsWith("soru_")), toplanti: topla((a) => a.startsWith("toplanti_")), gemini: topla((a) => a === "gemini"),
    bugun_gemini: rows.filter((r) => r.gun === bugun && r.anahtar === "gemini").reduce((a, r) => a + r.sayi, 0),
    aktif_kullanici: kisi.size,
  };
}

// ------------------------------------------------------------ analiz araçları (kesin kodla)
const ayAnahtar = (t) => String(t).slice(0, 7);
function aylik(rows) {
  const m = new Map();
  for (const [t, v] of rows) if (typeof v === "number" && Number.isFinite(v)) m.set(ayAnahtar(t), v); // ayın son gözlemi
  return [...m.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1));
}
function degisimler(seri, yuzde) {
  const out = [];
  for (let i = 1; i < seri.length; i++) {
    const [t, v] = seri[i], p = seri[i - 1][1];
    out.push([t, yuzde ? ((v - p) / Math.abs(p || 1)) * 100 : v - p]);
  }
  return out;
}
export function pearson(x, y) {
  const n = x.length;
  if (n < 6) return null;
  const mx = x.reduce((a, b) => a + b, 0) / n, my = y.reduce((a, b) => a + b, 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) { const dx = x[i] - mx, dy = y[i] - my; sxy += dx * dy; sxx += dx * dx; syy += dy * dy; }
  return sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : null;
}
const guc = (r) => { const a = Math.abs(r); return a >= 0.7 ? "güçlü" : a >= 0.4 ? "orta" : a >= 0.2 ? "zayıf" : "anlamlı bir ilişki yok"; };
const yuvarla = (v, d = 3) => Math.round(v * 10 ** d) / 10 ** d;

export async function analiz(env, args, now = new Date()) {
  const islem = String(args.islem || "");
  const bul = (id) => { const d = INDICATORS.find((x) => x.id === String(id || "").trim()); if (!d) throw new Error(`Katalogda yok: ${id}`); return d; };
  const d1 = bul(args.id1);
  const yil = Math.min(10, Math.max(1, Number(args.yil) || (islem === "mevsimsellik" ? 5 : 3)));
  const bas = new Date(now.getTime() - (yil * 366 + 40) * 86400000).toISOString().slice(0, 10);
  const seviye = args.olcu === "seviye";
  const hazirla = async (d) => {
    const m = aylik(await rowsFor(env, d, bas, now));
    // Oran türündeki seriler (enflasyon, faiz, büyüme %) zaten değişim/oran: düzeyiyle; diğerleri aylık değişimiyle
    return { m, ser: seviye || d.birim === "%" ? m : degisimler(m, (d.degisim || "yuzde") === "yuzde") };
  };
  const uyari = "Korelasyon ve eğilim hesapları nedensellik göstermez; başka etkenler de rol oynayabilir.";
  const olcuMetni = (d) => (seviye ? "aylık düzeyler" : d.birim === "%" ? "aylık oranlar (düzey)" : (d.degisim || "yuzde") === "yuzde" ? "aylık yüzde değişimler" : "aylık farklar");
  if (islem === "korelasyon" || islem === "gecikmeli_korelasyon") {
    const d2 = bul(args.id2);
    const [a, b] = await Promise.all([hazirla(d1), hazirla(d2)]);
    const hesap = (k) => {
      const ia = new Map(a.ser.map(([t, v], i) => [t, i]));
      const x = [], y = [];
      for (const [t, v] of b.ser) { const i = ia.get(t); if (i == null || i - k < 0) continue; x.push(a.ser[i - k][1]); y.push(v); }
      return { r: pearson(x, y), n: x.length };
    };
    if (islem === "korelasyon") {
      const { r, n } = hesap(0);
      if (r == null) throw new Error("Ortak gözlem sayısı yetersiz");
      return { islem, gosterge1: d1.ad, gosterge2: d2.ad, olcu: `${olcuMetni(d1)} / ${olcuMetni(d2)}`, donem: `son ${yil} yıl`, gozlem: n, korelasyon: yuvarla(r), yorum: `${guc(r)}${Math.abs(r) >= 0.2 ? (r > 0 ? ", aynı yönlü" : ", ters yönlü") : ""}`, uyari };
    }
    const tablo = [];
    for (let k = 0; k <= Math.min(12, Number(args.gecikme) || 12); k++) { const { r, n } = hesap(k); if (r != null) tablo.push({ gecikme_ay: k, korelasyon: yuvarla(r), gozlem: n }); }
    if (!tablo.length) throw new Error("Ortak gözlem sayısı yetersiz");
    const en = tablo.reduce((p, c) => (Math.abs(c.korelasyon) > Math.abs(p.korelasyon) ? c : p));
    return { islem, oncu: d1.ad, izleyen: d2.ad, olcu: `${olcuMetni(d1)} → ${olcuMetni(d2)}`, donem: `son ${yil} yıl`, en_guclu: { ...en, yorum: guc(en.korelasyon) }, tablo, uyari };
  }
  if (islem === "trend") {
    const m = aylik(await rowsFor(env, d1, bas, now));
    if (m.length < 6) throw new Error("Gözlem sayısı yetersiz");
    const x = m.map((_, i) => i), y = m.map(([, v]) => v), n = m.length;
    const mx = (n - 1) / 2, my = y.reduce((a, b) => a + b, 0) / n;
    let sxy = 0, sxx = 0, syy = 0;
    for (let i = 0; i < n; i++) { sxy += (x[i] - mx) * (y[i] - my); sxx += (x[i] - mx) ** 2; syy += (y[i] - my) ** 2; }
    const egim = sxy / sxx, r2 = syy > 0 ? (sxy * sxy) / (sxx * syy) : 0;
    return { islem, gosterge: d1.ad, birim: d1.birim, donem: `${m[0][0]} – ${m[n - 1][0]}`, gozlem: n, yillik_egim: yuvarla(egim * 12, 4), uyum_r2: yuvarla(r2), yorum: r2 >= 0.6 ? "belirgin doğrusal eğilim" : r2 >= 0.3 ? "orta düzeyde eğilim" : "doğrusal eğilim zayıf; dalgalı seyir", ilk: { ay: m[0][0], deger: m[0][1] }, son: { ay: m[n - 1][0], deger: m[n - 1][1] }, uyari };
  }
  if (islem === "mevsimsellik") {
    const { ser } = await hazirla(d1);
    const AYLAR = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
    const g = AYLAR.map(() => []);
    for (const [t, v] of ser) g[Number(t.slice(5, 7)) - 1].push(v);
    const ort = g.map((l, i) => ({ ay: AYLAR[i], ortalama: l.length ? yuvarla(l.reduce((a, b) => a + b, 0) / l.length) : null, yil_sayisi: l.length })).filter((x) => x.ortalama != null);
    const sirali = [...ort].sort((a, b) => b.ortalama - a.ortalama);
    return { islem, gosterge: d1.ad, olcu: olcuMetni(d1), donem: `son ${yil} yıl`, aylar: ort, en_yuksek_aylar: sirali.slice(0, 3).map((x) => x.ay), en_dusuk_aylar: sirali.slice(-3).map((x) => x.ay), not: "Ortalamalar takvim aylarına göre; az sayıda yıl olduğundan tek bir yılın etkisi büyük olabilir.", uyari };
  }
  throw new Error("islem: korelasyon | gecikmeli_korelasyon | trend | mevsimsellik");
}

async function handleAppChat(env, request, adim = ADIMSIZ) {
  const device = request.headers.get("x-device") || "";
  if (!deviceAllowed(env, device)) {
    const n = String(env.EXPO_PUSH_TOKENS || "").split(",").map((s) => s.trim()).filter(Boolean).length;
    console.log("yetkisiz cihaz", String(device).slice(0, 22), "kayıtlı:", n);
    return Response.json({ hata: "Bu cihaz yetkili değil.", kayitli_cihaz: n }, { status: 403 });
  }
  let body;
  try {
    body = await request.json();
  } catch {
    return Response.json({ hata: "Geçersiz istek" }, { status: 400 });
  }
  const soru = String(body.soru || "").trim().slice(0, 1000);
  const oturum = String(body.oturum || "varsayilan").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40) || "varsayilan";
  if (!soru) return Response.json({ hata: "Soru boş" }, { status: 400 });
  const key = `app:${oturum}`;
  const toplanti = body.mod === "toplanti";
  try {
    let history = await loadHistory(env, key);
    // Sunucudaki bağlam süresi dolmuş eski bir sohbet sürdürülüyorsa uygulamanın gönderdiği son mesajlarla tohumla
    if (!history.length && Array.isArray(body.gecmis)) history = tohumGecmis(body.gecmis);
    await sayac(env, toplanti ? "toplanti_app" : "soru_app").catch(() => {});
    await sayac(env, `cihaz:${device.slice(-6)}`).catch(() => {});
    const res = await answerQuestion(env, history, toplanti ? toplantiSorusu(soru) : soru, new Date(), 60000, adim);
    await saveHistory(env, key, res.contents);
    return Response.json({
      yanit: res.text, grafikler: toplanti ? [] : res.charts || [], dogrulanamayan: res.unverified, model: res.model,
      ...(toplanti ? { mod: "toplanti", kartlar: toplantiKartlari(res.outputs || []) } : {}),
    });
  } catch (e) {
    console.log("app hata", e && e.stack);
    return Response.json({ hata: "Şu an yanıt veremiyorum (veri kaynağına ulaşılamadı). Birazdan tekrar dener misin?" }, { status: 502 });
  }
}


// ------------------------------------------------------------ ortak: push, Telegram fotoğraf, bildirim kutusu

export async function tgPhoto(env, chatId, png, caption = "", replyMarkup = null) {
  const fd = new FormData();
  fd.append("chat_id", String(chatId));
  fd.append("photo", new Blob([png], { type: "image/png" }), "veri-merkezi.png");
  if (caption) { fd.append("caption", caption.slice(0, 1000)); fd.append("parse_mode", "HTML"); }
  if (replyMarkup) fd.append("reply_markup", JSON.stringify(replyMarkup));
  const r = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendPhoto`, { method: "POST", body: fd });
  return r.json();
}

// Bildirim kutusu: sunucunun gönderdiği bildirimlerin kaydı (son 100). cihaz alanı olanlar yalnızca o cihaza görünür.
export const INBOX_KEY = "bildirimler-v1";
export async function logInbox(env, entry) {
  if (!env.CHAT) return;
  const list = JSON.parse((await env.CHAT.get(INBOX_KEY)) || "[]");
  list.unshift({ no: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, zaman: new Date().toISOString(), ...entry });
  await env.CHAT.put(INBOX_KEY, JSON.stringify(list.slice(0, 100)));
}

async function handleInbox(env, request) {
  const device = String(request.headers.get("x-device") || "").trim();
  if (!deviceAllowed(env, device)) return Response.json({ hata: "Bu cihaz yetkili değil." }, { status: 403 });
  const list = env.CHAT ? JSON.parse((await env.CHAT.get(INBOX_KEY)) || "[]") : [];
  return Response.json({ bildirimler: list.filter((b) => !b.cihaz || b.cihaz === device).map(({ cihaz, ...b }) => b) });
}

// ------------------------------------------------------------ Telegram Mini App (initData doğrulama)

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
async function hmac(key, msg) {
  const k = await crypto.subtle.importKey("raw", typeof key === "string" ? new TextEncoder().encode(key) : key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return crypto.subtle.sign("HMAC", k, new TextEncoder().encode(msg));
}

export async function verifyInitData(env, initData, now = Date.now()) {
  if (!initData || !env.TELEGRAM_BOT_TOKEN) return null;
  const p = new URLSearchParams(initData);
  const hash = p.get("hash");
  if (!hash) return null;
  p.delete("hash");
  const check = [...p.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k}=${v}`).join("\n");
  const secret = await hmac("WebAppData", env.TELEGRAM_BOT_TOKEN);
  if (hex(await hmac(secret, check)) !== hash) return null;
  const auth = Number(p.get("auth_date") || 0) * 1000;
  if (!auth || now - auth > 7 * 86400000) return null;
  let user;
  try { user = JSON.parse(p.get("user") || "{}"); } catch { return null; }
  if (!tgIds(env).includes(String(user.id))) return null;
  return user;
}

// CSV: Türkçe Excel'in doğrudan açacağı biçim (UTF-8 BOM, noktalı virgül, ondalık virgül)
export function csvYap(basliklar, satirlar) {
  const hucre = (x) => {
    if (x == null) return "";
    if (typeof x === "number") return Number.isFinite(x) ? String(x).replace(".", ",") : "";
    const t = String(x);
    return /[;"\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  };
  return "\ufeff" + [basliklar, ...satirlar].map((r) => r.map(hucre).join(";")).join("\r\n") + "\r\n";
}
export function csvDosyaAdi(ad, now = new Date()) {
  const tr = { ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u", Ç: "c", Ğ: "g", İ: "i", I: "i", Ö: "o", Ş: "s", Ü: "u" };
  const slug = String(ad || "veri").replace(/[çğıöşüÇĞİIÖŞÜ]/g, (h) => tr[h]).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50) || "veri";
  return `${slug}-${new Date(now).toISOString().slice(0, 10)}.csv`;
}

async function tgDocument(env, chatId, text, fileName, caption = "") {
  const fd = new FormData();
  fd.append("chat_id", String(chatId));
  fd.append("document", new Blob([text], { type: "text/csv" }), fileName);
  if (caption) fd.append("caption", caption.slice(0, 1000));
  const r = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendDocument`, { method: "POST", body: fd });
  return r.json();
}

// Mini App'teki "CSV" düğmesi: göstergenin tüm geçmişini ya da sohbet grafiğini sohbete dosya olarak yollar
async function miniCsv(env, user, url) {
  const id = String(url.searchParams.get("id") || "").replace(/[^a-z0-9_]/gi, "");
  const c = String(url.searchParams.get("c") || "").replace(/[^a-z0-9]/gi, "");
  let ad, basliklar, satirlar, kaynak;
  if (id) {
    const ind = env.CHAT ? await env.CHAT.get(IND_CACHE) : null;
    const kartlar = ind ? JSON.parse(ind).kartlar || [] : (await buildIndicators(env)).kartlar || [];
    const kart = kartlar.find((k) => k.id === id);
    if (!kart) return Response.json({ hata: "Gösterge bulunamadı." }, { status: 404 });
    let rows = env.DB ? await readRows(env, id, "1900-01-01").catch(() => []) : [];
    if (!rows.length && kart.gecmis) rows = kart.gecmis.t.map((t, i) => [t, kart.gecmis.v[i]]);
    if (!rows.length) return Response.json({ hata: "Bu gösterge için kayıtlı veri yok." }, { status: 404 });
    ad = kart.ad;
    kaynak = `${kart.kaynak || "TCMB EVDS"}${kart.kod ? ` (${kart.kod})` : ""}`;
    basliklar = ["Tarih", kart.birim ? `${ad} (${kart.birim})` : ad];
    satirlar = rows.map(([t, v]) => [isoDate(t), v]);
  } else if (c) {
    const v = env.CHAT ? await env.CHAT.get(`grafik:${c}`) : null;
    if (!v) return Response.json({ hata: "Grafiğin süresi dolmuş; soruyu yeniden sorabilirsin." }, { status: 404 });
    const ch = JSON.parse(v);
    ad = ch.title || "Grafik";
    kaynak = `${ch.kaynak_adi || "TCMB EVDS"}${ch.kaynak ? ` (${ch.kaynak})` : ""}`;
    const tarih = ch.dates && ch.dates.length === ch.labels.length ? ch.dates : ch.labels;
    basliklar = ["Tarih", ...ch.series.map((s) => s.label)];
    satirlar = tarih.map((t, i) => [t, ...ch.series.map((s) => s.data[i])]);
  } else return Response.json({ hata: "Eksik istek." }, { status: 400 });
  const r = await tgDocument(env, user.id, csvYap(basliklar, satirlar), csvDosyaAdi(ad), `${ad} · ${satirlar.length} gözlem\nKaynak: ${kaynak}`);
  if (!r || !r.ok) return Response.json({ hata: "Dosya gönderilemedi. Botla sohbeti başlattığından emin ol." }, { status: 502 });
  return Response.json({ tamam: true, satir: satirlar.length });
}

async function handleMini(env, request, url) {
  if (url.pathname === "/mini") return new Response(MINI_HTML, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
  const user = await verifyInitData(env, request.headers.get("x-init-data") || "");
  if (!user) return Response.json({ hata: "Yetkisiz. Bu sayfayı Telegram'daki botun içinden aç." }, { status: 403 });
  if (url.pathname === "/mini/api/gostergeler") {
    let body = env.CHAT ? await env.CHAT.get(IND_CACHE) : null;
    if (!body) {
      const data = await buildIndicators(env);
      body = JSON.stringify(data);
      if (env.CHAT && data.kartlar.length) await env.CHAT.put(IND_CACHE, body, { expirationTtl: 3 * 3600 });
    }
    return new Response(body, { headers: { "content-type": "application/json; charset=utf-8" } });
  }
  if (url.pathname === "/mini/api/csv") return miniCsv(env, user, url);
  if (url.pathname === "/mini/api/grafik") {
    const c = String(url.searchParams.get("c") || "").replace(/[^a-z0-9]/gi, "");
    const v = c && env.CHAT ? await env.CHAT.get(`grafik:${c}`) : null;
    if (!v) return Response.json({ hata: "Grafiğin süresi dolmuş; soruyu yeniden sorabilirsin." }, { status: 404 });
    return new Response(v, { headers: { "content-type": "application/json; charset=utf-8" } });
  }
  return new Response("yok", { status: 404 });
}

// ------------------------------------------------------------ PPK kararını otomatik yakalama

// ------------------------------------------------------------ faiz kararı metinleri (TCMB, Fed, ECB)

const KARAR_SAYFASI = {
  TCMB: "https://www.tcmb.gov.tr/wps/wcm/connect/tr/tcmb+tr/main+menu/temel+faaliyetler/para+politikasi/ppk",
  Fed: "https://www.federalreserve.gov/newsevents/pressreleases.htm",
  ECB: "https://www.ecb.europa.eu/press/govcdec/mopo/html/index.en.html",
};

export async function kararKontrol(env, now = new Date(), { fetchFn = fetch } = {}) {
  const out = [];
  for (const m of CB_MEETINGS) {
    if (!BANKALAR[m.banka]) continue;
    const z = new Date(m.zaman);
    if (now < new Date(z.getTime() + 2 * 60000) || now > new Date(z.getTime() + 5 * 3600000)) continue;
    const gunu = m.zaman.slice(0, 10);
    const flag = `karar-bildirildi:${m.banka}:${todayTR(z)}`;
    if (env.CHAT && (await env.CHAT.get(flag))) { out.push({ banka: m.banka, durum: "zaten bildirildi" }); continue; }
    let sonuc;
    try {
      sonuc = await kararIsle(env, m.banka, {
        fetchFn, now, beklenenTarih: m.banka === "TCMB" ? todayTR(z) : gunu,
        bildir: async (k) => {
          if (env.CHAT) await env.CHAT.put(flag, "1", { expirationTtl: 3 * 86400 });
          await pushAll(env, `${BANKALAR[m.banka].ad} kararı`, k.baslik, { tab: "feed", karar: k.id });
          for (const id of tgIds(env)) await tg(env, "sendMessage", { chat_id: id, text: kararTelegram(k), disable_web_page_preview: true });
          await logInbox(env, { tur: "karar", baslik: `${BANKALAR[m.banka].ad} kararı`, metin: k.baslik, tab: "feed", veri: { id: k.id } });
        },
      });
    } catch (e) {
      sonuc = { banka: m.banka, hata: String(e && e.message).slice(0, 200) };
    }
    // Açıklamadan 1 saat sonra hâlâ yakalanamadıysa bir kez uyar
    if (sonuc.durum !== "bildirildi" && now >= new Date(z.getTime() + 60 * 60000)) {
      const uyari = `karar-kacirma:${m.banka}:${todayTR(z)}`;
      const ppkBildirildi = m.banka === "TCMB" && env.CHAT && (await env.CHAT.get(`ppk-bildirildi:${todayTR(z)}`));
      if (env.CHAT && !(await env.CHAT.get(uyari)) && !(env.CHAT && (await env.CHAT.get(flag)))) {
        await env.CHAT.put(uyari, "1", { expirationTtl: 3 * 86400 });
        const metin = `${BANKALAR[m.banka].ad} karar metni otomatik alınamadı${ppkBildirildi ? " (faiz kararı ayrıca bildirildi)" : ""}. Resmî sayfadan bakabilirsin.`;
        await pushAll(env, `${BANKALAR[m.banka].ad} kararı`, metin, { tab: "feed" });
        for (const id of tgIds(env)) await tg(env, "sendMessage", { chat_id: id, text: `⚠️ ${metin}\n${KARAR_SAYFASI[m.banka]}`, disable_web_page_preview: true });
        await logInbox(env, { tur: "karar", baslik: `${BANKALAR[m.banka].ad} kararı`, metin, tab: "feed" });
        sonuc = { ...sonuc, uyari: "kaçırma bildirimi gönderildi" };
      }
    }
    out.push(sonuc);
  }
  return out.length ? out : { durum: "şu an karar penceresi yok" };
}

async function handleKararlar(env, request, url) {
  const device = String(request.headers.get("x-device") || "").trim();
  if (!deviceAllowed(env, device)) return Response.json({ hata: "Bu cihaz yetkili değil." }, { status: 403 });
  const l = await kararlar(env);
  const id = url.searchParams.get("id");
  if (id) {
    const k = l.find((x) => x.id === id);
    return k ? Response.json(k) : Response.json({ hata: "Bulunamadı" }, { status: 404 });
  }
  return Response.json({ kararlar: l.map(ozetKayit) });
}

// Kurulumda: her bankanın son kararını (bildirim göndermeden) kaydeder; sonraki karar buna göre karşılaştırılır
async function handleKararYenile(env, request) {
  if (request.headers.get("x-kart") !== (await webhookSecret(env.TELEGRAM_BOT_TOKEN || ""))) return Response.json({ hata: "Yetkisiz" }, { status: 403 });
  const out = [];
  for (const b of Object.keys(BANKALAR)) {
    try { out.push(await kararIsle(env, b)); } catch (e) { out.push({ banka: b, hata: String(e && e.message).slice(0, 200) }); }
  }
  return Response.json({ sonuc: out });
}

const PPK_KV = "ppk-kararlar-v1";
export async function ppkDecisions(env) {
  const extra = env.CHAT ? JSON.parse((await env.CHAT.get(PPK_KV)) || "[]") : [];
  const map = new Map(PPK_DECISIONS.map(([d, v]) => [d, v]));
  for (const [d, v] of extra) map.set(d, v);
  return [...map.entries()].sort(([a], [b]) => a.localeCompare(b));
}

const decode = (s) => s.replace(/&rsquo;|&#8217;|&#39;|&apos;/g, "’").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"');

// TCMB ana sayfasındaki karar metnini çözer: { gun, ay, faiz, onceki?, yon }
export function parsePpkPage(html) {
  const text = decode(String(html).replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ");
  const m = text.match(/politika faizi olan bir hafta vadeli repo ihale faiz oran[ıi]n[ıi]n (.{0,90}?)(sabit tutulmas|indirilmes|art[ıi]r[ıi]lmas|y[üu]kseltilmes)/i);
  if (!m) return null;
  const nums = [...m[1].matchAll(/y[üu]zde\s*(\d+(?:,\d+)?)/gi)].map((x) => Number(x[1].replace(",", ".")));
  if (!nums.length) return null;
  const d = text.match(/Faiz Oranlar[ıi]na İlişkin Basın Duyurusu\s+(\d{1,2})\s+(\d{1,2})/i);
  const yon = /sabit/i.test(m[2]) ? "sabit" : /indir/i.test(m[2]) ? "indirim" : "artış";
  return { faiz: nums[nums.length - 1], onceki: nums.length > 1 ? nums[0] : null, yon, gun: d ? Number(d[1]) : null, ay: d ? Number(d[2]) : null };
}

export function ppkText(p) {
  const f = (v) => `%${String(v).replace(".", ",")}`;
  if (p.yon === "sabit") return `TCMB politika faizini ${f(p.faiz)} düzeyinde sabit tuttu.`;
  return `TCMB politika faizini ${p.onceki != null ? `${f(p.onceki)}'dan ` : ""}${f(p.faiz)}'a ${p.yon === "indirim" ? "indirdi" : "yükseltti"}.`;
}

export async function checkPpk(env, now = new Date(), { force = false, fetchHtml } = {}) {
  const today = todayTR(now);
  const meeting = CB_MEETINGS.find((m) => m.banka === "TCMB" && todayTR(new Date(m.zaman)) === today);
  if (!meeting && !force) return { durum: "bugün PPK yok" };
  if (meeting && now < new Date(new Date(meeting.zaman).getTime() + 3 * 60000) && !force) return { durum: "karar saati gelmedi" };
  const flag = `ppk-bildirildi:${today}`;
  if (env.CHAT && !force && (await env.CHAT.get(flag))) return { durum: "zaten bildirildi" };
  const html = fetchHtml ? await fetchHtml() : await (await fetch("https://www.tcmb.gov.tr/", { headers: { "user-agent": "Mozilla/5.0 (VeriMerkezi bot)", "accept-language": "tr" } })).text();
  const p = parsePpkPage(html);
  if (!p) return { durum: "karar metni bulunamadı" };
  const [, mm, dd] = today.split("-").map(Number);
  if (!force && (p.gun !== dd || p.ay !== mm)) return { durum: "sayfa henüz güncellenmedi", sayfa: p };
  if (force) return { durum: "deneme", sayfa: p, metin: ppkText(p) };
  const extra = env.CHAT ? JSON.parse((await env.CHAT.get(PPK_KV)) || "[]") : [];
  extra.push([today, p.faiz]);
  if (env.CHAT) {
    await env.CHAT.put(PPK_KV, JSON.stringify(extra.slice(-40)));
    await env.CHAT.put(flag, "1", { expirationTtl: 3 * 86400 });
    await env.CHAT.delete(IND_CACHE);
  }
  const metin = ppkText(p);
  // Karar metni akışı bildirdiyse ayrıca bildirme; metin henüz yakalanmadıysa 20 dakika sonra kısa bildirim gönder
  if (env.CHAT && (await env.CHAT.get(`karar-bildirildi:TCMB:${today}`))) return { durum: "kaydedildi (karar metni bildirildi)", metin };
  if (meeting && now < new Date(new Date(meeting.zaman).getTime() + 20 * 60000)) {
    if (env.CHAT) await env.CHAT.delete(flag); // faiz kaydedildi, bildirim için tekrar denenecek
    return { durum: "karar metni bekleniyor", metin };
  }
  await pushAll(env, "PPK kararı", metin, { tab: "ind" });
  for (const id of tgIds(env)) await tg(env, "sendMessage", { chat_id: id, text: `🏦 PPK kararı\n${metin}\n\nKaynak: TCMB` });
  await logInbox(env, { tur: "ppk", baslik: "PPK kararı", metin, tab: "ind" });
  return { durum: "bildirildi", metin };
}

// ------------------------------------------------------------ haftalık özet (cuma 18:00)

const AY_UZUN = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
const AY_KISA = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"];
const addDays = (iso, n) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

export async function buildWeekly(env, now = new Date()) {
  const today = todayTR(now);
  const dow = new Date(`${today}T12:00:00Z`).getUTCDay() || 7; // 1=Pzt
  const mon = addDays(today, 1 - dow), fri = addDays(mon, 4);
  const nextMon = addDays(mon, 7), nextFri = addDays(mon, 11);
  const [, m1, d1] = mon.split("-").map(Number), [y2, m2, d2] = fri.split("-").map(Number);
  const aralik = m1 === m2 ? `${d1}–${d2} ${AY_UZUN[m2 - 1]} ${y2}` : `${d1} ${AY_UZUN[m1 - 1]} – ${d2} ${AY_UZUN[m2 - 1]} ${y2}`;

  const ids = ["usd", "eur", "altin", "brent", "abd10", "rezerv"];
  const { kartlar } = await buildIndicators(env, now, ids);
  const gostergeler = ids.map((id) => kartlar.find((k) => k.id === id)).filter(Boolean).map((k) => {
    const def = INDICATORS.find((d) => d.id === k.id);
    const t = k.gecmis.t, v = k.gecmis.v;
    const lastT = t[t.length - 1];
    let ri = t.findIndex((x) => x >= addDays(lastT, -7));
    if (ri < 0 || ri >= t.length - 1) ri = Math.max(0, t.length - 2);
    const a = v[ri], b = v[v.length - 1];
    const d = def.tip === "oran" ? Math.round((b - a) * 100) / 100 : ((b - a) / a) * 100;
    const metin = def.tip === "oran" ? (d === 0 ? "değişmedi" : `${trNum(Math.abs(d))} puan`) : `%${trNum(Math.abs(d))}`;
    return { ad: k.ad, deger: k.deger, degisim: metin, yon: Math.sign(Math.round(d * 100)) };
  });

  const repo = env.GITHUB_REPO || "sidris/tuik-cep";
  const get = async (f) => { try { const r = await fetch(`https://raw.githubusercontent.com/${repo}/main/data/${f}?t=${Date.now()}`); return r.ok ? r.json() : []; } catch { return []; } };
  const [feed, cal] = await Promise.all([get("feed.json"), get("calendar.json")]);
  const aciklananlar = feed.filter((x) => x.date && x.date.slice(0, 10) >= mon && x.date.slice(0, 10) <= fri)
    .map((x) => `${shortTitle(x.title)}${x.period ? ` (${x.period})` : ""}`).filter((v, i, a) => a.indexOf(v) === i);
  const decisions = await ppkDecisions(env);
  const kararlar = CB_MEETINGS.filter((m) => { const d = todayTR(new Date(m.zaman)); return d >= mon && d <= fri && new Date(m.zaman) <= now; }).map((m) => {
    if (m.banka === "TCMB") { const dd = decisions.find(([d]) => d === todayTR(new Date(m.zaman))); return dd ? `TCMB PPK: politika faizi %${String(dd[1]).replace(".", ",")}` : "TCMB PPK toplantısı"; }
    return `${m.ad} (${todayTR(new Date(m.zaman)).slice(8)} ${AY_KISA[Number(todayTR(new Date(m.zaman)).slice(5, 7)) - 1]})`;
  });
  const fmtD = (iso) => `${Number(iso.slice(8))} ${AY_KISA[Number(iso.slice(5, 7)) - 1]}`;
  const gelecek = [
    ...cal.filter((c) => c.date >= nextMon && c.date <= nextFri).map((c) => ({ d: c.date, s: `${fmtD(c.date)} · ${shortTitle(c.title)}`, major: /Tüketici Fiyat|Üretici Fiyat|Hasıla|İşgücü|Sanayi Üretim|Dış Ticaret/.test(c.title) })),
    ...CB_MEETINGS.filter((m) => { const d = todayTR(new Date(m.zaman)); return d >= nextMon && d <= nextFri; })
      .map((m) => { const d = todayTR(new Date(m.zaman)); const tt = new Date(new Date(m.zaman).getTime() + 3 * 3600000).toISOString().slice(11, 16); return { d, s: `${fmtD(d)} · ${m.ad} (${tt})`, major: true }; }),
  ].sort((a, b) => (b.major - a.major) || a.d.localeCompare(b.d)).slice(0, 4).sort((a, b) => a.d.localeCompare(b.d)).map((x) => x.s);
  return { aralik, gostergeler, aciklananlar, kararlar, gelecek, hafta: mon };
}

// Haftalık özetin görseli GitHub Actions'ta çizilip Telegram'a gönderilir (bot/haftalik.mjs).
// Bu uç nokta veriyi verir; gonder=1 ile bildirimi ve bildirim kutusu kaydını da yapar.
async function handleWeeklyData(env, request, url) {
  const secret = await webhookSecret(env.TELEGRAM_BOT_TOKEN || "");
  if (request.headers.get("x-kart") !== secret) return new Response("yetkisiz", { status: 403 });
  const t = url.searchParams.get("t");
  const w = await buildWeekly(env, t ? new Date(t) : new Date());
  if (url.searchParams.get("gonder") === "1") {
    await pushAll(env, "Haftalık özet hazır", `${w.aralik} · göstergeler, açıklanan veriler ve gelecek hafta`, { tab: "inbox" });
    await logInbox(env, { tur: "haftalik", baslik: "Haftalık özet", metin: w.aralik, veri: w });
  }
  return Response.json(w);
}

// ------------------------------------------------------------ giriş noktası

export default {
  async fetch(request, env0, ctx) {
    const url = new URL(request.url);
    const env = await ortam(env0);
    env._origin = url.origin;
    if (url.pathname === "/cihaz" && request.method === "POST") return cihazKaydi(env, request, tg);
    request = await kimlikCoz(env, request);
    const secret = await webhookSecret(env.TELEGRAM_BOT_TOKEN || "");

    if (url.pathname === "/telegram" && request.method === "POST") {
      if (request.headers.get("X-Telegram-Bot-Api-Secret-Token") !== secret) return new Response("forbidden", { status: 403 });
      const update = await request.json();
      ctx.waitUntil(handleTelegram(env, update).catch((e) => console.log("telegram hata", e && e.stack)));
      return new Response("ok");
    }

    // Kurulum sonrası kontrol: EVDS bağlantısı + örnek soru (yalnızca gizli anahtarla)
    if (url.pathname === "/ana-egilim" && request.method === "POST" && request.headers.get("x-selftest") === secret) {
      return handleAnaEgilimYukle(env, request);
    }

    if (url.pathname === "/selftest" && request.headers.get("x-selftest") === secret) {
      const out = {};
      // Ayrı istek: Cloudflare'in istek başına dış çağrı sınırına takılmamak için
      if (url.searchParams.get("bolum") === "zaman") {
        try {
          out.uzun_hata = (await uzunTazele(env)).hata;
          const z = await zamanMakinesi(env, "2018-05-25");
          out.zaman = { ...z, kartlar: z.kartlar.map(({ seri, ...k }) => k), sonra: undefined, karar: z.karar && { tarih: z.karar.tarih, url: z.karar.url, metin: (z.karar.metin || "").slice(0, 160) } };
        } catch (e) { out.zaman = { hata: String(e && e.message) }; }
        try { out.benzer = benzerDonemler(await uzunVeri(env)); delete out.benzer.seyir; } catch (e) { out.benzer = { hata: String(e && e.message) }; }
        return Response.json(out);
      }
      if (url.searchParams.get("bolum") === "iddia") {
        try { out.iddia = await iddiaKontrol(env, { izle: true, metin: url.searchParams.get("metin") || "Yıllık enflasyon %30,08 oldu." }); } catch (e) { out.iddia = { hata: String(e && e.message) }; }
        try { out.yarisma = (await soruHavuzu(env)).sorular.map((q) => `${q.yeni ? "[yeni] " : ""}${q.soru} → ${q.secenekler.map((x, i) => (i === q.dogru ? `*${x}*` : x)).join(" / ")}`); } catch (e) { out.yarisma = [String(e && e.message)]; }
        return Response.json(out);
      }
      try {
        const end = todayTR();
        const start = new Date(Date.now() - 20 * 86400000).toISOString().slice(0, 10);
        out.evds = await runTool(env, "evds_seri_verisi", { seri_kodu: "TP.DK.USD.A.YTL", baslangic: start, bitis: end });
        out.evds_adres = evdsBase;
      } catch (e) {
        out.evds_hata = String(e.message || e);
      }
      try {
        const q = url.searchParams.get("q") || "Son 6 ayda yıllık TÜFE nasıl seyretti?";
        const hist = [];
        const res = await answerQuestion(env, hist, q, new Date(), 60000);
        out.iz = res.trace;
        if (url.searchParams.get("gosterge")) {
          const g = await buildIndicators(env);
          out.gostergeler = g.kartlar.map((k) => `[${k.grup}] ${k.ad}: ${k.deger} (${k.tarih}, ${k.degisim.metin} ${k.degisim.kiyas}; geçmiş ${k.gecmis.t.length} nokta)`);
          out.ppk = g.ppk;
          out.faizler = g.faizler ? g.faizler.ulkeler.map((u) => `${u.ad}: %${u.son} (${u.tarih})`) : null;
          out.alarm = await checkAlarms(env, new Date(), { kuru: true });
          out.gosterge_bayt = JSON.stringify(g).length;
          try {
            const gd = await gundemHazirla(env, new Date(), { zorla: true });
            out.gundem = { baslik: gd.gundem.baslik, ogeler: gd.gundem.ogeler.map((o) => `${o.ad}${o.donem ? " · " + o.donem : ""} | ${o.gun} ${o.saat} (${o.saatTuru}) | ${o.kaynak}${o.gercek ? ` | gerçekleşen ${o.gercek}, önceki ${o.onceki}` : ""} → ${o.soru}`), oneriler: Object.fromEntries(Object.entries(gd.oneriler).map(([k, l]) => [k, l.map((x) => `${x.soru}${x.neden ? ` [${x.neden}]` : ""}`)])) };
          } catch (e) { out.gundem = { hata: String(e.message || e) }; }
          try { out.ppk_sayfa = await checkPpk(env, new Date(), { force: true }); } catch (e) { out.ppk_sayfa = { hata: String(e.message || e) }; }
          try {
            const w = await buildWeekly(env);
            out.haftalik = { aralik: w.aralik, gosterge: w.gostergeler.length, aciklanan: w.aciklananlar.length, gelecek: w.gelecek };
          } catch (e) { out.haftalik = { hata: String(e.message || e) }; }
        }
        out.gecmis_uzunlugu = hist.length;
        out.soru = q;
        out.yanit = res.text;
        out.dogrulanamayan = res.unverified;
        out.model = res.model;
        out.grafikler = (res.charts || []).map((c) => ({ baslik: c.title, nokta: c.labels.length, seri: c.series.length }));
        if (res.charts && res.charts[0]) {
          try {
            out.grafik_png_bayt = (await chartPng(res.charts[0])).byteLength;
          } catch (e) {
            out.grafik_hata = String(e.message || e);
          }
        }
      } catch (e) {
        out.soru_hata = String(e.message || e);
      }
      return Response.json(out);
    }

    if (url.pathname === "/chat" && request.method === "POST") return akisli(request, (r, adim) => handleAppChat(env, r, adim));
    if (url.pathname === "/gostergeler") return handleIndicators(env, request);
    if (url.pathname === "/gundem") return handleGundem(env, request);
    if (url.pathname === "/alarmlar") return handleAlarms(env, request);
    if (url.pathname === "/ozel-gosterge") return handleCustom(env, request);
    if (url.pathname === "/katalog") return handleKatalog(env, request);
    if (url.pathname === "/veri-durumu") return handleVeriDurumu(env, request);
    if (url.pathname === "/kararlar") return handleKararlar(env, request, url);
    if (url.pathname === "/karar-yenile" && request.method === "POST") return handleKararYenile(env, request);
    if (url.pathname === "/seri") return handleSeri(env, request, url);
    if (url.pathname === "/karsilastir") return handleKarsilastir(env, request, url);
    if (url.pathname === "/veri-yenile" && request.method === "POST") return handleVeriYenile(env, request);
    if (["/zaman", "/benzer", "/ppk", "/yokken", "/senaryo", "/tercih", "/iddia", "/yarisma"].includes(url.pathname)) {
      const device = String(request.headers.get("x-device") || "").trim();
      if (!deviceAllowed(env, device)) return Response.json({ hata: "Bu cihaz yetkili değil." }, { status: 403 });
      try {
        if (url.pathname === "/zaman") return await handleZaman(env, url);
        if (url.pathname === "/benzer") return await handleBenzer(env);
        if (url.pathname === "/ppk") return await handlePpk(env);
        if (url.pathname === "/yokken") return await handleYokken(env, url, device);
        if (url.pathname === "/senaryo") return await handleSenaryo(env, url);
        if (url.pathname === "/yarisma") return await handleYarisma(env);
        if (url.pathname === "/iddia") return request.method === "POST" ? await akisli(request, (r, adim) => handleIddia(env, r, adim)) : Response.json({ hata: "Geçersiz istek" }, { status: 405 });
        return await handleTercih(env, request, device);
      } catch (e) {
        console.log(url.pathname, e && e.stack);
        return Response.json({ hata: "Veriler şu an hazırlanamadı. Birazdan tekrar dener misin?" }, { status: 502 });
      }
    }
    // GitHub'daki TÜİK izleyicisi yeni bülteni buradan tüm onaylı cihazlara gönderir
    if (url.pathname === "/push-yayin" && request.method === "POST") {
      if (request.headers.get("x-kart") !== secret) return Response.json({ hata: "Yetkisiz" }, { status: 403 });
      const b = await request.json();
      const s = await pushAll(env, String(b.title || "").slice(0, 200), String(b.body || "").slice(0, 230), b.data || {}, { sessiz: b.sessiz === true });
      return Response.json({ alici: s.length, kabul: s.filter((x) => x === "ok" || x === "kuyruk").length, sonuc: s });
    }
    if (url.pathname === "/bildirimler") return handleInbox(env, request);
    if (url.pathname === "/haftalik-veri") return handleWeeklyData(env, request, url);
    if (url.pathname === "/mini" || url.pathname.startsWith("/mini/")) return handleMini(env, request, url);

    if (url.pathname === "/health") return new Response("ok");
    return new Response("Veri Merkezi bot", { status: 404 });
  },

  // Saat başı: alarmlar. Sabah brifingi kişinin seçtiği saatte (05:00–13:30 TR) 5 dakikalık turlarda gönderilir. (Haftalık özet GitHub Actions'tan tetiklenir.)
  // 11:00–12:00 UTC arası her 10 dakikada (PPK günleri) karar kontrolü.
  async scheduled(event, env0, ctx) {
    const env = await ortam(env0);
    const t = new Date(event.scheduledTime || Date.now());
    const h = t.getUTCHours(), dow = t.getUTCDay(), min = t.getUTCMinutes();
    const run = (name, p) => ctx.waitUntil(p.then((r) => console.log(name, JSON.stringify(r))).catch((e) => console.log(name, "hatası", e && e.message)));
    if (min === 0) {
      if (h === 1) run("uzun geçmiş", uzunTazele(env, t));
      // Önce veriyi tazele, sonra alarmları kontrol et
      run("veri+alarm", refreshSeries(env, t).catch((e) => ({ hata: e && e.message })).then(async (r) => {
        if (env.CHAT && r && r.yeni) await env.CHAT.delete(IND_CACHE).catch(() => {});
        return { veri: r, alarm: await checkAlarms(env, t) };
      }));
    } else if (min % 15 === 0) {
      // Çeyrek saatlerde yalnızca vadesi gelen seriler (yayım saatlerinde aylık veriler 30 dakikada bir)
      run("veri", refreshSeries(env, t).catch((e) => ({ hata: e && e.message })).then(async (r) => {
        if (env.CHAT && r && r.yeni) await env.CHAT.delete(IND_CACHE).catch(() => {});
        return r;
      }));
    }
    if ((h === 11 || h === 12) && dow >= 1 && dow <= 5) run("ppk", checkPpk(env, t));
    run("karar", kararKontrol(env, t));
    run("push kuyruğu", pushKuyrugu(env, t));
    if (h >= 2 && h <= 10) run("sabah brifingi", brifingGonder(env, t));
    run("ppk öncesi fiyat", ppkOncesi(env, t));
  },
};
