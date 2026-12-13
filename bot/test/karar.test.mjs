import assert from "node:assert/strict";
import { htmlMetin, kes, rssOgeleri, KAYNAK, farklar, kararIsle, kararlar, kararTelegram, ozetKayit } from "../karar.js";
import { kararKontrol } from "../worker.js";

// Bellek içi KV
const kv = () => { const m = new Map(); return { get: async (k) => m.get(k) ?? null, put: async (k, v) => { m.set(k, v); }, delete: async (k) => { m.delete(k); }, _m: m }; };

const fedRss = `<?xml version="1.0"?><rss><channel>
<item><title>Minutes of the Federal Open Market Committee, October 28-29, 2026</title><link><![CDATA[https://www.federalreserve.gov/newsevents/pressreleases/monetary20261119a.htm]]></link><category>Monetary Policy</category><pubDate><![CDATA[Wed, 19 Nov 2026 19:00:00 GMT]]></pubDate></item>
<item><title>Federal Reserve issues FOMC statement</title><link><![CDATA[https://www.federalreserve.gov/newsevents/pressreleases/monetary20261209a.htm]]></link><guid><![CDATA[x]]></guid><description><![CDATA[Federal Reserve issues FOMC statement]]></description><category>Monetary Policy</category><pubDate><![CDATA[Wed, 09 Dec 2026 19:00:00 GMT]]></pubDate></item>
<item><title>Federal Reserve issues FOMC statement</title><link><![CDATA[https://www.federalreserve.gov/newsevents/pressreleases/monetary20261029a.htm]]></link><category>Monetary Policy</category><pubDate><![CDATA[Wed, 29 Oct 2026 18:00:00 GMT]]></pubDate></item>
</channel></rss>`;
const fedHtml = (oran, cumle) => `<html><head><script>var x=1;</script></head><body><nav>Home About</nav>
<div id="article"><p class="article__time">December 09, 2026</p><h3 class="title">Federal Reserve issues FOMC statement</h3>
<p>For release at 2:00 p.m. EST</p><p>Share</p><!-- x --><p>--></p>
<p>The Federal Open Market Committee approved the following statement for release by an 11-1 vote:</p>
<p>Recent indicators suggest that economic activity has been expanding at a moderate pace. ${cumle}</p>
<p>The Committee seeks to achieve maximum employment and inflation at the rate of 2 percent over the longer run. In support of its goals, the Committee decided to lower the target range for the federal funds rate by 1/4 percentage point to ${oran} percent.</p>
<p>In assessing the appropriate stance of monetary policy, the Committee will continue to monitor the implications of incoming information for the economic outlook.</p>
<p>For media inquiries, please email media@frb.gov or call 202-452-2955.</p><p>Implementation Note issued December 09, 2026</p></div>
<footer>Last Update: December 09, 2026</footer></body></html>`;

const ecbRss = `<rss><channel><item><title>Monetary policy decisions</title><link>https://www.ecb.europa.eu/press/pr/date/2026/html/ecb.mp261217~abc.en.html</link><pubDate>Thu, 17 Dec 2026 13:15:00 +0100</pubDate></item>
<item><title>ECB publishes supervisory banking statistics</title><link>https://www.ecb.europa.eu/x.html</link><pubDate>Wed, 16 Dec 2026 09:00:00 +0100</pubDate></item></channel></rss>`;
const ecbRssKararsiz = `<rss><channel><item><title>Frank Elderson: Interview with Milano Finanza</title><link>https://www.ecb.europa.eu/y.html</link><pubDate>Thu, 10 Dec 2026 08:00:00 +0100</pubDate></item></channel></rss>`;
const ecbInclude = ` <dt isoDate="2026-10-29"><div class="date">29 October 2026</div></dt><dd><div class="title"><a href="/press/pr/date/2026/html/ecb.mp261029~9a493adf17.en.html" >Monetary policy decisions</a></div><div class="ecb-langSelector"><a href="/press/pr/date/2026/html/ecb.mp261029~9a493adf17.de.html">DE</a></div></dd>
 <dt isoDate="2026-09-10"><div class="date">10 September 2026</div></dt><dd><div class="title"><a href="/press/pr/date/2026/html/ecb.is260910~1.en.html" >Press conference</a></div></dd>
 <dt isoDate="2026-09-10"><div class="date">10 September 2026</div></dt><dd><div class="title"><a href="/press/pr/date/2026/html/ecb.mp260910~2.en.html" >Monetary policy decisions</a></div></dd>`;
const ecbHtml = `<html><body><header>ECB menu</header><main><div class="title"><h1>Monetary policy decisions</h1></div><p class="ecb-publicationDate">17 December 2026</p>
<div class="section"><p>The Governing Council today decided to keep the three key ECB interest rates unchanged. Inflation is currently at around the 2% medium-term target.</p>
<p>The interest rates on the deposit facility, the main refinancing operations and the marginal lending facility will remain unchanged at 2.00%, 2.15% and 2.40% respectively.</p>
<p>The Governing Council is determined to ensure that inflation stabilises sustainably at its 2% medium-term target.</p>
<p>The President of the ECB will comment on the considerations underlying these decisions at the press conference starting at 14:45 CET today.</p>
<p>For media queries, please contact Press Office.</p></div></main><footer>Copyright</footer></body></html>`;

const tcmbAna = `<html><body><a class="nav-mega-link" href="/wps/wcm/connect/tr/tcmb+tr/main+menu/temel+faaliyetler/para+politikasi/ppk">Tüm PPK Kararları</a>
<div class="banner"><a href="/wps/wcm/connect/tr/tcmb+tr/main+menu/duyurular/basin/2026/duy2026-53"><div class="banner-title">Para Politikası Kurulu Toplantı Kararı</div>
<p class="banner-text">Para Politikası Kurulu (Kurul), politika faizi olan bir hafta vadeli repo ihale faiz oranının yüzde 36’da sabit tutulmasına karar vermiştir. Kurul ayrıca, Merkez Bankası gecelik vadede borç verme faiz oranını yüzde 39’da, gecelik vadede borçlanma faiz oranını ise yüzde 34,5’te sabit tutmuştur.</p></a></div></body></html>`;
const tcmbDuyuru = `<html><body><nav>Ana Sayfa</nav><p>Faiz Oranlarına İlişkin Basın Duyurusu (2026-53)</p><p>Sayı: 2026-53</p><p>10 Aralık 2026</p><h2>Faiz Oranlarına İlişkin Basın Duyurusu</h2>
<p>Toplantıya Katılan Kurul Üyeleri</p><p>Yaşar Fatih Karahan (Başkan), Hatice Karahan.</p>
<p>Para Politikası Kurulu (Kurul), politika faizi olan bir hafta vadeli repo ihale faiz oranının yüzde 36’da sabit tutulmasına karar vermiştir.</p>
<p>Öncü veriler, aralık ayında ana eğilimin gerilemeye devam ettiğine işaret etmektedir. Talep koşulları dezenflasyonist etkisini sürdürmektedir.</p>
<p>Kurul, fiyat istikrarı amacı doğrultusunda tüm politika araçlarını etkin bir şekilde kullanacaktır.</p>
<p>Para Politikası Kurulu Toplantı Özeti beş iş günü içinde yayımlanacaktır.</p>
<p>Faiz Oranlarına İlişkin Basın Duyurusu (2026-53)</p><p>Erişilebilirlik Menüsü</p></body></html>`;

// HTML → metin, RSS, kesme
assert.equal(htmlMetin("<p>A &amp; B&#39;s</p><script>x</script><p>C&nbsp;D</p>"), "A & B's\nC D");
const r = rssOgeleri(fedRss);
assert.equal(r.length, 3);
assert.equal(r[1].baslik, "Federal Reserve issues FOMC statement");
assert.equal(r[1].tarih.slice(0, 10), "2026-12-09");
assert.equal(kes("a\nBAŞ x y z\n" + "q".repeat(60) + "\nSON\nw", [/^BAŞ/m], [/^SON/m]), "BAŞ x y z\n" + "q".repeat(60));

// Kaynaklar
const sayfalar = {
  "https://www.federalreserve.gov/feeds/press_monetary.xml": fedRss,
  "https://www.federalreserve.gov/newsevents/pressreleases/monetary20261209a.htm": fedHtml("3.25-3.50", "Job gains have slowed this year, and the unemployment rate has edged up."),
  "https://www.federalreserve.gov/newsevents/pressreleases/monetary20261029a.htm": fedHtml("3.50-3.75", "Job gains have remained solid, and the unemployment rate has stayed low."),
  "https://www.ecb.europa.eu/rss/press.html": ecbRss,
  "https://www.ecb.europa.eu/press/pr/date/2026/html/ecb.mp261217~abc.en.html": ecbHtml,
  "https://www.tcmb.gov.tr/": tcmbAna,
  "https://www.tcmb.gov.tr/wps/wcm/connect/tr/tcmb+tr/main+menu/duyurular/basin/2026/duy2026-53": tcmbDuyuru,
  "https://www.ecb.europa.eu/press/govcdec/mopo/2026/html/index_include.en.html": ecbInclude,
  "https://www.ecb.europa.eu/press/pr/date/2026/html/ecb.mp261029~9a493adf17.en.html": ecbHtml.replace("17 December", "29 October"),
};
let geminiIstek = null;
const ff = async (u, o) => {
  u = String(u);
  if (u.includes("generativelanguage")) {
    geminiIstek = JSON.parse(o.body).contents[0].parts[0].text;
    return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify({ baslik: "Fed politika faizini %3,25–3,50 aralığına indirdi", faiz: "%3,25–3,50", yon: "indirim", ozet: "Komite faiz aralığını 25 baz puan indirdi.", one_cikanlar: ["Bir üye 50 baz puanlık indirimi tercih etti"], degisen_ifadeler: [{ once: "istihdam artışı güçlü kaldı", simdi: "istihdam artışı bu yıl yavaşladı" }] }) }] } }] });
  }
  if (sayfalar[u] != null) return new Response(sayfalar[u]);
  return new Response("yok", { status: 404 });
};

const fl = await KAYNAK.Fed.liste(ff);
assert.equal(fl.length, 2);
const fm = KAYNAK.Fed.metin(sayfalar[fl[0].url]);
assert.ok(fm.startsWith("The Federal Open Market Committee approved the following statement for release by an 11-1 vote:\nRecent indicators"), fm.slice(0, 120));
assert.ok(fm.includes("3.25-3.50") && !fm.includes("media@frb") && !fm.includes("Implementation Note"));
assert.match(KAYNAK.Fed.oy(sayfalar[fl[0].url]), /11-1 vote/);
const em = KAYNAK.ECB.metin(ecbHtml);
assert.ok(em.startsWith("The Governing Council today decided") && em.includes("2.00%") && !em.includes("press conference"));
const tl = await KAYNAK.TCMB.liste(ff);
assert.equal(tl.length, 1);
assert.ok(tl[0].url.endsWith("/duy2026-53"));
assert.equal(KAYNAK.TCMB.tarih(tcmbDuyuru), "2026-12-10");
const tm = KAYNAK.TCMB.metin(tcmbDuyuru);
assert.ok(tm.startsWith("Para Politikası Kurulu (Kurul)") && tm.includes("yüzde 36") && tm.includes("beş iş günü") && !tm.includes("Erişilebilirlik") && !tm.includes("(2026-53)"), tm);
// ECB: RSS'te karar yoksa yıllık listeden en yenisi
const ffEcbEski = async (u, o) => (String(u).endsWith("/rss/press.html") ? new Response(ecbRssKararsiz) : ff(u, o));
const el = await KAYNAK.ECB.liste(ffEcbEski, new Date("2026-12-13T00:00:00Z"));
assert.deepEqual(el.map((x) => x.tarih), ["2026-10-29", "2026-09-10"]);
const el2 = await KAYNAK.ECB.liste(ff, new Date("2026-12-17T14:00:00Z"));
assert.equal(el2[0].tarih, "2026-12-17");
const { sonKarar } = await import("../karar.js");
const sk = await sonKarar("TCMB", { fetchFn: ff });
assert.equal(sk.tarih, "2026-12-10");
const ske = await sonKarar("ECB", { fetchFn: ffEcbEski, now: new Date("2026-12-13T00:00:00Z") });
assert.equal(ske.tarih, "2026-10-29");

// Fark: değişen cümle yakalanır, aynı cümleler sayılmaz
const f = farklar(KAYNAK.Fed.metin(sayfalar["https://www.federalreserve.gov/newsevents/pressreleases/monetary20261029a.htm"]), fm);
assert.ok(f.eklenen.some((x) => /slowed/.test(x)) && f.cikan.some((x) => /remained solid/.test(x)));
assert.ok(f.ayni >= 2);

// Akış: ilk kayıt (karşılaştırmasız), sonra yeni karar → fark ve özet
const env = { CHAT: kv(), GEMINI_API_KEY: "g" };
// Önce eski Fed kararını kayda al (RSS'te yalnızca Ekim varmış gibi)
const ffEski = async (u, o) => (String(u).endsWith("press_monetary.xml") ? new Response(fedRss.replace(/<item><title>Federal Reserve issues FOMC statement<\/title><link><!\[CDATA\[[^\]]*monetary20261209a[\s\S]*?<\/item>/, "")) : ff(u, o));
const r1 = await kararIsle(env, "Fed", { fetchFn: ffEski, now: new Date("2026-10-29T19:00:00Z") });
assert.equal(r1.durum, "kaydedildi");
assert.ok(!geminiIstek.includes("slowed") && geminiIstek.includes("(önceki metin yok)"));
let bildirilen = null;
const r2 = await kararIsle(env, "Fed", { fetchFn: ff, now: new Date("2026-12-09T19:05:00Z"), bildir: async (k) => { bildirilen = k; } });
assert.equal(r2.durum, "bildirildi");
assert.ok(geminiIstek.includes("EKLENEN CÜMLELER:\n- ") && geminiIstek.includes("slowed") && geminiIstek.includes("OY DAĞILIMI"));
assert.equal(bildirilen.degisen_ifadeler.length, 1);
assert.equal(bildirilen.fark_sayisi.eklenen >= 1, true);
const r3 = await kararIsle(env, "Fed", { fetchFn: ff, now: new Date("2026-12-09T19:10:00Z"), bildir: async () => { throw new Error("tekrar bildirilmemeli"); } });
assert.equal(r3.durum, "zaten kayıtlı");
const l = await kararlar(env);
assert.equal(l[0].id, "Fed-2026-12-09");
assert.ok(!("metin" in ozetKayit(l[0])) && ozetKayit(l[0]).metin_uzunluk > 200);
assert.match(kararTelegram(l[0]), /^🏛 Fed \(FOMC\) kararı\nFed politika faizini[\s\S]*istihdam artışı güçlü kaldı → istihdam artışı bu yıl yavaşladı[\s\S]*Kaynak: https/);
// Sayfa güncellenmemişse (beklenen tarihten eski karar) bekler
const r4 = await kararIsle({ CHAT: kv(), GEMINI_API_KEY: "g" }, "Fed", { fetchFn: ffEski, beklenenTarih: "2026-12-09" });
assert.equal(r4.durum, "sayfa henüz güncellenmedi");
// Gemini çökerse yine kaydedilir, tam metin korunur
const envG = { CHAT: kv(), GEMINI_API_KEY: "g" };
const ffHata = async (u, o) => (String(u).includes("generativelanguage") ? new Response("x", { status: 500 }) : ff(u, o));
const r5 = await kararIsle(envG, "ECB", { fetchFn: ffHata });
assert.equal(r5.durum, "kaydedildi");
assert.ok((await kararlar(envG))[0].hata && (await kararlar(envG))[0].metin.includes("2.00%"));

// Zamanlama: ECB toplantısı 17 Aralık 13:15 UTC; pencere dışında hiçbir şey yapılmaz, içinde bir kez bildirilir
const envK = { CHAT: kv(), GEMINI_API_KEY: "g", EXPO_PUSH_TOKENS: "", ALLOWED_TG_IDS: "" };
const once = await kararKontrol(envK, new Date("2026-12-17T13:00:00Z"), { fetchFn: ff });
assert.equal(once.durum, "şu an karar penceresi yok");
globalThis.fetch = ff;
const k1 = await kararKontrol(envK, new Date("2026-12-17T13:20:00Z"), { fetchFn: ff });
assert.equal(k1[0].banka, "ECB");
assert.equal(k1[0].durum, "bildirildi", JSON.stringify(k1));
const k2 = await kararKontrol(envK, new Date("2026-12-17T13:25:00Z"), { fetchFn: ff });
assert.equal(k2[0].durum, "zaten bildirildi");
const inbox = JSON.parse((await envK.CHAT.get("bildirimler-v1")) || "[]");
assert.ok(inbox.some((e) => e.tur === "karar" && e.veri && e.veri.id === "ECB-2026-12-17"));
console.log("Karar metni testleri geçti: Fed, ECB, TCMB çıkarma, fark, özet, zamanlama");

// Kaçırma uyarısı: açıklamadan 1 saat sonra metin hâlâ yoksa bir kez bildirilir
{
  const envU = { CHAT: kv(), GEMINI_API_KEY: "g", EXPO_PUSH_TOKENS: "ExponentPushToken[a]", ALLOWED_TG_IDS: "1", TELEGRAM_BOT_TOKEN: "t" };
  const giden = [];
  const ffBos = async (u, o) => {
    u = String(u);
    if (u.includes("exp.host") || u.includes("api.telegram.org")) { giden.push(u); return Response.json({ ok: true, data: [] }); }
    if (u.endsWith("/rss/press.html")) return new Response(ecbRssKararsiz);
    return ff(u, o);
  };
  globalThis.fetch = ffBos;
  const a1 = await kararKontrol(envU, new Date("2026-12-17T13:40:00Z"), { fetchFn: ffBos });
  assert.equal(a1[0].durum, "sayfa henüz güncellenmedi");
  assert.equal(giden.length, 0, "1 saat dolmadan uyarı yok");
  const a2 = await kararKontrol(envU, new Date("2026-12-17T14:20:00Z"), { fetchFn: ffBos });
  assert.equal(a2[0].uyari, "kaçırma bildirimi gönderildi");
  assert.ok(giden.some((u) => u.includes("exp.host")) && giden.some((u) => u.includes("sendMessage")));
  const n = giden.length;
  const a3 = await kararKontrol(envU, new Date("2026-12-17T14:25:00Z"), { fetchFn: ffBos });
  assert.ok(!a3[0].uyari && giden.length === n, "uyarı bir kez gider");
}

// Akıllı alarmlar
import { alarmTetik, alarmBirim, alarmDegisim } from "../worker.js";
import { INDICATORS } from "../worker.js";
{
  const brent = INDICATORS.find((d) => d.id === "brent");
  const tufe = INDICATORS.find((d) => d.id === "tufe");
  assert.equal(alarmBirim(brent), "%");
  assert.equal(alarmBirim(tufe), "puan");
  assert.equal(Math.round(alarmDegisim(brent, 70, 66.5) * 100) / 100, -5);
  const kart = { son: 66.5, deger: "66,50 $", tarih: "14.12.26", gecmis: { t: ["2026-12-11", "2026-12-14"], v: [70, 66.5] } };
  // Sert hareket: %3 eşiği, her iki yön
  const h = { tur: "hareket", esik: 3, yon: "ikisi" };
  const t1 = alarmTetik(h, kart, brent);
  assert.match(t1.metin, /^1 günde −%5,00 · şu an 66,50 \$/);
  assert.equal(t1.sonT, "2026-12-14");
  assert.equal(alarmTetik({ ...h, son_tetik: "2026-12-14" }, kart, brent), null, "aynı gözlemde tekrar tetiklenmez");
  assert.equal(alarmTetik({ ...h, yon: "yukari" }, kart, brent), null, "yalnızca yükselişte");
  assert.equal(alarmTetik({ ...h, esik: 6 }, kart, brent), null, "eşik altı");
  // Uç değer
  const ucKart = { ...kart, uc: { tur: "dip", metin: "Verideki son 3 yılın en düşük seviyesi", yon: -1 } };
  assert.match(alarmTetik({ tur: "uc", yon: "ikisi" }, ucKart, brent).metin, /^Verideki son 3 yılın en düşük seviyesi · 66,50 \$/);
  assert.equal(alarmTetik({ tur: "uc", yon: "yukari" }, ucKart, brent), null);
  assert.equal(alarmTetik({ tur: "uc", yon: "ikisi" }, { ...kart, uc: { tur: "seri", metin: "Üst üste 3 aydır düşüyor" } }, brent), null, "seri tespiti alarm değil");
  // Seviye (eski davranış)
  assert.match(alarmTetik({ esik: 68, yon: "asagi" }, kart, brent).metin, /68,00 \$ altına indi/);
}
console.log("Kaçırma uyarısı ve akıllı alarm testleri geçti");
