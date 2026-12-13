// Ana ekran widget'ı (yalnızca Android): favori göstergelerden ilk beşi (yoksa varsayılanlar) + politika faizi
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { FlexWidget, SvgWidget, TextWidget, requestWidgetUpdate, type WidgetTaskHandlerProps } from 'react-native-android-widget';
import { DEFAULT_WIDGET, K_IND_FAV, K_TOKEN, WIDGET_MAX, widgetIdsFrom } from './cb';

export const WIDGET_NAME = 'VeriWidget';
const K_WIDGET = 'widget-cache-v1';
const ACCENT: `#${string}` = '#D50032';
const BLUE: `#${string}` = '#2F6FD0';

type WCard = {
  id: string; ad: string; kisaAd?: string; deger: string; tarih?: string; degisim: { metin: string; yon: number };
  kisa?: number[]; grafik?: { series: { data: (number | null)[] }[] }; anlik?: { deger: string; zaman: string; mod: 'ana' | 'yan' };
};
type WData = { guncelleme: string; ppk?: { faiz: number; sonraki: string | null } | null; kartlar: WCard[] };

const SHORT: Record<string, string> = { tufe: 'Yıllık TÜFE', altin: 'Altın (ons)', ufe: 'Yıllık Yİ-ÜFE', rezerv: 'TCMB rezervi', beklenti: 'TÜFE beklentisi', aylik_tufe: 'Aylık TÜFE', aylik_ufe: 'Aylık Yİ-ÜFE', usd: 'USD/TL', eur: 'EUR/TL', brent: 'Brent petrol' };
const GREEN: Hex = '#1E9E5A';

type Hex = `#${string}`;
type Pal = { bg: Hex; ink: Hex; muted: Hex; faint: Hex; line: Hex; upBg: Hex; downBg: Hex; flatBg: Hex };
const LIGHT: Pal = { bg: '#FFFFFF', ink: '#121417', muted: '#5F646C', faint: '#9AA0A8', line: '#EEF0F2', upBg: '#FCE6EB', downBg: '#E6EFFB', flatBg: '#F0F1F3' };
const DARK: Pal = { bg: '#15171A', ink: '#F1F2F3', muted: '#A7ACB4', faint: '#6B7078', line: '#24272C', upBg: '#3A1620', downBg: '#16263D', flatBg: '#24272C' };

const hhmm = (iso: string) => { const d = new Date(iso); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const bugun = (iso: string) => new Date(iso).toDateString() === new Date().toDateString();

// Alanı dolgulu mini çizgi grafik; son nokta vurgulu
function spark(data: number[], color: string, w: number, h: number) {
  if (data.length < 2) return null;
  const d = data.slice(-30);
  const min = Math.min(...d), max = Math.max(...d), span = max - min || 1;
  const xy = d.map((v, i) => [(i / (d.length - 1)) * (w - 4) + 1, h - 3 - ((v - min) / span) * (h - 7)]);
  const line = xy.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const [lx, ly] = xy[xy.length - 1];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">` +
    `<polygon points="1,${h} ${line} ${lx.toFixed(1)},${h}" fill="${color}" fill-opacity="0.13"/>` +
    `<polyline points="${line}" fill="none" stroke="${color}" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/>` +
    `<circle cx="${lx.toFixed(1)}" cy="${ly.toFixed(1)}" r="2.6" fill="${color}"/></svg>`;
}

function Row({ k, p, big, last }: { k: WCard; p: Pal; big: boolean; last: boolean }) {
  const up = k.degisim.yon > 0, down = k.degisim.yon < 0;
  const col = up ? ACCENT : down ? BLUE : p.muted;
  const data = (k.kisa ?? k.grafik?.series[0].data ?? []).filter((v): v is number => v != null);
  const sw = big ? 76 : 58, sh = big ? 30 : 24;
  const svg = spark(data, col, sw, sh);
  const canli = k.anlik?.mod === 'ana' ? k.anlik : null;
  const alt = canli ? `● ${bugun(canli.zaman) ? hhmm(canli.zaman) : 'son'} anlık` : k.anlik?.mod === 'yan' ? `Piyasa ${k.anlik.deger}` : k.tarih ?? '';
  return (
    <FlexWidget style={{ flexDirection: 'column', width: 'match_parent' }}>
      <FlexWidget style={{ flexDirection: 'row', alignItems: 'center', width: 'match_parent', paddingVertical: big ? 7 : 5 }}>
        <FlexWidget style={{ flex: 1, flexDirection: 'column' }}>
          <TextWidget text={SHORT[k.id] ?? k.kisaAd ?? k.ad} maxLines={1} truncate="END" style={{ fontSize: big ? 13 : 12, fontWeight: '600', color: p.ink }} />
          {alt ? <TextWidget text={alt} maxLines={1} truncate="END" style={{ fontSize: 10, color: canli ? GREEN : p.faint, marginTop: 1 }} /> : null}
        </FlexWidget>
        {svg ? <SvgWidget svg={svg} style={{ width: sw, height: sh, marginHorizontal: 8 }} /> : null}
        <FlexWidget style={{ flexDirection: 'column', alignItems: 'flex-end' }}>
          <TextWidget text={k.deger} style={{ fontSize: big ? 18 : 15, fontWeight: '800', color: p.ink }} />
          <FlexWidget style={{ backgroundColor: up ? p.upBg : down ? p.downBg : p.flatBg, borderRadius: 7, paddingHorizontal: 6, paddingVertical: 1, marginTop: 2 }}>
            <TextWidget text={`${up ? '▲' : down ? '▼' : '•'} ${k.degisim.metin}`} style={{ fontSize: 10, fontWeight: '700', color: col }} />
          </FlexWidget>
        </FlexWidget>
      </FlexWidget>
      {!last ? <FlexWidget style={{ height: 1, width: 'match_parent', backgroundColor: p.line }} /> : null}
    </FlexWidget>
  );
}

export function VeriWidget({ data, dark = false, note, ids = DEFAULT_WIDGET, busy = false }: { data: WData | null; dark?: boolean; note?: string; ids?: string[]; busy?: boolean }) {
  const p = dark ? DARK : LIGHT;
  const cards = data ? ids.slice(0, WIDGET_MAX).map((id) => data.kartlar.find((k) => k.id === id)).filter((k): k is WCard => !!k) : [];
  const saat = data ? hhmm(data.guncelleme) : '';
  return (
    <FlexWidget clickAction="OPEN_APP" style={{ height: 'match_parent', width: 'match_parent', backgroundColor: p.bg, borderRadius: 24, flexDirection: 'column' }}>
      <FlexWidget style={{ flexDirection: 'row', alignItems: 'center', width: 'match_parent', backgroundColor: ACCENT, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: 14, paddingVertical: 10 }}>
        <FlexWidget style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: '#FFFFFF', marginRight: 7 }} />
        <TextWidget text="Veri Merkezi" style={{ fontSize: 13, fontWeight: '800', color: '#FFFFFF' }} />
        <FlexWidget style={{ flex: 1 }} />
        {data?.ppk ? (
          <FlexWidget style={{ backgroundColor: 'rgba(255, 255, 255, 0.22)', borderRadius: 10, paddingHorizontal: 8, paddingVertical: 2 }}>
            <TextWidget text={`Politika faizi %${String(data.ppk.faiz).replace('.', ',')}`} style={{ fontSize: 10.5, fontWeight: '700', color: '#FFFFFF' }} />
          </FlexWidget>
        ) : null}
      </FlexWidget>
      <FlexWidget style={{ flex: 1, flexDirection: 'column', width: 'match_parent', paddingHorizontal: 14, paddingTop: 4 }}>
        {cards.length ? cards.map((k, i) => <Row key={k.id} k={k} p={p} big={cards.length <= 3} last={i === cards.length - 1} />) : (
          <TextWidget text={note ?? 'Veriler için uygulamayı bir kez aç.'} style={{ fontSize: 13, color: p.muted, marginTop: 10 }} />
        )}
      </FlexWidget>
      <FlexWidget style={{ flexDirection: 'row', alignItems: 'center', width: 'match_parent', paddingHorizontal: 14, paddingBottom: 10, paddingTop: 2 }}>
        <TextWidget text={note && cards.length ? note : saat ? `Güncellendi ${saat}` : ''} maxLines={1} truncate="END" style={{ fontSize: 10, color: p.faint }} />
        <FlexWidget style={{ flex: 1 }} />
        <FlexWidget clickAction="YENILE" style={{ paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10, backgroundColor: p.flatBg }}>
          <TextWidget text={busy ? 'Yenileniyor…' : '↻ Yenile'} style={{ fontSize: 10.5, fontWeight: '700', color: ACCENT }} />
        </FlexWidget>
      </FlexWidget>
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
const render = (data: WData | null, note?: string, busy = false) => ({ light: <VeriWidget data={data} note={note} ids={widgetIds} busy={busy} />, dark: <VeriWidget data={data} dark note={note} ids={widgetIds} busy={busy} /> });

export async function widgetTaskHandler(props: WidgetTaskHandlerProps) {
  if (props.widgetAction === 'WIDGET_DELETED') return;
  await loadIds();
  const old = await cached();
  props.renderWidget(render(old, undefined, props.widgetAction === 'WIDGET_CLICK' && props.clickAction === 'YENILE'));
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
