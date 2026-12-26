// Cihaz anahtarı ve sunucu istekleri. Anahtar ilk açılışta üretilir, telefonun şifreli deposunda (SecureStore)
// saklanır ve hiçbir ekranda gösterilmez. Sunucu yalnızca özetini tutar.
import * as SecureStore from 'expo-secure-store';
import * as Crypto from 'expo-crypto';
import * as Device from 'expo-device';
import Constants from 'expo-constants';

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
