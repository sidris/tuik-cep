// Veri Merkezi — merkez bankası faiz kararı metinleri (TCMB, Fed, ECB)
//
// Karar günü, açıklama saatinden sonra kaynak sayfa 5 dakikada bir yoklanır. Yeni metin bulununca:
// metin çıkarılır, önceki kararın metniyle cümle cümle karşılaştırılır, Gemini Türkçe özet ve
// "değişen ifadeler" üretir; bildirim, Telegram ve Bültenler'e düşer. Yalnızca karar metinleri.

export const BANKALAR = {
  TCMB: { ad: "TCMB", uzun: "TCMB Para Politikası Kurulu", dil: "tr" },
  Fed: { ad: "Fed", uzun: "Fed (FOMC)", dil: "en" },
  ECB: { ad: "ECB", uzun: "Avrupa Merkez Bankası", dil: "en" },
};

const UA = { "user-agent": "Mozilla/5.0 (VeriMerkezi bot; +https://tuik-cep-bot.s-idrisoglu.workers.dev)", "accept-language": "tr,en;q=0.8" };
const KARARLAR_KV = "kararlar-v1";

// ------------------------------------------------------------ HTML → metin

const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", ndash: "–", mdash: "—", hellip: "…", euro: "€" };
export function htmlMetin(html) {
  return String(html || "")
    .replace(/<(script|style|noscript|svg|nav|header|footer|form)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|h[1-6]|tr|section|article)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => ENT[n.toLowerCase()] ?? m)
    .split("\n").map((l) => l.replace(/[ \t ]+/g, " ").trim()).filter(Boolean).join("\n");
}

// Metnin [başlangıç işaretinden, ilk bitiş işaretine] kadar olan kısmı
export function kes(metin, basla, bitir, max = 9000) {
  let i = 0;
  for (const b of basla) {
    const m = metin.match(b);
    if (m) { i = m.index; break; }
  }
  let s = metin.slice(i);
  let j = s.length;
  for (const b of bitir) {
    const m = s.slice(40).match(b);
    if (m && m.index + 40 < j) j = m.index + 40;
  }
  return s.slice(0, Math.min(j, max)).trim();
}

// RSS öğeleri: [{ baslik, link, tarih }]
export function rssOgeleri(xml) {
  return [...String(xml).matchAll(/<item\b[\s\S]*?<\/item>/gi)].map(([it]) => {
    const al = (t) => { const m = it.match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)<\\/${t}>`, "i")); return m ? m[1].replace(/<!\[CDATA\[|\]\]>/g, "").trim() : ""; };
    const d = al("pubDate") || al("dc:date");
    return { baslik: htmlMetin(al("title")), link: al("link").replace(/&amp;/g, "&"), tarih: d ? new Date(d).toISOString() : null };
  });
}

// ------------------------------------------------------------ kaynaklar
// Her biri { url, tarih (YYYY-MM-DD, yayım günü), baslik } listesi döndürür (en yenisi başta)

async function getText(fetchFn, url) {
  const r = await fetchFn(url, { headers: UA });
  if (!r.ok) throw new Error(`HTTP ${r.status} ${url}`);
  return r.text();
}

const gun = (iso) => (iso ? String(iso).slice(0, 10) : null);

export const KAYNAK = {
  Fed: {
    async liste(fetchFn) {
      const xml = await getText(fetchFn, "https://www.federalreserve.gov/feeds/press_monetary.xml");
      return rssOgeleri(xml).filter((x) => /FOMC statement/i.test(x.baslik)).map((x) => ({ url: x.link, tarih: gun(x.tarih), baslik: x.baslik }));
    },
    metin(html) {
      const t = htmlMetin(html);
      return kes(t, [/^The Federal Open Market Committee approved the following statement/m, /^(Recent indicators|Available indicators|Although|The Committee|Information received)/m],
        [/^(Voting for|Implementation Note|For media inquiries|Last Update)/m]);
    },
    oy(html) {
      const t = htmlMetin(html);
      const a = t.match(/^The Federal Open Market Committee approved the following statement for release by an? [^\n]*vote[^\n]*/m);
      const m = t.match(/Voting for[\s\S]{0,900}?(?=\n(?:Implementation Note|For media inquiries|Last Update)|$)/);
      return [a && a[0], m && m[0]].filter(Boolean).join("\n").trim();
    },
  },
  ECB: {
    // RSS en yeni ~15 duyuruyu içerir (karar günü için); yıllık karar listesi ilk kayıt ve yedek içindir
    async liste(fetchFn, now = new Date()) {
      const out = [];
      try {
        const xml = await getText(fetchFn, "https://www.ecb.europa.eu/rss/press.html");
        for (const x of rssOgeleri(xml)) if (/^Monetary policy decisions/i.test(x.baslik)) out.push({ url: x.link, tarih: gun(x.tarih), baslik: x.baslik });
      } catch {}
      const yil = new Date(now).getUTCFullYear();
      for (const y of [yil, yil - 1]) {
        try {
          const h = await getText(fetchFn, `https://www.ecb.europa.eu/press/govcdec/mopo/${y}/html/index_include.en.html`);
          for (const m of h.matchAll(/<dt[^>]*isoDate="(\d{4}-\d{2}-\d{2})"[^>]*>[\s\S]*?<a href="([^"]+?\.en\.html)"[^>]*>\s*Monetary policy decisions\s*</g)) {
            out.push({ url: new URL(m[2], "https://www.ecb.europa.eu/").href, tarih: m[1], baslik: "Monetary policy decisions" });
          }
          if (out.length) break;
        } catch {}
      }
      return [...new Map(out.map((x) => [x.url, x])).values()];
    },
    metin(html) {
      const t = htmlMetin(html);
      return kes(t, [/^The Governing Council today decided/m, /^The Governing Council/m],
        [/^(The President of the ECB will comment|For media queries|Media contacts|Reproduction is permitted|CONTACT)/m]);
    },
  },
  TCMB: {
    // Ana sayfadaki son "Faiz Oranlarına İlişkin Basın Duyurusu" bağlantısı
    async liste(fetchFn, now = new Date()) {
      const html = await getText(fetchFn, "https://www.tcmb.gov.tr/");
      const out = [];
      for (const m of html.matchAll(/<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]{0,3000}?)<\/a>/gi)) {
        const txt = htmlMetin(m[2]);
        if (!/Faiz Oranlar[ıi]na İlişkin Basın Duyurusu|Para Politikası Kurulu Toplantı Karar/i.test(txt)) continue;
        const url = new URL(m[1].replace(/&amp;/g, "&"), "https://www.tcmb.gov.tr/").href;
        out.push({ url, tarih: null, baslik: "Faiz Oranlarına İlişkin Basın Duyurusu" }); // tarih karar sayfasından okunur
      }
      // Bağlantı yoksa ana sayfadaki duyuru metni kullanılır
      if (!out.length && /politika faizi olan bir hafta vadeli repo/i.test(html)) out.push({ url: "https://www.tcmb.gov.tr/", tarih: gun(now.toISOString()), baslik: "Faiz Oranlarına İlişkin Basın Duyurusu", anasayfa: true });
      return [...new Map(out.map((x) => [x.url, x])).values()];
    },
    metin(html) {
      const t = htmlMetin(html);
      return kes(t, [/^Para Politikası Kurulu \(Kurul\)/m, /Para Politikası Kurulu/, /politika faizi olan bir hafta vadeli repo/i],
        [/^(Faiz Oranlarına İlişkin Basın Duyurusu \(|Erişilebilirlik Menüsü|Bilgi için|İletişim|TCMB Hakkında)/m]);
    },
    // Karar sayfasındaki "10 Aralık 2026" satırı
    tarih(html) {
      const AYLAR = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
      const m = htmlMetin(html).match(new RegExp(`^(\\d{1,2}) (${AYLAR.join("|")}) (\\d{4})$`, "m"));
      return m ? `${m[3]}-${String(AYLAR.indexOf(m[2]) + 1).padStart(2, "0")}-${m[1].padStart(2, "0")}` : null;
    },
  },
};

// ------------------------------------------------------------ karşılaştırma

const cumleler = (t) => String(t || "").replace(/\s+/g, " ").split(/(?<=[.!?;])\s+(?=[A-ZÇĞİÖŞÜ“"(])/).map((x) => x.trim()).filter((x) => x.length > 25);
const norm = (s) => s.toLowerCase().replace(/[^a-zçğıöşü0-9%]+/g, " ").trim();

// Önceki metne göre eklenen ve çıkan cümleler (benzer cümleler eşleştirilir)
export function farklar(onceki, simdi) {
  const a = cumleler(onceki), b = cumleler(simdi);
  const na = new Set(a.map(norm)), nb = new Set(b.map(norm));
  const eklenen = b.filter((x) => !na.has(norm(x)));
  const cikan = a.filter((x) => !nb.has(norm(x)));
  return { eklenen: eklenen.slice(0, 14), cikan: cikan.slice(0, 14), ayni: b.length - eklenen.length, toplam: b.length };
}

// ------------------------------------------------------------ Gemini özeti

const GEMINI = "https://generativelanguage.googleapis.com/v1beta/models/{m}:generateContent";

export function ozetIstemi(banka, metin, fark, oyMetni = "") {
  const b = BANKALAR[banka];
  return `Aşağıda ${b.uzun} faiz kararı metni var${b.dil === "en" ? " (İngilizce)" : ""}. Altında önceki karar metnine göre eklenen ve çıkan cümleler listelendi.
Yalnızca metinde yazanı aktar; yorum, tahmin, piyasa değerlendirmesi ya da kurum görüşü ekleme. Rakamları metindeki gibi, Türkçe biçimle yaz (ör. %3,75–4,00). Kısa ve net Türkçe kullan.
JSON döndür:
{"baslik": "kararın tek cümlesi, faiz düzeyiyle (ör. 'Fed politika faizini %3,50–3,75 aralığına indirdi')",
 "faiz": "karar sonrası faiz metni (ör. '%36' ya da '%3,50–3,75')", "yon": "indirim | artis | sabit",
 "ozet": "en fazla 3 cümle: karar ve metindeki gerekçe",
 "one_cikanlar": ["en fazla 4 kısa madde: ileriye dönük yönlendirme, oy dağılımı, risk değerlendirmesi gibi"],
 "degisen_ifadeler": [{"once": "önceki metindeki ifadenin kısa Türkçe karşılığı", "simdi": "yeni metindeki ifadenin kısa Türkçe karşılığı"}]}
degisen_ifadeler en fazla 4 öğe olsun ve yalnızca anlamı değişen ifadeleri içersin; önceki metin yoksa boş dizi döndür.

KARAR METNİ:
${metin.slice(0, 8000)}
${oyMetni ? `\nOY DAĞILIMI:\n${oyMetni.slice(0, 900)}\n` : ""}
ÖNCEKİ METNE GÖRE ÇIKAN CÜMLELER:
${fark ? fark.cikan.map((x) => "- " + x).join("\n") || "(yok)" : "(önceki metin yok)"}

ÖNCEKİ METNE GÖRE EKLENEN CÜMLELER:
${fark ? fark.eklenen.map((x) => "- " + x).join("\n") || "(yok)" : "(önceki metin yok)"}`;
}

export async function ozetle(env, banka, metin, fark, oyMetni = "", fetchFn = fetch) {
  const models = [env.GEMINI_MODEL || "gemini-3.8-flash", env.GEMINI_FALLBACK_MODEL || "gemini-3.5-flash-lite"];
  let son;
  for (const m of models) {
    try {
      const r = await fetchFn(GEMINI.replace("{m}", m), {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: ozetIstemi(banka, metin, fark, oyMetni) }] }],
          generationConfig: { temperature: 0.1, responseMimeType: "application/json" },
        }),
      });
      if (!r.ok) throw new Error(`Gemini ${m} HTTP ${r.status}`);
      const j = await r.json();
      const txt = j.candidates[0].content.parts.map((p) => p.text || "").join("");
      const o = JSON.parse(txt.replace(/^```(json)?|```$/g, "").trim());
      return {
        baslik: String(o.baslik || "").slice(0, 200), faiz: String(o.faiz || "").slice(0, 40), yon: ["indirim", "artis", "sabit"].includes(o.yon) ? o.yon : null,
        ozet: String(o.ozet || "").slice(0, 900),
        one_cikanlar: (Array.isArray(o.one_cikanlar) ? o.one_cikanlar : []).slice(0, 4).map((x) => String(x).slice(0, 300)),
        degisen_ifadeler: fark ? (Array.isArray(o.degisen_ifadeler) ? o.degisen_ifadeler : []).slice(0, 4).filter((x) => x && x.once && x.simdi).map((x) => ({ once: String(x.once).slice(0, 300), simdi: String(x.simdi).slice(0, 300) })) : [],
        model: m,
      };
    } catch (e) {
      son = e;
    }
  }
  throw son;
}

// ------------------------------------------------------------ depolama

export async function kararlar(env) {
  if (!env.CHAT) return [];
  return JSON.parse((await env.CHAT.get(KARARLAR_KV)) || "[]");
}

async function kaydet(env, liste) {
  if (env.CHAT) await env.CHAT.put(KARARLAR_KV, JSON.stringify(liste.slice(0, 36)));
}

// Uygulama listesi için hafif kayıt (tam metin yalnızca detayda)
export const ozetKayit = ({ metin, ...k }) => ({ ...k, metin_uzunluk: metin ? metin.length : 0 });

// ------------------------------------------------------------ yakalama

// Bir bankanın en yeni karar metnini bulur. Döner: { url, tarih, metin, oy } ya da null
export async function sonKarar(banka, { fetchFn = fetch, now = new Date() } = {}) {
  const K = KAYNAK[banka];
  const liste = await K.liste(fetchFn, now);
  if (!liste.length) return null;
  const sec = liste.slice().sort((a, b) => String(b.tarih || "").localeCompare(String(a.tarih || "")))[0];
  const html = await getText(fetchFn, sec.url);
  const metin = K.metin(html);
  if (metin.length < 200) throw new Error(`${banka}: karar metni çıkarılamadı (${metin.length} karakter)`);
  const tarih = (K.tarih && K.tarih(html)) || sec.tarih;
  return { banka, url: sec.url, tarih, metin, oy: K.oy ? K.oy(html) : "" };
}

// Yeni kararı özetleyip kaydeder. bildir(kayit) yeni kayıtta çağrılır.
export async function kararIsle(env, banka, { fetchFn = fetch, now = new Date(), bildir = null, beklenenTarih = null } = {}) {
  const k = await sonKarar(banka, { fetchFn, now });
  if (!k) return { banka, durum: "kaynakta karar yok" };
  if (beklenenTarih && k.tarih && k.tarih < beklenenTarih) return { banka, durum: "sayfa henüz güncellenmedi", tarih: k.tarih };
  const liste = await kararlar(env);
  if (liste.some((x) => x.banka === banka && (x.url === k.url && x.tarih === k.tarih))) return { banka, durum: "zaten kayıtlı", tarih: k.tarih };
  const onceki = liste.find((x) => x.banka === banka);
  const fark = onceki && onceki.metin ? farklar(onceki.metin, k.metin) : null;
  let oz;
  try {
    oz = await ozetle(env, banka, k.metin, fark, k.oy, fetchFn);
  } catch (e) {
    oz = { baslik: `${BANKALAR[banka].ad} faiz kararı açıklandı`, ozet: "Özet üretilemedi; tam metin aşağıda.", one_cikanlar: [], degisen_ifadeler: [], hata: String(e && e.message).slice(0, 160) };
  }
  const kayit = {
    id: `${banka}-${k.tarih || now.toISOString().slice(0, 10)}`, banka, ad: BANKALAR[banka].uzun, tarih: k.tarih, url: k.url, dil: BANKALAR[banka].dil,
    ...oz, metin: k.metin, ...(fark ? { fark_sayisi: { eklenen: fark.eklenen.length, cikan: fark.cikan.length } } : {}), yakalama: new Date(now).toISOString(),
  };
  await kaydet(env, [kayit, ...liste.filter((x) => x.id !== kayit.id)]);
  if (bildir) await bildir(kayit);
  return { banka, durum: bildir ? "bildirildi" : "kaydedildi", baslik: kayit.baslik, tarih: kayit.tarih, metin_uzunluk: k.metin.length };
}

// Telegram metni
export function kararTelegram(k) {
  const satir = [`🏛 ${k.ad} kararı`, k.baslik, "", k.ozet];
  if (k.one_cikanlar && k.one_cikanlar.length) satir.push("", "Öne çıkanlar:", ...k.one_cikanlar.map((x) => `• ${x}`));
  if (k.degisen_ifadeler && k.degisen_ifadeler.length) satir.push("", "Önceki metne göre değişen ifadeler:", ...k.degisen_ifadeler.map((x) => `• ${x.once} → ${x.simdi}`));
  satir.push("", `Kaynak: ${k.url}`);
  return satir.join("\n").slice(0, 4000);
}
