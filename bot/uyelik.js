// Veri Merkezi — kullanıcılar, cihazlar ve güvenilir push gönderimi
//
// Cihaz kimliği: uygulama ilk açılışta rastgele bir anahtar üretir ve telefonun güvenli deposunda saklar.
// Sunucuda anahtarın yalnızca SHA-256 özeti tutulur. Yeni cihaz "bekliyor" olarak kaydedilir; yönetici
// (ALLOWED_TG_IDS'deki ilk kimlik) Telegram'daki düğmeyle onaylar, reddeder ya da sonradan kapatır.
// EXPO_PUSH_TOKENS / ALLOWED_TG_IDS'deki eski kayıtlar çalışmayı sürdürür; cihaz anahtar kaydettiği anda
// push adresi tek başına giriş için yetmez.

const EXPO_PUSH = "https://exp.host/--/api/v2/push/send";
const BEKLEYEN_SINIRI = 10;
const listele = (s) => String(s || "").split(",").map((x) => x.trim()).filter(Boolean);
const rastgele = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => (b % 36).toString(36)).join("");
export async function ozetle256(s) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
}

const SEMA = [
  "CREATE TABLE IF NOT EXISTS cihaz (no TEXT PRIMARY KEY, ozet TEXT NOT NULL UNIQUE, kimlik TEXT NOT NULL, push TEXT, ad TEXT, kod TEXT, durum TEXT NOT NULL, olusturma TEXT, son_gorulme TEXT, tercih TEXT, son_brifing TEXT)",
  "CREATE TABLE IF NOT EXISTS tguye (id TEXT PRIMARY KEY, ad TEXT, durum TEXT NOT NULL, olusturma TEXT, tercih TEXT, son_brifing TEXT)",
  "CREATE TABLE IF NOT EXISTS push_kuyruk (id INTEGER PRIMARY KEY AUTOINCREMENT, ileti TEXT NOT NULL, deneme INTEGER NOT NULL DEFAULT 0, sonraki TEXT NOT NULL, son TEXT NOT NULL)",
];
const hazir = new WeakSet();
async function sema(env) {
  if (!env.DB || hazir.has(env.DB)) return;
  await env.DB.batch(SEMA.map((q) => env.DB.prepare(q)));
  hazir.add(env.DB);
}

// ------------------------------------------------------------ üye tablosu (20 sn bellek)

const bellek = new WeakMap();
export const uyeleriUnut = (env) => { if (env.DB) bellek.delete(env.DB); };

async function uyeler(env) {
  if (!env.DB) return null;
  const b = bellek.get(env.DB);
  if (b && Date.now() - b.zaman < 20000) return b.v;
  try {
    await sema(env);
    const [c, t] = await Promise.all([env.DB.prepare("SELECT * FROM cihaz").all(), env.DB.prepare("SELECT * FROM tguye").all()]);
    const v = { cihazlar: c.results || [], tg: t.results || [] };
    bellek.set(env.DB, { zaman: Date.now(), v });
    return v;
  } catch (e) {
    console.log("üye tablosu okunamadı", e && e.message);
    return b ? b.v : null;
  }
}

// Her istek/zamanlama başında: üyeleri ortama ekler. Sonraki yetki kontrolleri eşzamanlı çalışır.
export async function ortam(env) {
  return { ...env, _uye: await uyeler(env) };
}

// x-anahtar başlığını tanır ve isteği cihazın sunucudaki kimliğiyle yeniden yazar
export async function kimlikCoz(env, request) {
  const anahtar = String(request.headers.get("x-anahtar") || "").trim();
  if (!anahtar || !env._uye) return request;
  const oz = await ozetle256(anahtar);
  const c = env._uye.cihazlar.find((x) => x.ozet === oz);
  if (!c || c.durum !== "onayli") return request;
  env._kimlik = c.kimlik;
  const h = new Headers(request.headers);
  h.set("x-device", c.kimlik);
  return new Request(request, { headers: h });
}

const bagli = (env, push) => !!(env._uye && env._uye.cihazlar.some((c) => (c.push === push || c.kimlik === push) && (c.durum === "onayli" || c.durum === "iptal")));

export function deviceAllowed(env, device) {
  const d = String(device || "").trim();
  if (!d) return false;
  if (env._kimlik) return env._kimlik === d;
  return listele(env.EXPO_PUSH_TOKENS).includes(d) && !bagli(env, d);
}

// Bildirim alacak push adresleri: onaylı cihazlar + henüz anahtar kaydetmemiş eski kayıtlar
export function pushTokens(env) {
  const yeni = env._uye ? env._uye.cihazlar.filter((c) => c.durum === "onayli" && c.push).map((c) => c.push) : [];
  return [...new Set([...yeni, ...listele(env.EXPO_PUSH_TOKENS).filter((t) => !bagli(env, t))])];
}

export const pushAdresi = (env, kimlik) => {
  const c = env._uye && env._uye.cihazlar.find((x) => x.kimlik === kimlik);
  if (c) return c.durum === "onayli" ? c.push || null : null;
  return /^Expo(nent)?PushToken/.test(kimlik) ? kimlik : null;
};

export const yonetici = (env) => listele(env.ALLOWED_TG_IDS)[0] || null;
export function tgIds(env) {
  const t = env._uye ? env._uye.tg : [];
  const kapali = new Set(t.filter((x) => x.durum !== "onayli").map((x) => x.id));
  const ana = yonetici(env);
  return [...new Set([...listele(env.ALLOWED_TG_IDS).filter((id) => id === ana || !kapali.has(id)), ...t.filter((x) => x.durum === "onayli").map((x) => x.id)])];
}

// ------------------------------------------------------------ push: sonucu denetlenen gönderim ve yeniden deneme

async function expoGonder(iletiler, fetchFn) {
  let son = "";
  for (let i = 0; i < 2; i++) {
    if (i) await new Promise((r) => setTimeout(r, 600));
    try {
      const r = await fetchFn(EXPO_PUSH, {
        method: "POST", headers: { "content-type": "application/json", accept: "application/json" }, body: JSON.stringify(iletiler),
      });
      if (!r.ok) { son = `HTTP ${r.status}`; if (r.status < 500 && r.status !== 429) break; continue; }
      const j = await r.json();
      const d = Array.isArray(j.data) ? j.data : j.data ? [j.data] : [];
      return iletiler.map((_, k) => {
        const t = d[k];
        if (t && t.status === "ok") return { durum: "ok" };
        const hata = (t && ((t.details && t.details.error) || t.message)) || "bilet yok";
        return { durum: hata === "DeviceNotRegistered" ? "gecersiz" : "hata", hata };
      });
    } catch (e) { son = String(e && e.message); }
  }
  return iletiler.map(() => ({ durum: "hata", hata: son }));
}

// Döner: her ileti için "ok" (Expo kabul etti) | "kuyruk" (yeniden denenecek) | "gecersiz" (cihaz kaydı yok) | "hata"
export async function pushGonder(env, iletiler, { fetchFn = fetch, now = new Date(), omurSaat = 6 } = {}) {
  const out = [];
  for (let i = 0; i < iletiler.length; i += 100) {
    const parca = iletiler.slice(i, i + 100);
    const s = await expoGonder(parca, fetchFn);
    for (let k = 0; k < parca.length; k++) {
      let d = s[k].durum;
      if (d === "gecersiz") await pushSil(env, parca[k].to);
      if (d === "hata" && env.DB) {
        try {
          await sema(env);
          await env.DB.prepare("INSERT INTO push_kuyruk (ileti, sonraki, son) VALUES (?1, ?2, ?3)")
            .bind(JSON.stringify(parca[k]), new Date(now.getTime() + 4 * 60000).toISOString(), new Date(now.getTime() + omurSaat * 3600000).toISOString()).run();
          d = "kuyruk";
        } catch (e) { console.log("push kuyruğu yazılamadı", e && e.message); }
      }
      if (d !== "ok") console.log("push", d, s[k].hata);
      out.push(d);
    }
  }
  return out;
}

async function pushSil(env, push) {
  if (!env.DB) return;
  await env.DB.prepare("UPDATE cihaz SET push = NULL WHERE push = ?1").bind(push).run().catch(() => {});
  uyeleriUnut(env);
}

// 5 dakikada bir: gönderilemeyen bildirimleri artan aralıkla yeniden dener; süresi geçeni bırakır
export async function pushKuyrugu(env, now = new Date(), { fetchFn = fetch } = {}) {
  if (!env.DB) return { bekleyen: 0 };
  await sema(env);
  const z = now.toISOString();
  await env.DB.prepare("DELETE FROM push_kuyruk WHERE son < ?1 OR deneme >= 8").bind(z).run();
  const { results } = await env.DB.prepare("SELECT id, ileti, deneme FROM push_kuyruk WHERE sonraki <= ?1 ORDER BY id LIMIT 100").bind(z).all();
  if (!results || !results.length) return { bekleyen: 0 };
  const s = await expoGonder(results.map((r) => JSON.parse(r.ileti)), fetchFn);
  let giden = 0;
  for (let k = 0; k < results.length; k++) {
    if (s[k].durum === "ok" || s[k].durum === "gecersiz") {
      if (s[k].durum === "ok") giden++; else await pushSil(env, JSON.parse(results[k].ileti).to);
      await env.DB.prepare("DELETE FROM push_kuyruk WHERE id = ?1").bind(results[k].id).run();
    } else {
      const n = results[k].deneme + 1;
      await env.DB.prepare("UPDATE push_kuyruk SET deneme = ?2, sonraki = ?3 WHERE id = ?1").bind(results[k].id, n, new Date(now.getTime() + 5 * 60000 * 2 ** (n - 1)).toISOString()).run();
    }
  }
  return { denenen: results.length, giden };
}

// sessiz: telefonda ses çıkarmadan listeye düşen bildirim (ikincil bültenler)
export async function pushAll(env, title, body, data = {}, { sessiz = false } = {}) {
  const iletiler = pushTokens(env).map((to) => (sessiz ? { to, title, body, priority: "normal", channelId: "sessiz", data } : { to, title, body, sound: "default", priority: "high", channelId: "tuik", data }));
  return iletiler.length ? pushGonder(env, iletiler) : [];
}

// ------------------------------------------------------------ cihaz kaydı

const dugmeler = (tur, no) => ({ inline_keyboard: [[{ text: "✅ Onayla", callback_data: `u:onay:${tur}:${no}` }, { text: "✖ Reddet", callback_data: `u:red:${tur}:${no}` }]] });

// POST /cihaz — uygulama açılışında çağrılır. Döner: { durum, kimlik?, kod?, tercih? }
export async function cihazKaydi(env, request, tg, now = new Date()) {
  const anahtar = String(request.headers.get("x-anahtar") || "").trim();
  if (!/^[A-Za-z0-9_-]{32,128}$/.test(anahtar)) return Response.json({ hata: "Geçersiz cihaz anahtarı" }, { status: 400 });
  if (!env.DB || !env._uye) return Response.json({ hata: "Kayıt şu an yapılamıyor" }, { status: 503 });
  let b = {};
  try { b = await request.json(); } catch {}
  const push = /^Expo(nent)?PushToken\[[^\]]{1,120}\]$/.test(b.push || "") ? b.push : null;
  const ad = String(b.ad || "Adsız cihaz").replace(/[\r\n<>]/g, " ").trim().slice(0, 60);
  const oz = await ozetle256(anahtar);
  const z = now.toISOString();
  let c = await env.DB.prepare("SELECT * FROM cihaz WHERE ozet = ?1").bind(oz).first();
  if (c) {
    const eski = !c.son_gorulme || now - new Date(c.son_gorulme) > 12 * 3600000;
    if ((push && push !== c.push) || ad !== c.ad || eski) {
      await env.DB.prepare("UPDATE cihaz SET push = COALESCE(?2, push), ad = ?3, son_gorulme = ?4 WHERE no = ?1").bind(c.no, push, ad, z).run();
      uyeleriUnut(env);
    }
  } else {
    const eskiKayit = !!push && listele(env.EXPO_PUSH_TOKENS).includes(push) && !bagli(env, push);
    if (!eskiKayit) {
      await env.DB.prepare("DELETE FROM cihaz WHERE durum = 'bekliyor' AND olusturma < ?1").bind(new Date(now - 7 * 86400000).toISOString()).run();
      const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM cihaz WHERE durum = 'bekliyor'").first();
      if (n && n.n >= BEKLEYEN_SINIRI) return Response.json({ hata: "Bekleyen çok fazla istek var. Daha sonra tekrar dene." }, { status: 429 });
    }
    const no = rastgele(10);
    c = { no, ozet: oz, kimlik: eskiKayit ? push : `c_${rastgele(16)}`, push, ad, kod: String(100000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 900000)), durum: eskiKayit ? "onayli" : "bekliyor" };
    await env.DB.prepare("INSERT INTO cihaz (no, ozet, kimlik, push, ad, kod, durum, olusturma, son_gorulme) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8)")
      .bind(no, oz, c.kimlik, push, ad, c.kod, c.durum, z).run();
    uyeleriUnut(env);
    const y = yonetici(env);
    if (!eskiKayit && y) {
      await tg(env, "sendMessage", { chat_id: y, text: `📱 Yeni cihaz erişim istiyor\n${ad}\nKod: ${c.kod}\n\nTelefonun ekranındaki kod aynıysa onayla.`, reply_markup: dugmeler("c", no) });
    }
  }
  return Response.json({ durum: c.durum, ...(c.durum === "onayli" ? { kimlik: c.kimlik } : {}), ...(c.durum === "bekliyor" ? { kod: c.kod } : {}) });
}

// Telegram'da tanınmayan kişi: bir kez yöneticiye iletilir
export async function tgErisimIstegi(env, from, tg, now = new Date()) {
  const id = String(from.id), y = yonetici(env);
  if (!env.DB || !env._uye || !y) return "Bu bot özel kullanımdadır.";
  const v = await env.DB.prepare("SELECT durum FROM tguye WHERE id = ?1").bind(id).first();
  if (v) return v.durum === "bekliyor" ? "İsteğin yöneticiye iletildi; onaylanınca buradan haber vereceğim." : "Bu bot özel kullanımdadır.";
  const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM tguye WHERE durum = 'bekliyor'").first();
  if (n && n.n >= BEKLEYEN_SINIRI) return "Bu bot özel kullanımdadır.";
  const ad = [from.first_name, from.last_name].filter(Boolean).join(" ").slice(0, 60) || id;
  await env.DB.prepare("INSERT INTO tguye (id, ad, durum, olusturma) VALUES (?1, ?2, 'bekliyor', ?3)").bind(id, ad, now.toISOString()).run();
  uyeleriUnut(env);
  await tg(env, "sendMessage", { chat_id: y, text: `💬 Telegram botuna erişim isteği\n${ad}${from.username ? ` (@${from.username})` : ""}\nKimlik: ${id}`, reply_markup: dugmeler("t", id) });
  return "Bu bot özel kullanımdadır. Erişim isteğini yöneticiye ilettim; onaylanınca buradan haber vereceğim.";
}

const DURUM_AD = { onayli: "açık", bekliyor: "bekliyor", reddedildi: "reddedildi", iptal: "kapatıldı" };

// Yöneticinin /kullanicilar listesi: her kayıt için aç/kapat düğmesi
export function kullaniciListesi(env) {
  const u = env._uye || { cihazlar: [], tg: [] };
  const satir = ["👥 Kullanıcılar", ""], tus = [];
  const y = yonetici(env);
  const ekle = (tur, no, ad, durum) => {
    satir.push(`• ${ad} — ${DURUM_AD[durum] || durum}`);
    tus.push([{ text: `${durum === "onayli" ? "Kapat" : "Aç"}: ${ad}`.slice(0, 60), callback_data: `u:${durum === "onayli" ? "iptal" : "onay"}:${tur}:${no}` }]);
  };
  satir.push("Uygulama");
  for (const c of u.cihazlar) ekle("c", c.no, `${c.ad || "Cihaz"}${c.son_gorulme ? ` (son ${c.son_gorulme.slice(8, 10)}.${c.son_gorulme.slice(5, 7)})` : ""}`, c.durum);
  const eski = listele(env.EXPO_PUSH_TOKENS).filter((t) => !bagli(env, t)).length;
  if (eski) satir.push(`• ${eski} eski kayıt (yeni sürümü açınca bu listeye geçer)`);
  satir.push("", "Telegram");
  for (const id of listele(env.ALLOWED_TG_IDS)) {
    if (id === y) satir.push("• Sen (yönetici)");
    else if (!u.tg.some((t) => t.id === id)) ekle("t", id, `Kimlik ${id}`, "onayli");
  }
  for (const t of u.tg) if (t.id !== y) ekle("t", t.id, t.ad || t.id, t.durum);
  return { text: satir.join("\n"), reply_markup: { inline_keyboard: tus.slice(0, 40) } };
}

// Onayla / reddet / kapat düğmeleri. Yalnızca yönetici kullanabilir.
export async function uyelikDugmesi(env, cq, tg) {
  const yanit = (text) => tg(env, "answerCallbackQuery", { callback_query_id: cq.id, text });
  const m = String(cq.data || "").match(/^u:(onay|red|iptal):([ct]):([a-z0-9]{1,24})$/);
  if (!m) return false;
  if (String(cq.from && cq.from.id) !== yonetici(env) || !env.DB) { await yanit("Bu işlem yalnızca yöneticiye açık."); return true; }
  await sema(env);
  const [, is, tur, no] = m;
  const durum = { onay: "onayli", red: "reddedildi", iptal: "iptal" }[is];
  let ad;
  if (tur === "c") {
    const c = await env.DB.prepare("SELECT * FROM cihaz WHERE no = ?1").bind(no).first();
    if (!c) { await yanit("Kayıt bulunamadı."); return true; }
    ad = c.ad;
    await env.DB.prepare("UPDATE cihaz SET durum = ?2 WHERE no = ?1").bind(no, durum).run();
    if (durum === "onayli" && c.push && c.durum !== "onayli") await pushGonder(env, [{ to: c.push, title: "Erişimin açıldı", body: "Veri Merkezi kullanıma hazır.", sound: "default", channelId: "tuik", data: {} }]).catch(() => {});
  } else {
    if (no === yonetici(env)) { await yanit("Yönetici kapatılamaz."); return true; }
    const t = await env.DB.prepare("SELECT * FROM tguye WHERE id = ?1").bind(no).first();
    ad = (t && t.ad) || `Kimlik ${no}`;
    await env.DB.prepare("INSERT INTO tguye (id, ad, durum, olusturma) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(id) DO UPDATE SET durum = excluded.durum").bind(no, ad, durum, new Date().toISOString()).run();
    if (durum === "onayli" && t && t.durum !== "onayli") await tg(env, "sendMessage", { chat_id: no, text: "Erişimin açıldı. /yardim yazarak neler sorabileceğini görebilirsin." });
  }
  uyeleriUnut(env);
  await yanit(`${ad}: ${DURUM_AD[durum]}`);
  if (cq.message) await tg(env, "editMessageText", { chat_id: cq.message.chat.id, message_id: cq.message.message_id, text: `${ad}: erişim ${DURUM_AD[durum]}.\n\nTüm liste için /kullanicilar` });
  return true;
}

// ------------------------------------------------------------ kişisel tercihler (sabah brifingi)

export const tercihCihaz = (env, kimlik) => {
  const c = env._uye && env._uye.cihazlar.find((x) => x.kimlik === kimlik);
  return c ? JSON.parse(c.tercih || "{}") : null;
};
export async function tercihYaz(env, tur, id, tercih, ad = null) {
  await sema(env);
  if (tur === "c") await env.DB.prepare("UPDATE cihaz SET tercih = ?2 WHERE kimlik = ?1").bind(id, JSON.stringify(tercih)).run();
  else await env.DB.prepare("INSERT INTO tguye (id, ad, durum, olusturma, tercih) VALUES (?1, ?2, 'onayli', ?3, ?4) ON CONFLICT(id) DO UPDATE SET tercih = excluded.tercih").bind(id, ad || id, new Date().toISOString(), JSON.stringify(tercih)).run();
  uyeleriUnut(env);
}
