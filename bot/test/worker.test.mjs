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
    assert.ok(body.tools[0].functionDeclarations.length === 4);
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
const usd = indicatorCard(INDICATORS.find((d) => d.id === "usd"), [["01-11-2026", 50], ["15-11-2026", 50.5], ["11-12-2026", 51]]);
assert.equal(usd.deger, "51,0000 TL");
assert.equal(usd.degisim.metin, "+%2,00");
const tufe = indicatorCard(INDICATORS.find((d) => d.id === "tufe"), [["2026-10", 29.77], ["2026-11", 30.08]]);
assert.equal(tufe.deger, "%30,08");
assert.equal(tufe.degisim.metin, "+0,31 puan");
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
assert.equal(mb.body, "10:00 · TÜFE");
assert.equal(pushed[0].title, "Bugün açıklanacaklar");
assert.equal(tgSent.length, 1);
const none = await morningBrief({}, new Date("2026-12-14T06:00:00Z"));
assert.equal(none.gonderildi, false);
console.log("gösterge ve sabah özeti testleri geçti");
