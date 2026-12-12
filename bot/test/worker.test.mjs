import assert from "node:assert/strict";
import worker, { answerQuestion, verifyNumbers, parseSeriesItems, toEvdsDate, webhookSecret } from "../worker.js";

assert.equal(toEvdsDate("2026-11-05"), "05-11-2026");
assert.equal(toEvdsDate("2026-11"), "01-11-2026");

const p = parseSeriesItems({ items: [{ Tarih: "2026-9", "TP_TUKFIY2025_GENEL-3": "29.73151089", UNIXTIME: {} }, { Tarih: "2026-10", "TP_TUKFIY2025_GENEL-3": null }] });
assert.deepEqual(p.rows, [["2026-9", 29.7315]]);

assert.deepEqual(verifyNumbers("Yıllık TÜFE Eylül 2026'da %29,73 oldu.", [{ rows: [["2026-9", 29.7315]] }]), []);
assert.deepEqual(verifyNumbers("Kur 51,00 TL.", [{ rows: [["x", 50.9776]] }]), ["51,00"]);
assert.deepEqual(verifyNumbers("Rezerv 182.450 milyon $.", [{ rows: [["x", 182450]] }]), []);

// uçtan uca: sahte Gemini + EVDS
let geminiCalls = 0, evdsUrl = "";
globalThis.fetch = async (url, opt = {}) => {
  url = String(url);
  if (url.includes("generativelanguage")) {
    geminiCalls++;
    const body = JSON.parse(opt.body);
    assert.ok(body.tools[0].functionDeclarations.length === 6);
    if (geminiCalls === 1) return Response.json({ candidates: [{ content: { role: "model", parts: [{ functionCall: { name: "evds_seri_verisi", args: { seri_kodu: "TP.TUKFIY2025.GENEL", baslangic: "2026-06-01", bitis: "2026-12-12", formul: "3" } }, thoughtSignature: "abc" }] } }] });
    const last = body.contents.at(-1).parts[0].functionResponse;
    assert.equal(last.name, "evds_seri_verisi");
    assert.equal(body.contents.at(-2).parts[0].thoughtSignature, "abc");
    return Response.json({ candidates: [{ content: { role: "model", parts: [{ text: "EVDS üzerinden hesaplanan yıllık TÜFE Kasım 2026'da %30,08 oldu (Eylül: %29,73). Kaynak: TP.TUKFIY2025.GENEL" }] } }] });
  }
  if (url.includes("evds3.tcmb.gov.tr")) {
    evdsUrl = url;
    assert.equal(opt.headers.key, "EVDSKEY");
    return Response.json({ totalCount: 2, items: [{ Tarih: "2026-9", "TP_TUKFIY2025_GENEL-3": "29.73151089" }, { Tarih: "2026-11", "TP_TUKFIY2025_GENEL-3": "30.08159981" }] });
  }
  throw new Error("beklenmeyen " + url);
};
const env = { GEMINI_API_KEY: "g", EVDS_API_KEY: "EVDSKEY", TELEGRAM_BOT_TOKEN: "t" };
const res = await answerQuestion(env, [], "Yıllık TÜFE?");
assert.equal(evdsUrl, "https://evds3.tcmb.gov.tr/igmevdsms-dis/series=TP.TUKFIY2025.GENEL&startDate=01-06-2026&endDate=12-12-2026&type=json&formulas=3");
assert.deepEqual(res.unverified, []);
assert.match(res.text, /30,08/);

// webhook yetkisiz istek reddedilir
const r403 = await worker.fetch(new Request("https://x/telegram", { method: "POST", body: "{}" }), env, { waitUntil() {} });
assert.equal(r403.status, 403);
console.log("tüm testler geçti", (await webhookSecret("t")).length);

// grafikler
import { buildCharts, fmtLabel, deviceAllowed } from "../worker.js";
assert.equal(fmtLabel("2026-9"), "Eyl 26");
assert.equal(fmtLabel("01-12-2026"), "01.12.26");
assert.equal(fmtLabel("2026-Q3"), "Ç3 26");
const ch = buildCharts([
  { seri_kodu: "TP.TUKFIY2025.GENEL", formul: "3", rows: [["2026-6", 32.1], ["2026-7", 31.7], ["2026-8", 31.5], ["2026-9", 29.7]] },
  { seri_kodu: "TP.TUFE1YI.T1", formul: "3", rows: [["2026-6", 28.1], ["2026-7", 27.8], ["2026-8", 27.9], ["2026-9", 27.4]] },
  { seri_kodu: "TP.DK.USD.A.YTL", formul: "duzey", rows: [["01-12-2026", 50.7], ["02-12-2026", 50.75]] },
]);
assert.equal(ch.length, 1);
assert.equal(ch[0].series.length, 2);
assert.equal(ch[0].labels[3], "Eyl 26");
assert.match(ch[0].series[0].label, /TÜFE genel endeks · yıllık %/);
assert.deepEqual(res.charts, []); // 4 gözlemden az: grafik yok
assert.equal(deviceAllowed({ EXPO_PUSH_TOKENS: "ExponentPushToken[a], ExponentPushToken[b]" }, "ExponentPushToken[b]"), true);
assert.equal(deviceAllowed({ EXPO_PUSH_TOKENS: "ExponentPushToken[a]" }, "x"), false);
const r403b = await worker.fetch(new Request("https://x/chat", { method: "POST", body: "{}", headers: { "x-device": "yok" } }), { EXPO_PUSH_TOKENS: "ExponentPushToken[a]" }, {});
assert.equal(r403b.status, 403);
console.log("grafik testleri geçti");

// göstergeler ve sabah özeti
import { indicatorCard, INDICATORS, morningBrief } from "../worker.js";
const usd = indicatorCard(INDICATORS.find((d) => d.id === "usd"), [["01-11-2026", 49], ["11-11-2026", 50], ["15-11-2026", 50.5], ["11-12-2026", 51]]);
assert.equal(usd.gecmis.t[0], "2026-11-01");
assert.equal(usd.tarih, "11.12.26");
assert.equal(usd.deger, "51,0000 TL");
assert.equal(usd.degisim.metin, "+%2,00");
const tufe = indicatorCard(INDICATORS.find((d) => d.id === "tufe"), [["2026-10", 29.77], ["2026-11", 30.08]]);
assert.equal(tufe.deger, "%30,08");
assert.equal(tufe.degisim.metin, "+0,31 puan");
assert.equal(tufe.tarih, "Kas 26");
const rez = indicatorCard(INDICATORS.find((d) => d.id === "rezerv"), [["27-11-2026", 136657.11], ["04-12-2026", 140249.08]]);
assert.equal(rez.deger, "140,2 mlr $");
let pushed = null, tgSent = [];
globalThis.fetch = async (u, o = {}) => {
  u = String(u);
  if (u.includes("calendar.json")) return Response.json([{ title: "Tüketici Fiyat Endeksi", date: "2026-12-15" }, { title: "Hizmet Üretim Endeksi", date: "2026-12-16" }]);
  if (u.includes("exp.host")) { pushed = JSON.parse(o.body); return Response.json({ data: [] }); }
  if (u.includes("api.telegram.org")) { tgSent.push(JSON.parse(o.body)); return Response.json({ ok: true }); }
  throw new Error(u);
};
const mb = await morningBrief({ EXPO_PUSH_TOKENS: "ExponentPushToken[a]", ALLOWED_TG_IDS: "1", TELEGRAM_BOT_TOKEN: "t" }, new Date("2026-12-15T06:00:00Z"));
assert.equal(mb.body, "TÜFE (10:00)");
const mbEcb = await morningBrief({}, new Date("2026-12-17T06:00:00Z"));
assert.equal(mbEcb.body, "ECB faiz kararı (16:15)");
assert.equal(pushed[0].title, "Bugün açıklanacaklar");
assert.equal(tgSent.length, 1);
const none = await morningBrief({}, new Date("2026-12-14T06:00:00Z"));
assert.equal(none.gonderildi, false);
console.log("gösterge ve sabah özeti testleri geçti");

// FRED, Dünya göstergeleri, PPK, alarmlar
import { fredSeries, buildIndicators, checkAlarms, isoLabel } from "../worker.js";
const kv = new Map();
const KV = { get: async (k) => kv.get(k) ?? null, put: async (k, v) => { kv.set(k, v); } };
let pushes = [];
const fredObs = (n, start, step, base, monthly) => ({ observations: Array.from({ length: n }, (_, i) => {
  const d = new Date(start); if (monthly) d.setUTCMonth(d.getUTCMonth() + i); else d.setUTCDate(d.getUTCDate() + i * step);
  return { date: d.toISOString().slice(0, 10), value: i === 3 ? "." : String(base + i * 0.01) };
}) });
globalThis.fetch = async (u, o = {}) => {
  u = String(u);
  if (u.includes("api.stlouisfed.org")) {
    assert.ok(u.includes("api_key=FK"));
    const id = new URL(u).searchParams.get("series_id");
    if (id === "BOZUK") return new Response("bad", { status: 400 });
    const monthly = ["CPIAUCSL", "CP0000EZ19M086NEST", "UNRATE"].includes(id);
    return Response.json(fredObs(monthly ? 60 : 1300, "2021-12-01", 1, id === "DCOILBRENTEU" ? 80 : 4, monthly));
  }
  if (u.includes("evds")) {
    const code = new URL(u.replace("igmevdsms-dis/", "igmevdsms-dis/?")).searchParams.get("series");
    const col = code.replace(/\./g, "_");
    let items;
    if (/TUKFIY|TUFE1YI|PKAUO|MEA|KKO|BISPOLFAIZ/.test(code)) items = Array.from({ length: 24 }, (_, i) => ({ Tarih: `${2025 + Math.floor((i) / 12)}-${(i % 12) + 1}`, [col]: String(30 + i * 0.1) }));
    else items = Array.from({ length: 1200 }, (_, i) => { const d = new Date(Date.UTC(2022, 0, 3) + i * 86400000); return { Tarih: `${String(d.getUTCDate()).padStart(2, "0")}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${d.getUTCFullYear()}`, [col]: String(40 + i * 0.01) }; });
    return Response.json({ items });
  }
  if (u.includes("exp.host")) { pushes.push(...JSON.parse(o.body)); return Response.json({ data: [] }); }
  throw new Error("beklenmeyen istek " + u);
};
const fenv = { EVDS_API_KEY: "k", FRED_API_KEY: "FK", CHAT: KV, EXPO_PUSH_TOKENS: "ExponentPushToken[a]" };
const fr = await fredSeries(fenv, "DGS10", "2026-01-01", "2026-12-12");
assert.equal(fr.length, 1299); // "." atlanır
await assert.rejects(() => fredSeries(fenv, "BOZUK", "2026-01-01", "2026-12-12"), /FRED HTTP 400/);
await assert.rejects(() => fredSeries({}, "DGS10", "2026-01-01", "2026-12-12"), /anahtarı/);
const ind = await buildIndicators(fenv, new Date("2026-12-12T08:00:00Z"));
assert.equal(ind.kartlar.length, INDICATORS.length);
assert.ok(ind.kartlar.some((k) => k.grup === "dunya" && k.kaynak === "FRED"));
const brent = ind.kartlar.find((k) => k.id === "brent");
assert.ok(brent.gecmis.t.length < 700 && brent.gecmis.t.length > 400, "günlük seri seyreltilir");
assert.equal(ind.kartlar.find((k) => k.id === "abd_tufe").tarih.length, 6);
assert.equal(ind.ppk.faiz, 36);
assert.equal(ind.ppk.sonraki, "2027-01-21T11:00:00Z");
assert.equal(ind.ppk.beklenti.deger, 32.3);
assert.equal(ind.faizler.ulkeler.length, 8);
const noFred = await buildIndicators({ EVDS_API_KEY: "k" }, new Date("2026-12-12T08:00:00Z"));
assert.ok(noFred.kartlar.every((k) => k.kaynak !== "FRED"), "FRED anahtarı yoksa FRED kartları atlanır");
console.log("gösterge bayt:", JSON.stringify(ind).length);
assert.ok(JSON.stringify(ind).length < 400000);

// uç noktalar: göstergeler (önbellek, özet), alarmlar
const H = { "x-device": "ExponentPushToken[a]" };
const g1 = await worker.fetch(new Request("https://x/gostergeler", { headers: H }), fenv, {});
assert.equal(g1.status, 200);
assert.ok(kv.get("gostergeler-v2"));
const lite = await (await worker.fetch(new Request("https://x/gostergeler?ozet=1", { headers: H }), fenv, {})).json();
assert.ok(lite.kartlar[0].kisa.length > 1 && !lite.kartlar[0].gecmis);
let al = await (await worker.fetch(new Request("https://x/alarmlar", { method: "POST", headers: H, body: JSON.stringify({ id: "usd", esik: "41,5", son: 51 }) }), fenv, {})).json();
assert.equal(al.alarmlar.length, 1);
assert.equal(al.alarmlar[0].yon, "asagi");
al = await (await worker.fetch(new Request("https://x/alarmlar", { method: "POST", headers: H, body: JSON.stringify({ id: "brent", esik: 1000, son: 90 }) }), fenv, {})).json();
assert.equal(al.alarmlar[1].yon, "yukari");
assert.equal((await worker.fetch(new Request("https://x/alarmlar", { method: "POST", headers: H, body: JSON.stringify({ id: "yok", esik: 1 }) }), fenv, {})).status, 400);
assert.equal((await worker.fetch(new Request("https://x/alarmlar", { headers: { "x-device": "z" } }), fenv, {})).status, 403);
// usd test verisinde son değer ~51,99 > 41,5 → "aşağı" alarmı tetiklenmez; eşiği yukarı alalım
const list = JSON.parse(kv.get("alarmlar-v1"));
list.push({ no: "t1", cihaz: "ExponentPushToken[a]", id: "usd", ad: "Dolar/TL", esik: 45, yon: "yukari" });
kv.set("alarmlar-v1", JSON.stringify(list));
const ca = await checkAlarms(fenv, new Date("2026-12-12T08:00:00Z"));
assert.deepEqual(ca, { kontrol: 3, tetiklenen: 1 });
assert.match(pushes[0].body, /45,0000 TL üstüne çıktı/);
assert.equal(JSON.parse(kv.get("alarmlar-v1")).length, 2);
const del = await (await worker.fetch(new Request(`https://x/alarmlar?no=${al.alarmlar[0].no}`, { method: "DELETE", headers: H }), fenv, {})).json();
assert.equal(del.alarmlar.length, 1);
assert.equal(isoLabel("2026-11-01", "a"), "Kas 26");

// zamanlanmış görev: 06:00 UTC hafta içi → sabah özeti + alarm, diğer saatler yalnızca alarm
const waits = [];
await worker.scheduled({ scheduledTime: Date.parse("2026-12-12T09:00:00Z") }, fenv, { waitUntil: (p) => waits.push(p) });
assert.equal(waits.length, 1);
await Promise.all(waits);

// FRED aracıyla grafik (ISO tarihler, aylık etiket)
import { runTool as rt2 } from "../worker.js";
const fo = await rt2(fenv, "fred_seri_verisi", { seri_kodu: "cpiaucsl", baslangic: "2025-01-01", bitis: "2026-12-01", birim: "pc1" });
assert.equal(fo.kaynak, "FRED");
const fch = buildCharts([fo]);
assert.equal(fch[0].kaynak_adi, "FRED");
assert.match(fch[0].labels[0], /^[A-ZÇŞİÖÜ][a-zçğşıöü]{2} \d{2}$/);
assert.ok(fch[0].dates[0].startsWith("20"));
const tk = await rt2(fenv, "merkez_bankasi_takvimi", {});
assert.ok(tk.gelecek_toplantilar.length > 5);
console.log("FRED, PPK, alarm ve zamanlama testleri geçti");
