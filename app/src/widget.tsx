// Ana ekran widget'ı (yalnızca Android): favori göstergelerden ilk beşi (yoksa varsayılanlar) + politika faizi
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { FlexWidget, SvgWidget, TextWidget, requestWidgetUpdate, type WidgetTaskHandlerProps } from 'react-native-android-widget';
import { DEFAULT_WIDGET, K_IND_FAV, K_TOKEN, WIDGET_MAX, widgetIdsFrom } from './cb';

export const WIDGET_NAME = 'VeriWidget';
const K_WIDGET = 'widget-cache-v1';
const ACCENT = '#D50032';
const BLUE = '#2F6FD0';

type WCard = { id: string; ad: string; kisaAd?: string; deger: string; degisim: { metin: string; yon: number }; kisa?: number[]; grafik?: { series: { data: (number | null)[] }[] } };
type WData = { guncelleme: string; ppk?: { faiz: number; sonraki: string | null } | null; kartlar: WCard[] };

const SHORT: Record<string, string> = { tufe: 'Yıllık TÜFE', altin: 'Altın (ons)', ufe: 'Yıllık Yİ-ÜFE', rezerv: 'TCMB rezervi', beklenti: 'TÜFE beklentisi', aylik_tufe: 'Aylık TÜFE', aylik_ufe: 'Aylık Yİ-ÜFE', usd: 'USD/TL', eur: 'EUR/TL' };

function spark(data: number[], color: string, w = 64, h = 22) {
  if (data.length < 2) return null;
  const min = Math.min(...data), max = Math.max(...data), span = max - min || 1;
  const pts = data.map((v, i) => `${((i / (data.length - 1)) * w).toFixed(1)},${(h - 2 - ((v - min) / span) * (h - 4)).toFixed(1)}`).join(' ');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><polyline points="${pts}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
}

function Row({ k, dark, compact }: { k: WCard; dark: boolean; compact: boolean }) {
  const col = k.degisim.yon > 0 ? ACCENT : k.degisim.yon < 0 ? BLUE : (dark ? '#A0A5AD' : '#6E737B');
  const data = (k.kisa ?? k.grafik?.series[0].data ?? []).filter((v): v is number => v != null);
  const arrow = `${k.degisim.yon > 0 ? '▲' : k.degisim.yon < 0 ? '▼' : '•'} ${k.degisim.metin}`;
  if (compact) {
    // 4-5 gösterge: tek satır (ad · çizgi · değer/değişim)
    const svg = spark(data, col, 48, 18);
    return (
      <FlexWidget style={{ flexDirection: 'row', alignItems: 'center', width: 'match_parent', paddingVertical: 3 }}>
        <FlexWidget style={{ flex: 1 }}>
          <TextWidget text={SHORT[k.id] ?? k.kisaAd ?? k.ad} maxLines={1} truncate="END" style={{ fontSize: 12, color: dark ? '#A0A5AD' : '#6E737B' }} />
        </FlexWidget>
        {svg ? <SvgWidget svg={svg} style={{ width: 48, height: 18, marginHorizontal: 6 }} /> : null}
        <FlexWidget style={{ flexDirection: 'column', alignItems: 'flex-end' }}>
          <TextWidget text={k.deger} style={{ fontSize: 14, fontWeight: '700', color: dark ? '#F1F2F3' : '#121417' }} />
          <TextWidget text={arrow} style={{ fontSize: 10, fontWeight: '700', color: col }} />
        </FlexWidget>
      </FlexWidget>
    );
  }
  const svg = spark(data, col);
  return (
    <FlexWidget style={{ flexDirection: 'row', alignItems: 'center', width: 'match_parent', paddingVertical: 4 }}>
      <FlexWidget style={{ flex: 1 }}>
        <TextWidget text={SHORT[k.id] ?? k.kisaAd ?? k.ad} style={{ fontSize: 12, color: dark ? '#A0A5AD' : '#6E737B' }} />
        <TextWidget text={k.deger} style={{ fontSize: 17, fontWeight: '700', color: dark ? '#F1F2F3' : '#121417' }} />
      </FlexWidget>
      {svg ? <SvgWidget svg={svg} style={{ width: 64, height: 22, marginRight: 8 }} /> : null}
      <TextWidget text={arrow} style={{ fontSize: 11, fontWeight: '700', color: col }} />
    </FlexWidget>
  );
}

export function VeriWidget({ data, dark = false, note, ids = DEFAULT_WIDGET }: { data: WData | null; dark?: boolean; note?: string; ids?: string[] }) {
  const bg = dark ? '#0E0F11' : '#FFFFFF';
  const cards = data ? ids.slice(0, WIDGET_MAX).map((id) => data.kartlar.find((k) => k.id === id)).filter((k): k is WCard => !!k) : [];
  const t = data ? new Date(data.guncelleme) : null;
  const hhmm = t ? `${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}` : '';
  return (
    <FlexWidget clickAction="OPEN_APP" style={{ height: 'match_parent', width: 'match_parent', backgroundColor: bg, borderRadius: 24, padding: 14, flexDirection: 'column' }}>
      <FlexWidget style={{ flexDirection: 'row', alignItems: 'center', width: 'match_parent', marginBottom: 4 }}>
        <FlexWidget style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: ACCENT, marginRight: 6 }} />
        <TextWidget text="Veri Merkezi" style={{ fontSize: 13, fontWeight: '800', color: dark ? '#F1F2F3' : '#121417' }} />
        <FlexWidget style={{ flex: 1 }} />
        {data?.ppk ? <TextWidget text={`Politika faizi %${String(data.ppk.faiz).replace('.', ',')}`} style={{ fontSize: 11, fontWeight: '700', color: ACCENT }} /> : null}
      </FlexWidget>
      {cards.length ? cards.map((k) => <Row key={k.id} k={k} dark={dark} compact={cards.length > 3} />) : (
        <TextWidget text={note ?? 'Veriler için uygulamayı bir kez aç.'} style={{ fontSize: 13, color: dark ? '#A0A5AD' : '#6E737B', marginTop: 8 }} />
      )}
      {hhmm ? <TextWidget text={`${hhmm} itibarıyla`} style={{ fontSize: 10, color: dark ? '#6B7078' : '#A5AAB1', marginTop: 2 }} /> : null}
    </FlexWidget>
  );
}

async function fetchData(): Promise<WData | null> {
  const token = await AsyncStorage.getItem(K_TOKEN);
  const chat: string = Constants.expoConfig?.extra?.chatUrl ?? '';
  if (!token || !chat) return null;
  const r = await fetch(`${chat.replace(/\/chat$/, '')}/gostergeler?ozet=1`, { headers: { 'x-device': token } });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const j = await r.json();
  await AsyncStorage.setItem(K_WIDGET, JSON.stringify(j));
  return j;
}

async function cached(): Promise<WData | null> {
  try { const v = await AsyncStorage.getItem(K_WIDGET); return v ? JSON.parse(v) : null; } catch { return null; }
}

let widgetIds: string[] = DEFAULT_WIDGET;
async function loadIds() {
  try { const v = await AsyncStorage.getItem(K_IND_FAV); const f = v ? JSON.parse(v) : []; widgetIds = widgetIdsFrom(Array.isArray(f) ? f : []); } catch {}
}
const render = (data: WData | null, note?: string) => ({ light: <VeriWidget data={data} note={note} ids={widgetIds} />, dark: <VeriWidget data={data} dark note={note} ids={widgetIds} /> });

export async function widgetTaskHandler(props: WidgetTaskHandlerProps) {
  if (props.widgetAction === 'WIDGET_DELETED') return;
  await loadIds();
  const old = await cached();
  props.renderWidget(render(old));
  try {
    const fresh = await fetchData();
    props.renderWidget(render(fresh ?? old));
  } catch {
    props.renderWidget(render(old, 'Şu an güncellenemedi; uygulamayı açınca yenilenir.'));
  }
}

// Uygulama içinden çağrılır (Göstergeler yüklenince)
export async function updateWidgetFromData(full?: { guncelleme: string; ppk?: any; kartlar: any[] }) {
  let data: WData | null = null;
  if (full) {
    data = { guncelleme: full.guncelleme, ppk: full.ppk ? { faiz: full.ppk.faiz, sonraki: full.ppk.sonraki } : null, kartlar: full.kartlar.map(({ gecmis, ...k }) => k) };
    await AsyncStorage.setItem(K_WIDGET, JSON.stringify(data)).catch(() => {});
  } else data = await cached();
  await loadIds();
  await requestWidgetUpdate({ widgetName: WIDGET_NAME, renderWidget: () => render(data) });
}
