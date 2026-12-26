// Merkez bankası toplantıları (karar saatleri UTC). Sunucu güncel listeyi /gostergeler yanıtında da gönderir.
import AsyncStorage from '@react-native-async-storage/async-storage';

export type CbMeeting = { banka: 'TCMB' | 'Fed' | 'ECB' | string; ad: string; zaman: string };

const tcmb = ['2027-01-21', '2027-03-18', '2027-04-22', '2027-06-10'].map((d) => ({ banka: 'TCMB', ad: 'PPK faiz kararı', zaman: `${d}T11:00:00Z` }));
const fed = ['2027-01-27T19:00', '2027-03-17T18:00', '2027-04-28T18:00', '2027-06-09T18:00', '2027-07-28T18:00', '2027-09-15T18:00', '2027-11-17T19:00']
  .map((d) => ({ banka: 'Fed', ad: 'Fed (FOMC) faiz kararı', zaman: `${d}:00Z` }));
const ecb = ['2026-12-17T13:15', '2027-02-04T13:15', '2027-03-18T13:15', '2027-04-29T12:15', '2027-06-10T12:15', '2027-07-22T12:15', '2027-09-09T12:15', '2027-10-28T12:15']
  .map((d) => ({ banka: 'ECB', ad: 'ECB faiz kararı', zaman: `${d}:00Z` }));

export const CB_MEETINGS: CbMeeting[] = [...tcmb, ...fed, ...ecb];
export const K_IND = 'indicators-cache-v2';
export const K_TOKEN = 'device-token-v1';

export async function loadCbMeetings(): Promise<CbMeeting[]> {
  try {
    const v = await AsyncStorage.getItem(K_IND);
    const j = v ? JSON.parse(v) : null;
    if (j && Array.isArray(j.takvim) && j.takvim.length) return j.takvim;
  } catch {}
  return CB_MEETINGS;
}

// İstanbul saati (UTC+3) bileşenleri
export function trParts(iso: string) {
  const d = new Date(new Date(iso).getTime() + 3 * 3600000);
  const p = (n: number) => String(n).padStart(2, '0');
  return { date: `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}`, time: `${p(d.getUTCHours())}:${p(d.getUTCMinutes())}` };
}
export const K_IND_FAV = 'indicator-favs-v1';
export const K_INBOX_SEEN = 'inbox-seen-v1';
export const K_IND_HIDDEN = 'indicator-hidden-v1';
export const DEFAULT_WIDGET = ['usd', 'eur', 'tufe', 'aylik_tufe', 'aylik_ufe'];
export const WIDGET_MAX = 5;
// Widget'ta yer kalırsa sırayla eklenen göstergeler (önce beşinciden sonraki favoriler)
export const WIDGET_EK = ['usd', 'eur', 'bist100', 'rezerv', 'tlref', 'issizlik', 'brent', 'gsyh_yillik'];
// Widget: önce favoriler (sırasıyla), kalan yerler varsayılanlarla dolar
export const widgetIdsFrom = (favs: string[]) => [...favs, ...DEFAULT_WIDGET.filter((id) => !favs.includes(id))].slice(0, WIDGET_MAX);
