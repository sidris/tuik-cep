// Yanıt hazırlanırken uygulamada canlı görünen adımlar. Yalnızca gerçekten yapılan işler bildirilir; süs adımı yoktur.
// Akış: her satır bir JSON (NDJSON). {no, metin, kaynak} başladı, {no, bitti} / {no, hata} sonuçlandı, son satır {durum, govde}.

import { INDICATORS } from "./worker.js";

const KAYNAK = { evds: "TCMB EVDS", fred: "FRED", yahoo: "Yahoo Finance", hesap: "Veri Merkezi hesabı" };
const kaynakAdi = (d) => (d && KAYNAK[d.kaynak]) || "";

// Modelin çağırdığı araç → kullanıcıya görünen adım
export function aracAdimi(ad, args = {}) {
  const bul = (id) => INDICATORS.find((d) => d.id === id || d.kod === id);
  switch (ad) {
    case "katalog_gostergesi": { const d = bul(String(args.id || "").trim()); return [d ? `${d.ad} alınıyor` : "Gösterge alınıyor", kaynakAdi(d)]; }
    case "evds_seri_verisi": { const d = bul(String(args.seri_kodu || "").trim()); return [d ? `${d.ad} alınıyor` : "Seri verisi alınıyor", "TCMB EVDS"]; }
    case "evds_veri_gruplari": case "evds_seri_listesi": return ["Uygun seri aranıyor", "TCMB EVDS"];
    case "fred_seri_verisi": { const d = bul(String(args.seri_kodu || "").trim().toUpperCase()); return [d ? `${d.ad} alınıyor` : "Uluslararası veri alınıyor", "FRED"]; }
    case "tuik_bultenleri": return [args.arama ? `TÜİK bültenlerinde “${String(args.arama).slice(0, 30)}” aranıyor` : "Son TÜİK bültenleri okunuyor", "TÜİK"];
    case "karar_metinleri": return ["Faiz kararı metinleri okunuyor", /^(TCMB|Fed|ECB)$/.test(args.banka) ? args.banka : "TCMB, Fed, ECB"];
    case "merkez_bankasi_takvimi": return ["Toplantı takvimine bakılıyor", "TCMB, Fed, ECB"];
    case "hesapla": return [args.islem === "reel_faiz" ? "Reel faiz hesaplanıyor" : "Hesap yapılıyor", ""];
    case "enflasyon_senaryosu": return ["Enflasyon senaryosu hesaplanıyor", ""];
    case "analiz": return [{ trend: "Eğilim hesaplanıyor", mevsimsellik: "Mevsimsel kalıp hesaplanıyor" }[args.islem] || "İki göstergenin ilişkisi hesaplanıyor", ""];
    default: return ["Veri alınıyor", ""];
  }
}

// yaz(olay) alır; adım başlatan işlev döner. Dönen kapatıcı: bitir() ya da bitir(true) = sonuçsuz kaldı
export function adimci(yaz) {
  let no = 0;
  return (metin, kaynak = "") => {
    const n = ++no; let acik = true;
    yaz({ no: n, metin, ...(kaynak ? { kaynak } : {}) });
    return (hata = false) => { if (acik) { acik = false; yaz(hata ? { no: n, hata: true } : { no: n, bitti: true }); } };
  };
}
export const ADIMSIZ = () => () => {};

// ASCII dışı karakterler kaçışlı yazılır: telefon parçaları bayt bayt birleştirebilsin
const satir = (o) => new TextEncoder().encode(JSON.stringify(o).replace(/[\u007f-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`) + "\n");

// is(istek, adim) → Response. İstemci x-akis: 1 göndermediyse (eski sürümler) yanıt olduğu gibi döner.
export async function akisli(request, is) {
  if (request.headers.get("x-akis") !== "1") return is(request, ADIMSIZ);
  // Gövde yanıt dönmeden okunmalı: Workers, yanıt başladıktan sonra istek gövdesini okutmaz
  request = new Request(request.url, { method: "POST", headers: request.headers, body: await request.text() });
  const { readable, writable } = new TransformStream();
  const w = writable.getWriter();
  const yaz = (o) => w.write(satir(o)).catch(() => {}); // telefon bağlantıyı kapattıysa yazma sessizce düşer
  (async () => {
    try {
      const r = await is(request, adimci(yaz));
      await yaz({ durum: r.status, govde: await r.json() });
    } catch (e) {
      console.log("akış hatası", e && e.stack);
      await yaz({ durum: 502, govde: { hata: "Şu an yanıt veremiyorum. Birazdan tekrar dener misin?" } });
    } finally { await w.close().catch(() => {}); }
  })();
  return new Response(readable, { headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store", "content-encoding": "identity" } });
}
