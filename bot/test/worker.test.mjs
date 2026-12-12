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
