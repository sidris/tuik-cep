// Veri Merkezi — ekonomik gündem ve akıllı soru önerileri
//
// LLM kullanılmaz: öneriler, uygulamanın kendi verisinden (yeni açıklanan gözlemler, veri takvimi,
// merkez bankası kararları, uç değer tespitleri) kurallarla üretilir. Böylece her soru, asistanın
// mevcut araçlarıyla yanıtlanabilir ve veri yoksa öneri de çıkmaz.

export const KATEGORI_ADLARI = {
  enflasyon: "Enflasyon ve Fiyatlar",
  para: "Para Politikası",
  piyasa: "Finansal Piyasalar",
  makro: "Makroekonomik Görünüm",
};

// Katalog kategorisi → öneri kategorisi
const KAT = {
  enflasyon: "enflasyon", beklenti: "enflasyon",
  para: "para", banka: "para", mb: "para", rezerv: "para",
  piyasa: "piyasa", doviz: "piyasa", hisse: "piyasa", emtia: "piyasa", risk: "piyasa", tahvil: "piyasa",
  faaliyet: "makro", dis: "makro", kamu: "makro", kenf: "makro", kfaaliyet: "makro",
};
export const oneriKategorisi = (kategori) => KAT[kategori] || "makro";

// Karar vericiler açısından önem (0-100)
export const ONEM = {
  tufe: 100, aylik_tufe: 95, gsyh_yillik: 90, ana_egilim: 85, gsyh_ceyrek: 80, cekirdek_c: 75, issizlik: 70, ufe: 65,
  beklenti: 62, bek_pka_12: 60, bek_reel_12: 56, bek_hane_12: 56, cari_12ay: 60, cari: 55, sanayi: 55, rezerv: 50, mevduat_faiz: 30,
};
const TAKVIM_ONEM = [
  ["Tüketici Fiyat Endeksi", 100, "TÜFE"], ["Dönemsel Gayrisafi Yurt İçi Hasıla", 90, "GSYH"], ["İşgücü İstatistikleri", 70, "İşgücü istatistikleri"],
  ["Yurt İçi Üretici Fiyat Endeksi", 65, "Yİ-ÜFE"], ["Sanayi Üretim Endeksi", 55, "Sanayi üretimi"], ["Dış Ticaret İstatistikleri", 50, "Dış ticaret"],
];
const CB_ONEM = { TCMB: 100, Fed: 85, ECB: 70 };
const KISA_AD = { bek_pka_12: "Piyasa beklentisi (12 ay)", bek_reel_12: "Reel sektör beklentisi", bek_hane_12: "Hanehalkı beklentisi", cekirdek_c: "C endeksi", beklenti: "Yıl sonu TÜFE beklentisi" };

const AYLAR = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
const trIso = (d) => new Date(new Date(d).getTime() + 3 * 3600000).toISOString(); // İstanbul (UTC+3)
export const trGun = (d) => trIso(d).slice(0, 10);
export const trSaat = (d) => trIso(d).slice(11, 16);
const gunFarki = (a, b) => Math.round((Date.parse(a) - Date.parse(b)) / 86400000);

// Gözlem dönemi metni: aylık "Kasım", çeyreklik "3. çeyrek", haftalık "4 Aralık haftası"
export function donemMetni(t, frekansK) {
  const [y, m, d] = String(t).split("-").map(Number);
  if (frekansK === "c") return `${Math.floor((m - 1) / 3) + 1}. çeyrek`;
  if (frekansK === "a") return AYLAR[m - 1];
  return `${d} ${AYLAR[m - 1]}`;
}

// Yeni açıklanan veriye özel soru (kategori, metin)
function veriSorusu(id, donem) {
  const S = {
    tufe: ["enflasyon", `${donem} enflasyon verisinin öne çıkan unsurları neler? Ana gruplar ve ana eğilim nasıl?`, `${donem} TÜFE verisinin öne çıkan unsurları neler?`],
    aylik_tufe: ["enflasyon", `${donem} aylık enflasyon geçen yılın aynı ayıyla ve son 3 ayın ortalamasıyla karşılaştırıldığında nasıl?`, `${donem} aylık enflasyon geçen yıl ve son 3 ayla kıyasla nasıl?`],
    ana_egilim: ["enflasyon", `Ana eğilim ${donem} itibarıyla nasıl değişti? Son 6 ayın seyrini manşet enflasyonla karşılaştırır mısın?`, `${donem} itibarıyla ana eğilim nasıl değişti?`],
    cekirdek_c: ["enflasyon", `${donem} çekirdek enflasyon (C) manşet TÜFE'den nasıl ayrıştı?`, `${donem} C endeksi manşet TÜFE'den nasıl ayrıştı?`],
    ufe: ["enflasyon", `${donem} Yİ-ÜFE verisi tüketici enflasyonu açısından ne sinyal veriyor?`, `${donem} Yİ-ÜFE tüketici fiyatlarına ne sinyal veriyor?`],
    beklenti: ["enflasyon", "Enflasyon beklentilerinde son ankette nasıl bir değişim var? Yıl sonu ve 12 ay sonrası beklentileri karşılaştırır mısın?", "Son ankette enflasyon beklentileri nasıl değişti?"],
    bek_pka_12: ["enflasyon", "Enflasyon beklentilerinde nasıl bir değişim var? Piyasa katılımcıları, reel sektör ve hanehalkını karşılaştırır mısın?", "Piyasa, reel sektör ve hanehalkı beklentileri nasıl değişti?"],
    bek_reel_12: ["enflasyon", "Reel sektörün enflasyon beklentisi son aylarda nasıl değişti, hanehalkı ve piyasa katılımcılarıyla arasındaki fark ne?", "Reel sektörün enflasyon beklentisi nasıl değişti?"],
    bek_hane_12: ["enflasyon", "Hanehalkının enflasyon beklentisi son ankette nasıl değişti? Gerçekleşen enflasyonla farkı ne?", "Hanehalkının enflasyon beklentisi nasıl değişti?"],
    gsyh_yillik: ["makro", `${donem} büyümesine en yüksek katkıyı hangi harcama bileşenleri sağladı?`, `${donem} büyümesine en çok hangi bileşenler katkı verdi?`],
    gsyh_ceyrek: ["makro", `${donem} çeyreklik büyüme önceki çeyreklerle karşılaştırıldığında ne gösteriyor?`, `${donem} çeyreklik büyüme önceki çeyreklere göre nasıl?`],
    issizlik: ["makro", `${donem} işsizlik oranı son bir yıla göre nasıl değişti?`, `${donem} işsizlik oranı bir yılda nasıl değişti?`],
    cari_12ay: ["makro", `${donem} cari denge verisinde 12 aylık açık nasıl değişti, altın ve enerji hariç görünüm ne?`, `${donem} itibarıyla 12 aylık cari açık nasıl değişti?`],
    cari: ["makro", `${donem} cari denge verisinde 12 aylık açık nasıl değişti, altın ve enerji hariç görünüm ne?`, `${donem} itibarıyla 12 aylık cari açık nasıl değişti?`],
    sanayi: ["makro", `${donem} sanayi üretimi önceki aya ve geçen yıla göre nasıl?`, `${donem} sanayi üretimi aylık ve yıllık nasıl?`],
    rezerv: ["para", "Brüt rezervler geçen haftaya göre nasıl değişti? Son üç ayın seyrini gösterir misin?", "Brüt rezervler geçen haftaya göre nasıl değişti?"],
  };
  return S[id] || null;
}

// Güncel gelişme olmadığında kullanılan analitik soru havuzu: [soru, gereken gösterge kimlikleri]
const GENEL = {
  enflasyon: [
    ["Yıllık TÜFE ile ana eğilim arasındaki fark son 6 ayda nasıl değişti?", ["tufe", "ana_egilim"], "TÜFE ile ana eğilim farkı 6 ayda nasıl değişti?"],
    ["Piyasa katılımcıları, reel sektör ve hanehalkının 12 ay sonrası enflasyon beklentileri arasındaki fark nasıl seyrediyor?", ["bek_pka_12", "bek_reel_12", "bek_hane_12"], "Üç kesimin enflasyon beklentileri ne kadar ayrışıyor?"],
    ["Aylık TÜFE son 12 ayda nasıl seyretti? Geçen yılın aynı dönemiyle karşılaştırır mısın?", ["aylik_tufe"], "Aylık TÜFE son 12 ayda nasıl seyretti?"],
    ["Yİ-ÜFE ile TÜFE arasındaki fark son bir yılda nasıl değişti?", ["ufe", "tufe"], "Yİ-ÜFE ile TÜFE makası nasıl değişti?"],
    ["Çekirdek C endeksi ile manşet TÜFE arasındaki ayrışma ne gösteriyor?", ["cekirdek_c", "tufe"], "C endeksi manşet TÜFE'den ne kadar ayrışıyor?"],
    ["Yıl sonu TÜFE beklentisi son 6 ayda nasıl değişti?", ["beklenti"], "Yıl sonu TÜFE beklentisi 6 ayda nasıl değişti?"],
  ],
  para: [
    ["Reel politika faizi beklentiye ve gerçekleşen enflasyona göre şu an kaç, son bir yılda nasıl değişti?", ["reel_faiz_bek"], "Reel politika faizi şu an kaç, nasıl değişti?"],
    ["TLREF ile politika faizi arasındaki fark son 3 ayda nasıl seyretti?", ["tlref"], "TLREF ile politika faizi farkı nasıl seyretti?"],
    ["TL mevduat faizi ile politika faizi arasındaki fark son dönemde nasıl değişti?", ["mevduat_faiz"], "Mevduat faizi ile politika faizi farkı nasıl?"],
    ["TCMB, Fed ve ECB politika faizleri son bir yılda nasıl değişti?", ["fed", "ecb"], "TCMB, Fed ve ECB faizleri bir yılda nasıl değişti?"],
    ["Brüt rezervler son üç ayda nasıl bir seyir izledi?", ["rezerv"], "Brüt rezervler son 3 ayda nasıl seyretti?"],
  ],
  piyasa: [
    ["USD/TL'nin son 30 günlük değişimi önceki aylarla karşılaştırıldığında nasıl?", ["usd"], "USD/TL'nin son 30 günü önceki aylardan farklı mı?"],
    ["BIST 100 son bir ayda DXY ve VIX ile birlikte nasıl hareket etti?", ["bist100", "dxy", "vix"], "BIST 100, DXY ve VIX son ayda nasıl hareket etti?"],
    ["Brent petroldeki son değişim enflasyon görünümü açısından ne ifade ediyor?", ["brent"], "Brent'teki değişim enflasyon için ne ifade ediyor?"],
    ["Altın fiyatları son 3 ayda nasıl seyretti, dolar endeksiyle ilişkisi nasıl?", ["altin", "dxy"], "Altın 3 ayda nasıl seyretti, DXY ile ilişkisi ne?"],
    ["ABD 10 yıllık tahvil faizi son bir ayda nasıl değişti?", ["abd10"], "ABD 10 yıllık faizi son ayda nasıl değişti?"],
    ["Dolar ve euro kurları bu ay nasıl değişti?", ["usd", "eur"], "Dolar ve euro kurları bu ay nasıl değişti?"],
  ],
  makro: [
    ["GSYH yıllık büyümesi son dört çeyrekte nasıl bir eğilim izledi?", ["gsyh_yillik"], "GSYH büyümesi son 4 çeyrekte nasıl seyretti?"],
    ["12 aylık cari açık son bir yılda nasıl değişti?", ["cari_12ay"], "12 aylık cari açık bir yılda nasıl değişti?"],
    ["İşsizlik oranı son bir yılda nasıl değişti?", ["issizlik"], "İşsizlik oranı bir yılda nasıl değişti?"],
    ["Büyüme, işsizlik ve enflasyon birlikte değerlendirildiğinde ekonomi nasıl bir görünümde?", ["gsyh_yillik", "issizlik", "tufe"], "Büyüme, işsizlik ve enflasyon birlikte ne söylüyor?"],
    ["ABD ve Euro Bölgesi'nde enflasyon son dönemde nasıl seyrediyor?", ["abd_tufe", "euro_tufe"], "ABD ve Euro Bölgesi enflasyonu nasıl seyrediyor?"],
    ["Sanayi üretimi son aylarda nasıl bir eğilim gösteriyor?", ["sanayi"], "Sanayi üretimi son aylarda nasıl bir eğilimde?"],
  ],
};

const takvimBilgi = (title) => {
  const x = TAKVIM_ONEM.find(([p]) => String(title).startsWith(p));
  return x ? { onem: x[1], kisa: x[2] } : { onem: 30, kisa: String(title).replace(/,.*$/, "").slice(0, 60) };
};

/**
 * Gündem ve öneri havuzlarını üretir (saf fonksiyon).
 * girdi: {
 *   kartlar: gösterge kartları (id, ad, kategori, frekansK, deger, uc, ...),
 *   mevcut: Set(katalogdaki gösterge kimlikleri) — asistanın yanıtlayabildiği seriler,
 *   yeniler: [{ id, t, deger, onceki_t, onceki_deger, ilk_cekim, resmiSaat }] — yeni açıklanan son gözlemler,
 *   takvim: [{ title, date }] (TÜİK yayım takvimi, saat 10:00),
 *   toplantilar: [{ banka, ad, zaman }] (gelecek merkez bankası toplantıları),
 *   kararlar: [{ banka, ad, tarih, baslik, yakalama }] (yakalanan karar metinleri, yeniden eskiye),
 *   beklentiler: { tufe: { "YYYY-AA": "%0,79" }, ppk: { toplanti: "YYYY-AA-GG", metin: "%36,00" } } (anket),
 *   now
 * }
 */
export function gundemOlustur({ kartlar = [], mevcut = new Set(), yeniler = [], takvim = [], toplantilar = [], kararlar = [], beklentiler = {}, now = new Date() }) {
  const bugun = trGun(now);
  const kart = new Map(kartlar.map((k) => [k.id, k]));
  const tufeBek = (t) => (beklentiler.tufe || {})[String(t).slice(0, 7)] || null;
  const oncekiAy = (gun) => new Date(Date.UTC(Number(gun.slice(0, 4)), Number(gun.slice(5, 7)) - 2, 1)).toISOString();
  const var_ = (ids) => ids.every((id) => mevcut.has(id) || kart.has(id));

  // --- yeni açıklanan veriler (karar vericiler için önem sırasıyla)
  const veriler = yeniler
    .filter((y) => kart.has(y.id) && ONEM[y.id] != null)
    .map((y) => {
      const k = kart.get(y.id);
      const donem = donemMetni(y.t, k.frekansK);
      const vs = veriSorusu(y.id, donem);
      return {
        tur: "veri", id: y.id, ad: k.kisaAd || k.ad, donem, gun: trGun(y.ilk_cekim),
        saat: y.resmiSaat || trSaat(y.ilk_cekim), saatTuru: y.resmiSaat ? "resmi" : "tespit",
        kaynak: k.kaynak || "TCMB EVDS", gercek: y.deger, onceki: y.onceki_deger, oncekiDonem: donemMetni(y.onceki_t, k.frekansK), beklenti: (y.id === "aylik_tufe" && tufeBek(y.t)) || null,
        onem: ONEM[y.id], kategori: vs ? vs[0] : oneriKategorisi(k.kategori), soru: vs ? vs[1] : `${k.ad} son açıklanan veride nasıl değişti?`, kisa: vs ? vs[2] : null,
      };
    })
    .sort((a, b) => b.onem - a.onem);

  // --- merkez bankası kararları (yakalanan metinler) ve toplantılar
  const sonKarar = (banka) => kararlar.find((k) => k.banka === banka && k.tarih);
  const kararOgeleri = ["TCMB", "Fed", "ECB"].map((b) => {
    const k = sonKarar(b);
    if (!k) return null;
    const yas = gunFarki(bugun, k.tarih);
    if (yas < 0 || yas > 10) return null;
    const soru = b === "TCMB" ? "Son iki PPK karar metni arasındaki farklar neler?"
      : b === "Fed" ? "Fed'in son kararının gelişmekte olan ekonomiler açısından önemi nedir?"
      : "ECB'nin son kararı ve karar metnindeki değişiklikler neler?";
    const kisa = b === "TCMB" ? "Son iki PPK metni arasındaki farklar neler?" : b === "Fed" ? "Fed kararı gelişmekte olan ülkeler için ne ifade ediyor?" : "ECB'nin son kararında neler değişti?";
    return { tur: "karar", banka: b, ad: { TCMB: "PPK faiz kararı", Fed: "Fed (FOMC) faiz kararı", ECB: "ECB faiz kararı" }[b], baslik: k.baslik || "", gun: k.tarih, saat: k.yakalama ? trSaat(k.yakalama) : "", saatTuru: "tespit", kaynak: b, onem: CB_ONEM[b], kategori: "para", soru, kisa, yas };
  }).filter(Boolean);

  const gelecek = [
    ...takvim.filter((c) => c.date >= bugun).map((c) => {
      const b = takvimBilgi(c.title);
      return { tur: "takvim", ad: b.kisa, uzunAd: c.title, gun: c.date, saat: "10:00", saatTuru: "resmi", kaynak: "TÜİK", onem: b.onem, at: `${c.date}T07:00:00Z`, ...(b.kisa === "TÜFE" && tufeBek(oncekiAy(c.date)) ? { beklenti: `aylık ${tufeBek(oncekiAy(c.date))}` } : {}) };
    }),
    ...toplantilar.filter((m) => Date.parse(m.zaman) > now.getTime() - 3 * 3600000).map((m) => ({
      tur: "toplanti", banka: m.banka, ad: m.ad, gun: trGun(m.zaman), saat: trSaat(m.zaman), saatTuru: "resmi", kaynak: m.banka, onem: CB_ONEM[m.banka] || 50, at: m.zaman, ...(m.banka === "TCMB" && beklentiler.ppk && beklentiler.ppk.toplanti === trGun(m.zaman) ? { beklenti: beklentiler.ppk.metin } : {}),
    })),
  ].sort((a, b) => a.at.localeCompare(b.at));
  for (const g of gelecek) {
    g.soru = g.tur === "toplanti"
      ? g.banka === "TCMB" ? "Son PPK toplantısından bu yana ekonomik görünüm nasıl değişti?"
        : g.banka === "Fed" ? "Fed toplantısı öncesinde ABD'de enflasyon, istihdam ve faizler nasıl seyrediyor?"
        : "ECB toplantısı öncesinde Euro Bölgesi enflasyonu ve faizler nasıl seyrediyor?"
      : `${g.ad} verisi açıklanmadan önce son eğilim ne gösteriyor?`;
    g.kisa = g.tur === "toplanti"
      ? g.banka === "TCMB" ? "Son PPK'dan bu yana görünüm nasıl değişti?" : g.banka === "Fed" ? "Fed öncesi ABD enflasyonu ve faizler nasıl?" : "ECB öncesi Euro Bölgesi enflasyonu nasıl?"
      : `${g.ad} öncesinde son eğilim ne gösteriyor?`;
    g.kategori = g.tur === "toplanti" ? "para" : g.ad === "TÜFE" || g.ad === "Yİ-ÜFE" ? "enflasyon" : "makro";
  }

  // --- gündem alanı: bugün açıklanan → bugün açıklanacak → dünkü gelişme → sıradaki önemli veri
  const bugunAciklanan = [
    ...veriler.filter((v) => v.gun === bugun),
    ...kararOgeleri.filter((k) => k.gun === bugun),
  ].sort((a, b) => b.onem - a.onem);
  const bugunAciklanacak = gelecek.filter((g) => g.gun === bugun && Date.parse(g.at) > now.getTime() - 15 * 60000)
    .filter((g) => !(g.tur === "toplanti" && bugunAciklanan.some((k) => k.tur === "karar" && k.banka === g.banka)))
    .sort((a, b) => b.onem - a.onem);
  const dun = [...veriler, ...kararOgeleri].filter((x) => gunFarki(bugun, x.gun) === 1 && x.onem >= 60).sort((a, b) => b.onem - a.onem);
  const onemliSonraki = gelecek.filter((g) => g.onem >= 55 && Date.parse(g.at) > now.getTime());
  const sonraki = onemliSonraki[0] || null;

  let gundem;
  if (bugunAciklanan.length) gundem = { baslik: "Bugün Açıklanan Veriler", tur: "aciklanan", ogeler: bugunAciklanan.slice(0, 4) };
  else if (bugunAciklanacak.length) gundem = { baslik: "Bugün Açıklanacak Veriler", tur: "aciklanacak", ogeler: bugunAciklanacak.slice(0, 4) };
  else if (dun.length) gundem = { baslik: "Öne Çıkan Gelişme", tur: "gelisme", ogeler: dun.slice(0, 2) };
  else if (sonraki) gundem = { baslik: "Sıradaki Önemli Veri", tur: "sonraki", ogeler: onemliSonraki.slice(0, 2) };
  else gundem = { baslik: "Sıradaki Önemli Veri", tur: "bos", ogeler: [] };
  if (gundem.tur !== "sonraki" && sonraki) gundem.sonraki = sonraki;
  // Olağan dışı seviyeler: her gün önemli göstergelerden biri (sakin günlerde widget'ta öne çıkar)
  const uclar = kartlar.filter((k) => k.uc && k.uc.tur !== "seri" && k.uc.metin && ONEM[k.id] != null).sort((a, b) => ONEM[b.id] - ONEM[a.id]).slice(0, 7);
  if (uclar.length) {
    const k = uclar[Math.floor(Date.parse(bugun) / 86400000) % uclar.length];
    gundem.dikkat = { tur: "uc", id: k.id, ad: KISA_AD[k.id] || k.kisaAd || k.ad, baslik: k.uc.metin, gercek: k.deger, gun: bugun, saat: "", kaynak: k.kaynak || "TCMB EVDS", soru: `${k.ad}: ${k.uc.metin}. Bu seviyeyi tarihsel bağlamı ve son eğilimiyle değerlendirir misin?` };
  }

  // --- soru havuzları (öncelik sırasıyla)
  const havuz = { enflasyon: [], para: [], piyasa: [], makro: [] };
  // soru: asistana giden tam soru; kisa: kartta tamamı görünen kısa biçim
  const ekle = (kat, soru, oncelik, neden, kisa) => {
    if (!havuz[kat] || !soru) return;
    if (havuz[kat].some((x) => x.soru === soru)) return;
    havuz[kat].push({ soru, kisa: kisa || soru, oncelik, ...(neden ? { neden } : {}) });
  };
  for (const v of veriler) {
    const yas = gunFarki(bugun, v.gun);
    if (yas <= 5) ekle(v.kategori, v.soru, 300 - yas * 20 + v.onem / 10, yas === 0 ? "bugün açıklandı" : "yeni açıklandı", v.kisa);
  }
  for (const k of kararOgeleri) ekle("para", k.soru, 280 - k.yas * 10 + k.onem / 10, "yeni karar", k.kisa);
  for (const g of gelecek) {
    const kalan = gunFarki(g.gun, bugun);
    if (g.tur === "toplanti" && kalan <= (g.banka === "TCMB" ? 14 : 7)) ekle("para", g.soru, 200 - kalan * 5 + g.onem / 10, `${g.banka} toplantısı yaklaşıyor`, g.kisa);
    if (g.tur === "takvim" && g.onem >= 55 && kalan <= 2) ekle(g.kategori, g.soru, 180 - kalan * 10, "yakında açıklanacak", g.kisa);
  }
  // Uç değerler: tarihsel bağlamına göre olağan dışı seviyeler
  // (kategori başına en fazla 2; karar vericiler için önemli göstergeler önce)
  const ucSay = {};
  for (const k of [...kartlar].sort((a, b) => (ONEM[b.id] || 20) - (ONEM[a.id] || 20))) {
    if (!k.uc || k.uc.tur === "seri" || !k.uc.metin) continue;
    const kat = oneriKategorisi(k.kategori);
    if ((ucSay[kat] = (ucSay[kat] || 0) + 1) > 2) continue;
    const kad = KISA_AD[k.id] || k.kisaAd || k.ad;
    ekle(kat, `${k.ad}: ${k.uc.metin}. Bu seviyeyi tarihsel bağlamı ve son eğilimiyle değerlendirir misin?`, 120 + (ONEM[k.id] || 20) / 5, "olağan dışı seviye",
      k.uc.kisa ? `${kad}: ${k.uc.kisa}. Nasıl yorumlanmalı?` : `${kad}: ${k.uc.metin}`);
  }
  for (const [kat, liste] of Object.entries(GENEL)) liste.forEach(([soru, gerek, kisa], i) => { if (var_(gerek)) ekle(kat, soru, 50 - i, null, kisa); });

  const oneriler = Object.fromEntries(Object.entries(havuz).map(([kat, l]) => [kat, l.sort((a, b) => b.oncelik - a.oncelik).slice(0, 6)]));
  return { olusturma: new Date(now).toISOString(), gundem, yeniler: Object.fromEntries(yeniler.map((y) => [y.id, y.ilk_cekim])), oneriler, kategoriler: KATEGORI_ADLARI };
}
