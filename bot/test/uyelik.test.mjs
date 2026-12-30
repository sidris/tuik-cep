// Üyelik, push güvenilirliği, zaman makinesi, PPK günü ve senaryo testleri
import assert from "node:assert/strict";
import { KOMUTLAR, ORNEKLER, menuMu } from "../komutlar.js";
import { DatabaseSync } from "node:sqlite";
import worker, { checkAlarms, storeRows, webhookSecret } from "../worker.js";
import { ortam, uyeleriUnut, pushKuyrugu, pushTokens } from "../uyelik.js";
import { duyuruListesi, bilinenAy, turet, benzerDonemler, ayEkle, asgariUcret, benzerlik } from "../zaman.js";
import { brifingTemizle, brifingGonder, senaryo } from "../gunluk.js";

function fakeD1() {
  const db = new DatabaseSync(":memory:");
  const wrap = (q, args = []) => ({
    bind: (...a) => wrap(q, a),
    all: async () => ({ results: db.prepare(q).all(...args) }),
    run: async () => { db.prepare(q).run(...args); return { success: true }; },
    first: async () => db.prepare(q).get(...args) ?? null,
    _exec: () => db.prepare(q).run(...args),
  });
  return { prepare: (q) => wrap(q), batch: async (l) => l.map((x) => x._exec()), _db: db };
}
const kv = () => { const m = new Map(); return { get: async (k) => m.get(k) ?? null, put: async (k, v) => { m.set(k, v); }, delete: async (k) => { m.delete(k); }, _m: m }; };

const T1 = "ExponentPushToken[eski]", T2 = "ExponentPushToken[yeni]";
const A1 = "a".repeat(48), A2 = "b".repeat(48);
{
  const env = { DB: fakeD1(), CHAT: kv(), EXPO_PUSH_TOKENS: T1, ALLOWED_TG_IDS: "1,7", TELEGRAM_BOT_TOKEN: "t", EVDS_API_KEY: "k", ANLIK_KAPALI: "1" };
  const tg = []; let expo = "ok"; const push = [];
  globalThis.fetch = async (u, o = {}) => {
    u = String(u);
    if (u.includes("api.telegram.org")) { tg.push({ m: u.split("/").pop(), ...JSON.parse(o.body) }); return Response.json({ ok: true }); }
    if (u.includes("exp.host")) {
      const l = JSON.parse(o.body);
      if (expo === "500") return new Response("x", { status: 500 });
      if (expo === "kayitsiz") return Response.json({ data: l.map(() => ({ status: "error", message: "x", details: { error: "DeviceNotRegistered" } })) });
      push.push(...l); return Response.json({ data: l.map(() => ({ status: "ok", id: "1" })) });
    }
    if (u.includes("calendar.json")) return Response.json([{ title: "Tüketici Fiyat Endeksi", date: "2026-12-15" }]);
    throw new Error("beklenmeyen " + u);
  };
  const ist = (yol, h = {}, o = {}) => worker.fetch(new Request(`https://x${yol}`, { headers: { "content-type": "application/json", ...h }, ...o }), env, { waitUntil: (p) => bekle.push(p) });
  const bekle = [];
  const kayit = async (a, p, ad = "S26") => (await ist("/cihaz", { "x-anahtar": a }, { method: "POST", body: JSON.stringify({ push: p, ad }) })).json();

  // Eski kayıt: push adresiyle çalışır; anahtar kaydedince yalnızca anahtarla
  assert.equal((await ist("/alarmlar", { "x-device": T1 })).status, 200);
  assert.deepEqual(await kayit(A1, T1), { durum: "onayli", kimlik: T1 });
  assert.equal((await ist("/alarmlar", { "x-device": T1 })).status, 403, "push adresi tek başına artık yetmez");
  assert.equal((await ist("/alarmlar", { "x-device": T1, "x-anahtar": A1 })).status, 200);
  assert.equal(tg.length, 0, "eski kayıt için onay istenmez");

  // Yeni cihaz: bekler, onaylanır, kapatılır
  const y = await kayit(A2, T2, "Ahmet telefonu");
  assert.equal(y.durum, "bekliyor"); assert.match(y.kod, /^\d{6}$/); assert.equal(y.kimlik, undefined);
  assert.equal(tg.length, 1); assert.equal(tg[0].chat_id, "1"); assert.ok(tg[0].text.includes(y.kod));
  assert.equal((await ist("/alarmlar", { "x-device": T2, "x-anahtar": A2 })).status, 403);
  assert.equal((await kayit(A2, T2, "Ahmet telefonu")).kod, y.kod); assert.equal(tg.length, 1, "aynı istek ikinci kez bildirilmez");
  const sec = await webhookSecret("t");
  const dugme = async (from, data) => { await ist("/telegram", { "X-Telegram-Bot-Api-Secret-Token": sec }, { method: "POST", body: JSON.stringify({ callback_query: { id: "q", from: { id: from }, data, message: { chat: { id: 1 }, message_id: 5 } } }) }); await Promise.all(bekle.splice(0)); };
  const onay = tg[0].reply_markup.inline_keyboard[0][0].callback_data;
  await dugme(7, onay);
  assert.equal((await kayit(A2, T2, "Ahmet telefonu")).durum, "bekliyor", "yönetici olmayan onaylayamaz");
  await dugme(1, onay);
  assert.ok(push.some((p) => p.to === T2 && /açıldı/.test(p.title)));
  const o2 = await kayit(A2, T2, "Ahmet telefonu");
  assert.equal(o2.durum, "onayli"); assert.match(o2.kimlik, /^c_/);
  assert.equal((await ist("/alarmlar", { "x-anahtar": A2 })).status, 200);
  assert.deepEqual(pushTokens(await ortam(env)).sort(), [T1, T2].sort());
  await dugme(1, onay.replace("onay", "iptal"));
  assert.equal((await ist("/alarmlar", { "x-anahtar": A2 })).status, 403);
  assert.deepEqual(pushTokens(await ortam(env)), [T1]);
  await dugme(1, onay);

  // Telegram: tanınmayan kişi, onay, env'deki kişinin kapatılması
  const yaz = async (id, text) => { await ist("/telegram", { "X-Telegram-Bot-Api-Secret-Token": sec }, { method: "POST", body: JSON.stringify({ message: { message_id: 1, text, from: { id, first_name: "Can" }, chat: { id, type: "private" } } }) }); await Promise.all(bekle.splice(0)); };
  tg.length = 0;
  await yaz(99, "merhaba"); await yaz(99, "merhaba");
  assert.equal(tg.filter((x) => x.chat_id === "1").length, 1);
  await dugme(1, "u:onay:t:99"); tg.length = 0;
  await yaz(99, "/yardim"); assert.match(tg[0].text, /Merhaba!/);
  // /menu: bütün komutlar listede, düğmeler geçerli; yönetici komutu yalnızca yöneticiye
  assert.ok(KOMUTLAR.every((k) => tg[0].text.includes(`/${k.command}`) && /^[a-z]+$/.test(k.command)));
  assert.doesNotMatch(tg[0].text, /kullanicilar/); assert.ok(tg[0].text.length < 4000);
  assert.equal(tg[0].reply_markup.inline_keyboard.flat().filter((d) => d.callback_data).length, ORNEKLER.length);
  assert.ok(["/start", "/menu", "Menü", "YARDIM", "neler yapabilirsin?"].every(menuMu) && !["menüde ne var", "/yeni"].some(menuMu));
  tg.length = 0; await yaz(1, "/menu"); assert.match(tg[0].text, /kullanicilar/);
  tg.length = 0; await dugme(99, "s:1"); assert.ok(tg.some((x) => x.text === `❓ ${ORNEKLER[1][1]}`));
  tg.length = 0; await dugme(12345, "s:1"); assert.ok(!tg.some((x) => /❓/.test(x.text || "")), "erişimi olmayan düğmeyi kullanamaz");
  await dugme(1, "u:iptal:t:7"); tg.length = 0;
  await yaz(7, "/yardim"); assert.doesNotMatch(tg[0].text, /Merhaba!/);
  await dugme(1, "u:iptal:t:1"); tg.length = 0;
  await yaz(1, "/kullanicilar"); assert.match(tg[0].text, /Ahmet telefonu/); assert.match(tg[0].text, /yönetici/);
  tg.length = 0; await yaz(99, "/kullanicilar"); assert.ok(!tg.some((x) => /👥/.test(x.text || "")), "liste yalnızca yöneticiye");

  // Sabah brifingi ayarı
  const H1 = { "x-anahtar": A1 };
  assert.equal((await (await ist("/tercih", H1)).json()).brifing.saat, "09:00");
  assert.equal((await ist("/tercih", H1, { method: "POST", body: JSON.stringify({ brifing: { saat: "15:00" } }) })).status, 400);
  assert.equal((await ist("/tercih", H1, { method: "POST", body: JSON.stringify({ brifing: { saat: "8:30", bolumler: ["takvim"] } }) })).status, 200);
  assert.throws(() => brifingTemizle({ saat: "07:75" }));
  await yaz(99, "/brifing kapat"); assert.match(tg.at(-1).text, /kapalı/);
  push.length = 0; tg.length = 0;
  await brifingGonder(await ortam(env), new Date("2026-12-15T05:30:00Z"));
  assert.deepEqual(push.map((p) => p.to), [T1], "yalnızca 08:30 seçen");
  await brifingGonder(await ortam(env), new Date("2026-12-15T05:35:00Z")); assert.equal(push.length, 1, "aynı gün ikinci kez gitmez");
  uyeleriUnut(env);
  await brifingGonder(await ortam(env), new Date("2026-12-15T06:00:00Z"));
  assert.deepEqual(push.map((p) => p.to), [T1, T2]);
  assert.deepEqual(tg.map((x) => x.chat_id), ["1"], "kapalı ve iptal kişilere gitmez");

  // Alarm: push başarısızsa kaybolmaz
  const now = new Date("2026-12-15T09:00:00Z");
  await storeRows(env, "usd", [["2026-12-10", 50], ["2026-12-11", 50.1], ["2026-12-14", 51], ["2026-12-15", 52]], now);
  const alarm = { no: "x1", cihaz: T1, id: "usd", ad: "USD/TL", tur: "seviye", esik: 51.5, yon: "yukari" };
  const kur = () => env.CHAT.put("alarmlar-v1", JSON.stringify([alarm]));
  const oku = async () => JSON.parse(await env.CHAT.get("alarmlar-v1"));
  await kur();
  assert.equal((await checkAlarms(await ortam(env), now, { kuru: true })).tetiklenen, 1); assert.equal((await oku()).length, 1, "kuru denetim alarmı silmez");
  push.length = 0; expo = "500";
  const { DB, ...dbsiz } = await ortam(env);
  // Veritabanı yoksa kuyruk da yok: alarm yerinde kalmalı
  const e2 = { ...dbsiz, DB: undefined }; globalThis._f = globalThis.fetch;
  const f0 = globalThis.fetch;
  globalThis.fetch = async (u, o) => (String(u).includes("evds") ? Response.json({ items: [["14-12-2026", 51], ["15-12-2026", 52]].map(([t, v]) => ({ Tarih: t, X: v })) }) : f0(u, o));
  await checkAlarms(e2, now); assert.equal((await oku()).length, 1, "iletilemeyen alarm silinmez");
  globalThis.fetch = f0;
  // Veritabanı varsa kuyruğa alınır ve sonradan gider
  await checkAlarms(await ortam(env), now); assert.equal((await oku()).length, 0);
  assert.equal(env.DB._db.prepare("SELECT COUNT(*) n FROM push_kuyruk").get().n, 1);
  await pushKuyrugu(env, new Date("2026-12-15T09:05:00Z")); assert.equal(env.DB._db.prepare("SELECT deneme FROM push_kuyruk").get().deneme, 1);
  expo = "ok"; const g = await pushKuyrugu(env, new Date("2026-12-15T09:15:00Z")); assert.equal(g.giden, 1); assert.equal(push[0].title, "Alarm: USD/TL");
  assert.equal(env.DB._db.prepare("SELECT COUNT(*) n FROM push_kuyruk").get().n, 0);

  // Yayın ucu yalnızca gizli anahtarla
  assert.equal((await ist("/push-yayin", {}, { method: "POST", body: "{}" })).status, 403);
  const yy = await (await ist("/push-yayin", { "x-kart": sec }, { method: "POST", body: JSON.stringify({ title: "TÜİK", body: "x", data: { id: 1 } }) })).json();
  assert.deepEqual([yy.alici, yy.kabul], [2, 2]);
  expo = "kayitsiz"; await ist("/push-yayin", { "x-kart": sec }, { method: "POST", body: JSON.stringify({ title: "a" }) });
  assert.equal(env.DB._db.prepare("SELECT COUNT(*) n FROM cihaz WHERE push IS NOT NULL").get().n, 0, "kayıtsız push adresi silinir");
}
console.log("üyelik, push ve brifing testleri geçti");

// Zaman makinesi
{
  assert.equal(bilinenAy("tufe", "2018-05-15"), "2018-04"); assert.equal(bilinenAy("tufe", "2018-05-02"), "2018-03");
  assert.equal(bilinenAy("cari12", "2018-05-15"), "2018-02"); assert.equal(bilinenAy("gsyh", "2018-05-15"), "2017-12"); assert.equal(bilinenAy("gsyh", "2018-06-12"), "2018-03");
  assert.equal(ayEkle("2018-01", -1), "2017-12"); assert.equal(ayEkle("2018-12", 1), "2019-01");
  assert.equal(asgariUcret("2022-08-10").deger, 5500.35); assert.equal(asgariUcret("2026-12-26").deger, 28075.5);
  const h = `<a target="_blank" href="/x/DUY2018-48.pdf" title="t"><span class="collection-title pdf"></span></a> <a class="collection-title" href="/wps/DUY2018-48?a=1&amp;b=2" title="t">Faiz Oranlarına İlişkin Basın Duyurusu (2018-48)</a> <div class="collection-tag">13/12/2018</div>
  <a class="collection-title" href="/wps/A.pdf">Faiz Oranlarına İlişkin Basın Duyurusu – 21/12/2006, (2006-80)</a><a href="/k">Kredi Kartı İşlemlerinde Uygulanacak Azami Faiz Oranlarına İlişkin Basın Duyurusu – 26/12/2006</a>`;
  assert.deepEqual(duyuruListesi(h), [{ tarih: "2006-12-21", url: "https://www.tcmb.gov.tr/wps/A.pdf" }, { tarih: "2018-12-13", url: "https://www.tcmb.gov.tr/wps/DUY2018-48?a=1&b=2" }]);
  // Yapay geçmiş: 2010 ortası bugünün kopyası → en benzer dönem çıkmalı
  const ay = []; for (let a = "2005-01"; a <= "2026-12"; a = ayEkle(a, 1)) ay.push(a);
  const s = (f) => Object.fromEntries(ay.map((a, i) => [a, f(a, i)]));
  const iki = (a) => a >= "2026-06" || (a >= "2010-03" && a <= "2010-09");
  const ham = { usd: s((a, i) => 1.3 * 1.01 ** i), tufe: s((a, i) => (iki(a) ? 30 : 8 + (i % 7))), endeks: s((a, i) => 100 * 1.01 ** i), faiz: s((a) => (iki(a) ? 36 : 12)), aofm: s((a) => (iki(a) ? 36 : 12)), bist: s(() => 100), gram: s((a) => (a <= "2026-05" ? 50 : undefined)), ons: s(() => 3000), rezerv: s((a, i) => 50 + i), cari: s(() => -2), kredi: s((a) => (iki(a) ? 35 : 15)), issizlik: s((a) => (iki(a) ? 8 : 11)), reer: s(() => 100),
    gsyh: Object.fromEntries(ay.filter((a) => Number(a.slice(5)) % 3 === 0).map((a) => [a, 4])), gsyhn: Object.fromEntries(ay.filter((a) => Number(a.slice(5)) % 3 === 0).map((a, i) => [a, 2e8 * 1.03 ** i])) };
  const u = turet(ham, [["2026-12-10", 36]]);
  assert.ok(u.s.cari_pay["2018-05"] < 0 && u.s.rezerv_pay["2018-05"] > 0);
  assert.ok(Math.abs(u.s.gram["2026-08"] - (3000 * u.s.usd["2026-08"]) / 31.1035) < 0.02 && u.s._gramHesap["2026-08"]);
  const b = benzerDonemler(u);
  assert.ok(b.donemler[0].ay >= "2010-03" && b.donemler[0].ay <= "2010-09", b.donemler[0].ay);
  assert.ok(b.donemler.every((d) => d.ay <= "2025-12") && b.donemler.length === 5 && /öngörmez/.test(b.not));
  assert.equal(b.donemler[0].sonra[0].sonra.length, 3);
  assert.ok(b.donemler.filter((d) => d.ay >= "2021-12").length <= 1, "son beş yıldan en çok bir dönem");
  assert.match(b.donemler[0].ayrinti.find((x) => x.id === "cari_pay").o, /^−%/);
  const aynı = { tufe: 1, fon: 1, reel: 1, usd_yillik: 1, kredi: 1, cari_pay: 1, rezerv_pay: 1, gsyh: 1, issizlik: 1 };
  assert.equal(benzerlik(aynı, aynı, Object.fromEntries(Object.keys(aynı).map((k) => [k, 1]))).yuzde, 100);
}
console.log("zaman makinesi testleri geçti");

// PPK beklentisi: hangi toplantı, hangi seri
{
  const { ppkBeklentisi } = await import("../worker.js");
  const V = { C: 36, F: 36.5, G: 34.82 }; let anketAy = "2026-12";
  globalThis.fetch = async (u) => Response.json({ items: [{ Tarih: anketAy.replace("-0", "-"), X: V[String(u).match(/S04\.(.)\.U/)[1]] }] });
  const b = (gun, t) => ppkBeklentisi({ EVDS_API_KEY: "k" }, gun, new Date(t));
  const a = await b("2027-01-21", "2026-12-27T09:00:00Z"); assert.equal(a.deger, 36.5); assert.equal(a.anket, "Ocak PPK, Ara 26");
  assert.equal((await b("2027-03-18", "2026-12-27T09:00:00Z")).deger, 34.82);
  assert.equal((await b("2026-12-10", "2026-12-10T12:00:00Z")).deger, 36, "toplantı günü ilk toplantı beklentisi");
  assert.equal(await b("2027-06-10", "2026-12-27T09:00:00Z"), null);
  anketAy = "2027-01"; assert.equal((await b("2027-01-21", "2027-01-20T09:00:00Z")).deger, 36);
  anketAy = "2027-02"; assert.equal((await b("2027-03-18", "2027-02-20T09:00:00Z")).deger, 36, "toplantısız ayda sonraki toplantı ilk sayılır");
}
console.log("PPK beklentisi testleri geçti");

// Senaryolar
{
  const env = { DB: fakeD1(), EVDS_API_KEY: "k", ANLIK_KAPALI: "1" }, now = new Date("2026-12-20T09:00:00Z");
  const ay = Array.from({ length: 30 }, (_, i) => `${ayEkle("2024-06", i)}-01`);
  await storeRows(env, "aylik_tufe", ay.map((t) => [t, 2]), now); await storeRows(env, "tufe", ay.map((t) => [t, 26.82]), now); await storeRows(env, "bek_12ay", ay.map((t) => [t, 20]), now);
  globalThis.fetch = async (u) => { throw new Error("ağ yok " + u); };
  const l = await senaryo(env, null, null, now); assert.equal(l.hedefYil, 2027); assert.equal(l.hazir.length, 8);
  const a = await senaryo(env, "aylik", 1, now); assert.equal(a.sonuc, "%12,68"); assert.equal(a.grafik.labels.at(-1), "Ara 27");
  const hd = await senaryo(env, "hedef", 12.68, now); assert.equal(hd.sonuc, "%1,00");
  const f = await senaryo(env, "faiz", -100, now); assert.equal(f.satirlar[0][2], "%35,00"); assert.equal(f.sonuc, "%12,50");
  await assert.rejects(() => senaryo(env, "aylik", 99, now), RangeError);
}
console.log("senaryo testleri geçti");
