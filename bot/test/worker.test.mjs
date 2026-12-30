import assert from "node:assert/strict";
import worker, { answerQuestion, verifyNumbers, parseSeriesItems, toEvdsDate, webhookSecret } from "../worker.js";
import { INDICATORS as _IND, onemliRevizyonlar } from "../worker.js";
{ // Revizyon bildirimi: ekranda aynı görünen ve model kaynaklı düzeltmeler bildirilmez
  const now = new Date("2026-12-30T12:00:00Z"), d = [{ t: "2026-10-23", eski: -0.4602, yeni: -0.4611 }];
  assert.deepEqual(onemliRevizyonlar(_IND.find((x) => x.id === "nfci"), [{ ...d[0], yeni: -0.52 }], now), []);
  assert.deepEqual(onemliRevizyonlar({ id: "x", ad: "X", birim: "endeks", degisim: "mutlak", frekans: "h", frekansK: "h" }, d, now), []);
  assert.equal(onemliRevizyonlar({ id: "y", ad: "Y", birim: "%", degisim: "puan", frekans: "a", frekansK: "a" }, [{ t: "2026-08-01", eski: 48.4, yeni: 48.5 }], now).length, 1);
}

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
    assert.ok(body.tools[0].functionDeclarations.length === 11);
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
assert.equal(fmtLabel("2026-Q3"), "2026-Ç3");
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
import { indicatorCard, INDICATORS } from "../worker.js";
import { brifingMetni, brifingGonder, VARSAYILAN_BRIFING } from "../gunluk.js";
const usd = indicatorCard(INDICATORS.find((d) => d.id === "usd"), [["01-11-2026", 49], ["11-11-2026", 50], ["15-11-2026", 50.5], ["11-12-2026", 51]]);
assert.equal(usd.gecmis.t[0], "2026-11-01");
assert.equal(usd.tarih, "11.12.26");
assert.equal(usd.deger, "51,0000 TL");
assert.equal(usd.degisim.metin, "+%0,99");
assert.equal(usd.degisim30.metin, "+%2,00");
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
  if (u.includes("exp.host")) { pushed = JSON.parse(o.body); return Response.json({ data: pushed.map(() => ({ status: "ok" })) }); }
  if (u.includes("api.telegram.org")) { tgSent.push(JSON.parse(o.body)); return Response.json({ ok: true }); }
  throw new Error(u);
};
const bEnv = { EXPO_PUSH_TOKENS: "ExponentPushToken[a]", ALLOWED_TG_IDS: "1", TELEGRAM_BOT_TOKEN: "t" };
assert.equal((await brifingGonder(bEnv, new Date("2026-12-15T06:00:00Z"))).gonderilen, 2);
assert.equal(pushed[0].body, "TÜFE (10:00)");
assert.equal((await brifingMetni({}, VARSAYILAN_BRIFING, new Date("2026-12-17T06:00:00Z"))).kisa, "ECB faiz kararı (16:15)");
assert.equal(pushed[0].title, "Bugün açıklanacaklar");
assert.equal(tgSent.length, 1);
assert.equal(await brifingMetni({}, VARSAYILAN_BRIFING, new Date("2026-12-14T06:00:00Z")), null);
assert.equal((await brifingGonder(bEnv, new Date("2026-12-15T05:55:00Z"))).gonderilen, 0, "saati gelmeden gitmez");
assert.equal((await brifingGonder(bEnv, new Date("2026-12-19T06:00:00Z"))).gonderilen, 0, "hafta sonu gitmez");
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
  if (u.includes("exp.host")) { pushes.push(...JSON.parse(o.body)); return Response.json({ data: JSON.parse(o.body).map(() => ({ status: "ok" })) }); }
  if (u.includes("finance.yahoo.com/v8/finance/chart/DX-Y.NYB") && u.includes("period1")) { const t0 = Date.UTC(2022, 0, 3) / 1000; return Response.json({ chart: { result: [{ timestamp: Array.from({ length: 1200 }, (_, i) => t0 + i * 86400), indicators: { quote: [{ close: Array.from({ length: 1200 }, (_, i) => 95 + i * 0.01) }] } }] } }); }
  throw new Error("beklenmeyen istek " + u);
};
const fenv = { EVDS_API_KEY: "k", FRED_API_KEY: "FK", CHAT: KV, EXPO_PUSH_TOKENS: "ExponentPushToken[a]" };
const fr = await fredSeries(fenv, "DGS10", "2026-01-01", "2026-12-12");
assert.equal(fr.length, 1299); // "." atlanır
await assert.rejects(() => fredSeries(fenv, "BOZUK", "2026-01-01", "2026-12-12"), /FRED HTTP 400/);
await assert.rejects(() => fredSeries({}, "DGS10", "2026-01-01", "2026-12-12"), /anahtarı/);
const ind = await buildIndicators(fenv, new Date("2026-12-12T08:00:00Z"));
assert.deepEqual(INDICATORS.filter((d) => d.varsayilan && !ind.kartlar.some((k) => k.id === d.id)).map((d) => d.id), ["ana_egilim"], "rapor yüklenmeden yalnızca ana eğilim eksik");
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
assert.ok(kv.get("gostergeler-v10"));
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
assert.equal(waits.length, 5); // veri+alarm, karar metni, push kuyruğu, sabah brifingi, PPK öncesi fiyat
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

// ------------------------------------------------------------ v1.7: çizici, PPK, Mini App, bildirim kutusu, haftalık, kart
import { chartPng, chartConfig, parsePpkPage, ppkText, checkPpk, verifyInitData, buildWeekly, logInbox, buildPpk } from "../worker.js";
{
  const cfg = chartConfig({ title: "TÜFE", type: "line", labels: ["a", "b"], series: [{ label: "TÜFE", data: [1, 2] }], birim: "%" });
  assert.equal(cfg.data.datasets[0].backgroundColor, "__GRADIENT__");
  assert.deepEqual(cfg.options.plugins.title.text, ["TÜFE", "%2"]);
  let sentBody = null;
  globalThis.fetch = async (u, o) => { sentBody = JSON.parse(o.body); return new Response(new Uint8Array([137, 80, 78, 71])); };
  await chartPng({ title: "TÜFE", type: "line", labels: ["a", "b"], series: [{ label: "TÜFE", data: [1, 2] }] });
  assert.match(sentBody.chart, /getGradientFillHelper\("vertical"/);
}

// PPK sayfası
const sabit = `<div>Para Politikası Kurulu (Kurul), politika faizi olan bir hafta vadeli repo ihale faiz oranının yüzde 36&rsquo;da sabit tutulmasına karar vermiştir.</div><a>Faiz Oranlarına İlişkin Basın Duyurusu</a> <span>21</span> <span>1</span>`;
assert.deepEqual(parsePpkPage(sabit), { faiz: 36, onceki: null, yon: "sabit", gun: 21, ay: 1 });
const indir = `politika faizi olan bir hafta vadeli repo ihale faiz oranının yüzde 36&rsquo;dan yüzde 34,5&rsquo;e indirilmesine karar vermiştir. Faiz Oranlarına İlişkin Basın Duyurusu 21 1`;
const pi = parsePpkPage(indir);
assert.deepEqual([pi.faiz, pi.onceki, pi.yon], [34.5, 36, "indirim"]);
assert.equal(ppkText(pi), "TCMB politika faizini %36'dan %34,5'a indirdi.");
{
  const kv2 = new Map();
  const KV2 = { get: async (k, t) => kv2.get(k) ?? null, put: async (k, v) => { kv2.set(k, v); }, delete: async (k) => { kv2.delete(k); } };
  const sent = [];
  globalThis.fetch = async (u, o = {}) => { u = String(u); sent.push(u); if (u.includes("exp.host") || u.includes("api.telegram.org")) return Response.json({ ok: true, data: [] }); throw new Error(u); };
  const penv = { CHAT: KV2, EXPO_PUSH_TOKENS: "ExponentPushToken[a]", ALLOWED_TG_IDS: "1", TELEGRAM_BOT_TOKEN: "t" };
  assert.equal((await checkPpk(penv, new Date("2027-01-20T12:00:00Z"))).durum, "bugün PPK yok");
  assert.equal((await checkPpk(penv, new Date("2027-01-21T11:00:00Z"), { fetchHtml: async () => sabit })).durum, "karar saati gelmedi");
  assert.equal((await checkPpk(penv, new Date("2027-01-21T11:10:00Z"), { fetchHtml: async () => sabit.replace("<span>21</span>", "<span>10</span>").replace("<span>1</span>", "<span>12</span>") })).durum, "sayfa henüz güncellenmedi");
  // karar metni akışına 20 dakika süre tanınır; metin gelmezse kısa PPK bildirimi gider
  assert.equal((await checkPpk(penv, new Date("2027-01-21T11:10:00Z"), { fetchHtml: async () => indir })).durum, "karar metni bekleniyor");
  assert.ok(!sent.some((u) => u.includes("exp.host")));
  const ok = await checkPpk(penv, new Date("2027-01-21T11:25:00Z"), { fetchHtml: async () => indir });
  assert.equal(ok.durum, "bildirildi");
  assert.ok(sent.some((u) => u.includes("exp.host")) && sent.some((u) => u.includes("sendMessage")));
  assert.equal((await checkPpk(penv, new Date("2027-01-21T11:30:00Z"), { fetchHtml: async () => indir })).durum, "zaten bildirildi");
  // karar metni zaten bildirildiyse faiz kaydedilir, ayrı bildirim gitmez
  const kv3 = new Map([["karar-bildirildi:TCMB:2027-01-21", "1"]]);
  const penv3 = { ...penv, CHAT: { get: async (k) => kv3.get(k) ?? null, put: async (k, v) => { kv3.set(k, v); }, delete: async (k) => { kv3.delete(k); } } };
  assert.equal((await checkPpk(penv3, new Date("2027-01-21T11:10:00Z"), { fetchHtml: async () => indir })).durum, "kaydedildi (karar metni bildirildi)");
  assert.ok(JSON.parse(kv3.get("ppk-kararlar-v1")).some(([d, v]) => d === "2027-01-21" && v === 34.5));
  globalThis.fetch = async () => Response.json({ items: [] });
  const pp = await buildPpk({ ...penv, EVDS_API_KEY: "k" }, new Date("2027-01-22T08:00:00Z"));
  assert.equal(pp.faiz, 34.5);
  assert.equal(pp.degisim, -150);
  const inbox = JSON.parse(kv2.get("bildirimler-v1"));
  assert.equal(inbox[0].tur, "ppk");
  // bildirim kutusu uç noktası: cihaza özel kayıtlar yalnızca o cihaza
  await logInbox(penv, { tur: "alarm", cihaz: "ExponentPushToken[b]", baslik: "x" });
  const ib = await (await worker.fetch(new Request("https://x/bildirimler", { headers: { "x-device": "ExponentPushToken[a]" } }), penv, {})).json();
  assert.equal(ib.bildirimler.length, 1);
}

// Mini App initData doğrulama
{
  const crypto = globalThis.crypto;
  const enc = new TextEncoder();
  const hm = async (k, m) => crypto.subtle.sign("HMAC", await crypto.subtle.importKey("raw", typeof k === "string" ? enc.encode(k) : k, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]), enc.encode(m));
  const token = "123:ABC";
  const fields = { auth_date: String(Math.floor(Date.now() / 1000)), query_id: "q1", user: JSON.stringify({ id: 896831703, first_name: "Sefa" }) };
  const check = Object.keys(fields).sort().map((k) => `${k}=${fields[k]}`).join("\n");
  const h = [...new Uint8Array(await hm(await hm("WebAppData", token), check))].map((b) => b.toString(16).padStart(2, "0")).join("");
  const init = new URLSearchParams({ ...fields, hash: h }).toString();
  const menv = { TELEGRAM_BOT_TOKEN: token, ALLOWED_TG_IDS: "896831703" };
  assert.equal((await verifyInitData(menv, init)).id, 896831703);
  assert.equal(await verifyInitData({ ...menv, ALLOWED_TG_IDS: "1" }, init), null);
  assert.equal(await verifyInitData(menv, init.replace("Sefa", "Ali")), null);
  const page = await worker.fetch(new Request("https://x/mini"), menv, {});
  assert.match(await page.text(), /telegram-web-app\.js/);
  assert.equal((await worker.fetch(new Request("https://x/mini/api/gostergeler"), menv, {})).status, 403);
  const kv3 = new Map([["grafik:abc", JSON.stringify({ title: "T", labels: ["a", "b"], series: [{ label: "x", data: [1, 2] }] })]]);
  const gr = await worker.fetch(new Request("https://x/mini/api/grafik?c=abc", { headers: { "x-init-data": init } }), { ...menv, CHAT: { get: async (k) => kv3.get(k) ?? null } }, {});
  assert.equal((await gr.json()).title, "T");
  // Mini sayfanın betiği sözdizimsel olarak geçerli mi?
  const html = await (await worker.fetch(new Request("https://x/mini"), menv, {})).text();
  new Function(html.split("<script>")[1].split("</script>")[0]);
}

// Haftalık özet ve veri kartı
{
  const kv4 = new Map();
  const KV4 = { get: async (k) => kv4.get(k) ?? null, put: async (k, v) => { kv4.set(k, v); }, delete: async (k) => kv4.delete(k) };
  const photos = [];
  globalThis.fetch = async (u, o = {}) => {
    u = String(u);
    if (u.includes("feed.json")) return Response.json([{ id: 9, title: "Sanayi Üretim Endeksi", period: "Ekim 2026", date: "2026-12-10T10:00:00", ai: { ozet: "o", rakamlar: [{ etiket: "Yıllık", deger: "%2,1" }] } }]);
    if (u.includes("calendar.json")) return Response.json([{ title: "Tüketici Fiyat Endeksi", date: "2026-12-14" }, { title: "Konut Satış İstatistikleri", date: "2026-12-16" }]);
    if (u.includes("stlouisfed")) { const id = new URL(u).searchParams.get("series_id"); return Response.json({ observations: Array.from({ length: 40 }, (_, i) => ({ date: new Date(Date.UTC(2026, 10, 1) + i * 86400000).toISOString().slice(0, 10), value: String((id === "DGS10" ? 4.5 : 90) + i * 0.01) })) }); }
    if (u.includes("evds")) { const code = new URL(u.replace("igmevdsms-dis/", "igmevdsms-dis/?")).searchParams.get("series"); return Response.json({ items: Array.from({ length: 40 }, (_, i) => { const d = new Date(Date.UTC(2026, 10, 1) + i * 86400000); return { Tarih: `${String(d.getUTCDate()).padStart(2, "0")}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-2026`, [code.replace(/\./g, "_")]: String(50 + i * 0.1) }; }) }); }
    if (u.includes("sendPhoto")) { photos.push(o.body); return Response.json({ ok: true }); }
    if (u.includes("exp.host")) return Response.json({ data: JSON.parse(o.body).map(() => ({ status: "ok" })) });
    throw new Error("beklenmeyen " + u);
  };
  const wenv = { EVDS_API_KEY: "k", FRED_API_KEY: "f", CHAT: KV4, ALLOWED_TG_IDS: "1", TELEGRAM_BOT_TOKEN: "t", EXPO_PUSH_TOKENS: "ExponentPushToken[a]" };
  const w = await buildWeekly(wenv, new Date("2026-12-11T15:00:00Z"));
  assert.equal(w.aralik, "7–11 Aralık 2026");
  assert.equal(w.gostergeler.length, 6);
  assert.deepEqual(w.aciklananlar, ["Sanayi Üretim Endeksi (Ekim 2026)"]);
  assert.ok(w.gelecek.some((x) => x.includes("TÜFE")) && w.gelecek.some((x) => x.includes("ECB")));
  const sec = await webhookSecret("t");
  assert.equal((await worker.fetch(new Request("https://x/haftalik-veri"), wenv, {})).status, 403);
  const wd = await (await worker.fetch(new Request("https://x/haftalik-veri?gonder=1&t=2026-12-11T15:00:00Z", { headers: { "x-kart": sec } }), wenv, {})).json();
  assert.equal(wd.aralik, "7–11 Aralık 2026");
  const inb = JSON.parse(kv4.get("bildirimler-v1"));
  assert.equal(inb[0].tur, "haftalik");
  assert.equal(inb[0].veri.gostergeler.length, wd.gostergeler.length);
}
console.log("v1.7 testleri geçti: grafik, PPK, Mini App, bildirimler, haftalık");

// Uzun aralık: grafik tüm aralığı taşır, tablo ve Telegram metni üretilir
import { buildTable, tableText, thin } from "../worker.js";
{
  const rows = [];
  for (let i = 0; i < 24; i++) rows.push([`${2025 + Math.floor(i / 12)}-${(i % 12) + 1}`, 30 + i * 0.1]);
  const ch = buildCharts([{ seri_kodu: "TP.TUKFIY2025.GENEL", formul: "3", rows }]);
  assert.equal(ch[0].labels.length, 24);
  assert.equal(ch[0].dates[0], "2025-01-01");
  assert.equal(ch[0].tablo.satirlar.length, 24);
  assert.equal(ch[0].tablo.satirlar[0][0], "Ara 26");
  const d = [];
  for (let i = 0; i < 730; i++) { const t = new Date(Date.UTC(2024, 11, 2) + i * 86400000); d.push([`${String(t.getUTCDate()).padStart(2, "0")}-${String(t.getUTCMonth() + 1).padStart(2, "0")}-${t.getUTCFullYear()}`, 40 + i * 0.01]); }
  const o = { seri_kodu: "TP.DK.USD.A.YTL", formul: "duzey", rows: d.slice(-120) };
  Object.defineProperty(o, "_tum", { value: d, enumerable: false });
  assert.ok(!JSON.stringify(o).includes("_tum"), "tüm gözlemler modele gönderilmez");
  const c2 = buildCharts([o]);
  assert.equal(c2[0].labels.length, 400);
  assert.equal(c2[0].dates[0], "2024-12-02");
  assert.ok(c2[0].tablo.satirlar.length >= 24 && c2[0].tablo.basliklar[0] === "Ay (ay sonu)");
  assert.match(tableText(c2[0].tablo, 3), /satır daha/);
  assert.equal(thin([1, 2, 3], 5).length, 3);
}
console.log("tablo testleri geçti");

// v1.8: politika faizleri güncel kaynaklarla, kullanıcının eklediği göstergeler
import { stepMonths, monthEnds, normalizeCode, inferFreq, buildPolicyPeers } from "../worker.js";
{
  assert.deepEqual(stepMonths([["2026-10-22", 36], ["2026-12-10", 35]], "2026-11", "2026-12-13"), [["2026-11-01", 36], ["2026-12-01", 35]]);
  assert.deepEqual(monthEnds([["2026-11-03", 1], ["2026-11-28", 2], ["2026-12-01", 3]]), [["2026-11-01", 2], ["2026-12-01", 3]]);
  assert.equal(normalizeCode("evds", " tp.dk.usd.a.ytl "), "TP.DK.USD.A.YTL");
  assert.equal(normalizeCode("evds", "rm -rf"), null);
  assert.equal(normalizeCode("fred", "unrate"), "UNRATE");
  assert.equal(normalizeCode("fred", "A&B"), null);
  assert.equal(inferFreq([["01-12-2026", 1], ["02-12-2026", 2], ["03-12-2026", 3]]), "g");
  assert.equal(inferFreq([["2026-9", 1], ["2026-10", 2], ["2026-11", 3]]), "a");

  const kv5 = new Map();
  const KV5 = { get: async (k) => kv5.get(k) ?? null, put: async (k, v) => { kv5.set(k, v); }, delete: async (k) => kv5.delete(k) };
  globalThis.fetch = async (u, o = {}) => {
    u = String(u);
    if (u.includes("stlouisfed.org/fred/series?")) return Response.json({ seriess: [{ title: "Unemployment Rate", frequency: "Monthly", units: "Percent" }] });
    if (u.includes("stlouisfed")) {
      const id = new URL(u).searchParams.get("series_id");
      if (id === "YOKBOYLE") return Response.json({ observations: [] });
      const daily = id === "DFEDTARU" || id === "ECBDFR";
      return Response.json({ observations: Array.from({ length: daily ? 400 : 36 }, (_, i) => {
        const d = daily ? new Date(Date.UTC(2025, 10, 8) + i * 86400000) : new Date(Date.UTC(2024, i, 1));
        return { date: d.toISOString().slice(0, 10), value: String(id === "DFEDTARU" ? (i > 390 ? 3.5 : 3.75) : id === "ECBDFR" ? 2 : 4 + i * 0.01) };
      }) });
    }
    if (u.includes("serieList")) return Response.json([{ SERIE_CODE: "TP.OZEL.SERI", SERIE_NAME: "Özel seri (TL)", FREQUENCY_STR: "AYLIK" }]);
    if (u.includes("evds")) {
      const code = new URL(u.replace("igmevdsms-dis/", "igmevdsms-dis/?")).searchParams.get("series");
      const n = code.includes("BISPOLFAIZ") ? 22 : 30; // BIS: Ekim 2026'ya kadar
      return Response.json({ items: Array.from({ length: n }, (_, i) => ({ Tarih: `${2025 + Math.floor(i / 12)}-${(i % 12) + 1}`, [code.replace(/\./g, "_")]: String(code.includes("USA") ? 3.88 : 1000 + i * 10) })) });
    }
    if (u.includes("exp.host")) return Response.json({ data: JSON.parse(o.body).map(() => ({ status: "ok" })) });
    throw new Error("beklenmeyen " + u);
  };
  const env5 = { EVDS_API_KEY: "k", FRED_API_KEY: "f", CHAT: KV5, EXPO_PUSH_TOKENS: "ExponentPushToken[a]" };
  const now = new Date("2026-12-13T08:00:00Z");
  const peers = await buildPolicyPeers(env5, now);
  const usa = peers.ulkeler.find((u) => u.kod === "USA");
  assert.equal(usa.son, 3.5);
  assert.equal(usa.tarih, "12.12.26");
  assert.ok(usa.guncel);
  const tur = peers.ulkeler.find((u) => u.kod === "TUR");
  assert.equal(tur.son, 36);
  assert.equal(tur.gecmis.t[tur.gecmis.t.length - 1], "2026-12-01");
  assert.match(peers.kaynak, /BIS ay sonu \(son: Eki 26\)/);

  const H5 = { "x-device": "ExponentPushToken[a]", "content-type": "application/json" };
  const post = (b) => worker.fetch(new Request("https://x/ozel-gosterge", { method: "POST", headers: H5, body: JSON.stringify(b) }), env5, {});
  const pv = await (await post({ kaynak: "fred", kod: "unrate", onizleme: true })).json();
  assert.equal(pv.def.ad, "Unemployment Rate");
  assert.equal(pv.def.birim, "%");
  assert.equal(pv.def.grup, "dunya");
  assert.ok(!kv5.get("ozel-v1:ExponentPushToken[a]"), "önizleme kaydetmez");
  assert.equal((await post({ kaynak: "fred", kod: "YOKBOYLE" })).status, 400);
  assert.equal((await post({ kaynak: "evds", kod: "kötü kod" })).status, 400);
  const add = await (await post({ kaynak: "evds", kod: "TP.OZEL.SERI", donusum: "yillik", ad: "Benim serim" })).json();
  assert.equal(add.eklendi.formul, "3");
  assert.equal(add.eklendi.birim, "%");
  assert.equal(add.eklendi.grup, "tr");
  assert.equal((await post({ kaynak: "evds", kod: "TP.OZEL.SERI", donusum: "yillik" })).status, 400, "aynı gösterge iki kez eklenmez");
  const add2 = await (await post({ kaynak: "evds", kod: "TP.OZEL.SERI", donusum: "duzey", birim: "TL" })).json();
  assert.equal(add2.eklendi.birim, "TL");
  const g = await (await worker.fetch(new Request("https://x/gostergeler?ozet=1", { headers: H5 }), env5, {})).json();
  const mine = g.kartlar.filter((k) => k.ozel);
  assert.equal(mine.length, 2);
  assert.equal(mine[0].ad, "Benim serim");
  assert.ok(g.kartlar.some((k) => k.id === "aylik_tufe"));
  // başka cihaz görmez
  const other = await (await worker.fetch(new Request("https://x/gostergeler?ozet=1", { headers: { "x-device": "ExponentPushToken[b]" } }), { ...env5, EXPO_PUSH_TOKENS: "ExponentPushToken[a],ExponentPushToken[b]" }, {})).json();
  assert.equal(other.kartlar.filter((k) => k.ozel).length, 0);
  // özel göstergeye alarm, tetiklenince bildirim
  const al5 = await (await worker.fetch(new Request("https://x/alarmlar", { method: "POST", headers: H5, body: JSON.stringify({ id: add2.eklendi.id, esik: 100, son: 1290 }) }), env5, {})).json();
  assert.equal(al5.alarmlar.length, 1);
  assert.ok(!al5.alarmlar[0].def);
  const raw = JSON.parse(kv5.get("alarmlar-v1")); raw[0].yon = "yukari"; kv5.set("alarmlar-v1", JSON.stringify(raw));
  assert.deepEqual(await checkAlarms(env5, now), { kontrol: 1, tetiklenen: 1 });
  // silme
  const d5 = await (await worker.fetch(new Request(`https://x/ozel-gosterge?id=${add.eklendi.id}`, { method: "DELETE", headers: H5 }), env5, {})).json();
  assert.equal(d5.liste.length, 1);
  const g2 = await (await worker.fetch(new Request("https://x/gostergeler", { headers: H5 }), env5, {})).json();
  assert.equal(g2.kartlar.filter((k) => k.ozel).length, 1);
}
console.log("v1.8 testleri geçti: güncel politika faizleri, özel göstergeler");

// v1.9: katalog, değişim etiketleri, hesaplanan göstergeler, katalogdan ekleme
import { indicatorCard as kart19, toIndicatorDef, hesapRows, DEFAULT_IDS } from "../worker.js";
import { KATALOG } from "../katalog.js";
{
  const def = (id) => toIndicatorDef(KATALOG.find((k) => k.id === id));
  const gun = (n, f) => Array.from({ length: n }, (_, i) => [new Date(Date.UTC(2026, 10, 1) + i * 86400000).toISOString().slice(0, 10), f(i)]);
  const ay = (n, f) => Array.from({ length: n }, (_, i) => [`${2025 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}-01`, f(i)]);
  // bp: politika benzeri faiz, son 30 gün
  let k = kart19(def("tlref"), gun(40, (i) => (i < 35 ? 39.5 : 38.99)));
  assert.equal(k.degisim.metin, "−51 bp");
  assert.equal(k.degisim.kiyas, "son 30 gün");
  // puan, aylık
  k = kart19(def("tufe"), ay(14, (i) => 30 + i * 0.1));
  assert.equal(k.degisim.metin, "+0,10 puan");
  assert.equal(k.degisim.kiyas, "önceki aya göre");
  // piyasa: günlük değişim kartta, 30 günlük detayda
  k = kart19(def("bist100"), gun(40, (i) => (i < 39 ? 10000 + i * 10 : 10000 + 38 * 10 + 100)));
  assert.equal(k.degisim.kiyas, "önceki güne göre");
  assert.equal(k.degisim.metin, "+%0,96");
  assert.equal(k.degisim30.kiyas, "son 30 gün");
  // mutlak, haftalık rezerv (milyon $ → mlr $)
  k = kart19(def("rezerv"), gun(30, (i) => 141500 - (i === 29 ? 1250 : 0)).filter((_, i) => i % 7 === 1 || i === 29));
  assert.match(k.degisim.metin, /^−1,3 mlr \$ \(%0,9\)$/);
  assert.equal(k.degisim.kiyas, "önceki haftaya göre");
  // yüzde, günlük kur
  k = kart19(def("usd"), gun(40, (i) => 50 + (i >= 39 ? 1 : 0)));
  assert.equal(k.degisim.metin, "+%2,00");
  // çeyreklik etiket
  k = kart19(def("gsyh_ceyrek"), [["2026-04-01", 1], ["2026-07-01", 1.5]]);
  assert.equal(k.tarih, "3. çeyrek 2026");
  assert.equal(k.degisim.kiyas, "önceki çeyreğe göre");
  assert.ok(!DEFAULT_IDS.includes("faiz"), "BIS politika faizi kartı varsayılanda yok");
  assert.ok(DEFAULT_IDS.length >= 20 && DEFAULT_IDS.length <= 32);

  // hesaplanan göstergeler
  const kv6 = new Map();
  const KV6 = { get: async (x) => kv6.get(x) ?? null, put: async (x, v) => { kv6.set(x, v); }, delete: async (x) => kv6.delete(x) };
  globalThis.fetch = async (u) => {
    u = String(u);
    if (u.includes("evds")) {
      const code = new URL(u.replace("igmevdsms-dis/", "igmevdsms-dis/?")).searchParams.get("series");
      const col = code.replace(/\./g, "_");
      const monthly = /ODANA6|TUKFIYARND/.test(code);
      const n = monthly ? 30 : 60;
      return Response.json({ items: Array.from({ length: n }, (_, i) => {
        if (monthly) return { Tarih: `${2024 + Math.floor(i / 12)}-${(i % 12) + 1}`, [col]: String(code.includes("ODANA6") ? 1000 : 100 * Math.pow(1.02, i)) };
        const d = new Date(Date.UTC(2026, 9, 1) + i * 86400000);
        const v = code.includes("USD") ? 50 : code.includes("EUR") ? 54 : code.includes("KAP03") ? 3110.35 : 39;
        return { Tarih: `${String(d.getUTCDate()).padStart(2, "0")}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${d.getUTCFullYear()}`, [col]: String(v) };
      }) });
    }
    throw new Error("beklenmeyen " + u);
  };
  const env6 = { EVDS_API_KEY: "k", CHAT: KV6, EXPO_PUSH_TOKENS: "ExponentPushToken[a]" };
  let r = await hesapRows(env6, def("sepet"), "2026-10-01", "2026-11-29");
  assert.equal(r[0][1], 52);
  r = await hesapRows(env6, def("gram_altin"), "2026-10-01", "2026-11-29");
  assert.equal(r[r.length - 1][1], 5000);
  r = await hesapRows(env6, def("cari_12ay"), "2025-01-01", "2026-06-30");
  assert.equal(r[r.length - 1][1], 12);
  r = await hesapRows(env6, def("tufe_3a_yillik"), "2024-06-01", "2026-06-30");
  assert.ok(Math.abs(r[r.length - 1][1] - (Math.pow(1.02, 12) - 1) * 100) < 0.01);
  r = await hesapRows(env6, def("tufe_3a_ort"), "2024-06-01", "2026-06-30");
  assert.ok(Math.abs(r[r.length - 1][1] - 2) < 0.001);
  r = await hesapRows(env6, def("tlref_fark"), "2026-10-01", "2026-11-29");
  assert.equal(r[r.length - 1][1], 300); // %39 TLREF − %36 politika faizi
  function r4test(x) { return Math.round(x * 10000) / 10000; }

  // katalog uç noktası: listele, ekle, kaldır, sınır
  const H6 = { "x-device": "ExponentPushToken[a]", "content-type": "application/json" };
  const kat = await (await worker.fetch(new Request("https://x/katalog", { headers: H6 }), env6, {})).json();
  assert.ok(kat.katalog.length > 120 && kat.erisilemeyen.length > 10);
  assert.ok(kat.katalog.find((x) => x.id === "tufe").varsayilan);
  const post = (b) => worker.fetch(new Request("https://x/katalog", { method: "POST", headers: H6, body: JSON.stringify(b) }), env6, {});
  let p = await (await post({ id: "sepet" })).json();
  assert.deepEqual(p.secim, ["sepet"]);
  p = await (await post({ id: "tufe" })).json();
  assert.deepEqual(p.secim, ["sepet"], "varsayılan gösterge seçime eklenmez");
  p = await (await post({ ids: ["cari_cekirdek", "yok_boyle", "gram_altin"] })).json();
  assert.deepEqual(p.secim, ["sepet", "cari_cekirdek", "gram_altin"]);
  const g = await (await worker.fetch(new Request("https://x/gostergeler?ozet=1", { headers: H6 }), { ...env6 }, {})).json();
  const secili = g.kartlar.filter((x) => x.secili).map((x) => x.id).sort();
  assert.deepEqual(secili, ["cari_cekirdek", "gram_altin", "sepet"]);
  p = await (await post({ id: "sepet", ekle: false })).json();
  assert.deepEqual(p.secim, ["cari_cekirdek", "gram_altin"]);
  const env7 = { ...env6, MAX_EKSTRA: "2" };
  const lim = await worker.fetch(new Request("https://x/katalog", { method: "POST", headers: H6, body: JSON.stringify({ id: "sepet" }) }), env7, {});
  assert.equal(lim.status, 400);
}
console.log("v1.9 testleri geçti: katalog, değişim etiketleri, hesaplanan göstergeler");

// Aşama 3: veri deposu (D1) — node:sqlite ile sahte D1
import { DatabaseSync } from "node:sqlite";
import { refreshSeries, storeRows, readRows, cardsFor as cards3, INDICATORS as IND3 } from "../worker.js";
function fakeD1() {
  const db = new DatabaseSync(":memory:");
  const wrap = (q, args = []) => ({
    bind: (...a) => wrap(q, a),
    all: async () => ({ results: db.prepare(q).all(...args) }),
    run: async () => { db.prepare(q).run(...args); return { success: true }; },
    first: async () => db.prepare(q).get(...args) ?? null,
    _exec: () => (/^\s*(select)/i.test(q) ? db.prepare(q).all(...args) : db.prepare(q).run(...args)),
  });
  return { prepare: (q) => wrap(q), batch: async (stmts) => stmts.map((s) => s._exec()), _db: db };
}
{
  const DB = fakeD1();
  let calls = 0, deger = 50;
  globalThis.fetch = async (u) => {
    u = String(u);
    calls++;
    if (u.includes("evds")) {
      const code = new URL(u.replace("igmevdsms-dis/", "igmevdsms-dis/?")).searchParams.get("series");
      const sd = new URL(u.replace("igmevdsms-dis/", "igmevdsms-dis/?")).searchParams.get("startDate");
      const [dd, mm, yy] = sd.split("-").map(Number);
      const s0 = Date.UTC(yy, mm - 1, dd);
      const end = Date.UTC(2026, 11, 11);
      const items = [];
      for (let t = s0; t <= end; t += 86400000) {
        const d = new Date(t);
        items.push({ Tarih: `${String(d.getUTCDate()).padStart(2, "0")}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${d.getUTCFullYear()}`, [code.replace(/\./g, "_")]: String(t === end ? deger : 50) });
      }
      return Response.json({ items });
    }
    throw new Error("beklenmeyen " + u);
  };
  const env8 = { EVDS_API_KEY: "k", DB, ANLIK_KAPALI: "1" };
  const now = new Date("2026-12-12T09:00:00Z");
  // yalnızca usd'yi tazele (parti=1, ilk sırada hangisi gelirse); doğrudan depolama işlevlerini dene
  const r1 = await storeRows(env8, "usd", [["2026-12-10", 50], ["2026-12-11", 51]], now);
  assert.deepEqual(r1, { yeni: 2, revize: 0, degisen: [] });
  const r2 = await storeRows(env8, "usd", [["2026-12-10", 50], ["2026-12-11", 51.5], ["2026-12-12", 52]], now);
  assert.deepEqual(r2, { yeni: 1, revize: 1, degisen: [{ t: "2026-12-11", eski: 51, yeni: 51.5 }] });
  const rev = DB._db.prepare("SELECT * FROM revizyon").all();
  assert.equal(rev.length, 1);
  assert.equal(rev[0].eski, 51);
  assert.deepEqual((await readRows(env8, "usd", "2026-12-11")).map((x) => x[1]), [51.5, 52]);
  const ilk = DB._db.prepare("SELECT ilk_v, v FROM gozlem WHERE seri='usd' AND t='2026-12-11'").get();
  assert.deepEqual([ilk.ilk_v, ilk.v], [51, 51.5], "ilk açıklanan değer korunur");

  // toplu tazeleme: FRED anahtarı yok → yalnızca EVDS ve hesap serileri
  DB._db.exec("DELETE FROM gozlem; DELETE FROM revizyon;");
  const r3 = await refreshSeries(env8, now, 5);
  assert.equal(r3.islenen + r3.hata.length, 5);
  assert.ok(r3.yeni > 1000, "ilk doldurma 10 yıllık geçmişi alır");
  assert.ok(r3.kalan > 50);
  const r4 = await refreshSeries(env8, new Date(now.getTime() + 60000), 200);
  const r5 = await refreshSeries(env8, new Date(now.getTime() + 120000), 200);
  assert.equal(r5.vadesi_gelen, 0, "yeni çekilen seri bir saat dolmadan tekrar çekilmez");
  assert.ok(r4.islenen > 60);
  // kartlar veritabanından gelir: kaynak çağrısı yapılmaz
  calls = 0;
  const k = (await cards3(env8, IND3.filter((d) => d.id === "usd" || d.id === "tufe"), now)).filter(Boolean);
  assert.equal(calls, 0);
  assert.equal(k.length, 2);
  assert.ok(k[0].cekim && !k[0].eski);
  // revizyon: kaynakta son gözlem değişince bir sonraki tazelemede yakalanır
  deger = 49;
  const r6 = await refreshSeries(env8, new Date(now.getTime() + 2 * 3600000), 200);
  assert.ok(r6.revize >= 1);
  // eski veri işareti
  const eskiKart = (await cards3(env8, IND3.filter((d) => d.id === "usd"), new Date("2027-01-15T00:00:00Z")))[0];
  assert.equal(eskiKart.eski, true);
  // durum uç noktası
  const sec = await webhookSecret("t");
  const st = await (await worker.fetch(new Request("https://x/veri-durumu", { headers: { "x-kart": sec } }), { ...env8, TELEGRAM_BOT_TOKEN: "t" }, {})).json();
  assert.equal(st.veritabani, true);
  assert.ok(st.dolu > 60);
}
console.log("Aşama 3 testleri geçti: veri deposu, tazeleme, revizyon, güncellik");

// Aşama 4–5: tam seri ve "son PPK'dan bu yana"
import { buildKarsilastirma, referansTarih, degisimMetni } from "../worker.js";
{
  const DB = fakeD1();
  const env9 = { EVDS_API_KEY: "k", DB, EXPO_PUSH_TOKENS: "ExponentPushToken[a]" };
  const now = new Date("2026-12-13T09:00:00Z");
  const gunler = (from, to, f) => { const out = []; for (let t = Date.parse(from); t <= Date.parse(to); t += 86400000) { const d = new Date(t); if (d.getUTCDay() % 6) out.push([d.toISOString().slice(0, 10), f(d)]); } return out; };
  await storeRows(env9, "usd", gunler("2026-09-01", "2026-12-11", (d) => (d < new Date("2026-12-10") ? 50 : 51)), now);
  await storeRows(env9, "rezerv", [["2026-11-27", 136000], ["2026-12-04", 140249], ["2026-12-11", 144449]], now); // haftalık; PPK günü (10 Ara) gözlem yok
  globalThis.fetch = async () => { throw new Error("kaynağa gidilmemeli"); };
  const r = await referansTarih(env9, "ppk", now);
  assert.equal(r.tarih, "2026-12-10");
  assert.equal((await referansTarih(env9, "yilbasi", now)).tarih, "2025-12-31");
  assert.equal((await referansTarih(env9, "er", now)).tarih, "2026-11-12");
  await assert.rejects(() => referansTarih(env9, "2027-01-01", now));
  const k = await buildKarsilastirma(env9, "er", ["usd", "rezerv"], now);
  const usd = k.satirlar.find((x) => x.id === "usd");
  assert.equal(usd.ref_tarih, "2026-11-12");
  assert.equal(usd.degisim.metin, "+%2,00");
  const kp = await buildKarsilastirma(env9, "ppk", ["rezerv"], now);
  const rez = kp.satirlar.find((x) => x.id === "rezerv");
  assert.equal(rez.ref_tarih, "2026-12-04");
  assert.ok(rez.not, "en yakın önceki gözlem notu");
  assert.match(rez.degisim.metin, /^\+4,2 mlr \$ \(%3,0\)$/);
  const k2 = await buildKarsilastirma(env9, "ppk", ["usd"], now);
  assert.equal(k2.satirlar[0].ref_deger, "51,0000 TL");
  assert.equal(k2.satirlar[0].degisim.metin, "+%0,00");
  assert.equal(degisimMetni({ degisim: "bp", birim: "%" }, 36, 35.5).metin, "−50 bp");
  // uç noktalar
  const H9 = { "x-device": "ExponentPushToken[a]" };
  const seri = await (await worker.fetch(new Request("https://x/seri?id=usd", { headers: H9 }), env9, {})).json();
  assert.equal(seri.t[0], "2026-09-01");
  assert.ok(seri.olaylar.ppk.includes("2026-12-10") && seri.olaylar.er.includes("2026-11-12"));
  const kk = await worker.fetch(new Request("https://x/karsilastir?ref=ppk", { headers: H9 }), env9, {});
  assert.equal(kk.status, 200);
  assert.equal((await worker.fetch(new Request("https://x/karsilastir?ref=bozuk", { headers: H9 }), env9, {})).status, 400);
  assert.equal((await worker.fetch(new Request("https://x/seri?id=usd", { headers: { "x-device": "z" } }), env9, {})).status, 403);
}
console.log("Aşama 4–5 testleri geçti: tam seri, son PPK/ER/yılbaşından bu yana");

import { katalogGostergesi, enflasyonSenaryosu, runTool as rt6 } from "../worker.js";
{
  const DB = fakeD1();
  const env6 = { EVDS_API_KEY: "k", DB };
  const now = new Date("2026-12-13T09:00:00Z");
  const ay = (i) => { const y = 2021 + Math.floor(i / 12), m = (i % 12) + 1; return `${y}-${String(m).padStart(2, "0")}-01`; };
  // Aylık TÜFE: 2021-01..2026-11 (71 ay); son 12 ay %2, son değer 1,11
  const tufeAylik = Array.from({ length: 71 }, (_, i) => [ay(i), i === 70 ? 1.11 : i > 58 ? 2 : 3]);
  await storeRows(env6, "aylik_tufe", tufeAylik, now);
  // Yıllık TÜFE: 2023-11'de 61,98 zirve, sonra düşüş; son değer 30,08 (Ekim 29,77)
  await storeRows(env6, "tufe", Array.from({ length: 71 }, (_, i) => [ay(i), i === 70 ? 30.08 : i === 69 ? 29.77 : i === 34 ? 61.98 : i > 34 ? 60 - (i - 34) * 0.8 : 20 + i]), now);
  globalThis.fetch = async () => { throw new Error("kaynağa gidilmemeli"); };
  const k = await katalogGostergesi(env6, { id: "tufe" }, now);
  assert.equal(k.rows.length, 12);
  assert.equal(k.rows[k.rows.length - 1][1], 30.08);
  assert.ok(k.uc && k.uc.degerlendirme);
  assert.equal(k.seri_kodu, "TP.TUKFIY2025.GENEL");
  assert.ok(k._tum.length >= 12 && !JSON.stringify(k).includes("_tum"));
  await assert.rejects(() => katalogGostergesi(env6, { id: "yok_boyle" }, now));
  const s = await enflasyonSenaryosu(env6, { aylik_varsayim: "1.5" }, now);
  assert.equal(s.patika.length, 1);
  assert.equal(s.patika[0].ay, "Ara 26");
  const s2 = await enflasyonSenaryosu(env6, { hedef_yillik: 25, ay_sayisi: 13 }, now);
  assert.equal(s2.hedef.hedef_ay, "Ara 27");
  assert.ok(s2.hedef.gereken_sabit_aylik > 1.8 && s2.hedef.gereken_sabit_aylik < 1.9, String(s2.hedef.gereken_sabit_aylik));
  assert.equal((await rt6(env6, "hesapla", { islem: "yillik_bilesik", a: 1.5 })).sonuc, 19.56);

  // Reel politika faizi: BIS aylık + PPK karar tablosu, Fisher
  const evds = (code, rows) => ({ items: rows.map(([t, v]) => ({ Tarih: t, [code.replace(/\./g, "_")]: v })) });
  let istenen = [];
  globalThis.fetch = async (u) => {
    const url = String(u); istenen.push(url);
    if (url.includes("TP.BISPOLFAIZ.TUR")) return Response.json(evds("TP.BISPOLFAIZ.TUR", [["2025-10", 39.5], ["2025-11", 39.5], ["2025-12", 99]]));
    if (url.includes("TP.PKAUO.S01.E.U")) return Response.json(evds("TP.PKAUO.S01.E.U", [["2025-11", 23.5], ["2025-12", 23], ["2026-11", 22]]));
    throw new Error("beklenmeyen " + url);
  };
  const { hesapRows: hr6 } = await import("../worker.js");
  const def = IND3.find((d) => d.id === "reel_faiz_bek");
  const rr = await hr6({ EVDS_API_KEY: "k" }, def, "2025-10-01", "2026-12-13");
  // Kasım 2025: BIS 39,5 → (1,395/1,235 − 1) = 12,96; Aralık 2025 ve sonrası PPK tablosundan (38 → 36)
  assert.deepEqual(rr, [["2025-11-01", 12.96], ["2025-12-01", 12.2], ["2026-11-01", 11.48]]);

  // Kartta uç değer satırı
  const kartDef = IND3.find((d) => d.id === "tufe");
  const kart = (await import("../worker.js")).indicatorCard(kartDef, [[ay(0), 10], ...Array.from({ length: 20 }, (_, i) => [ay(i + 1), 20 + i]), [ay(21), 5]], now);
  assert.equal(kart.uc.tur, "dip");
}
console.log("Aşama 6 testleri geçti: katalog aracı, enflasyon senaryosu, reel faiz, uç değer kartı");

// Anlık piyasa fiyatları
import { anlikFiyatlar, anlikUygula } from "../anlik.js";
{
  const now = new Date("2026-12-14T12:00:00Z");
  const yahooYanit = (v, t) => Response.json({ chart: { result: [{ meta: { regularMarketPrice: v, regularMarketTime: Math.floor(Date.parse(t) / 1000) } }] } });
  const ff = async (u) => {
    u = String(u);
    if (u.includes("BZ%3DF")) return yahooYanit(63.2, "2026-12-14T11:45:00Z");
    if (u.includes("yahoo") && u.includes("XU100")) return new Response("x", { status: 429 });
    if (u.includes("stooq") && u.includes("usdtry")) return new Response("Symbol,Date,Time,Close\nUSDTRY,2026-12-14,12:30:00,51.21\n");
    if (u.includes("yahoo")) return new Response("x", { status: 429 });
    return new Response("Symbol,Date,Time,Close\nX,N/D,N/D,N/D\n");
  };
  const a = await anlikFiyatlar({}, { fetchFn: ff });
  assert.equal(a.brent.v, 63.2);
  assert.equal(a.brent.kaynak, "Yahoo Finance");
  assert.equal(a.usd.kaynak, "Stooq");
  assert.ok(a.bist100.hata);
  const def = IND3.find((d) => d.id === "brent");
  const rows = [["2026-12-09", 70], ["2026-12-10", 68]];
  const r = anlikUygula(def, rows, a.brent, now);
  assert.deepEqual(r.rows[r.rows.length - 1], ["2026-12-14", 63.2]);
  assert.equal(r.anlik.mod, "ana");
  // Yan mod (USD/TL): resmî seri değişmez
  const u = anlikUygula(IND3.find((d) => d.id === "usd"), [["2026-12-11", 51]], a.usd, now);
  assert.equal(u.rows.length, 1);
  assert.equal(u.anlik.deger, 51.21);
  // Makul aralık dışı ve eski fiyat kullanılmaz
  assert.equal(anlikUygula(def, rows, { ...a.brent, v: 6.3 }, now).anlik, null);
  assert.equal(anlikUygula(def, rows, { ...a.brent, t: "2026-12-01T00:00:00Z" }, now).anlik, null);
  // Kart: son değer anlık fiyat, kaynak bilgisi ayrı
  const DB = fakeD1();
  const envA = { EVDS_API_KEY: "k", DB };
  await storeRows(envA, "brent", [["2026-12-08", 101.36], ["2026-12-09", 70], ["2026-12-10", 68]], now);
  globalThis.fetch = ff;
  const kart = (await cards3(envA, [def], now)).filter(Boolean)[0];
  assert.equal(kart.deger, "63,20 $");
  assert.ok(kart.anlik && /Yahoo/.test(kart.anlik.kaynak));
  assert.ok(!kart.eski);
}
console.log("Anlık fiyat testleri geçti");

// Asistan sorduğunda seri tazelenir: KFE kasım verisi yayımlandı ama depoda ekim var
import { seriTazele, yenilemeDk, katalogGostergesi as kg10 } from "../worker.js";
{
  const DB = fakeD1();
  const envT = { EVDS_API_KEY: "k", DB, ANLIK_KAPALI: "1" };
  const now = new Date("2026-12-16T07:45:00Z");
  const kfe = IND3.find((d) => d.id === "kfe");
  const aylar = Array.from({ length: 22 }, (_, i) => { const y = 2025 + Math.floor(i / 12), m = (i % 12) + 1; return [`${y}-${String(m).padStart(2, "0")}-01`, 30 + i * 0.1]; });
  await storeRows(envT, "kfe", aylar, new Date("2026-12-16T03:00:00Z")); // 2025-01 … 2026-10
  await DB.prepare("INSERT INTO seri (id, son_cekim, son_gozlem, gozlem_sayisi, hata) VALUES ('kfe', '2026-12-16T03:00:00.000Z', '2026-10-01', 22, NULL)").run();
  let cagri = 0;
  globalThis.fetch = async (u) => { cagri++; return Response.json({ items: [...aylar.slice(-12), ["2026-11-01", 33.5]].map(([t, v]) => ({ Tarih: t.slice(0, 7).replace(/-0?/, "-"), TP_KFE_TR: v })) }); };
  const k = await kg10(envT, { id: "kfe" }, now);
  assert.equal(k.rows[k.rows.length - 1][0], "2026-11-01", "kasım verisi soruda alınır");
  assert.match(k.not_tazelik, /1 yeni gözlem/);
  // 20 dakika içinde tekrar sorulursa kaynağa gidilmez
  const once = cagri;
  assert.equal((await seriTazele(envT, kfe, new Date("2026-12-16T07:55:00Z"))).durum, "taze");
  assert.equal(cagri, once);
  // Yayım saatlerinde aylık seriler 30 dakikada bir, akşam 6 saatte bir
  assert.equal(yenilemeDk("a", new Date("2026-12-16T08:00:00Z")), 30);
  assert.equal(yenilemeDk("a", new Date("2026-12-16T20:00:00Z")), 360);
  assert.equal(yenilemeDk("a", new Date("2026-12-19T08:00:00Z")), 360, "cumartesi");
  assert.equal(yenilemeDk("g", new Date("2026-12-16T08:00:00Z")), 60);
}
console.log("Tazelik testleri geçti: soruda anında tazeleme, yayım saatlerinde sık yenileme");

// GSYH kaynak göçü: eski seri kayıtları bir kez silinir; çeyreklik grafikler 2026-Ç3 biçiminde
import { kaynakGocu, buildCharts as bc11 } from "../worker.js";
{
  const DB = fakeD1();
  const m = new Map();
  const envG = { DB, CHAT: { get: async (k) => m.get(k) ?? null, put: async (k, v) => { m.set(k, v); }, delete: async (k) => { m.delete(k); } } };
  await storeRows(envG, "gsyh_ceyrek", [["2026-04-01", 0.76], ["2026-07-01", 1.58]], new Date());
  await storeRows(envG, "tufe", [["2026-10-01", 29.77], ["2026-11-01", 30.08]], new Date());
  assert.deepEqual(await kaynakGocu(envG), ["goc-gsyh-v1", "goc-dxy-anaegilim-v1"]);
  assert.equal((await readRows(envG, "gsyh_ceyrek", "2000-01-01")).length, 0, "eski GSYH gözlemleri silinir");
  assert.equal((await readRows(envG, "tufe", "2000-01-01")).length, 2, "diğer seriler korunur");
  assert.deepEqual(await kaynakGocu(envG), [], "bir kez çalışır");
  const ch = bc11([{ seri_kodu: "TP.GSYIH30.HY.B1GQ", formul: "1", rows: [["2026-Q1", 0.25], ["2026-Q2", 1.05], ["2026-Q3", 0.61], ["2025-Q4", 0.27]].sort(), total: 4 }]);
  assert.deepEqual(ch[0].labels, ["2025-Ç4", "2026-Ç1", "2026-Ç2", "2026-Ç3"]);
}
console.log("GSYH göç ve çeyrek etiketi testleri geçti");

// Mini App CSV dışa aktarımı
import { csvYap, csvDosyaAdi } from "../worker.js";
{
  const t = csvYap(["Tarih", "GSYH Çeyreklik (%)"], [["2026-07-01", 0.61], ["2026-04-01", -1.05], ["2026-01-01", null]]);
  assert.ok(t.startsWith("\ufeffTarih;GSYH Çeyreklik (%)\r\n"));
  assert.ok(t.includes("2026-07-01;0,61\r\n") && t.includes("2026-04-01;-1,05\r\n") && t.includes("2026-01-01;\r\n"));
  assert.equal(csvYap(["a"], [['x;"y"']]).split("\r\n")[1], '"x;""y"""');
  assert.equal(csvDosyaAdi("GSYH Çeyreklik Büyüme (MTA)", new Date("2026-12-16T10:00:00Z")), "gsyh-ceyreklik-buyume-mta-2026-12-16.csv");
}
console.log("CSV testleri geçti");

// GSYH çeyreklik ve yıllık kartları birbirinin son değerini taşır
import { esliEkle } from "../worker.js";
{
  assert.ok(DEFAULT_IDS.includes("gsyh_yillik") && DEFAULT_IDS.indexOf("gsyh_yillik") < DEFAULT_IDS.indexOf("gsyh_ceyrek"));
  const kartlar = esliEkle([
    { id: "gsyh_yillik", ad: "GSYH Yıllık Büyüme", deger: "%2,95", tarih: "3. çeyrek 2026", degisim: { metin: "+0,71 puan" } },
    { id: "gsyh_ceyrek", ad: "GSYH Çeyreklik Büyüme (MTA)", deger: "%0,61", tarih: "3. çeyrek 2026", degisim: { metin: "−0,44 puan" } },
    { id: "tufe", ad: "Yıllık TÜFE", deger: "%30,08" },
  ], [{ id: "gsyh_yillik", esli: "gsyh_ceyrek" }, { id: "gsyh_ceyrek", esli: "gsyh_yillik" }, { id: "tufe" }]);
  assert.equal(kartlar[1].esli.deger, "%2,95");
  assert.equal(kartlar[0].esli.id, "gsyh_ceyrek");
  assert.equal(kartlar[2].esli, undefined);
}
console.log("Eşli gösterge testleri geçti");

// Gösterge sırası: faizler üstte, enflasyon ortada; cari denge 12 aylık toplamla birlikte
import { kartSirala } from "../worker.js";
{
  const s = kartSirala([{ id: "usd", kategori: "piyasa" }, { id: "tufe", kategori: "enflasyon" }, { id: "tlref", kategori: "para" }, { id: "mevduat", kategori: "banka" }, { id: "gsyh", kategori: "faaliyet" }, { id: "ozel" }]).map((k) => k.id);
  assert.deepEqual(s, ["tlref", "mevduat", "tufe", "gsyh", "usd", "ozel"]);
  assert.ok(DEFAULT_IDS.includes("cari_12ay") && DEFAULT_IDS.indexOf("cari_12ay") < DEFAULT_IDS.indexOf("cari"));
}
console.log("Sıralama testleri geçti");

// Ana eğilim (B ve C, MA, 3 aylık ortalama, yıllıklandırılmış) — Kasım 2026: B 1,68, C 1,72 → ~%22,4
import { anaEgilim } from "../worker.js";
{
  const seri = (ay) => { let v = 100; return [["2026-07-01", v], ...ay.map((a, i) => [`2026-${String(8 + i).padStart(2, "0")}-01`, (v *= 1 + a / 100)])]; };
  const r = anaEgilim(seri([1.9264608, 1.67611073, 1.6882138, 1.68502264]), seri([1.91265599, 1.73681614, 1.69508412, 1.72129399]));
  assert.equal(r.length, 2);
  assert.equal(r[1][0], "2026-11-01");
  assert.ok(Math.abs(r[1][1] - 22.41) < 0.05, String(r[1][1]));
  assert.ok(DEFAULT_IDS.includes("ana_egilim") && DEFAULT_IDS.includes("bek_reel_12") && DEFAULT_IDS.includes("bek_hane_12"));
}

// Resmî ana eğilim: rapor satırları birleşir, yeni rapor eskisini geçer, 3 aylık ortalama yıllıklandırılır
import { anaEgilimBirlestir, anaEgilimSatirlar, yilliklandir } from "../worker.js";
{
  let tb = anaEgilimBirlestir({}, [{ t: "2026-10-01", aylik: 1.78, ort3: 1.80, rapor: "2026-10" }, { t: "2026-09-01", aylik: 1.9, ort3: 1.95, rapor: "2026-10" }]);
  tb = anaEgilimBirlestir(tb, [{ t: "2026-11-01", aylik: 1.70, ort3: 1.74, rapor: "2026-11" }, { t: "2026-10-01", aylik: 1.78, ort3: 1.81, rapor: "2026-11" }, { t: "bozuk", ort3: 1 }]);
  tb = anaEgilimBirlestir(tb, [{ t: "2026-10-01", aylik: 9, ort3: 9, rapor: "2026-10" }]);
  assert.equal(tb["2026-10-01"].ort3, 1.81, "yeni rapor geçerli");
  const rows = anaEgilimSatirlar(tb);
  assert.deepEqual(rows.map((r) => r[0]), ["2026-09-01", "2026-10-01", "2026-11-01"]);
  assert.ok(Math.abs(rows[2][1] - 22.98) < 0.02, String(rows[2][1]));
  assert.equal(yilliklandir(0), 0);
}
// DXY: Yahoo geçmişi, Fed geniş dolar endeksi varsayılandan çıktı
import { yahooGecmis } from "../anlik.js";
{
  const sahte = async () => ({ ok: true, json: async () => ({ chart: { result: [{ timestamp: [1765800000, 1765886400, 1765972800], indicators: { quote: [{ close: [98.1234, null, 98.5] }] } }] } }) });
  const r = await yahooGecmis("DX-Y.NYB", "2025-12-15", "2025-12-18", sahte);
  assert.deepEqual(r, [["2025-12-15", 98.123], ["2025-12-17", 98.5]]);
  assert.ok(DEFAULT_IDS.includes("dxy") && !DEFAULT_IDS.includes("genis_dolar"));
  assert.equal(INDICATORS.find((d) => d.id === "dxy").kaynak, "yahoo");
}
console.log("Ana eğilim testleri geçti");

// Ekonomik gündem ve akıllı soru önerileri
import { gundemOlustur, donemMetni, trGun } from "../gundem.js";
import { yeniAciklananlar, CB_MEETINGS as TOPLANTILAR } from "../worker.js";
{
  const kartlar = [
    { id: "tufe", ad: "Yıllık TÜFE", kategori: "enflasyon", frekansK: "a", kaynak: "TCMB EVDS" },
    { id: "rezerv", ad: "Brüt Uluslararası Rezervler", kisaAd: "Brüt rezerv", kategori: "rezerv", frekansK: "h" },
    { id: "usd", ad: "USD/TL", kategori: "piyasa", frekansK: "g", uc: { tur: "yuksek", yon: 1, metin: "Mart 2025'ten bu yana en yüksek" } },
    { id: "gsyh_yillik", ad: "GSYH Yıllık Büyüme", kategori: "faaliyet", frekansK: "c" },
  ];
  const mevcut = new Set(INDICATORS.map((d) => d.id));
  // 1) TÜFE bugün açıklandı → "Bugün Açıklanan Veriler", gerçekleşen/önceki ayrı alanlarda
  const now = new Date("2026-12-03T08:30:00Z");
  let g = gundemOlustur({ kartlar, mevcut, now, yeniler: [
    { id: "tufe", t: "2026-11-01", deger: "%30,08", onceki_t: "2026-10-01", onceki_deger: "%29,77", ilk_cekim: "2026-12-03T07:05:00Z", resmiSaat: "10:00" },
    { id: "rezerv", t: "2026-11-27", deger: "136,7 mlr $", onceki_t: "2026-11-20", onceki_deger: "135,1 mlr $", ilk_cekim: "2026-12-03T08:00:00Z" },
  ] });
  assert.equal(g.gundem.baslik, "Bugün Açıklanan Veriler");
  assert.equal(g.gundem.ogeler[0].id, "tufe", "TÜFE önce gelir");
  assert.deepEqual([g.gundem.ogeler[0].gercek, g.gundem.ogeler[0].onceki, g.gundem.ogeler[0].beklenti, g.gundem.ogeler[0].saat], ["%30,08", "%29,77", null, "10:00"]);
  assert.equal(g.gundem.ogeler[1].saatTuru, "tespit");
  assert.match(g.oneriler.enflasyon[0].soru, /^Kasım enflasyon verisinin öne çıkan unsurları/);
  assert.match(g.oneriler.para[0].soru, /Brüt rezervler geçen haftaya göre/);
  assert.ok(g.oneriler.piyasa.some((x) => x.soru === "USD/TL: Mart 2025'ten bu yana en yüksek. Bu seviyeyi tarihsel bağlamı ve son eğilimiyle değerlendirir misin?"), "uç değer sorusu");
  for (const k of ["enflasyon", "para", "piyasa", "makro"]) assert.ok(g.oneriler[k].length >= 4, k);
  // Kartta görünen kısa biçim: her öneride var ve kısa
  for (const k of ["enflasyon", "para", "piyasa", "makro"]) for (const o of g.oneriler[k]) assert.ok(o.kisa && o.kisa.length <= 70, `${k}: ${o.kisa}`);
  assert.equal(g.oneriler.enflasyon[0].kisa, "Kasım TÜFE verisinin öne çıkan unsurları neler?");
  // 2) Veri yok, PPK yarın → bugün açıklanacak yok; sıradaki önemli veri; PPK öncesi soru en üstte
  g = gundemOlustur({ kartlar, mevcut, now: new Date("2027-01-20T09:00:00Z"), toplantilar: TOPLANTILAR, takvim: [{ title: "Tüketici Fiyat Endeksi, Aralık 2026", date: "2027-02-03" }] });
  assert.equal(g.gundem.baslik, "Sıradaki Önemli Veri");
  assert.equal(g.gundem.ogeler[0].banka, "TCMB");
  assert.equal(g.gundem.ogeler[0].saat, "14:00");
  assert.equal(g.oneriler.para[0].soru, "Son PPK toplantısından bu yana ekonomik görünüm nasıl değişti?");
  // 3) Bugün TÜİK takvimi → "Bugün Açıklanacak Veriler"
  g = gundemOlustur({ kartlar, mevcut, now: new Date("2027-02-03T05:00:00Z"), takvim: [{ title: "Tüketici Fiyat Endeksi, Ocak 2027", date: "2027-02-03" }, { title: "Konut Satış İstatistikleri", date: "2027-02-03" }] });
  assert.equal(g.gundem.baslik, "Bugün Açıklanacak Veriler");
  assert.deepEqual(g.gundem.ogeler.map((x) => x.ad), ["TÜFE", "Konut Satış İstatistikleri"]);
  // 4) Fed kararı dün → "Öne Çıkan Gelişme" ve Fed sorusu
  g = gundemOlustur({ kartlar, mevcut, now: new Date("2027-01-28T09:00:00Z"), kararlar: [{ banka: "Fed", tarih: "2027-01-27", baslik: "Fed faizi sabit tuttu", yakalama: "2027-01-27T19:05:00Z" }] });
  assert.equal(g.gundem.baslik, "Öne Çıkan Gelişme");
  assert.ok(g.oneriler.para.some((x) => x.soru.startsWith("Fed'in son kararının")));
  // Beklentiler ve günün olağan dışı seviyesi
  const bk = { tufe: { "2027-01": "%2,10" }, ppk: { toplanti: "2027-01-21", metin: "%36,00" } };
  let gb = gundemOlustur({ kartlar, mevcut, now: new Date("2027-01-21T06:00:00Z"), toplantilar: TOPLANTILAR, takvim: [{ title: "Tüketici Fiyat Endeksi, Ocak 2027", date: "2027-02-03" }], beklentiler: bk });
  assert.equal(gb.gundem.ogeler[0].beklenti, "%36,00"); assert.equal(gb.gundem.dikkat, undefined, "önem listesinde olmayan uç değer öne çıkmaz");
  gb = gundemOlustur({ kartlar: [{ ...kartlar[0], deger: "%30,08", uc: { tur: "dusuk", metin: "Kasım 2021'den bu yana en düşük" } }], mevcut, now: new Date("2027-02-03T05:00:00Z"), takvim: [{ title: "Tüketici Fiyat Endeksi, Ocak 2027", date: "2027-02-03" }], beklentiler: bk });
  assert.equal(gb.gundem.ogeler[0].beklenti, "aylık %2,10"); assert.equal(gb.gundem.dikkat.id, "tufe");
  gb = gundemOlustur({ kartlar: [{ id: "aylik_tufe", ad: "Aylık TÜFE", kategori: "enflasyon", frekansK: "a" }], mevcut, now: new Date("2027-02-03T08:00:00Z"), yeniler: [{ id: "aylik_tufe", t: "2027-01-01", deger: "%2,30", onceki_t: "2026-12-01", onceki_deger: "%0,80", ilk_cekim: "2027-02-03T07:05:00Z", resmiSaat: "10:00" }], beklentiler: bk });
  assert.equal(gb.gundem.ogeler[0].beklenti, "%2,10"); assert.ok(gb.yeniler.aylik_tufe);
  assert.equal(donemMetni("2026-07-01", "c"), "3. çeyrek");
  assert.equal(trGun("2026-12-03T22:30:00Z"), "2026-12-04");
  // 5) D1: yalnızca gerçekten yeni açıklanan son gözlem; toplu doldurma sayılmaz
  const DB = fakeD1(); const envY = { DB };
  await storeRows(envY, "tufe", [["2026-09-01", 32.87], ["2026-10-01", 29.77]], new Date("2026-11-03T07:05:00Z"));
  await storeRows(envY, "tufe", [["2026-11-01", 30.08]], new Date("2026-12-03T07:05:00Z"));
  await storeRows(envY, "issizlik", [["2026-09-01", 8.4], ["2026-10-01", 8.3]], new Date("2026-12-02T09:00:00Z"));
  const y = await yeniAciklananlar(envY, new Date("2026-12-03T09:00:00Z"));
  assert.deepEqual(y.map((x) => [x.id, x.deger, x.onceki_deger, x.resmiSaat]), [["tufe", "%30,08", "%29,77", "10:00"]]);
}
console.log("Gündem ve öneri testleri geçti");
