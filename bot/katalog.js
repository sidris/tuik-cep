// Veri Merkezi — merkezi gösterge kataloğu (Aşama 1-2)
//
// Her kayıt tek bir göstergeyi tanımlar. Kodlar EVDS kategori ağacından ve FRED'den alınmıştır;
// "katalog-dogrula.mjs" her kodu kaynağa sorarak doğrular (veri geliyor mu, son gözlem ne zaman).
// Doğrulanmamış kod kullanıcıya gösterilmez.
//
// Alanlar
//   id        kalıcı kimlik (favoriler, alarmlar bu kimliğe bağlı)
//   ad        Türkçe gösterge adı (kartta görünen)         kisa: widget/dar alan için
//   orijinal  kaynaktaki adı
//   kategori  para | enflasyon | beklenti | rezerv | piyasa | banka | faaliyet | dis | kamu |
//             mb (merkez bankaları) | kenf (küresel enflasyon/istihdam) | tahvil | doviz | risk | hisse | emtia | kfaaliyet
//   grup      tr | dunya
//   kaynak    evds | fred | tcmb (karar tablosu) | hesap (diğer serilerden hesaplanır)
//   uretici   orijinal veri üreticisi
//   kod       seri kodu (kaynağa göre)          formul: EVDS formülü (1 dönemlik %, 3 yıllık %)   units: FRED dönüşümü
//   birim     % | TL | $ | mlr $ | mn $ | endeks | bin | ...      olcek: gösterimde çarpan
//   frekans   g (günlük/iş günü) | h (haftalık) | a (aylık) | c (çeyreklik)
//   mevsim    ham | MA (mevsim etkisinden arındırılmış) | MTA (mevsim ve takvim)
//   degisim   puan (yüzde puan) | bp (baz puan) | yuzde | mutlak
//   varsayilan true ise Göstergeler ekranında ilk açılışta görünür; diğerleri katalogdan eklenir
//   lisans    serbest | kaynak-atıf | kısıtlı (açıklama)
//   baglanti  kaynak sayfası

const EVDS = (kod) => `https://evds3.tcmb.gov.tr/igmevdsms-dis/?series=${kod}`;
const FRED = (kod) => `https://fred.stlouisfed.org/series/${kod}`;

const e = (o) => ({ grup: "tr", kaynak: "evds", lisans: "serbest (TCMB EVDS, kaynak gösterilerek)", mevsim: "ham", ...o, baglanti: o.baglanti || EVDS(o.kod) });
const f = (o) => ({ grup: "dunya", kaynak: "fred", lisans: "serbest (FRED, kaynak gösterilerek)", mevsim: "ham", ...o, baglanti: o.baglanti || FRED(o.kod) });

export const KATALOG = [
  // ---------------------------------------------------------------- Türkiye · para politikası
  { id: "politika", ad: "Politika Faizi", kisa: "Politika faizi", orijinal: "Bir hafta vadeli repo ihale faiz oranı", kategori: "para", grup: "tr", kaynak: "tcmb", uretici: "TCMB", kod: "PPK kararları", birim: "%", frekans: "karar", degisim: "bp", varsayilan: true, lisans: "serbest", baglanti: "https://www.tcmb.gov.tr/wps/wcm/connect/TR/TCMB+TR/Main+Menu/Temel+Faaliyetler/Para+Politikasi/Merkez+Bankasi+Faiz+Oranlari/1+Hafta+Repo", not: "PPK karar metninden; BIS serisi yerine doğrudan TCMB kararı" },
  e({ id: "aofm", ad: "TCMB Ağırlıklı Ortalama Fonlama Maliyeti", kisa: "AOFM", orijinal: "TCMB Ağırlıklı Ortalama Fonlama Maliyeti", kategori: "para", uretici: "TCMB", kod: "TP.APIFON4", birim: "%", frekans: "g", degisim: "bp" }),
  e({ id: "bist_repo", ad: "BIST Gecelik Repo Faizi", kisa: "BIST O/N repo", orijinal: "Borsa İstanbul Gecelik Repo Ağırlıklı Ortalama Faiz Oranı", kategori: "para", uretici: "Borsa İstanbul", kod: "TP.AOFOBAP", birim: "%", frekans: "g", degisim: "bp" }),
  e({ id: "tlref", ad: "TLREF", kisa: "TLREF", orijinal: "BIST TLREF Türk Lirası Gecelik Referans Faiz Oranı", kategori: "para", uretici: "Borsa İstanbul", kod: "TP.BISTTLREF.ORAN", birim: "%", frekans: "g", degisim: "bp", varsayilan: true }),
  { id: "reel_faiz_bek", ad: "Reel Politika Faizi (Beklentiye Göre)", kisa: "Reel faiz (ex-ante)", kategori: "para", grup: "tr", kaynak: "hesap", uretici: "TCMB", kod: "TP.BISPOLFAIZ.TUR, TP.PKAUO.S01.E.U", birim: "%", frekans: "a", degisim: "puan", hesap: "((1 + politika faizi) / (1 + 12 ay sonrası TÜFE beklentisi) − 1) × 100; faiz ay sonu, beklenti aynı ayın anketi", lisans: "serbest" },
  { id: "reel_faiz_gerc", ad: "Reel Politika Faizi (Gerçekleşen Enflasyona Göre)", kisa: "Reel faiz (ex-post)", kategori: "para", grup: "tr", kaynak: "hesap", uretici: "TCMB, TÜİK", kod: "TP.BISPOLFAIZ.TUR, TP.TUKFIY2025.GENEL", birim: "%", frekans: "a", degisim: "puan", hesap: "((1 + politika faizi) / (1 + yıllık TÜFE) − 1) × 100; faiz ay sonu", lisans: "serbest" },
  { id: "tlref_fark", ad: "TLREF − Politika Faizi", kisa: "TLREF farkı", kategori: "para", grup: "tr", kaynak: "hesap", uretici: "Borsa İstanbul, TCMB", kod: "TLREF − politika faizi", birim: "bp", frekans: "g", degisim: "bp", hesap: "TP.BISTTLREF.ORAN − PPK kararı (gün sonu)", lisans: "serbest" },
  e({ id: "net_fonlama", ad: "TCMB Net Fonlama", kisa: "Net fonlama", orijinal: "TCMB Net Fonlama (A−B)", kategori: "rezerv", uretici: "TCMB", kod: "TP.APIFON3", birim: "mlr TL", olcek: 0.001, frekans: "g", degisim: "mutlak", not: "Açık piyasa işlemleri: fonlama − sterilizasyon" }),
  e({ id: "likidite", ad: "Bankacılık Sistemi Gün Başı Toplam Likidite", kisa: "TL likidite", orijinal: "Gün Başı Toplam Likidite", kategori: "rezerv", uretici: "TCMB", kod: "TP.PPIGBTL", birim: "mlr TL", olcek: 0.001, frekans: "g", degisim: "mutlak" }),

  // ---------------------------------------------------------------- Türkiye · enflasyon
  e({ id: "tufe", ad: "Yıllık TÜFE", kisa: "Yıllık TÜFE", orijinal: "Tüketici Fiyat Endeksi (2025=100) Genel", kategori: "enflasyon", uretici: "TÜİK", kod: "TP.TUKFIY2025.GENEL", formul: "3", birim: "%", frekans: "a", degisim: "puan", varsayilan: true }),
  e({ id: "aylik_tufe", ad: "Aylık TÜFE", kisa: "Aylık TÜFE", orijinal: "Tüketici Fiyat Endeksi Genel, aylık % değişim", kategori: "enflasyon", uretici: "TÜİK", kod: "TP.TUKFIY2025.GENEL", formul: "1", birim: "%", frekans: "a", degisim: "puan", varsayilan: true }),
  e({ id: "ufe", ad: "Yıllık Yİ-ÜFE", kisa: "Yıllık Yİ-ÜFE", orijinal: "Yurt İçi Üretici Fiyat Endeksi", kategori: "enflasyon", uretici: "TÜİK", kod: "TP.TUFE1YI.T1", formul: "3", birim: "%", frekans: "a", degisim: "puan", varsayilan: true }),
  e({ id: "aylik_ufe", ad: "Aylık Yİ-ÜFE", kisa: "Aylık Yİ-ÜFE", orijinal: "Yurt İçi Üretici Fiyat Endeksi, aylık % değişim", kategori: "enflasyon", uretici: "TÜİK", kod: "TP.TUFE1YI.T1", formul: "1", birim: "%", frekans: "a", degisim: "puan" }),
  e({ id: "cekirdek_b", ad: "Yıllık B Endeksi", kisa: "B çekirdek", orijinal: "B. İşlenmemiş gıda ürünleri, enerji, alkollü içkiler ve tütün ile altın hariç TÜFE", kategori: "enflasyon", uretici: "TÜİK", kod: "TP.FE25.OKTG03", formul: "3", birim: "%", frekans: "a", degisim: "puan" }),
  e({ id: "cekirdek_c", ad: "Yıllık C Endeksi", kisa: "C çekirdek", orijinal: "C. Enerji, gıda ve alkolsüz içecekler, alkollü içkiler ile tütün ürünleri ve altın hariç TÜFE", kategori: "enflasyon", uretici: "TÜİK", kod: "TP.FE25.OKTG04", formul: "3", birim: "%", frekans: "a", degisim: "puan", varsayilan: true }),
  e({ id: "hizmet", ad: "Yıllık Hizmet Enflasyonu", kisa: "Hizmet", orijinal: "Özel kapsamlı TÜFE: 3. Hizmet", kategori: "enflasyon", uretici: "TÜİK", kod: "TP.FE25.OKTG23", formul: "3", birim: "%", frekans: "a", degisim: "puan" }),
  e({ id: "temel_mal", ad: "Yıllık Temel Mal Enflasyonu", kisa: "Temel mal", orijinal: "Özel kapsamlı TÜFE: 2.3.1 Temel Mallar", kategori: "enflasyon", uretici: "TÜİK", kod: "TP.FE25.OKTG18", formul: "3", birim: "%", frekans: "a", degisim: "puan" }),
  e({ id: "gida", ad: "Yıllık Gıda Enflasyonu", kisa: "Gıda", orijinal: "Özel kapsamlı TÜFE: 2.2 Gıda ve Alkolsüz İçecekler", kategori: "enflasyon", uretici: "TÜİK", kod: "TP.FE25.OKTG10", formul: "3", birim: "%", frekans: "a", degisim: "puan" }),
  e({ id: "enerji", ad: "Yıllık Enerji Enflasyonu", kisa: "Enerji", orijinal: "Özel kapsamlı TÜFE: 2.1 Enerji", kategori: "enflasyon", uretici: "TÜİK", kod: "TP.FE25.OKTG09", formul: "3", birim: "%", frekans: "a", degisim: "puan" }),
  e({ id: "kira", ad: "Yıllık Kira Enflasyonu", kisa: "Kira", orijinal: "Özel kapsamlı TÜFE: 3.1 Kira", kategori: "enflasyon", uretici: "TÜİK", kod: "TP.FE25.OKTG24", formul: "3", birim: "%", frekans: "a", degisim: "puan" }),
  e({ id: "tufe_ma", ad: "Aylık TÜFE (Mevsimsellikten Arındırılmış)", kisa: "Aylık TÜFE (MA)", orijinal: "Tüketici Fiyat Endeksi - Genel (MA)", kategori: "enflasyon", uretici: "TCMB (TÜİK verisinden)", kod: "TP.TUKFIYARND.OKTG01", formul: "1", birim: "%", frekans: "a", mevsim: "MA", degisim: "puan" }),
  e({ id: "b_ma", ad: "Aylık B Endeksi (MA)", kisa: "Aylık B (MA)", orijinal: "B endeksi (MA)", kategori: "enflasyon", uretici: "TCMB (TÜİK verisinden)", kod: "TP.TUKFIYARND.OKTG03", formul: "1", birim: "%", frekans: "a", mevsim: "MA", degisim: "puan" }),
  e({ id: "c_ma", ad: "Aylık C Endeksi (MA)", kisa: "Aylık C (MA)", orijinal: "C endeksi (MA)", kategori: "enflasyon", uretici: "TCMB (TÜİK verisinden)", kod: "TP.TUKFIYARND.OKTG04", formul: "1", birim: "%", frekans: "a", mevsim: "MA", degisim: "puan" }),
  e({ id: "hizmet_ma", ad: "Aylık Hizmet Enflasyonu (MA)", kisa: "Hizmet (MA)", orijinal: "Hizmet (MA)", kategori: "enflasyon", uretici: "TCMB (TÜİK verisinden)", kod: "TP.TUKFIYARND.OKTG23", formul: "1", birim: "%", frekans: "a", mevsim: "MA", degisim: "puan" }),
  { id: "ana_egilim", ad: "Ana Eğilim (Yıllıklandırılmış)", kisa: "Ana eğilim", kategori: "enflasyon", grup: "tr", kaynak: "hesap", uretici: "TCMB Aylık Fiyat Gelişmeleri", kod: "Tablo 2: Ana Eğilim Göstergeleri, Ortalama", birim: "%", frekans: "a", mevsim: "MA", degisim: "puan", hesap: "TCMB Aylık Fiyat Gelişmeleri raporu Tablo 2'deki ana eğilim göstergeleri ortalamasının (B, C, SATRIM, medyan, oynak kalemler hariç, dinamik faktör modeli) 3 aylık ortalaması, yıllıklandırılmış: ((1 + a/100)^12 − 1) × 100", varsayilan: true, lisans: "serbest (TCMB, kaynak gösterilerek)", baglanti: "https://www.tcmb.gov.tr/wps/wcm/connect/tr/tcmb+tr/main+menu/yayinlar/raporlar/aylik+fiyat+gelismeleri", not: "Resmî rakam: TCMB Aylık Fiyat Gelişmeleri raporundaki Tablo 2 (mevsimsellikten arındırılmış, 3 aylık ortalama); rapor yayımlanınca otomatik okunur" },
  { id: "tufe_3a_yillik", ad: "3 Aylık Yıllıklandırılmış TÜFE (MA)", kisa: "3A yıllıklandırılmış", kategori: "enflasyon", grup: "tr", kaynak: "hesap", uretici: "TÜİK, TCMB", kod: "TP.TUKFIYARND.OKTG01", birim: "%", frekans: "a", mevsim: "MA", degisim: "puan", hesap: "((E_t / E_{t-3})^4 − 1) × 100, MA endeks", lisans: "serbest" },
  { id: "tufe_3a_ort", ad: "3 Aylık Ortalama Aylık TÜFE (MA)", kisa: "3A ortalama", kategori: "enflasyon", grup: "tr", kaynak: "hesap", uretici: "TÜİK, TCMB", kod: "TP.TUKFIYARND.OKTG01", birim: "%", frekans: "a", mevsim: "MA", degisim: "puan", hesap: "Son üç ayın MA aylık değişimlerinin ortalaması", lisans: "serbest" },

  // ---------------------------------------------------------------- Türkiye · beklentiler
  e({ id: "beklenti", ad: "Yıl Sonu TÜFE Beklentisi", kisa: "Yıl sonu beklenti", orijinal: "Cari Yıl Sonu Yıllık TÜFE Beklentisi", kategori: "beklenti", uretici: "TCMB Piyasa Katılımcıları Anketi", kod: "TP.PKAUO.S01.D.U", birim: "%", frekans: "a", degisim: "puan", varsayilan: true }),
  e({ id: "bek_gelecek_yil", ad: "Gelecek Yıl Sonu TÜFE Beklentisi", kisa: "Gelecek yıl sonu", orijinal: "Gelecek Yıl Sonu Yıllık TÜFE Beklentisi", kategori: "beklenti", uretici: "TCMB Piyasa Katılımcıları Anketi", kod: "TP.PKAUO.S01.I.U", birim: "%", frekans: "a", degisim: "puan" }),
  e({ id: "bek_12ay", ad: "12 Ay Sonrası TÜFE Beklentisi", kisa: "12 ay sonrası", orijinal: "12 Ay Sonrasının Yıllık TÜFE Beklentisi", kategori: "beklenti", uretici: "TCMB Piyasa Katılımcıları Anketi", kod: "TP.PKAUO.S01.E.U", birim: "%", frekans: "a", degisim: "puan" }),
  e({ id: "bek_24ay", ad: "24 Ay Sonrası TÜFE Beklentisi", kisa: "24 ay sonrası", orijinal: "24 Ay Sonrasının Yıllık TÜFE Beklentisi", kategori: "beklenti", uretici: "TCMB Piyasa Katılımcıları Anketi", kod: "TP.PKAUO.S01.F.U", birim: "%", frekans: "a", degisim: "puan" }),
  e({ id: "bek_faiz_ilk", ad: "İlk Toplantı Politika Faizi Beklentisi", kisa: "PPK beklentisi", orijinal: "İlk Toplantı İçin TCMB Politika Faiz Oranı Beklentisi", kategori: "beklenti", uretici: "TCMB Piyasa Katılımcıları Anketi", kod: "TP.PKAUO.S04.C.U", birim: "%", frekans: "a", degisim: "bp" }),
  e({ id: "bek_faiz_yilsonu", ad: "Yıl Sonu Politika Faizi Beklentisi", kisa: "Yıl sonu faiz bekl.", orijinal: "Cari Yıl Sonu TCMB Politika Faiz Oranı Beklentisi", kategori: "beklenti", uretici: "TCMB Piyasa Katılımcıları Anketi", kod: "TP.PKAUO.S04.H.U", birim: "%", frekans: "a", degisim: "bp" }),
  e({ id: "bek_pka_12", ad: "Piyasa Katılımcıları 12 Ay Sonrası Beklenti", kisa: "PKA 12 ay", orijinal: "Piyasa katılımcılarının 12 ay sonrası yıllık enflasyon beklentileri", kategori: "beklenti", uretici: "TCMB Sektörel Enflasyon Beklentileri", kod: "TP.ENFBEK.PKA12ENF", birim: "%", frekans: "a", degisim: "puan", varsayilan: true }),
  e({ id: "bek_reel_12", ad: "Reel Sektör 12 Ay Sonrası Beklenti", kisa: "Reel sektör 12 ay", orijinal: "Reel sektörün 12 ay sonrası yıllık enflasyon beklentileri", kategori: "beklenti", uretici: "TCMB Sektörel Enflasyon Beklentileri", kod: "TP.ENFBEK.IYA12ENF", birim: "%", frekans: "a", degisim: "puan", varsayilan: true }),
  e({ id: "bek_hane_12", ad: "Hanehalkı 12 Ay Sonrası Beklenti", kisa: "Hanehalkı 12 ay", orijinal: "Hanehalkının 12 ay sonrası yıllık enflasyon beklentileri", kategori: "beklenti", uretici: "TCMB Sektörel Enflasyon Beklentileri", kod: "TP.ENFBEK.HBA12ENF", birim: "%", frekans: "a", degisim: "puan", varsayilan: true }),

  // ---------------------------------------------------------------- Türkiye · rezervler
  e({ id: "rezerv", ad: "Brüt Uluslararası Rezervler", kisa: "Brüt rezerv", orijinal: "Merkez Bankası Rezervleri - Toplam", kategori: "rezerv", uretici: "TCMB", kod: "TP.AB.TOPLAM", birim: "mlr $", olcek: 0.001, frekans: "h", degisim: "mutlak", varsayilan: true }),
  e({ id: "rezerv_doviz", ad: "Brüt Döviz Rezervleri", kisa: "Döviz rezervi", orijinal: "Merkez Bankası Rezervleri - Döviz", kategori: "rezerv", uretici: "TCMB", kod: "TP.AB.C2", birim: "mlr $", olcek: 0.001, frekans: "h", degisim: "mutlak" }),
  e({ id: "rezerv_altin", ad: "Altın Rezervleri", kisa: "Altın rezervi", orijinal: "Merkez Bankası Rezervleri - Altın", kategori: "rezerv", uretici: "TCMB", kod: "TP.AB.C1", birim: "mlr $", olcek: 0.001, frekans: "h", degisim: "mutlak" }),
  e({ id: "resmi_rezerv", ad: "Resmi Rezerv Varlıkları", kisa: "Resmi rezerv", orijinal: "Uluslararası Rezervler ve Döviz Likiditesi: 1.1 Resmi Rezerv Varlıkları", kategori: "rezerv", uretici: "TCMB", kod: "TP.REZVARPD.K1", birim: "mlr $", olcek: 0.001, frekans: "a", degisim: "mutlak" }),

  // ---------------------------------------------------------------- Türkiye · finansal piyasalar
  e({ id: "usd", ad: "USD/TL", kisa: "USD/TL", orijinal: "(USD) ABD Doları (Döviz Alış)", kategori: "piyasa", uretici: "TCMB", kod: "TP.DK.USD.A.YTL", birim: "TL", frekans: "g", degisim: "yuzde", varsayilan: true }),
  e({ id: "eur", ad: "EUR/TL", kisa: "EUR/TL", orijinal: "(EUR) Euro (Döviz Alış)", kategori: "piyasa", uretici: "TCMB", kod: "TP.DK.EUR.A.YTL", birim: "TL", frekans: "g", degisim: "yuzde", varsayilan: true }),
  e({ id: "gbp", ad: "GBP/TL", kisa: "GBP/TL", orijinal: "(GBP) İngiliz Sterlini (Döviz Alış)", kategori: "piyasa", uretici: "TCMB", kod: "TP.DK.GBP.A.YTL", birim: "TL", frekans: "g", degisim: "yuzde" }),
  { id: "sepet", ad: "Döviz Sepeti (0,5 USD + 0,5 EUR)", kisa: "Sepet", kategori: "piyasa", grup: "tr", kaynak: "hesap", uretici: "TCMB", kod: "TP.DK.USD.A.YTL, TP.DK.EUR.A.YTL", birim: "TL", frekans: "g", degisim: "yuzde", hesap: "0,5 × USD/TL + 0,5 × EUR/TL (TCMB döviz alış)", lisans: "serbest" },
  e({ id: "reer", ad: "TÜFE Bazlı Reel Efektif Döviz Kuru", kisa: "REDK", orijinal: "TÜFE Bazlı Reel Efektif Döviz Kuru (2025=100)", kategori: "piyasa", uretici: "TCMB", kod: "TP.RK.T1.Y", birim: "endeks", frekans: "a", degisim: "yuzde", not: "Artış TL'nin reel değer kazanması" }),
  e({ id: "bist100", ad: "BIST 100", kisa: "BIST 100", orijinal: "(FİYAT) BİST 100 Endeks (XU100)", kategori: "piyasa", uretici: "Borsa İstanbul", kod: "TP.MK.F.BILESIK", birim: "endeks", frekans: "g", degisim: "yuzde", varsayilan: true }),
  e({ id: "bist_mali", ad: "BIST Mali Endeks", kisa: "BIST Mali", orijinal: "(FİYAT) BİST Mali Endeks (XUMAL)", kategori: "piyasa", uretici: "Borsa İstanbul", kod: "TP.MK.F.MALI", birim: "endeks", frekans: "g", degisim: "yuzde", not: "BIST Bankacılık (XBANK) EVDS'de yok; en yakın EVDS serisi Mali endeks" }),
  { id: "gram_altin", ad: "Gram Altın", kisa: "Gram altın", kategori: "piyasa", grup: "tr", kaynak: "hesap", uretici: "Borsa İstanbul, TCMB", kod: "TP.ALTINPIYASA.KAP03, TP.DK.USD.A.YTL", birim: "TL", frekans: "g", degisim: "yuzde", hesap: "Ons altın (USD, BİST kapanış) × USD/TL ÷ 31,1035", lisans: "serbest", not: "BİST TL/gr serisi (TP.ALTINPIYASA.KAP05) Ekim 2026'dan beri güncellenmiyor" },

  // ---------------------------------------------------------------- Türkiye · bankacılık ve finansal koşullar
  e({ id: "mevduat_faiz", ad: "TL Mevduat Faizi (Akım)", kisa: "Mevduat faizi", orijinal: "Toplam (TL Mevduat, Akım, %)", kategori: "banka", uretici: "TCMB", kod: "TP.TRY.MT06", birim: "%", frekans: "h", degisim: "bp", varsayilan: true }),
  e({ id: "ticari_faiz", ad: "TL Ticari Kredi Faizi", kisa: "Ticari kredi", orijinal: "Ticari Krediler (TL, Akım, %)", kategori: "banka", uretici: "TCMB", kod: "TP.KTF17", birim: "%", frekans: "h", degisim: "bp" }),
  e({ id: "ihtiyac_faiz", ad: "İhtiyaç Kredisi Faizi", kisa: "İhtiyaç kredisi", orijinal: "İhtiyaç Kredisi (TL, Akım, %)", kategori: "banka", uretici: "TCMB", kod: "TP.KTF10", birim: "%", frekans: "h", degisim: "bp" }),
  e({ id: "konut_faiz", ad: "Konut Kredisi Faizi", kisa: "Konut kredisi", orijinal: "Konut Kredisi (TL, Akım, %)", kategori: "banka", uretici: "TCMB", kod: "TP.KTF12", birim: "%", frekans: "h", degisim: "bp" }),
  e({ id: "tasit_faiz", ad: "Taşıt Kredisi Faizi", kisa: "Taşıt kredisi", orijinal: "Taşıt Kredisi (TL, Akım, %)", kategori: "banka", uretici: "TCMB", kod: "TP.KTF11", birim: "%", frekans: "h", degisim: "bp" }),
  e({ id: "kredi_buyume", ad: "Yıllık Kredi Büyümesi", kisa: "Kredi büyümesi", orijinal: "Toplam Yurt İçi Kredi Hacmi (Bankacılık Sektörü)", kategori: "banka", uretici: "TCMB", kod: "TP.KREHACBS.A1", formul: "3", birim: "%", frekans: "a", degisim: "puan" }),
  e({ id: "tl_mevduat", ad: "Toplam TL Mevduat", kisa: "TL mevduat", orijinal: "Bankacılık Sektörü Türk Lirası Mevduatı: Toplam", kategori: "banka", uretici: "TCMB", kod: "TP.HPBITABLO3.1", birim: "mlr TL", olcek: 0.000001, frekans: "h", degisim: "yuzde", not: "Kaynak birimi bin TL" }),
  e({ id: "kart_harcama", ad: "Kartlı Harcamalar (Haftalık)", kisa: "Kart harcaması", orijinal: "Banka Kartı ve Kredi Kartı Harcama Tutarı (Akım): Toplam", kategori: "banka", uretici: "TCMB, BKM", kod: "TP.KKHARTUT.KT1", birim: "mlr TL", olcek: 0.000001, frekans: "h", degisim: "yuzde", not: "Kaynak birimi bin TL" }),
  e({ id: "yabanci_portfoy", ad: "Yurt Dışı Yerleşikler Portföy Net Değişimi", kisa: "Yabancı portföy", orijinal: "Yurt Dışı Yerleşikler Menkul Kıymet Portföyü: 2. Net Değişim Genel Toplam", kategori: "banka", uretici: "TCMB", kod: "TP.MKNETHAR.M20", birim: "mn $", frekans: "h", degisim: "mutlak", not: "Fiyat ve kur etkisinden arındırılmış haftalık net alım/satım" }),

  // ---------------------------------------------------------------- Türkiye · iktisadi faaliyet
  e({ id: "gsyh_yillik", ad: "GSYH Yıllık Büyüme", kisa: "GSYH yıllık", orijinal: "GSYH (Harcama Yöntemiyle, Zincirlenmiş Endeks, 2009=100)", kategori: "faaliyet", uretici: "TÜİK", kod: "TP.GSYIH50.HY.B1GQ", formul: "3", birim: "%", frekans: "c", degisim: "puan", varsayilan: true, esli: "gsyh_ceyrek", not: "TÜİK'in manşet yıllık büyümesi: arındırılmamış zincirlenmiş endeksin bir önceki yılın aynı çeyreğine göre değişimi" }),
  e({ id: "gsyh_ceyrek", ad: "GSYH Çeyreklik Büyüme (MTA)", kisa: "GSYH çeyreklik", orijinal: "GSYH (Harcama Yöntemiyle, Mevsim ve Takvim Etkisinden Arındırılmış Zincirlenmiş Hacim Endeksi)", kategori: "faaliyet", uretici: "TÜİK", kod: "TP.GSYIH30.HY.B1GQ", formul: "1", birim: "%", frekans: "c", mevsim: "MTA", degisim: "puan", varsayilan: true, esli: "gsyh_yillik", not: "TÜİK'in açıkladığı çeyreklik büyüme: mevsim ve takvim etkisinden arındırılmış seriden önceki çeyreğe göre değişim" }),
  e({ id: "sanayi", ad: "Sanayi Üretimi (Aylık, MTA)", kisa: "Sanayi üretimi", orijinal: "Toplam Sanayi (Mevsim ve Takvim Etkisinden Arındırılmış)", kategori: "faaliyet", uretici: "TÜİK", kod: "TP.TSANAYMT2021.BCD", formul: "1", birim: "%", frekans: "a", mevsim: "MTA", degisim: "puan" }),
  e({ id: "kko", ad: "İmalat Sanayi KKO (MA)", kisa: "KKO", orijinal: "İmalat Sanayi Kapasite Kullanım Oranı (MA)", kategori: "faaliyet", uretici: "TCMB", kod: "TP.KKO.MA", birim: "%", frekans: "a", mevsim: "MA", degisim: "puan" }),
  e({ id: "rkge", ad: "Reel Kesim Güven Endeksi", kisa: "RKGE", orijinal: "Reel Kesim Güven Endeksi", kategori: "faaliyet", uretici: "TCMB", kod: "TP.GY1.N2", birim: "endeks", frekans: "a", degisim: "mutlak" }),
  e({ id: "tuketici_guven", ad: "Tüketici Güven Endeksi", kisa: "Tüketici güveni", orijinal: "Tüketici Güven Endeksi", kategori: "faaliyet", uretici: "TÜİK, TCMB", kod: "TP.TG2.Y01", birim: "endeks", frekans: "a", degisim: "mutlak" }),
  e({ id: "ekonomik_guven", ad: "Ekonomik Güven Endeksi", kisa: "Ekonomik güven", orijinal: "Ekonomik Güven Endeksi", kategori: "faaliyet", uretici: "TÜİK", kod: "TP.EKONGUV.EKGE", birim: "endeks", frekans: "a", degisim: "mutlak" }),
  e({ id: "perakende", ad: "Perakende Satış Hacmi (Yıllık, MTA)", kisa: "Perakende", orijinal: "Perakende ticaret (motorlu kara taşıtları hariç) (MA, TA)", kategori: "faaliyet", uretici: "TÜİK", kod: "TP.TICSATENDMTEA.G47", formul: "3", birim: "%", frekans: "a", mevsim: "MTA", degisim: "puan" }),
  e({ id: "issizlik", ad: "İşsizlik Oranı (MA)", kisa: "İşsizlik", orijinal: "İşsizlik oranı - Toplam (%, MA)", kategori: "faaliyet", uretici: "TÜİK", kod: "TP.MEA.TOPLAM.TIG08", birim: "%", frekans: "a", mevsim: "MA", degisim: "puan", varsayilan: true }),
  e({ id: "istihdam", ad: "İstihdam Oranı (MA)", kisa: "İstihdam", orijinal: "İstihdam oranı - Toplam (%, MA)", kategori: "faaliyet", uretici: "TÜİK", kod: "TP.MEA.TOPLAM.TIG07", birim: "%", frekans: "a", mevsim: "MA", degisim: "puan" }),
  e({ id: "kfe", ad: "Konut Fiyat Endeksi (Yıllık)", kisa: "KFE", orijinal: "Konut Fiyat Endeksi (KFE)", kategori: "faaliyet", uretici: "TCMB", kod: "TP.KFE.TR", formul: "3", birim: "%", frekans: "a", degisim: "puan" }),
  e({ id: "konut_satis", ad: "Konut Satışları", kisa: "Konut satışı", orijinal: "Türkiye Konut Toplam Satışlar", kategori: "faaliyet", uretici: "TÜİK", kod: "TP.AKONUTSAT1.KTRTOPLAM", birim: "adet", frekans: "a", degisim: "yuzde" }),

  // ---------------------------------------------------------------- Türkiye · dış denge ve kamu
  { id: "cari_12ay", ad: "12 Aylık Birikimli Cari Denge", kisa: "Cari (12 ay)", kategori: "dis", grup: "tr", kaynak: "hesap", uretici: "TCMB", kod: "TP.ODANA6.Q01", birim: "mlr $", frekans: "a", degisim: "mutlak", hesap: "Son 12 ayın toplamı", varsayilan: true, esli: "cari", lisans: "serbest" },
  e({ id: "cari", ad: "Cari İşlemler Dengesi", kisa: "Cari denge", orijinal: "Ödemeler Dengesi: 1. Cari İşlemler Hesabı", kategori: "dis", uretici: "TCMB", kod: "TP.ODANA6.Q01", birim: "mlr $", olcek: 0.001, frekans: "a", degisim: "mutlak", varsayilan: true, esli: "cari_12ay" }),
  e({ id: "cari_cekirdek", ad: "Altın ve Enerji Hariç Cari Denge", kisa: "Çekirdek cari", orijinal: "Altın ve Enerji Hariç Cari İşlemler Hesabı", kategori: "dis", uretici: "TCMB", kod: "TP.HARICCARIACIK.K10", birim: "mlr $", olcek: 0.001, frekans: "a", degisim: "mutlak" }),
  e({ id: "ihracat", ad: "İhracat", kisa: "İhracat", orijinal: "Genel Ticaret Sistemine Göre İhracat (BEC): Toplam", kategori: "dis", uretici: "TÜİK", kod: "TP.IHRACATBEC.9999", birim: "mlr $", olcek: 0.000001, frekans: "a", degisim: "yuzde", not: "Kaynak birimi bin $" }),
  e({ id: "ithalat", ad: "İthalat", kisa: "İthalat", orijinal: "Genel Ticaret Sistemine Göre İthalat (BEC): Toplam", kategori: "dis", uretici: "TÜİK", kod: "TP.ITHALATBEC.9999", birim: "mlr $", olcek: 0.000001, frekans: "a", degisim: "yuzde", not: "Kaynak birimi bin $" }),
  e({ id: "turizm", ad: "Turizm Geliri", kisa: "Turizm", orijinal: "Turizm Geliri", kategori: "dis", uretici: "TÜİK", kod: "TP.TURIZMGELGIT.GK178635", birim: "mlr $", olcek: 0.000001, frekans: "a", gecikme: 130, degisim: "yuzde", not: "Kaynak birimi bin $; yaklaşık 3 ay gecikmeli yayımlanır" }),
  e({ id: "butce", ad: "Genel Bütçe Dengesi", kisa: "Bütçe dengesi", orijinal: "5. Genel Bütçe Dengesi", kategori: "kamu", uretici: "Hazine ve Maliye Bakanlığı", kod: "TP.KB.GEN35", birim: "mlr TL", olcek: 0.000001, frekans: "a", degisim: "mutlak" }),
  e({ id: "faiz_disi", ad: "Genel Bütçe Faiz Dışı Denge", kisa: "Faiz dışı denge", orijinal: "4. Genel Bütçe Faiz Dışı Dengesi", kategori: "kamu", uretici: "Hazine ve Maliye Bakanlığı", kod: "TP.KB.GEN34", birim: "mlr TL", olcek: 0.000001, frekans: "a", degisim: "mutlak" }),

  // ---------------------------------------------------------------- Dünya · merkez bankaları
  f({ id: "fed", ad: "Fed Hedef Faiz Üst Bandı", kisa: "Fed üst bant", orijinal: "Federal Funds Target Range - Upper Limit", kategori: "mb", uretici: "Federal Reserve", kod: "DFEDTARU", birim: "%", frekans: "g", degisim: "bp", varsayilan: true }),
  f({ id: "fed_alt", ad: "Fed Hedef Faiz Alt Bandı", kisa: "Fed alt bant", orijinal: "Federal Funds Target Range - Lower Limit", kategori: "mb", uretici: "Federal Reserve", kod: "DFEDTARL", birim: "%", frekans: "g", degisim: "bp" }),
  f({ id: "effr", ad: "Efektif Federal Fon Oranı", kisa: "EFFR", orijinal: "Federal Funds Effective Rate", kategori: "mb", uretici: "New York Fed", kod: "EFFR", birim: "%", frekans: "g", degisim: "bp" }),
  f({ id: "ecb", ad: "ECB Mevduat Faizi", kisa: "ECB mevduat", orijinal: "ECB Deposit Facility Rate for Euro Area", kategori: "mb", uretici: "Avrupa Merkez Bankası", kod: "ECBDFR", birim: "%", frekans: "g", degisim: "bp", varsayilan: true }),
  ...[["GBR", "İngiltere Merkez Bankası Politika Faizi", "BoE"], ["JPN", "Japonya Merkez Bankası Politika Faizi", "BoJ"], ["CHN", "Çin Halk Bankası Politika Faizi", "PBoC"],
    ["CHE", "İsviçre Merkez Bankası Politika Faizi", "SNB"], ["CAN", "Kanada Merkez Bankası Politika Faizi", "BoC"], ["BRA", "Brezilya Politika Faizi", "BCB"],
    ["MEX", "Meksika Politika Faizi", "Banxico"], ["ZAF", "Güney Afrika Politika Faizi", "SARB"], ["IND", "Hindistan Politika Faizi", "RBI"],
    ["POL", "Polonya Politika Faizi", "NBP"], ["HUN", "Macaristan Politika Faizi", "MNB"], ["CZE", "Çekya Politika Faizi", "ČNB"],
    ["IDN", "Endonezya Politika Faizi", "BI"], ["KOR", "Güney Kore Politika Faizi", "BoK"]]
    .map(([c, ad, kisa]) => ({ id: `pf_${c.toLowerCase()}`, ad, kisa, orijinal: `Central bank policy rate (${c})`, kategori: "mb", grup: "dunya", kaynak: "evds", uretici: "BIS", kod: `TP.BISPOLFAIZ.${c}`, birim: "%", frekans: "a", degisim: "bp", gecikme: 130, mevsim: "ham", lisans: "serbest (BIS, EVDS üzerinden)", baglanti: EVDS(`TP.BISPOLFAIZ.${c}`), not: "BIS ay sonu değeri; birkaç ay gecikmeli olabilir" })),

  // ---------------------------------------------------------------- Dünya · enflasyon ve istihdam
  f({ id: "abd_tufe", ad: "ABD Yıllık TÜFE", kisa: "ABD TÜFE", orijinal: "Consumer Price Index for All Urban Consumers: All Items", kategori: "kenf", uretici: "BLS", kod: "CPIAUCSL", units: "pc1", birim: "%", frekans: "a", mevsim: "MA", degisim: "puan", varsayilan: true }),
  f({ id: "abd_tufe_aylik", ad: "ABD Aylık TÜFE", kisa: "ABD TÜFE aylık", orijinal: "CPI-U All Items, % change", kategori: "kenf", uretici: "BLS", kod: "CPIAUCSL", units: "pch", birim: "%", frekans: "a", mevsim: "MA", degisim: "puan" }),
  f({ id: "abd_cekirdek", ad: "ABD Çekirdek TÜFE (Yıllık)", kisa: "ABD çekirdek", orijinal: "CPI-U: All Items Less Food and Energy", kategori: "kenf", uretici: "BLS", kod: "CPILFESL", units: "pc1", birim: "%", frekans: "a", mevsim: "MA", degisim: "puan" }),
  f({ id: "abd_pce", ad: "ABD PCE Enflasyonu (Yıllık)", kisa: "ABD PCE", orijinal: "Personal Consumption Expenditures: Chain-type Price Index", kategori: "kenf", uretici: "BEA", kod: "PCEPI", units: "pc1", birim: "%", frekans: "a", mevsim: "MA", degisim: "puan" }),
  f({ id: "abd_cekirdek_pce", ad: "ABD Çekirdek PCE (Yıllık)", kisa: "ABD çekirdek PCE", orijinal: "PCE Excluding Food and Energy (Chain-Type Price Index)", kategori: "kenf", uretici: "BEA", kod: "PCEPILFE", units: "pc1", birim: "%", frekans: "a", mevsim: "MA", degisim: "puan" }),
  f({ id: "abd_istihdam", ad: "ABD Tarım Dışı İstihdam (Aylık Değişim)", kisa: "ABD NFP", orijinal: "All Employees, Total Nonfarm", kategori: "kenf", uretici: "BLS", kod: "PAYEMS", units: "chg", birim: "bin", frekans: "a", mevsim: "MA", degisim: "mutlak" }),
  f({ id: "abd_issizlik", ad: "ABD İşsizlik Oranı", kisa: "ABD işsizlik", orijinal: "Unemployment Rate", kategori: "kenf", uretici: "BLS", kod: "UNRATE", birim: "%", frekans: "a", mevsim: "MA", degisim: "puan" }),
  f({ id: "abd_basvuru", ad: "ABD Haftalık İşsizlik Başvuruları", kisa: "ABD başvurular", orijinal: "Initial Claims", kategori: "kenf", uretici: "ABD Çalışma Bakanlığı", kod: "ICSA", birim: "bin", olcek: 0.001, frekans: "h", mevsim: "MA", degisim: "yuzde" }),
  f({ id: "abd_ucret", ad: "ABD Ortalama Saatlik Kazanç (Yıllık)", kisa: "ABD ücretler", orijinal: "Average Hourly Earnings of All Employees, Total Private", kategori: "kenf", uretici: "BLS", kod: "CES0500000003", units: "pc1", birim: "%", frekans: "a", mevsim: "MA", degisim: "puan" }),
  f({ id: "euro_tufe", ad: "Euro Bölgesi HICP (Yıllık)", kisa: "Euro HICP", orijinal: "Harmonized Index of Consumer Prices: All Items for Euro area", kategori: "kenf", uretici: "Eurostat", kod: "CP0000EZ19M086NEST", units: "pc1", birim: "%", frekans: "a", degisim: "puan", varsayilan: true }),

  // ---------------------------------------------------------------- Dünya · tahvil piyasaları
  f({ id: "abd2", ad: "ABD 2Y Tahvil Faizi", kisa: "ABD 2Y", orijinal: "Market Yield on U.S. Treasury Securities at 2-Year Constant Maturity", kategori: "tahvil", uretici: "Federal Reserve", kod: "DGS2", birim: "%", frekans: "g", degisim: "bp" }),
  f({ id: "abd5", ad: "ABD 5Y Tahvil Faizi", kisa: "ABD 5Y", orijinal: "... 5-Year Constant Maturity", kategori: "tahvil", uretici: "Federal Reserve", kod: "DGS5", birim: "%", frekans: "g", degisim: "bp" }),
  f({ id: "abd10", ad: "ABD 10Y Tahvil Faizi", kisa: "ABD 10Y", orijinal: "... 10-Year Constant Maturity", kategori: "tahvil", uretici: "Federal Reserve", kod: "DGS10", birim: "%", frekans: "g", degisim: "bp", varsayilan: true }),
  f({ id: "abd30", ad: "ABD 30Y Tahvil Faizi", kisa: "ABD 30Y", orijinal: "... 30-Year Constant Maturity", kategori: "tahvil", uretici: "Federal Reserve", kod: "DGS30", birim: "%", frekans: "g", degisim: "bp" }),
  f({ id: "abd10_2", ad: "ABD 10Y − 2Y Faiz Farkı", kisa: "ABD 10Y-2Y", orijinal: "10-Year Treasury Constant Maturity Minus 2-Year", kategori: "tahvil", uretici: "St. Louis Fed", kod: "T10Y2Y", birim: "%", frekans: "g", degisim: "bp" }),
  f({ id: "abd10_reel", ad: "ABD 10Y Reel Faiz (TIPS)", kisa: "ABD 10Y reel", orijinal: "10-Year Treasury Inflation-Indexed Security, Constant Maturity", kategori: "tahvil", uretici: "Federal Reserve", kod: "DFII10", birim: "%", frekans: "g", degisim: "bp" }),
  f({ id: "abd_bep5", ad: "ABD 5Y Başabaş Enflasyon", kisa: "ABD BEI 5Y", orijinal: "5-Year Breakeven Inflation Rate", kategori: "tahvil", uretici: "St. Louis Fed", kod: "T5YIE", birim: "%", frekans: "g", degisim: "bp" }),
  f({ id: "abd_bep10", ad: "ABD 10Y Başabaş Enflasyon", kisa: "ABD BEI 10Y", orijinal: "10-Year Breakeven Inflation Rate", kategori: "tahvil", uretici: "St. Louis Fed", kod: "T10YIE", birim: "%", frekans: "g", degisim: "bp" }),
  f({ id: "de10", ad: "Almanya 10Y Tahvil Faizi (aylık)", kisa: "Almanya 10Y", orijinal: "Long-Term Government Bond Yields: 10-Year: Main for Germany", kategori: "tahvil", uretici: "OECD", kod: "IRLTLT01DEM156N", birim: "%", frekans: "a", degisim: "bp", not: "Aylık ortalama; günlük veri ücretsiz API'de yok" }),
  f({ id: "uk10", ad: "İngiltere 10Y Tahvil Faizi (aylık)", kisa: "İngiltere 10Y", orijinal: "Long-Term Government Bond Yields: 10-Year: Main for United Kingdom", kategori: "tahvil", uretici: "OECD", kod: "IRLTLT01GBM156N", birim: "%", frekans: "a", degisim: "bp" }),
  f({ id: "jp10", ad: "Japonya 10Y Tahvil Faizi (aylık)", kisa: "Japonya 10Y", orijinal: "Long-Term Government Bond Yields: 10-Year: Main for Japan", kategori: "tahvil", uretici: "OECD", kod: "IRLTLT01JPM156N", birim: "%", frekans: "a", degisim: "bp" }),

  // ---------------------------------------------------------------- Dünya · döviz ve risk
  f({ id: "eurusd", ad: "EUR/USD", kisa: "EUR/USD", orijinal: "U.S. Dollars to Euro Spot Exchange Rate", kategori: "doviz", uretici: "Federal Reserve (H.10)", kod: "DEXUSEU", gecikme: 14, birim: "", frekans: "g", degisim: "yuzde" }),
  f({ id: "gbpusd", ad: "GBP/USD", kisa: "GBP/USD", orijinal: "U.S. Dollars to U.K. Pound Sterling Spot Exchange Rate", kategori: "doviz", uretici: "Federal Reserve (H.10)", kod: "DEXUSUK", gecikme: 14, birim: "", frekans: "g", degisim: "yuzde" }),
  f({ id: "usdjpy", ad: "USD/JPY", kisa: "USD/JPY", orijinal: "Japanese Yen to U.S. Dollar Spot Exchange Rate", kategori: "doviz", uretici: "Federal Reserve (H.10)", kod: "DEXJPUS", gecikme: 14, birim: "", frekans: "g", degisim: "yuzde" }),
  f({ id: "usdcny", ad: "USD/CNY", kisa: "USD/CNY", orijinal: "Chinese Yuan Renminbi to U.S. Dollar Spot Exchange Rate", kategori: "doviz", uretici: "Federal Reserve (H.10)", kod: "DEXCHUS", gecikme: 14, birim: "", frekans: "g", degisim: "yuzde" }),
  { id: "dxy", ad: "ABD Doları Endeksi (DXY)", kisa: "DXY", orijinal: "ICE U.S. Dollar Index (DX-Y.NYB)", kategori: "doviz", grup: "dunya", kaynak: "yahoo", uretici: "ICE", kod: "DX-Y.NYB", birim: "endeks", frekans: "g", degisim: "yuzde", mevsim: "ham", varsayilan: true, lisans: "piyasa verisi (Yahoo Finance üzerinden, bilgi amaçlı)", baglanti: "https://finance.yahoo.com/quote/DX-Y.NYB/", not: "Doların 6 büyük para birimine (ağırlığı en yüksek euro) karşı değeri; günlük kapanış ve gün içi fiyat Yahoo Finance'ten" },
  f({ id: "genis_dolar", ad: "Fed Geniş Dolar Endeksi", kisa: "Geniş dolar", orijinal: "Nominal Broad U.S. Dollar Index", kategori: "doviz", uretici: "Federal Reserve", kod: "DTWEXBGS", gecikme: 14, birim: "endeks", frekans: "g", degisim: "yuzde", not: "Fed H.10 bülteniyle haftalık, yaklaşık bir hafta gecikmeli güncellenir" }),
  f({ id: "vix", ad: "VIX", kisa: "VIX", orijinal: "CBOE Volatility Index: VIX", kategori: "risk", uretici: "Cboe", kod: "VIXCLS", birim: "endeks", frekans: "g", degisim: "yuzde", varsayilan: true }),
  f({ id: "epu_kuresel", ad: "Küresel Ekonomik Politika Belirsizliği", kisa: "Küresel EPU", orijinal: "Global Economic Policy Uncertainty Index: Current Price Adjusted GDP", kategori: "risk", uretici: "Baker, Bloom ve Davis", kod: "GEPUCURRENT", birim: "endeks", frekans: "a", degisim: "yuzde" }),
  f({ id: "nfci", ad: "Chicago Fed Finansal Koşullar Endeksi", kisa: "NFCI", orijinal: "Chicago Fed National Financial Conditions Index", kategori: "risk", uretici: "Chicago Fed", kod: "NFCI", birim: "endeks", frekans: "h", degisim: "mutlak", yenidenTahmin: true, not: "Pozitif değer: ortalamadan sıkı koşullar" }),

  // ---------------------------------------------------------------- Dünya · hisse senetleri
  f({ id: "sp500", ad: "S&P 500", kisa: "S&P 500", orijinal: "S&P 500", kategori: "hisse", uretici: "S&P Dow Jones Indices", kod: "SP500", birim: "endeks", frekans: "g", degisim: "yuzde", lisans: "FRED'de serbest gösterim; ticari dağıtımı S&P lisansına tabi" }),
  f({ id: "nasdaq", ad: "Nasdaq Bileşik", kisa: "Nasdaq", orijinal: "NASDAQ Composite Index", kategori: "hisse", uretici: "Nasdaq", kod: "NASDAQCOM", birim: "endeks", frekans: "g", degisim: "yuzde" }),
  f({ id: "dow", ad: "Dow Jones Sanayi", kisa: "Dow Jones", orijinal: "Dow Jones Industrial Average", kategori: "hisse", uretici: "S&P Dow Jones Indices", kod: "DJIA", birim: "endeks", frekans: "g", degisim: "yuzde", lisans: "FRED'de serbest gösterim; ticari dağıtımı lisansa tabi" }),
  f({ id: "nikkei", ad: "Nikkei 225", kisa: "Nikkei", orijinal: "Nikkei Stock Average, Nikkei 225", kategori: "hisse", uretici: "Nikkei", kod: "NIKKEI225", birim: "endeks", frekans: "g", degisim: "yuzde" }),

  // ---------------------------------------------------------------- Dünya · emtia
  e({ id: "brent", ad: "Brent Petrol", kisa: "Brent", orijinal: "Avrupa Brent Petrol Spot FOB Fiyatı", kategori: "emtia", grup: "dunya", uretici: "EIA (TCMB EVDS üzerinden)", kod: "TP.BRENTPETROL.EUBP", birim: "$", frekans: "g", degisim: "yuzde", varsayilan: true, not: "Resmî seri EIA spot fiyatıdır (1-2 gün gecikmeli); kartın son değeri gün içinde ICE Brent vadeli anlık fiyatıyla güncellenir." }),
  f({ id: "wti", ad: "WTI Petrol", kisa: "WTI", orijinal: "Crude Oil Prices: West Texas Intermediate", kategori: "emtia", uretici: "EIA", kod: "DCOILWTICO", birim: "$", frekans: "g", degisim: "yuzde" }),
  e({ id: "altin", ad: "Ons Altın", kisa: "Ons altın", orijinal: "Altın - Kapanış Fiyatı - USD/ons (BİST)", kategori: "emtia", grup: "dunya", uretici: "Borsa İstanbul", kod: "TP.ALTINPIYASA.KAP03", birim: "$", frekans: "g", degisim: "yuzde", varsayilan: true }),
  f({ id: "bakir", ad: "Bakır", kisa: "Bakır", orijinal: "Global price of Copper", kategori: "emtia", uretici: "IMF", kod: "PCOPPUSDM", birim: "$/ton", frekans: "a", degisim: "yuzde" }),
  f({ id: "ttf", ad: "Avrupa Doğal Gazı", kisa: "AB doğal gaz", orijinal: "Global price of Natural gas, EU", kategori: "emtia", uretici: "IMF", kod: "PNGASEUUSDM", birim: "$/MMBtu", frekans: "a", degisim: "yuzde", not: "IMF aylık ortalama; günlük TTF lisanslı" }),
  f({ id: "henryhub", ad: "ABD Doğal Gazı (Henry Hub)", kisa: "ABD doğal gaz", orijinal: "Henry Hub Natural Gas Spot Price", kategori: "emtia", uretici: "EIA", kod: "DHHNGSP", birim: "$/MMBtu", frekans: "g", degisim: "yuzde" }),
  f({ id: "bugday", ad: "Buğday", kisa: "Buğday", orijinal: "Global price of Wheat", kategori: "emtia", uretici: "IMF", kod: "PWHEAMTUSDM", birim: "$/ton", frekans: "a", degisim: "yuzde" }),
  f({ id: "misir", ad: "Mısır", kisa: "Mısır", orijinal: "Global price of Corn", kategori: "emtia", uretici: "IMF", kod: "PMAIZMTUSDM", birim: "$/ton", frekans: "a", degisim: "yuzde" }),
  f({ id: "emtia_endeks", ad: "IMF Emtia Fiyat Endeksi", kisa: "Emtia endeksi", orijinal: "Global price index of All Commodities", kategori: "emtia", uretici: "IMF", kod: "PALLFNFINDEXM", birim: "endeks", frekans: "a", degisim: "yuzde" }),

  // ---------------------------------------------------------------- Dünya · ekonomik faaliyet
  f({ id: "abd_gsyh", ad: "ABD Büyümesi (Çeyreklik, Yıllıklandırılmış)", kisa: "ABD GSYH", orijinal: "Real Gross Domestic Product, Percent Change from Preceding Period, SAAR", kategori: "kfaaliyet", uretici: "BEA", kod: "A191RL1Q225SBEA", birim: "%", frekans: "c", mevsim: "MA", degisim: "puan" }),
  f({ id: "euro_gsyh", ad: "Euro Bölgesi Büyümesi (Yıllık)", kisa: "Euro GSYH", orijinal: "Real Gross Domestic Product for Euro area", kategori: "kfaaliyet", uretici: "Eurostat", kod: "CLVMNACSCAB1GQEA19", units: "pc1", birim: "%", frekans: "c", mevsim: "MA", degisim: "puan" }),
];

// Ücretsiz ve meşru bir API'den alınamayan ya da yöntem kararı gerektiren talepler
export const ERISILEMEYEN = [
  { ad: "Türkiye 5 yıllık CDS", neden: "lisans", aciklama: "S&P Global (IHS Markit) verisi; ücretsiz resmi kaynak yok" },
  { ad: "MOVE endeksi", neden: "lisans", aciklama: "ICE BofA; ücretli" },
  { ad: "DXY (ICE Dolar Endeksi)", neden: "lisans", aciklama: "ICE; yerine Fed Geniş Dolar Endeksi kullanılıyor" },
  { ad: "EMBI / EMBI+ spread", neden: "lisans", aciklama: "J.P. Morgan; ücretli" },
  { ad: "MSCI Dünya, MSCI GOÜ", neden: "lisans", aciklama: "MSCI; ücretli" },
  { ad: "Euro Stoxx 50, DAX", neden: "lisans", aciklama: "STOXX/Deutsche Börse; ücretsiz API yok" },
  { ad: "PMI'lar (İSO, Euro Bölgesi, Çin, küresel), ISM", neden: "lisans", aciklama: "S&P Global ve ISM; yalnızca basın bültenindeki manşet okunabilir, seri olarak dağıtılamaz" },
  { ad: "Piyasa beklenti anketleri (Bloomberg/Reuters konsensüs)", neden: "lisans", aciklama: "Türkiye için TCMB Piyasa Katılımcıları Anketi kullanılabilir; diğerlerinde alan gizlenir" },
  { ad: "BIST Bankacılık (XBANK)", neden: "kaynak", aciklama: "EVDS'de yok; Borsa İstanbul verisi lisanslı. Yerine BIST Mali endeks" },
  { ad: "Türkiye 2Y, 5Y ve 10Y gösterge tahvil faizi", neden: "yöntem", aciklama: "EVDS'de yalnızca kıymet (ISIN) bazında var; gösterge kıymet seçim yöntemi belirlenmeli. FRED'de Türkiye 10Y serisi yok" },
  { ad: "TCMB gecelik borç verme / borçlanma faizi", neden: "kaynak", aciklama: "EVDS'de bulunamadı; PPK karar metninden alınabilir (politika faiziyle aynı yöntem)" },
  { ad: "Net rezerv, swap hariç net rezerv", neden: "yöntem", aciklama: "Resmi seri yok; analitik bilançodan piyasa yöntemiyle hesaplanır. Yöntem açıkça yazılarak eklenebilir" },
  { ad: "Atıl işgücü oranı", neden: "kaynak", aciklama: "EVDS işgücü grubunda yok; TÜİK veri portalı API'si yok" },
  { ad: "Hazine nakit dengesi", neden: "kaynak", aciklama: "EVDS'de genel bütçe nakit dengesi var (TP.KB.GEN39); Hazine nakit dengesi HMB sitesinde tablo olarak yayımlanıyor" },
  { ad: "Euro Bölgesi çekirdek HICP ve işsizlik", neden: "kaynak", aciklama: "FRED'deki OECD serileri güncel değil; ECB Data Portal API'si (ücretsiz) ile eklenebilir" },
  { ad: "Çin ve İngiltere TÜFE", neden: "kaynak", aciklama: "FRED'deki OECD MEI serileri 2025'te durdu; ulusal istatistik kurumlarının API'si veya IMF ile eklenebilir" },
  { ad: "Kur korumalı mevduat", neden: "sona erdi", aciklama: "Uygulama sona erdi, seri Temmuz 2026'da sıfırlandı; yalnızca tarihsel sorgularda kullanılabilir (TP.KKM.K4)" },
  { ad: "Çin ÜFE ve çeyreklik büyüme, Euro Bölgesi PMI", neden: "kaynak", aciklama: "Ücretsiz ve güncel bir API serisi bulunamadı" },
  { ad: "Küresel tedarik zinciri baskı endeksi (GSCPI)", neden: "kaynak", aciklama: "New York Fed sitesinde ücretsiz dosya; API yok, aylık indirilerek eklenebilir" },
  { ad: "FAO Gıda Fiyat Endeksi", neden: "kaynak", aciklama: "FAO sitesinde ücretsiz dosya; aylık indirilerek eklenebilir" },
  { ad: "Jeopolitik risk endeksi", neden: "kaynak", aciklama: "Caldara-Iacoviello sitesinde ücretsiz dosya; aylık indirilerek eklenebilir" },
  { ad: "ABD tüketici güveni (Michigan, Conference Board)", neden: "lisans", aciklama: "Michigan FRED'de var ama telif kısıtlı; Conference Board ücretli" },
];

export const KATEGORILER = {
  para: "Para politikası", enflasyon: "Enflasyon", beklenti: "Beklentiler", rezerv: "Rezervler ve likidite", piyasa: "Finansal piyasalar",
  banka: "Bankacılık", faaliyet: "İktisadi faaliyet", dis: "Dış denge", kamu: "Kamu maliyesi",
  mb: "Merkez bankaları", kenf: "Enflasyon ve istihdam", tahvil: "Tahvil piyasaları", doviz: "Döviz", risk: "Risk göstergeleri",
  hisse: "Hisse senetleri", emtia: "Emtia", kfaaliyet: "Ekonomik faaliyet",
};
