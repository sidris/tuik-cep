// Veri Merkezi — anlık piyasa fiyatları
//
// Resmî seriler (EVDS, FRED) piyasa göstergelerinde 1-7 gün gecikmeli. Bu katman, gün içi fiyatı
// açık piyasa kaynaklarından (Yahoo Finance, yoksa Stooq) alıp kartın son değeri olarak gösterir.
// Arşiv ve revizyon takibi resmî seriyle sürer; anlık değer veritabanına yazılmaz.
// Yetkili kaynak değildir: kartta "anlık piyasa fiyatı" ve saati ile ayrıca belirtilir.

// id → [Yahoo sembolü, Stooq sembolü, açıklama, mod]
// mod "ana": kartın son değeri anlık fiyat olur; "yan": resmî değer kalır, anlık fiyat ayrı satırda gösterilir
export const ANLIK = {
  brent: ["BZ=F", "cb.f", "ICE Brent vadeli", "ana"],
  wti: ["CL=F", "cl.f", "NYMEX WTI vadeli", "ana"],
  altin: ["GC=F", "xauusd", "COMEX altın vadeli", "ana"],
  henryhub: ["NG=F", "ng.f", "NYMEX doğal gaz vadeli", "ana"],
  vix: ["^VIX", null, "CBOE VIX", "ana"],
  sp500: ["^GSPC", "^spx", "S&P 500", "ana"],
  nasdaq: ["^IXIC", "^ndq", "Nasdaq Bileşik", "ana"],
  dow: ["^DJI", "^dji", "Dow Jones", "ana"],
  nikkei: ["^N225", "^nkx", "Nikkei 225", "ana"],
  bist100: ["XU100.IS", null, "BIST 100", "ana"],
  eurusd: ["EURUSD=X", "eurusd", "EUR/USD", "ana"],
  gbpusd: ["GBPUSD=X", "gbpusd", "GBP/USD", "ana"],
  usdjpy: ["JPY=X", "usdjpy", "USD/JPY", "ana"],
  usdcny: ["CNY=X", "usdcny", "USD/CNY", "ana"],
  abd10: ["^TNX", null, "ABD 10Y getiri", "ana"],
  dxy: ["DX-Y.NYB", null, "ICE ABD Doları Endeksi", "ana"],
  usd: ["USDTRY=X", "usdtry", "USD/TL piyasa", "yan"],
  eur: ["EURTRY=X", "eurtry", "EUR/TL piyasa", "yan"],
  gbp: ["GBPTRY=X", "gbptry", "GBP/TL piyasa", "yan"],
};

const ANLIK_KV = "anlik-v1";
const UA = { "user-agent": "Mozilla/5.0 (VeriMerkezi; +https://tuik-cep-bot.s-idrisoglu.workers.dev)", accept: "application/json,text/csv,*/*" };

// Günlük kapanış geçmişi (Yahoo chart API): [["YYYY-MM-DD", kapanış], ...]
export async function yahooGecmis(sembol, start, end, fetchFn = fetch) {
  const p1 = Math.floor(Date.parse(start) / 1000), p2 = Math.floor(Date.parse(end) / 1000) + 86400;
  const r = await fetchFn(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sembol)}?period1=${p1}&period2=${p2}&interval=1d`, { headers: UA });
  if (!r.ok) throw new Error(`Yahoo HTTP ${r.status}`);
  const j = await r.json();
  const res = j && j.chart && j.chart.result && j.chart.result[0];
  const ts = (res && res.timestamp) || [];
  const cl = (res && res.indicators && res.indicators.quote && res.indicators.quote[0] && res.indicators.quote[0].close) || [];
  const m = new Map();
  ts.forEach((t, i) => { if (Number.isFinite(cl[i])) m.set(new Date(t * 1000).toISOString().slice(0, 10), Math.round(cl[i] * 1000) / 1000); });
  if (!m.size) throw new Error("Yahoo geçmiş verisi boş");
  return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
}

async function yahoo(sembol, fetchFn) {
  const r = await fetchFn(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sembol)}?range=1d&interval=15m`, { headers: UA });
  if (!r.ok) throw new Error(`Yahoo HTTP ${r.status}`);
  const j = await r.json();
  const m = j && j.chart && j.chart.result && j.chart.result[0] && j.chart.result[0].meta;
  if (!m || !Number.isFinite(m.regularMarketPrice) || !m.regularMarketTime) throw new Error("Yahoo boş yanıt");
  return { v: m.regularMarketPrice, t: new Date(m.regularMarketTime * 1000).toISOString(), kaynak: "Yahoo Finance" };
}

// Stooq CSV: Symbol,Date,Time,Close (saat Varşova saatiyle)
async function stooq(sembol, fetchFn) {
  const r = await fetchFn(`https://stooq.com/q/l/?s=${encodeURIComponent(sembol)}&f=sd2t2c&h&e=csv`, { headers: UA });
  if (!r.ok) throw new Error(`Stooq HTTP ${r.status}`);
  const satir = (await r.text()).trim().split(/\r?\n/)[1] || "";
  const [, d, saat, c] = satir.split(",");
  const v = Number(c);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d || "") || !Number.isFinite(v)) throw new Error("Stooq boş yanıt");
  // Varşova kışın UTC+1, yazın UTC+2; yaklaşık olarak +1 kabul edilir
  const t = new Date(`${d}T${/^\d{2}:\d{2}:\d{2}$/.test(saat || "") ? saat : "23:00:00"}+01:00`).toISOString();
  return { v, t, kaynak: "Stooq" };
}

// Tüm anlık fiyatlar; 5 dakika KV önbelleği
export async function anlikFiyatlar(env, { fetchFn = fetch, zorla = false } = {}) {
  if (env.ANLIK_KAPALI === "1") return {};
  if (env.CHAT && !zorla) {
    const c = await env.CHAT.get(ANLIK_KV).catch(() => null);
    if (c) return JSON.parse(c);
  }
  const out = {};
  await Promise.all(Object.entries(ANLIK).map(async ([id, [y, s, ad, mod]]) => {
    const hatalar = [];
    for (const [fn, sem] of [[yahoo, y], [stooq, s]]) {
      if (!sem) continue;
      try {
        out[id] = { ...(await fn(sem, fetchFn)), sembol: sem, ad, mod };
        return;
      } catch (e) {
        hatalar.push(String(e && e.message).slice(0, 60));
      }
    }
    out[id] = { hata: hatalar.join(" | ") || "kaynak yok", mod };
  }));
  if (env.CHAT) await env.CHAT.put(ANLIK_KV, JSON.stringify(out), { expirationTtl: 300 }).catch(() => {});
  return out;
}

const istanbulGun = (iso) => new Date(new Date(iso).getTime() + 3 * 3600000).toISOString().slice(0, 10);

// Resmî gözlemlere anlık fiyatı ekler. rows: [[YYYY-MM-DD, v], ...] (gösterim biriminde)
// Dönüş: { rows, anlik } — anlik null ise kullanılmadı (yok, eski ya da makul aralık dışında)
export function anlikUygula(def, rows, a, now = new Date()) {
  if (!a || a.hata || !Number.isFinite(a.v) || !rows.length) return { rows, anlik: null };
  const yas = (now - new Date(a.t)) / 3600000;
  if (yas > 96 || yas < -1) return { rows, anlik: null }; // 4 günden eski ya da ileri tarihli
  const [sonT, sonV] = rows[rows.length - 1];
  if (sonV && Math.abs(a.v / sonV - 1) > 0.25) return { rows, anlik: null }; // birim/sözleşme uyuşmazlığı
  const gun = istanbulGun(a.t);
  if (gun < sonT) return { rows, anlik: null }; // resmî veri daha yeni
  const anlik = { deger: a.v, zaman: a.t, kaynak: `${a.kaynak} · ${a.ad}`, mod: a.mod };
  if (a.mod === "yan") return { rows, anlik };
  const yeni = gun === sonT ? [...rows.slice(0, -1), [gun, a.v]] : [...rows, [gun, a.v]];
  return { rows: yeni, anlik };
}
