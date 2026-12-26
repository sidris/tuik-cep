// Veri Merkezi — kişisel akışlar: sabah brifingi, PPK günü, "ben yokken ne değişti", hazır senaryolar
// Hiçbiri yapay zekâ kotası harcamaz; metinler veriden kurallarla kurulur.

import {
  todayTR, trNum, tg, CB_MEETINGS, shortTitle, buildIndicators, buildPpk, ppkBeklentisi, buildKarsilastirma, yeniAciklananlar,
  logInbox, INBOX_KEY, INDICATORS, rowsFor, isoLabel, ppkDecisions,
} from "./worker.js";
import { pushTokens, pushGonder, tgIds, tercihCihaz, tercihYaz, uyeleriUnut } from "./uyelik.js";
import { enflasyonPatikasi, gerekliAylik, reelFaiz, ayEtiket } from "./hesap.js";
import { kararlar } from "./karar.js";
import { anlikFiyatlar } from "./anlik.js";

const trZaman = (iso) => new Date(new Date(iso).getTime() + 3 * 3600000).toISOString();
const yuzde = (v, d = 2) => `%${trNum(v, d)}`;

// ------------------------------------------------------------ sabah brifingi

export const BOLUMLER = { takvim: "Bugün açıklanacaklar", piyasa: "Piyasa özeti", gece: "Son 24 saatte açıklananlar", favori: "Favori göstergelerim" };
export const VARSAYILAN_BRIFING = { acik: true, saat: "09:00", gunler: "haftaici", bolumler: ["takvim"], gostergeler: [] };

export function brifingTemizle(b) {
  const o = { ...VARSAYILAN_BRIFING, ...(b || {}) };
  const m = String(o.saat).match(/^(\d{1,2})[:.](\d{2})$/);
  const dk = m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
  if (!(Number(m && m[2]) < 60) || dk < 360 || dk > 720) throw new Error("Saat 06:00 ile 12:00 arasında olmalı");
  return {
    acik: !!o.acik, saat: `${m[1].padStart(2, "0")}:${m[2]}`, gunler: o.gunler === "hergun" ? "hergun" : "haftaici",
    bolumler: Object.keys(BOLUMLER).filter((x) => (o.bolumler || []).includes(x)),
    gostergeler: (Array.isArray(o.gostergeler) ? o.gostergeler : []).filter((id) => INDICATORS.some((d) => d.id === id)).slice(0, 8),
  };
}

const kartSatiri = (k) => `${k.kisaAd || k.ad} ${k.deger}${k.degisim && k.degisim.metin ? ` (${k.degisim.metin})` : ""}`;

export async function brifingMetni(env, t, now = new Date()) {
  const bugun = todayTR(now), bol = [];
  const var_ = (x) => t.bolumler.includes(x);
  if (var_("takvim")) {
    const repo = env.GITHUB_REPO || "sidris/tuik-cep";
    const r = await fetch(`https://raw.githubusercontent.com/${repo}/main/data/calendar.json?t=${now.getTime()}`);
    if (!r.ok) throw new Error(`takvim alınamadı: HTTP ${r.status}`);
    const l = (await r.json()).filter((c) => c.date === bugun).map((c) => `${shortTitle(c.title)} (10:00)`);
    for (const m of CB_MEETINGS) { const z = trZaman(m.zaman); if (z.slice(0, 10) === bugun) l.push(`${m.ad} (${z.slice(11, 16)})`); }
    if (l.length) bol.push({ ad: "Bugün açıklanacaklar", l });
    if (CB_MEETINGS.some((m) => m.banka === "TCMB" && todayTR(new Date(m.zaman)) === bugun)) {
      const p = await buildPpk(env, now).catch(() => null);
      if (p) bol.push({ ad: "PPK günü", l: [`Politika faizi ${yuzde(p.faiz)}${p.beklenti ? `, anket beklentisi ${yuzde(p.beklenti.deger)}` : ""}`] });
    }
  }
  if (var_("gece")) {
    const l = (await yeniAciklananlar(env, now, 1).catch(() => [])).map((x) => `${(INDICATORS.find((d) => d.id === x.id) || {}).kisa || x.id}: ${x.deger} (önceki ${x.onceki_deger})`);
    for (const k of await kararlar(env).catch(() => [])) if (now - new Date(k.yakalama) < 86400000) l.push(k.baslik);
    if (l.length) bol.push({ ad: "Son 24 saat", l: l.slice(0, 8) });
  }
  const kart = async (ad, ids) => {
    const g = await buildIndicators(env, now, ids);
    const l = ids.map((id) => g.kartlar.find((k) => k.id === id)).filter(Boolean).map(kartSatiri);
    if (l.length) bol.push({ ad, l });
  };
  if (var_("piyasa")) await kart("Piyasa", ["usd", "eur", "bist100", "altin", "brent"]);
  if (var_("favori") && t.gostergeler.length) await kart("Favoriler", t.gostergeler);
  if (!bol.length) return null;
  const tek = bol.length === 1 && bol[0].ad === "Bugün açıklanacaklar";
  return {
    baslik: tek ? "Bugün açıklanacaklar" : "Sabah brifingi",
    kisa: bol.map((b) => (tek ? b.l.join(", ") : `${b.ad}: ${b.l.join(", ")}`)).join("\n"),
    uzun: bol.map((b) => `${b.ad}\n${b.l.map((x) => `• ${x}`).join("\n")}`).join("\n\n"),
  };
}

const vakti = (t, son, now) => {
  const z = trZaman(now), bugun = z.slice(0, 10), gun = new Date(z).getUTCDay();
  if (!t.acik || son === bugun || (t.gunler === "haftaici" && (gun === 0 || gun === 6))) return false;
  const dk = (s) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));
  const f = dk(z.slice(11, 16)) - dk(t.saat);
  return f >= 0 && f < 60;
};

export async function brifingGonder(env, now = new Date()) {
  const bugun = todayTR(now), oku = (x) => JSON.parse(x || "{}").brifing || VARSAYILAN_BRIFING;
  const u = env._uye || { cihazlar: [], tg: [] };
  const alici = [];
  for (const c of u.cihazlar) if (c.durum === "onayli") alici.push({ tur: "c", id: c.kimlik, push: c.push, t: oku(c.tercih), son: c.son_brifing });
  const eskiBayrak = `brifing-eski:${bugun}`;
  const eskiSon = env.CHAT && (await env.CHAT.get(eskiBayrak)) ? bugun : null;
  for (const p of pushTokens(env)) if (!alici.some((x) => x.push === p)) alici.push({ tur: "e", push: p, t: VARSAYILAN_BRIFING, son: eskiSon });
  for (const id of tgIds(env)) {
    const r = u.tg.find((x) => x.id === id);
    alici.push(r ? { tur: "t", id, t: oku(r.tercih), son: r.son_brifing } : { tur: "et", id, t: VARSAYILAN_BRIFING, son: eskiSon });
  }
  const sira = alici.filter((x) => vakti(x.t, x.son, now));
  if (!sira.length) return { gonderilen: 0 };
  // İçerik önce hazırlanır; hazırlanamazsa bir sonraki turda (bir saat içinde) yeniden denenir
  const metin = new Map();
  for (const x of sira) { const k = JSON.stringify(x.t); if (!metin.has(k)) metin.set(k, await brifingMetni(env, x.t, now)); }
  // Yinelenmesin diye gönderimden önce işaretle
  if (sira.some((x) => x.tur[0] === "e") && env.CHAT) await env.CHAT.put(eskiBayrak, "1", { expirationTtl: 2 * 86400 });
  for (const x of sira) {
    if (x.tur === "c") await env.DB.prepare("UPDATE cihaz SET son_brifing = ?2 WHERE kimlik = ?1").bind(x.id, bugun).run();
    if (x.tur === "t") await env.DB.prepare("UPDATE tguye SET son_brifing = ?2 WHERE id = ?1").bind(x.id, bugun).run();
  }
  uyeleriUnut(env);
  const push = [], kutu = [];
  let genel = null, n = 0;
  for (const x of sira) {
    const m = metin.get(JSON.stringify(x.t));
    if (!m) continue;
    n++;
    if (x.tur === "t" || x.tur === "et") { await tg(env, "sendMessage", { chat_id: x.id, text: `☀️ ${m.baslik}\n\n${m.uzun}` }); continue; }
    const tab = m.baslik === "Sabah brifingi" ? "inbox" : "calendar";
    if (x.push) push.push({ to: x.push, title: m.baslik, body: m.kisa.slice(0, 900), sound: "default", channelId: "tuik", data: { tab } });
    if (x.tur === "c") kutu.push({ tur: "sabah", cihaz: x.id, baslik: m.baslik, metin: m.uzun, tab: "calendar" });
    else genel = { tur: "sabah", baslik: m.baslik, metin: m.uzun, tab: "calendar" };
  }
  if (push.length) await pushGonder(env, push, { now, omurSaat: 3 });
  for (const k of genel ? [...kutu, genel] : kutu) await logInbox(env, k);
  return { gonderilen: n };
}

// Uygulama: GET ayarları okur, POST kaydeder
export async function handleTercih(env, request, device) {
  const t = tercihCihaz(env, device);
  if (!t) return Response.json({ hata: "Bu ayar için uygulamanın son sürümü gerekiyor." }, { status: 409 });
  if (request.method === "POST") {
    let b;
    try { b = brifingTemizle((await request.json()).brifing); } catch (e) { return Response.json({ hata: String(e && e.message) }, { status: 400 }); }
    await tercihYaz(env, "c", device, { ...t, brifing: b });
    return Response.json({ brifing: b, bolumler: BOLUMLER });
  }
  return Response.json({ brifing: t.brifing || VARSAYILAN_BRIFING, bolumler: BOLUMLER });
}

// Telegram: /brifing | /brifing 08:30 | /brifing kapat | /brifing takvim piyasa gece | /brifing hergun
export async function brifingKomutu(env, uid, ad, arg) {
  if (!env.DB) return "Bu ayar şu an kullanılamıyor.";
  const r = env._uye && env._uye.tg.find((x) => x.id === uid);
  const t = JSON.parse((r && r.tercih) || "{}");
  let b = { ...VARSAYILAN_BRIFING, ...(t.brifing || {}) };
  if (arg) {
    const bol = [];
    for (const k of arg.toLocaleLowerCase("tr-TR").split(/[\s,]+/).filter(Boolean)) {
      if (/^\d{1,2}[:.]\d{2}$/.test(k)) { b.saat = k; b.acik = true; }
      else if (/^kapa/.test(k)) b.acik = false;
      else if (/^aç/.test(k)) b.acik = true;
      else if (k === "hergün" || k === "hergun") b.gunler = "hergun";
      else if (k === "haftaiçi" || k === "haftaici") b.gunler = "haftaici";
      else if (["takvim", "piyasa", "gece"].includes(k)) bol.push(k);
      else return `"${k}" ifadesini anlayamadım. Örnek: /brifing 08:30 takvim piyasa gece`;
    }
    if (bol.length) { b.bolumler = bol; b.acik = true; }
    try { b = brifingTemizle(b); } catch (e) { return `${e.message}. Örnek: /brifing 08:30`; }
    await tercihYaz(env, "t", uid, { ...t, brifing: b }, ad);
  }
  return `☀️ Sabah brifingi ${b.acik ? `açık: ${b.gunler === "hergun" ? "her gün" : "hafta içi"} ${b.saat}\nİçerik: ${b.bolumler.map((x) => BOLUMLER[x]).join(", ") || "seçilmedi"}` : "kapalı"}\n\nDeğiştirmek için örnekler:\n/brifing 08:30\n/brifing takvim piyasa gece\n/brifing hergun\n/brifing kapat`;
}

// ------------------------------------------------------------ PPK günü

const PIYASA = ["usd", "eur", "bist100"];
const onceKV = (gun) => `ppk-once-v1:${gun}`;

// Karardan önceki son yarım saatte piyasa fiyatlarını bir kez saklar
export async function ppkOncesi(env, now = new Date()) {
  const m = CB_MEETINGS.find((x) => x.banka === "TCMB" && new Date(x.zaman) - now >= 0 && new Date(x.zaman) - now <= 30 * 60000);
  if (!m || !env.CHAT) return { durum: "pencere dışında" };
  const k = onceKV(todayTR(new Date(m.zaman)));
  if (await env.CHAT.get(k)) return { durum: "zaten kayıtlı" };
  const f = await anlikFiyatlar(env, { zorla: true });
  const v = Object.fromEntries(PIYASA.filter((id) => f[id] && Number.isFinite(f[id].v)).map((id) => [id, { v: f[id].v, t: f[id].t }]));
  if (!Object.keys(v).length) return { durum: "fiyat yok" };
  await env.CHAT.put(k, JSON.stringify(v), { expirationTtl: 30 * 86400 });
  return { durum: "kaydedildi", adet: Object.keys(v).length };
}

export async function ppkGunu(env, now = new Date()) {
  const bugun = todayTR(now);
  const toplanti = CB_MEETINGS.filter((m) => m.banka === "TCMB" && todayTR(new Date(m.zaman)) >= bugun).sort((a, b) => a.zaman.localeCompare(b.zaman))[0] || null;
  const gun = toplanti ? todayTR(new Date(toplanti.zaman)) : null;
  const bugunMu = gun === bugun;
  const [p, kl, g, tumu] = await Promise.all([
    buildPpk(env, now), kararlar(env).catch(() => []), buildIndicators(env, now, ["tufe", "bek_12ay", "aofm", "ana_egilim"]).catch(() => ({ kartlar: [] })), ppkDecisions(env),
  ]);
  // Toplantı günü karar açıklandıktan sonra da o toplantının beklentisi gösterilir
  const beklenti = p.beklenti && p.beklenti.toplanti === gun ? p.beklenti : await ppkBeklentisi(env, gun, now).catch(() => null);
  const kart = (id) => g.kartlar.find((k) => k.id === id);
  const tcmb = kl.filter((k) => k.banka === "TCMB");
  const karar = bugunMu ? tcmb.find((k) => k.tarih === bugun) || null : null;
  const faizAciklandi = bugunMu && tumu.some(([t]) => t === bugun);
  const onceki = tcmb.find((k) => k !== karar) || null;
  const bek = kart("bek_12ay"), tufe = kart("tufe");
  // Olası kararların reel faize etkisi: yalnızca aritmetik, tahmin değil
  const taban = faizAciklandi ? (tumu.filter(([t]) => t < bugun).pop() || [null, p.faiz])[1] : p.faiz;
  const secenekler = bek ? [-250, -100, -50, 0, 50, 100].map((bp) => ({ bp, faiz: yuzde(taban + bp / 100), reel: yuzde(reelFaiz(taban + bp / 100, bek.son)) })) : [];
  let piyasa = null;
  if (bugunMu && new Date(toplanti.zaman) <= now && env.CHAT) {
    const once = JSON.parse((await env.CHAT.get(onceKV(bugun))) || "null");
    if (once) {
      const f = await anlikFiyatlar(env).catch(() => ({}));
      piyasa = PIYASA.filter((id) => once[id] && f[id] && Number.isFinite(f[id].v)).map((id) => {
        const d = (f[id].v / once[id].v - 1) * 100;
        return { id, ad: { usd: "USD/TL", eur: "EUR/TL", bist100: "BIST 100" }[id], once: trNum(once[id].v), simdi: trNum(f[id].v), degisim: `${d >= 0 ? "+" : "−"}%${trNum(Math.abs(d))}`, yon: Math.sign(Math.round(d * 100)) };
      });
    }
  }
  const oz = (k) => k && { id: k.id, baslik: k.baslik, ozet: k.ozet, tarih: k.tarih, one_cikanlar: k.one_cikanlar || [], degisen_ifadeler: k.degisen_ifadeler || [] };
  return {
    toplanti: toplanti && { zaman: toplanti.zaman, gun, bugun: bugunMu, gecti: new Date(toplanti.zaman) <= now },
    faiz: p.faiz, faiz_metin: yuzde(p.faiz), aciklandi: faizAciklandi, degisim: p.degisim, son_karar: p.son_karar,
    beklenti: beklenti && { ...beklenti, metin: yuzde(beklenti.deger) },
    gostergeler: [tufe && { ad: "Yıllık enflasyon", deger: tufe.deger, tarih: tufe.tarih }, kart("ana_egilim") && { ad: "Ana eğilim", deger: kart("ana_egilim").deger, tarih: kart("ana_egilim").tarih },
      bek && { ad: "12 ay sonrası beklenti", deger: bek.deger, tarih: bek.tarih }, kart("aofm") && { ad: "Fonlama maliyeti", deger: kart("aofm").deger, tarih: kart("aofm").tarih},
      bek && { ad: "Reel faiz (beklentiye göre)", deger: yuzde(reelFaiz(p.faiz, bek.son)), tarih: bek.tarih },
      tufe && { ad: "Reel faiz (gerçekleşene göre)", deger: yuzde(reelFaiz(p.faiz, tufe.son)), tarih: tufe.tarih }].filter(Boolean),
    secenekler, gecmis: p.kararlar.slice().reverse(), karar: oz(karar), onceki: oz(onceki), piyasa,
    not: `${beklenti ? `${beklenti.aciklama} ` : ""}Olası karar tablosu yalnızca hesaplamadır; tahmin ya da beklenti değildir. Reel faiz, Piyasa Katılımcıları Anketi'nin 12 ay sonrası enflasyon beklentisiyle hesaplanır.`,
  };
}
export const handlePpk = async (env) => Response.json(await ppkGunu(env));

// ------------------------------------------------------------ ben yokken ne değişti

export async function handleYokken(env, url, device, now = new Date()) {
  const t = new Date(url.searchParams.get("t") || "");
  if (Number.isNaN(t.getTime()) || t >= now) return Response.json({ hata: "Geçersiz zaman" }, { status: 400 });
  const bas = new Date(Math.max(t.getTime(), now.getTime() - 60 * 86400000)), gun = Math.max(1, Math.round((now - bas) / 86400000));
  const ref = todayTR(bas) < todayTR(now) ? todayTR(bas) : todayTR(new Date(now.getTime() - 86400000));
  const [k, yeni, kl, kutu] = await Promise.all([
    buildKarsilastirma(env, ref, ["usd", "eur", "bist100", "gram_altin", "brent", "tlref", "rezerv", "mevduat_faiz"], now, device).catch(() => ({ satirlar: [] })),
    yeniAciklananlar(env, now, (now - bas) / 86400000).catch(() => []), kararlar(env).catch(() => []),
    env.CHAT ? env.CHAT.get(INBOX_KEY).then((x) => JSON.parse(x || "[]")).catch(() => []) : [],
  ]);
  const b = bas.toISOString();
  return Response.json({
    baslangic: b, gun,
    piyasa: k.satirlar.map((x) => ({ id: x.id, ad: x.kisa, once: x.ref_deger, simdi: x.son_deger, degisim: x.degisim })),
    veriler: yeni.map((x) => { const d = INDICATORS.find((i) => i.id === x.id); return { id: x.id, ad: d.ad, deger: x.deger, onceki: x.onceki_deger, donem: isoLabel(x.t, d.frekans) }; }),
    kararlar: kl.filter((x) => x.yakalama > b && x.tarih >= ref).map((x) => ({ id: x.id, ad: x.ad, baslik: x.baslik })),
    bildirimler: kutu.filter((x) => x.zaman > b && ["alarm", "revizyon"].includes(x.tur) && (!x.cihaz || x.cihaz === device)).slice(0, 8).map(({ tur, baslik, metin, zaman }) => ({ tur, baslik, metin, zaman })),
  });
}

// ------------------------------------------------------------ hazır senaryolar

async function senaryoVerisi(env, now) {
  const start = new Date(now.getTime() - 3 * 366 * 86400000).toISOString().slice(0, 10);
  const def = (id) => INDICATORS.find((d) => d.id === id);
  const [aylik, tufe, bek, p] = await Promise.all([rowsFor(env, def("aylik_tufe"), start, now), rowsFor(env, def("tufe"), start, now), rowsFor(env, def("bek_12ay"), start, now), ppkDecisions(env)]);
  const sonAy = aylik[aylik.length - 1][0].slice(0, 7), ay = Number(sonAy.slice(5, 7)), yil = Number(sonAy.slice(0, 4));
  // Hedef yıl sonu: yılın son çeyreğinde bir sonraki yılın sonu
  const hedefYil = ay >= 9 ? yil + 1 : yil;
  return { aylik, tufe: tufe[tufe.length - 1][1], bek: bek[bek.length - 1][1], faiz: p.filter(([t]) => t <= todayTR(now)).pop()[1], hedefYil, ufuk: (hedefYil - yil) * 12 + 12 - ay, sonAy };
}

export async function senaryo(env, tip, x, now = new Date()) {
  const v = await senaryoVerisi(env, now);
  const son3 = v.aylik.slice(-3).reduce((a, r) => a + r[1], 0) / 3;
  if (!tip) {
    return {
      hazir: [
        { tip: "aylik", x: Math.round(son3 * 100) / 100, ad: "Son 3 ayın ortalaması sürerse", alt: `Aylık ${yuzde(son3)}` },
        { tip: "aylik", x: 1, ad: "Aylık enflasyon %1 olursa", alt: `${v.hedefYil} sonuna kadar` },
        { tip: "aylik", x: 2, ad: "Aylık enflasyon %2 olursa", alt: `${v.hedefYil} sonuna kadar` },
        { tip: "hedef", x: 20, ad: `${v.hedefYil} sonunda %20 için`, alt: "Gereken aylık enflasyon" },
        { tip: "hedef", x: 15, ad: `${v.hedefYil} sonunda %15 için`, alt: "Gereken aylık enflasyon" },
        { tip: "faiz", x: -100, ad: "Politika faizi 100 bp inerse", alt: "Reel faize etkisi" },
        { tip: "faiz", x: -250, ad: "Politika faizi 250 bp inerse", alt: "Reel faize etkisi" },
        { tip: "faiz", x: 0, ad: "Politika faizi sabit kalırsa", alt: "Reel faiz hangi düzeyde?" },
      ],
      hedefYil: v.hedefYil,
    };
  }
  const not = "Bu bir hesaplamadır, tahmin değildir. Varsayım dışındaki koşulların etkisi hesaba katılmaz.";
  if (tip === "aylik") {
    if (!(x >= -5 && x <= 20)) throw new RangeError("Aylık oran −5 ile 20 arasında olmalı");
    const p = enflasyonPatikasi(v.aylik, x, v.ufuk);
    return {
      baslik: `Aylık enflasyon ${yuzde(x)} olursa`, sonuc: yuzde(p.donem_sonu_yillik), sonucAd: `${v.hedefYil} sonu yıllık enflasyon`,
      cumle: `Yıllık enflasyon ${ayEtiket(v.sonAy)} ayındaki ${yuzde(v.tufe)} düzeyinden ${v.hedefYil} sonunda ${yuzde(p.donem_sonu_yillik)} düzeyine gelir.`,
      grafik: { labels: [ayEtiket(v.sonAy), ...p.patika.map((r) => r.ay)], v: [v.tufe, ...p.patika.map((r) => r.yillik)] }, not,
    };
  }
  if (tip === "hedef") {
    if (!(x >= 0 && x <= 100)) throw new RangeError("Hedef 0 ile 100 arasında olmalı");
    const g = gerekliAylik(v.aylik, x, v.ufuk);
    if (g == null) throw new RangeError("Bu hedef hesaplanabilir aralığın dışında");
    const p = enflasyonPatikasi(v.aylik, g, v.ufuk);
    return {
      baslik: `${v.hedefYil} sonunda ${yuzde(x)} için`, sonuc: yuzde(g), sonucAd: "Her ay gereken enflasyon",
      cumle: `Kalan ${v.ufuk} ayda aylık enflasyonun ortalama ${yuzde(g)} olması gerekir. Son 3 ayın ortalaması ${yuzde(son3)}.`,
      grafik: { labels: [ayEtiket(v.sonAy), ...p.patika.map((r) => r.ay)], v: [v.tufe, ...p.patika.map((r) => r.yillik)] }, not,
    };
  }
  if (tip === "faiz") {
    if (!(x >= -3000 && x <= 3000)) throw new RangeError("Değişim ±3.000 baz puan içinde olmalı");
    const f = v.faiz + x / 100;
    return {
      baslik: x === 0 ? "Politika faizi sabit kalırsa" : `Politika faizi ${Math.abs(x)} baz puan ${x < 0 ? "inerse" : "artarsa"}`, sonuc: yuzde(reelFaiz(f, v.bek)), sonucAd: "Beklentiye göre reel faiz",
      cumle: `Politika faizi ${yuzde(f)} olur. Bugünkü reel faiz ${yuzde(reelFaiz(v.faiz, v.bek))}.`,
      satirlar: [["Politika faizi", yuzde(v.faiz), yuzde(f)], ["Reel faiz (12 ay sonrası beklentiye göre)", yuzde(reelFaiz(v.faiz, v.bek)), yuzde(reelFaiz(f, v.bek))], ["Reel faiz (gerçekleşen enflasyona göre)", yuzde(reelFaiz(v.faiz, v.tufe)), yuzde(reelFaiz(f, v.tufe))]], not,
    };
  }
  throw new RangeError("Bilinmeyen senaryo");
}

export async function handleSenaryo(env, url) {
  const tip = url.searchParams.get("tip"), x = Number(String(url.searchParams.get("x") ?? "").replace(",", "."));
  try {
    if (tip && !Number.isFinite(x)) throw new RangeError("Geçerli bir sayı yaz");
    return Response.json(await senaryo(env, tip, x));
  } catch (e) {
    if (e instanceof RangeError) return Response.json({ hata: e.message }, { status: 400 });
    throw e;
  }
}
