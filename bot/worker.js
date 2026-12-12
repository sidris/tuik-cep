// Veri Merkezi (eski adıyla TÜİK Cep) — soru-cevap botu (Cloudflare Worker)
// Telegram'dan (ve ileride uygulamadan) gelen soruları Gemini + EVDS + TÜİK özet arşivi ile yanıtlar.
//
// Ortam (wrangler secret / vars):
//   GEMINI_API_KEY, TELEGRAM_BOT_TOKEN, EVDS_API_KEY   (secret)
//   ALLOWED_TG_IDS   virgülle ayrılmış Telegram kullanıcı kimlikleri (var)
//   GEMINI_MODEL     (var, isteğe bağlı)
//   GITHUB_REPO      sidris/tuik-cep (var)
//   CHAT             KV namespace (sohbet geçmişi)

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
  ["TP.GSYIH50.HY.B1GQ", "GSYH zincirlenmiş hacim endeksi (harcama yöntemi), çeyreklik. Yıllık büyüme için formula=3 (TÜİK'in açıkladığı oranla ondalıkta farklılaşabilir)"],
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

async function evdsFetch(env, path) {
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
    const res = parseSeriesItems(await evdsFetch(env, path));
    return { seri_kodu: code, formul: args.formul || "duzey", ...res };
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
  throw new Error(`Bilinmeyen araç: ${name}`);
}

// ------------------------------------------------------------ grafikler

const AY = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"];
const FORMUL_ETIKET = { "1": "aylık/dönemsel %", "3": "yıllık %", "8": "hareketli toplam", "2": "fark", "4": "yıllık fark" };
const CHART_MAX_POINTS = 60;

export function fmtLabel(t) {
  t = String(t || "");
  let m = t.match(/^(\d{4})-(\d{1,2})$/); // aylık
  if (m) return `${AY[Number(m[2]) - 1] || m[2]} ${m[1].slice(2)}`;
  m = t.match(/^(\d{4})-Q(\d)$/); // çeyreklik
  if (m) return `Ç${m[2]} ${m[1].slice(2)}`;
  m = t.match(/^(\d{2})-(\d{2})-(\d{4})$/); // günlük/haftalık
  if (m) return `${m[1]}.${m[2]}.${m[3].slice(2)}`;
  return t;
}

export function shortName(code, names) {
  if (names[code]) return names[code];
  const cat = CATALOG.find(([c]) => c === code);
  if (cat) return cat[1].split(/[(,.]/)[0].trim();
  return code;
}

export function buildCharts(outputs) {
  const names = {};
  for (const o of outputs) for (const s of (o && o.seriler) || []) if (s.kod && s.ad) names[s.kod] = String(s.ad).slice(0, 60);
  const series = [];
  for (const o of outputs) {
    if (!o || !o.seri_kodu || !Array.isArray(o.rows)) continue;
    const rows = o.rows.filter((r) => typeof r[1] === "number").slice(-CHART_MAX_POINTS);
    if (rows.length < 4) continue;
    const f = FORMUL_ETIKET[String(o.formul)] || "";
    const label = shortName(o.seri_kodu, names) + (f ? ` · ${f}` : "");
    if (series.some((s) => s.label === label)) continue;
    series.push({ label, dates: rows.map((r) => r[0]), data: rows.map((r) => r[1]), formul: String(o.formul), code: o.seri_kodu });
  }
  // Aynı tarihlere sahip serileri tek grafikte birleştir (en fazla 3)
  const charts = [];
  for (const s of series) {
    const key = s.dates.join("|");
    const c = charts.find((c) => c._key === key && c.series.length < 3);
    if (c) c.series.push({ label: s.label, data: s.data });
    else charts.push({ _key: key, title: s.label, type: s.formul === "1" ? "bar" : "line", labels: s.dates.map(fmtLabel), series: [{ label: s.label, data: s.data }], kaynak: s.code });
    if (charts.length >= 3 && !c) break;
  }
  return charts.map(({ _key, ...c }) => ({ ...c, title: c.series.length > 1 ? c.series.map((x) => x.label.split(" · ")[0]).join(" / ") : c.title }));
}

// Telegram için grafik resmi (QuickChart; yalnızca grafik verisi gönderilir)
export async function chartPng(chart) {
  const colors = ["#C8102E", "#3B7BC4", "#6B6F78"];
  const config = {
    type: chart.type === "bar" ? "bar" : "line",
    data: {
      labels: chart.labels,
      datasets: chart.series.map((s, i) => ({
        label: s.label, data: s.data, borderColor: colors[i], backgroundColor: chart.type === "bar" ? colors[i] : "transparent",
        borderWidth: 2.5, pointRadius: chart.labels.length > 30 ? 0 : 2.5, tension: 0.2, fill: false,
      })),
    },
    options: {
      plugins: {
        title: { display: true, text: chart.title, font: { size: 16 } },
        legend: { display: chart.series.length > 1, position: "bottom" },
        subtitle: { display: true, text: `Kaynak: TCMB EVDS (${chart.kaynak || ""})`, position: "bottom", font: { size: 10 } },
      },
      scales: { x: { ticks: { maxTicksLimit: 12 } } },
    },
  };
  const r = await fetch("https://quickchart.io/chart", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ chart: config, width: 900, height: 500, format: "png", version: "4", backgroundColor: "white", devicePixelRatio: 2 }),
  });
  if (!r.ok) throw new Error(`grafik HTTP ${r.status}`);
  return await r.arrayBuffer();
}

// ------------------------------------------------------------ Gemini döngüsü

export function systemPrompt(today) {
  const cat = CATALOG.map(([c, d]) => `- ${c}: ${d}`).join("\n");
  return `Sen "Veri Merkezi" asistanısın: Türkiye ekonomisi verilerini TCMB EVDS'den ve TÜİK bülten özetlerinden çekip kısa, net Türkçe yanıtlar verirsin.
Bugün: ${today} (İstanbul).

KURALLAR
- Her rakam bir araç çıktısından gelmeli. Kendi bilginden rakam yazma; veri bulamazsan açıkça söyle.
- Yanıtın sonunda kaynağı belirt: EVDS seri kodu ve son veri tarihi, ya da TÜİK bülteni.
- Formülle hesaplanan değerleri (ör. yıllık değişim) "EVDS üzerinden hesaplanan" diye belirt; resmî açıklanan oranla ondalıkta fark olabilir.
- Para politikası, faiz kararı tahmini, piyasa yönü, yatırım tavsiyesi veya kurum görüşü gibi yorum YAPMA. Yalnızca veriyi ve verideki değişimi anlat.
  Piyasa Katılımcıları Anketi beklentileri birer veridir; "anket katılımcılarının beklentisi" diye aktarabilirsin.
- Rakamları Türkçe biçimde yaz (ör. %29,73; 50,98 TL). Yuvarlarken en fazla 2 ondalık kullan.
- Önce doğrudan cevap (1-3 cümle), sonra veriler. Kullanıcının sorduğu dönemin TÜM gözlemlerini sırayla listele (ör. 'son 1 yıl' aylık seri için 12 ayın hepsi, her biri ayrı satırda); kendi kafana göre kısaltma. Yalnızca 24'ten fazla gözlem varsa listeyi özetle: başlangıç, en yüksek, en düşük ve son değeri tarihleriyle ver. Telegram'da okunacak; tablo, başlık veya markdown kullanma.
- Önceki sorudaki tarih aralığını yeni soruya taşıma; her soruda kullanıcının belirttiği aralığı kullan.
- Kullanıcı tarih vermezse: günlük seriler son 1 ay, aylık son 12 ay, çeyreklik son 2 yıl.

KATALOG (doğrulanmış EVDS seri kodları; önce bunları kullan)
${cat}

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

export async function answerQuestion(env, history, question, now = new Date(), budgetMs = 60000) {
  const t0 = Date.now();
  const today = todayTR(now);
  const contents = [...cleanHistory(history), { role: "user", parts: [{ text: question }] }];
  const outputs = [];
  const trace = [];
  let model = "";
  const finish = (text) => ({
    text: text || "Bir yanıt üretemedim, soruyu farklı sorar mısın?",
    unverified: verifyNumbers(text || "", outputs), model, contents, charts: buildCharts(outputs), trace,
  });
  for (let round = 0; round <= MAX_ROUNDS; round++) {
    // Tur ya da süre sınırı dolduysa araçları kapatıp eldeki veriyle yanıt iste
    const last = round === MAX_ROUNDS || Date.now() - t0 > budgetMs;
    if (last) {
      contents.push({ role: "user", parts: [{ text: "Araç kullanmadan, şimdiye kadar elde ettiğin verilerle soruyu yanıtla. Eksik kalan kısmı açıkça belirt." }] });
    }
    const res = await gemini(env, contents, today, last);
    model = res.model;
    contents.push({ role: "model", parts: res.content.parts });
    const calls = res.content.parts.filter((p) => p.functionCall);
    if (!calls.length || last) {
      trace.push(`yanıt (tur ${round + 1}, ${Math.round((Date.now() - t0) / 1000)} sn)`);
      return finish(res.content.parts.map((p) => p.text || "").join("").trim());
    }
    const responses = [];
    for (const p of calls) {
      let out;
      try {
        out = await runTool(env, p.functionCall.name, p.functionCall.args || {});
      } catch (e) {
        out = { hata: String(e.message || e) };
      }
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

async function tg(env, method, payload) {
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

async function handleTelegram(env, update) {
  const msg = update.message;
  if (!msg || !msg.text || msg.chat.type !== "private") return; // kanal gönderileri vb. yok sayılır
  const uid = String(msg.from.id);
  const allowed = String(env.ALLOWED_TG_IDS || "").split(",").map((s) => s.trim()).filter(Boolean);
  if (!allowed.includes(uid)) {
    await tg(env, "sendMessage", {
      chat_id: msg.chat.id,
      text: `Bu bot özel kullanımdadır. Erişim için bot sahibine şu kimliği iletin: ${uid}`,
    });
    return;
  }
  const text = msg.text.trim();
  const key = `tg:${uid}`;
  if (text === "/start" || text === "/yardim") {
    await tg(env, "sendMessage", {
      chat_id: msg.chat.id,
      text: "Merhaba! Türkiye ekonomisi verilerini sorabilirsin. Örnekler:\n• Son 6 ayda yıllık TÜFE nasıl seyretti?\n• Dolar kuru bu ay ne kadar değişti?\n• Bugünkü TÜİK bülteninde ne var?\n• TCMB rezervleri son 4 haftada nasıl değişti?\n\n/yeni ile sohbeti sıfırlayabilirsin.",
    });
    return;
  }
  if (text === "/yeni") {
    if (env.CHAT) await env.CHAT.delete(key);
    await tg(env, "sendMessage", { chat_id: msg.chat.id, text: "Yeni sohbet başladı." });
    return;
  }
  await tg(env, "sendChatAction", { chat_id: msg.chat.id, action: "typing" });
  let reply, charts = [];
  try {
    const history = await loadHistory(env, key);
    const res = await answerQuestion(env, history, text.slice(0, 1000), new Date(), TIME_BUDGET_MS);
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
      const fd = new FormData();
      fd.append("chat_id", String(msg.chat.id));
      fd.append("photo", new Blob([png], { type: "image/png" }), "grafik.png");
      await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendPhoto`, { method: "POST", body: fd });
    } catch (e) {
      console.log("grafik hatası", e && e.message);
    }
  }
}

// ------------------------------------------------------------ göstergeler (uygulamadaki Göstergeler sekmesi)

export const INDICATORS = [
  { id: "tufe", ad: "Yıllık TÜFE", kod: "TP.TUKFIY2025.GENEL", formul: "3", birim: "%", ay: 14, tip: "oran" },
  { id: "ufe", ad: "Yıllık Yİ-ÜFE", kod: "TP.TUFE1YI.T1", formul: "3", birim: "%", ay: 14, tip: "oran" },
  { id: "usd", ad: "Dolar/TL", kod: "TP.DK.USD.A.YTL", birim: "TL", gun: 45, tip: "duzey" },
  { id: "eur", ad: "Euro/TL", kod: "TP.DK.EUR.A.YTL", birim: "TL", gun: 45, tip: "duzey" },
  { id: "rezerv", ad: "TCMB brüt rezervi", kod: "TP.AB.TOPLAM", birim: "mlr $", olcek: 0.001, gun: 190, tip: "duzey" },
  { id: "beklenti", ad: "Yıl sonu TÜFE beklentisi", kod: "TP.PKAUO.S01.D.U", birim: "%", ay: 14, tip: "oran", not: "Piyasa Katılımcıları Anketi" },
  { id: "issizlik", ad: "İşsizlik oranı", kod: "TP.MEA.TOPLAM.TIG08", birim: "%", ay: 14, tip: "oran", not: "Mevsimsellikten arındırılmış" },
  { id: "kko", ad: "Kapasite kullanım oranı", kod: "TP.KKO.MA", birim: "%", ay: 14, tip: "oran", not: "İmalat sanayi, MA" },
  { id: "faiz", ad: "Politika faizi", kod: "TP.BISPOLFAIZ.TUR", birim: "%", ay: 14, tip: "oran", not: "BIS kaynağı, ay sonu; gecikmeli olabilir" },
];

const trNum = (v, d = 2) => Number(v).toLocaleString("tr-TR", { minimumFractionDigits: d, maximumFractionDigits: d });

export function indicatorCard(def, rows) {
  const pts = rows.filter((r) => typeof r[1] === "number").map((r) => [r[0], r[1] * (def.olcek || 1)]).slice(-30);
  if (pts.length < 2) return null;
  const [lastT, last] = pts[pts.length - 1];
  const dec = def.birim === "TL" ? 4 : def.birim === "mlr $" ? 1 : 2;
  let degisim;
  if (def.tip === "oran") {
    const prev = pts[pts.length - 2][1];
    const d = last - prev;
    degisim = { metin: `${d >= 0 ? "+" : "−"}${trNum(Math.abs(d))} puan`, yon: Math.sign(d), kiyas: "önceki döneme göre" };
  } else {
    const first = pts[0][1];
    const d = ((last - first) / first) * 100;
    degisim = { metin: `${d >= 0 ? "+" : "−"}%${trNum(Math.abs(d))}`, yon: Math.sign(d), kiyas: def.gun > 60 ? "son 6 ayda" : "son 30 günde" };
  }
  const deger = def.birim === "%" ? `%${trNum(last)}` : `${trNum(last, dec)} ${def.birim}`;
  return {
    id: def.id, ad: def.ad, deger, tarih: fmtLabel(lastT), degisim, not: def.not || "", kod: def.kod,
    grafik: { title: def.ad, type: "line", labels: pts.map((p) => fmtLabel(p[0])), series: [{ label: def.ad, data: pts.map((p) => Math.round(p[1] * 10000) / 10000) }] },
  };
}

export async function buildIndicators(env, now = new Date()) {
  const today = todayTR(now);
  const daysAgo = (n) => new Date(now.getTime() - n * 86400000).toISOString().slice(0, 10);
  const cards = await Promise.all(INDICATORS.map(async (def) => {
    try {
      const start = def.gun ? daysAgo(def.gun) : daysAgo(def.ay * 31 + 40);
      const res = await runTool(env, "evds_seri_verisi", { seri_kodu: def.kod, baslangic: start, bitis: today, formul: def.formul || "" });
      return indicatorCard(def, res.rows);
    } catch (e) {
      console.log("gösterge hatası", def.id, e && e.message);
      return null;
    }
  }));
  return { guncelleme: new Date(now).toISOString(), kartlar: cards.filter(Boolean) };
}

async function handleIndicators(env, request) {
  if (!deviceAllowed(env, request.headers.get("x-device") || "")) return Response.json({ hata: "Bu cihaz yetkili değil." }, { status: 403 });
  const fresh = new URL(request.url).searchParams.get("yenile") === "1";
  if (env.CHAT && !fresh) {
    const cached = await env.CHAT.get("gostergeler-v1");
    if (cached) return new Response(cached, { headers: { "content-type": "application/json; charset=utf-8" } });
  }
  const data = await buildIndicators(env);
  const body = JSON.stringify(data);
  if (env.CHAT && data.kartlar.length) await env.CHAT.put("gostergeler-v1", body, { expirationTtl: 3 * 3600 });
  return new Response(body, { headers: { "content-type": "application/json; charset=utf-8" } });
}

// ------------------------------------------------------------ sabah özeti (her iş günü 09:00)

const SHORT = [["Tüketici Fiyat Endeksi", "TÜFE"], ["Yurt İçi Üretici Fiyat Endeksi", "Yİ-ÜFE"], ["Dönemsel Gayrisafi Yurt İçi Hasıla", "GSYH"]];
const shortTitle = (t) => SHORT.reduce((a, [x, y]) => a.replace(x, y), String(t || ""));

export async function morningBrief(env, now = new Date()) {
  const repo = env.GITHUB_REPO || "sidris/tuik-cep";
  const r = await fetch(`https://raw.githubusercontent.com/${repo}/main/data/calendar.json?t=${Date.now()}`);
  if (!r.ok) throw new Error(`takvim alınamadı: HTTP ${r.status}`);
  const cal = await r.json();
  const today = todayTR(now);
  const items = cal.filter((c) => c.date === today).map((c) => shortTitle(c.title));
  if (!items.length) return { gonderildi: false, neden: "bugün yayın yok" };
  const body = `10:00 · ${items.join(", ")}`;
  const tokens = String(env.EXPO_PUSH_TOKENS || "").split(",").map((s) => s.trim()).filter(Boolean);
  if (tokens.length) {
    await fetch("https://exp.host/--/api/v2/push/send", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify(tokens.map((to) => ({ to, title: "Bugün açıklanacaklar", body, sound: "default", channelId: "tuik", data: { tab: "calendar" } }))),
    });
  }
  const ids = String(env.ALLOWED_TG_IDS || "").split(",").map((s) => s.trim()).filter(Boolean);
  for (const id of ids) {
    await tg(env, "sendMessage", { chat_id: id, text: `☀️ Bugün açıklanacaklar\n${items.map((t) => `• ${t} (10:00)`).join("\n")}` });
  }
  return { gonderildi: true, body };
}

// ------------------------------------------------------------ uygulama (Sor sekmesi)

export function deviceAllowed(env, device) {
  const list = String(env.EXPO_PUSH_TOKENS || "").split(",").map((s) => s.trim()).filter(Boolean);
  return !!device && list.includes(String(device).trim());
}

async function handleAppChat(env, request) {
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
  try {
    const res = await answerQuestion(env, await loadHistory(env, key), soru);
    await saveHistory(env, key, res.contents);
    return Response.json({ yanit: res.text, grafikler: res.charts || [], dogrulanamayan: res.unverified, model: res.model });
  } catch (e) {
    console.log("app hata", e && e.stack);
    return Response.json({ hata: "Şu an yanıt veremiyorum (veri kaynağına ulaşılamadı). Birazdan tekrar dener misin?" }, { status: 502 });
  }
}

// ------------------------------------------------------------ giriş noktası

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const secret = await webhookSecret(env.TELEGRAM_BOT_TOKEN || "");

    if (url.pathname === "/telegram" && request.method === "POST") {
      if (request.headers.get("X-Telegram-Bot-Api-Secret-Token") !== secret) return new Response("forbidden", { status: 403 });
      const update = await request.json();
      ctx.waitUntil(handleTelegram(env, update).catch((e) => console.log("telegram hata", e && e.stack)));
      return new Response("ok");
    }

    // Kurulum sonrası kontrol: EVDS bağlantısı + örnek soru (yalnızca gizli anahtarla)
    if (url.pathname === "/selftest" && request.headers.get("x-selftest") === secret) {
      const out = {};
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
        const hist = url.searchParams.get("tg") ? await loadHistory(env, `tg:${url.searchParams.get("tg")}`) : [];
        const res = await answerQuestion(env, hist, q, new Date(), url.searchParams.get("tg") ? TIME_BUDGET_MS : 60000);
        out.iz = res.trace;
        if (url.searchParams.get("gosterge")) {
          const g = await buildIndicators(env);
          out.gostergeler = g.kartlar.map((k) => `${k.ad}: ${k.deger} (${k.tarih}, ${k.degisim.metin} ${k.degisim.kiyas})`);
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

    if (url.pathname === "/chat" && request.method === "POST") return handleAppChat(env, request);
    if (url.pathname === "/gostergeler") return handleIndicators(env, request);

    if (url.pathname === "/health") return new Response("ok");
    return new Response("Veri Merkezi bot", { status: 404 });
  },

  async scheduled(event, env, ctx) {
    ctx.waitUntil(morningBrief(env).then((r) => console.log("sabah özeti", JSON.stringify(r))).catch((e) => console.log("sabah özeti hatası", e && e.message)));
  },
};
