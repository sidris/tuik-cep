// Cihaz anahtarı ve sunucu istekleri. Anahtar ilk açılışta üretilir, telefonun şifreli deposunda (SecureStore)
// saklanır ve hiçbir ekranda gösterilmez. Sunucu yalnızca özetini tutar.
import * as SecureStore from 'expo-secure-store';
import * as Crypto from 'expo-crypto';
import * as Device from 'expo-device';
import Constants from 'expo-constants';
import { fetch as akisFetch } from 'expo/fetch';

export const BASE: string = String(Constants.expoConfig?.extra?.chatUrl ?? '').replace(/\/chat$/, '');
const K = 'vm-cihaz-anahtari-v1';
let anahtar: string | null = null;

const uret = () => Array.from(Crypto.getRandomBytes(32), (x) => x.toString(16).padStart(2, '0')).join('');

export async function anahtarYukle(): Promise<string | null> {
  if (anahtar) return anahtar;
  try {
    let v = await SecureStore.getItemAsync(K);
    if (!v) { v = uret(); await SecureStore.setItemAsync(K, v); }
    anahtar = v;
  } catch { anahtar = null; }
  return anahtar;
}

export const basliklar = (token?: string | null): Record<string, string> => ({ 'x-device': token ?? '', ...(anahtar ? { 'x-anahtar': anahtar } : {}) });

export type Erisim = { durum: 'onayli' | 'bekliyor' | 'reddedildi' | 'iptal'; kimlik?: string; kod?: string };

// Cihazı sunucuya tanıtır; yeni cihaz yönetici onayı bekler
export async function kaydol(push: string | null): Promise<Erisim> {
  const a = await anahtarYukle();
  if (!a) throw new Error('Cihaz anahtarı oluşturulamadı');
  const r = await fetch(`${BASE}/cihaz`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-anahtar': a },
    body: JSON.stringify({ push, ad: [Device.manufacturer, Device.modelName].filter(Boolean).join(' ') || 'Android cihaz' }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.hata || `Sunucu hatası (HTTP ${r.status})`);
  return j;
}

export const AG_HATASI = /network request failed|fetch failed|java\.net|socket|connect|unable to resolve|timed? ?out|ssl/i;

export async function api(token: string | null, yol: string, init?: RequestInit) {
  await anahtarYukle();
  let r: Response;
  try {
    r = await fetch(`${BASE}${yol}`, { ...init, headers: { ...basliklar(token), 'content-type': 'application/json', ...((init?.headers as any) || {}) } });
  } catch (e: any) {
    throw new Error(AG_HATASI.test(String(e?.message ?? e)) ? 'Sunucuya ulaşılamadı. İnternet bağlantını kontrol edip tekrar dene.' : String(e?.message ?? e));
  }
  const j = await r.json().catch(() => ({}));
  if (r.status === 403) throw new Error('Bu cihazın erişimi açık değil. Ayarlar ekranından erişim durumuna bakabilirsin.');
  if (!r.ok) throw new Error(j.hata || `Sunucu hatası (HTTP ${r.status})`);
  return j;
}

export type Adim = { no: number; metin: string; kaynak?: string; durum: 'suruyor' | 'bitti' | 'hata' };
export const SURE_DOLDU = 'SureDoldu';

// Yanıtı, hazırlanırken yapılan işlerle birlikte satır satır alır (sunucu: bot/adimlar.js).
// Akış kurulamazsa aynı istek bir kez de düz yoldan denenir; o zaman adım gösterilmez.
export async function akisliIstek(token: string | null, yol: string, init: { headers?: Record<string, string>; body: string }, onAdim: (a: Adim[]) => void, sureMs: number): Promise<any> {
  await anahtarYukle();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), sureMs);
  const headers = { ...basliklar(token), 'content-type': 'application/json', ...init.headers };
  const sonuc = (durum: number, j: any) => {
    if (durum === 403) throw Object.assign(new Error('Bu cihazın erişimi açık değil. Ayarlar ekranından erişim durumuna bakabilirsin.'), { kesin: true });
    if (durum < 200 || durum > 299) throw Object.assign(new Error(j?.hata || `Sunucu hatası (HTTP ${durum})`), { kesin: true });
    return j;
  };
  let l: Adim[] = [];
  try {
    try {
      const r = await akisFetch(`${BASE}${yol}`, { method: 'POST', headers: { ...headers, 'x-akis': '1' }, body: init.body, signal: ctrl.signal });
      if (!/ndjson/.test(r.headers.get('content-type') ?? '') || !r.body) return sonuc(r.status, await r.json().catch(() => ({})));
      const okuyucu = r.body.getReader();
      let kalan = '', son: { durum: number; govde: any } | null = null;
      const isle = (satir: string) => {
        if (!satir.trim()) return;
        const o = JSON.parse(satir);
        if (o.govde) { son = o; return; }
        l = o.metin ? [...l, { no: o.no, metin: o.metin, kaynak: o.kaynak, durum: 'suruyor' }] : l.map((x) => (x.no === o.no ? { ...x, durum: o.hata ? 'hata' : 'bitti' } : x));
        onAdim(l);
      };
      for (;;) {
        const { done, value } = await okuyucu.read();
        if (done) break;
        // Sunucu yalnızca ASCII gönderir (Türkçe harfler kaçışlı), bu yüzden bayt bayt birleştirmek güvenli
        for (let i = 0; i < value.length; i += 8192) kalan += String.fromCharCode(...value.subarray(i, i + 8192));
        const p = kalan.split('\n'); kalan = p.pop() ?? '';
        p.forEach(isle);
      }
      isle(kalan);
      const s = son as { durum: number; govde: any } | null;
      if (!s) throw new Error('connection closed');
      return sonuc(s.durum, s.govde);
    } catch (e: any) {
      if (e?.kesin || ctrl.signal.aborted) throw e;
      l = []; onAdim(l);
      await new Promise((r) => setTimeout(r, 1200));
      const r = await fetch(`${BASE}${yol}`, { method: 'POST', headers, body: init.body, signal: ctrl.signal });
      return sonuc(r.status, await r.json().catch(() => ({})));
    }
  } catch (e: any) {
    if (ctrl.signal.aborted) throw Object.assign(new Error('Yanıt çok uzun sürdü; biraz sonra tekrar dener misin?'), { name: SURE_DOLDU });
    throw e;
  } finally {
    clearTimeout(timer);
  }
}
