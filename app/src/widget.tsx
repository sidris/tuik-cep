// Ana ekran widget'ı (yalnızca Android)
//
// Üstte favori göstergeler (yoksa varsayılanlar) üç sabit sütunda: ad+tarih | eşit boyutlu mini grafik | değer+değişim.
// Altta, widget yüksekliği yetiyorsa güne göre değişen gündem alanı: bugün açıklanan / açıklanacak veriler (beklentiyle),
// PPK günü, sakin günlerde olağan dışı bir seviye ve sıradaki veri. Gündem satırı asistanı hazır soruyla, gösterge satırı
// o göstergenin ayrıntısını açar. Hâlâ yer varsa ek göstergeler gelir. Veri sunucudaki /gostergeler?ozet=1 yanıtından gelir; ayrı API ya da LLM çağrısı yok.
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { FlexWidget, SvgWidget, TextWidget, requestWidgetUpdate, type WidgetTaskHandlerProps } from 'react-native-android-widget';
import { DEFAULT_WIDGET, K_IND_FAV, K_TOKEN, WIDGET_EK, WIDGET_MAX, widgetIdsFrom } from './cb';
import { anahtarYukle, basliklar } from './kimlik';

export const WIDGET_NAME = 'VeriWidget';
const K_WIDGET = 'widget-cache-v1';
const ACCENT: `#${string}` = '#D50032';
const BLUE: `#${string}` = '#2F6FD0';
const GREEN: Hex = '#1E9E5A';
const WARN: Hex = '#C77700';

type WCard = {
  id: string; ad: string; kisaAd?: string; deger: string; tarih?: string; degisim: { metin: string; yon: number; kiyas?: string };
  kisa?: number[]; grafik?: { series: { data: (number | null)[] }[] }; anlik?: { deger: string; zaman: string; mod: 'ana' | 'yan' }; yeni?: string;
};
export type GOge = {
  tur: 'veri' | 'karar' | 'takvim' | 'toplanti' | 'uc'; ad: string; donem?: string; gun: string; saat: string; saatTuru?: 'resmi' | 'tespit';
  kaynak: string; gercek?: string; onceki?: string; oncekiDonem?: string; beklenti?: string | null; baslik?: string; soru: string;
};
export type WGundem = { baslik: string; tur: string; ogeler: GOge[]; sonraki?: GOge; dikkat?: GOge };
type WData = { guncelleme: string; alindi?: string; ppk?: { faiz: number; sonraki: string | null } | null; kartlar: WCard[]; gundem?: WGundem };
type Boyut = { w: number; h: number };

const SHORT: Record<string, string> = { tufe: 'Yıllık TÜFE', altin: 'Altın (ons)', ufe: 'Yıllık Yİ-ÜFE', rezerv: 'TCMB rezervi', beklenti: 'TÜFE beklentisi', aylik_tufe: 'Aylık TÜFE', aylik_ufe: 'Aylık Yİ-ÜFE', usd: 'USD/TL', eur: 'EUR/TL', brent: 'Brent petrol' };

type Hex = `#${string}`;
type Pal = { ust: Hex; alt: Hex; kirmizi: Hex; koyu: Hex; bg: Hex; ink: Hex; muted: Hex; faint: Hex; line: Hex; upBg: Hex; downBg: Hex; flatBg: Hex; panel: Hex; vurgu: Hex; mavi: Hex };
// Uygulamayla aynı: soğuk griden açık pembeye zemin, beyaz panolar, kırmızı geçişli başlık. bg: pano rengi
const LIGHT: Pal = { ust: '#E3EAF1', alt: '#FCECF0', kirmizi: '#D50032', koyu: '#930023', bg: '#FFFFFF', ink: '#1C3144', muted: '#5E6E7D', faint: '#7F8E9B', line: '#E9EEF2', upBg: '#FCE3E9', downBg: '#E4EDFA', flatBg: '#E9EEF2', panel: '#FFFFFF', vurgu: ACCENT, mavi: BLUE };
const DARK: Pal = { ust: '#15202B', alt: '#1D1318', kirmizi: '#C4002E', koyu: '#7A001D', bg: '#1C2630', ink: '#F1F4F6', muted: '#A3B0BC', faint: '#7C8A97', line: '#2A3641', upBg: '#3E1824', downBg: '#182A42', flatBg: '#2A3641', panel: '#1C2630', vurgu: '#FF6B8A', mavi: '#86B4F6' };

// Sabit ölçüler: her satırda grafik aynı genişlik/yükseklikte, değer sütunu sabit genişlikte → grafikler aynı dikey hizada
const SW = 64, SH = 26, VW = 96, ROW_H = 40, GHEAD = 26, GITEM = 42, CHROME = 96, GBOS = 12;

const AYK = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];
const hhmm = (iso: string) => { const d = new Date(iso); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const bugun = (iso: string) => new Date(iso).toDateString() === new Date().toDateString();
const yerelGun = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function gunEtiketi(gun: string) {
  const b = new Date(); const yarin = new Date(b.getTime() + 86400000);
  if (gun === yerelGun(b)) return 'Bugün';
  if (gun === yerelGun(yarin)) return 'Yarın';
  if (gun === yerelGun(new Date(b.getTime() - 86400000))) return 'Dün';
  const [, m, d] = gun.split('-').map(Number);
  return `${d} ${AYK[m - 1]}`;
}
const kartUri = (id: string) => `verimerkezi://gosterge?id=${encodeURIComponent(id)}`;
// "−1,0 mlr $ (%0,7)" etikete sığmaz; birim zaten üstteki değerde yazdığı için "−1,0 (%0,7)" gösterilir
export const kisaDegisim = (m: string) => m.replace(/^([+−-]?[\d.,]+) [^()]*(\(%[^)]+\))$/, '$1 $2');
const yeniMi = (iso?: string) => !!iso && Date.now() - Date.parse(iso) < 86400000;
const soruUri = (q: string) => `verimerkezi://sor?q=${encodeURIComponent(q)}`;

// Alanı dolgulu mini çizgi grafik; son nokta vurgulu. Kartın değişim etiketiyle aynı seri (son 30 gözlem).
function spark(data: number[], color: string, w: number, h: number) {
  if (data.length < 2) return null;
  const d = data.slice(-30);
  const min = Math.min(...d), max = Math.max(...d), span = max - min || 1;
  const xy = d.map((v, i) => [(i / (d.length - 1)) * (w - 6) + 2, h - 3 - ((v - min) / span) * (h - 7)]);
  const line = xy.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const [fx] = xy[0]; const [lx, ly] = xy[xy.length - 1];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">` +
    `<polygon points="${fx.toFixed(1)},${h} ${line} ${lx.toFixed(1)},${h}" fill="${color}" fill-opacity="0.13"/>` +
    `<polyline points="${line}" fill="none" stroke="${color}" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/>` +
    `<circle cx="${lx.toFixed(1)}" cy="${ly.toFixed(1)}" r="2.6" fill="${color}"/></svg>`;
}
const bosSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${SW}" height="${SH}" viewBox="0 0 ${SW} ${SH}"></svg>`;

function Row({ k, p, last }: { k: WCard; p: Pal; last: boolean }) {
  const up = k.degisim.yon > 0, down = k.degisim.yon < 0;
  const col = up ? p.vurgu : down ? p.mavi : p.muted;
  const data = (k.kisa ?? k.grafik?.series[0].data ?? []).filter((v): v is number => v != null);
  const svg = spark(data, col, SW, SH) ?? bosSvg;
  const canli = k.anlik?.mod === 'ana' ? k.anlik : null;
  const alt = canli ? `● ${bugun(canli.zaman) ? hhmm(canli.zaman) : 'son'} anlık` : k.anlik?.mod === 'yan' ? `Piyasa ${k.anlik.deger}` : k.tarih ?? '';
  const uzun = k.deger.length > 9;
  return (
    <FlexWidget clickAction="OPEN_URI" clickActionData={{ uri: kartUri(k.id) }} style={{ flexDirection: 'column', width: 'match_parent' }}>
      <FlexWidget style={{ flexDirection: 'row', alignItems: 'center', width: 'match_parent', height: ROW_H - 1 }}>
        {/* 1. sütun: ad ve tarih (esnek) */}
        <FlexWidget style={{ flex: 1, flexDirection: 'column' }}>
          <TextWidget text={SHORT[k.id] ?? k.kisaAd ?? k.ad} maxLines={1} truncate="END" style={{ fontSize: 12.5, fontWeight: '600', color: p.ink }} />
          <FlexWidget style={{ flexDirection: 'row', alignItems: 'center', marginTop: 1 }}>
            {yeniMi(k.yeni) ? (
              <FlexWidget style={{ backgroundColor: ACCENT, borderRadius: 5, paddingHorizontal: 4, marginRight: 5 }}>
                <TextWidget text="YENİ" style={{ fontSize: 8, fontWeight: '800', color: '#FFFFFF' }} />
              </FlexWidget>
            ) : null}
            {alt ? <TextWidget text={alt} maxLines={1} truncate="END" style={{ fontSize: 10, color: canli ? GREEN : p.faint }} /> : null}
          </FlexWidget>
        </FlexWidget>
        {/* 2. sütun: sabit boyutlu grafik */}
        <SvgWidget svg={svg} style={{ width: SW, height: SH, marginHorizontal: 8 }} />
        {/* 3. sütun: sabit genişlik, sağa hizalı değer ve değişim (Roboto rakamları eşit genişlikte) */}
        <FlexWidget style={{ width: VW, flexDirection: 'column', alignItems: 'flex-end' }}>
          <TextWidget text={k.deger} maxLines={1} truncate="END" style={{ fontSize: uzun ? 13.5 : 15, fontWeight: '800', color: p.ink, textAlign: 'right' }} />
          <FlexWidget style={{ backgroundColor: up ? p.upBg : down ? p.downBg : p.flatBg, borderRadius: 7, paddingHorizontal: 6, paddingVertical: 1, marginTop: 2 }}>
            <TextWidget text={`${up ? '▲' : down ? '▼' : '•'} ${kisaDegisim(k.degisim.metin)}`} maxLines={1} style={{ fontSize: 10, fontWeight: '700', color: col }} />
          </FlexWidget>
        </FlexWidget>
      </FlexWidget>
      {!last ? <FlexWidget style={{ height: 1, width: 'match_parent', backgroundColor: p.line }} /> : null}
    </FlexWidget>
  );
}

// Gündem satırı: gerçekleşen / önceki / beklenti ayrı etiketlerle; dokununca asistan açılır
function GSatir({ o, p }: { o: GOge; p: Pal }) {
  const bugunMu = gunEtiketi(o.gun) === 'Bugün';
  const zaman = o.tur === 'uc' ? o.baslik ?? ''
    : o.tur === 'karar' && o.baslik ? o.baslik
    : o.tur === 'veri' || o.tur === 'karar'
      ? `${bugunMu ? '' : `${gunEtiketi(o.gun)} `}${o.saatTuru === 'tespit' ? '~' : ''}${o.saat} · ${o.kaynak}`
      : `${gunEtiketi(o.gun)} ${o.saat} · ${o.kaynak}`;
  const gelecek = o.tur === 'takvim' || o.tur === 'toplanti';
  const sag1 = o.tur === 'veri' || o.tur === 'uc' ? o.gercek ?? '' : o.tur === 'karar' ? 'Karar metni' : gelecek && o.beklenti ? o.beklenti : '';
  const sag2 = o.tur === 'veri'
    ? [o.onceki ? `Önceki ${o.onceki}` : '', o.beklenti ? `Beklenti ${o.beklenti}` : ''].filter(Boolean).join(' · ')
    : gelecek && o.beklenti ? 'Beklenti' : '';
  const baslik = o.tur === 'veri' && o.donem ? `${o.ad} · ${o.donem}` : o.ad;
  return (
    <FlexWidget clickAction="OPEN_URI" clickActionData={{ uri: soruUri(o.soru) }} style={{ flexDirection: 'row', alignItems: 'center', width: 'match_parent', height: GITEM }}>
      <FlexWidget style={{ flex: 1, flexDirection: 'column' }}>
        <TextWidget text={baslik} maxLines={1} truncate="END" style={{ fontSize: 12.5, fontWeight: '700', color: p.ink }} />
        <TextWidget text={zaman} maxLines={1} truncate="END" style={{ fontSize: 10, color: p.faint, marginTop: 1 }} />
      </FlexWidget>
      <FlexWidget style={{ flexDirection: 'column', alignItems: 'flex-end', marginLeft: 8 }}>
        {sag1 ? <TextWidget text={sag1} maxLines={1} style={{ fontSize: o.tur === 'karar' ? 11 : 13.5, fontWeight: '800', color: o.tur === 'karar' ? p.vurgu : p.ink, textAlign: 'right' }} /> : null}
        {sag2 ? <TextWidget text={sag2} maxLines={1} style={{ fontSize: 10, color: p.muted, marginTop: 1, textAlign: 'right' }} /> : null}
        {!sag1 && !sag2 ? <TextWidget text="Analiz ›" style={{ fontSize: 10.5, fontWeight: '700', color: p.vurgu }} /> : null}
      </FlexWidget>
    </FlexWidget>
  );
}

function Gundem({ g, p, adet }: { g: { baslik: string; ogeler: GOge[] }; p: Pal; adet: number }) {
  const ogeler = g.ogeler.slice(0, adet);
  if (!ogeler.length) return null;
  return (
    <FlexWidget style={{ flexDirection: 'column', width: 'match_parent', backgroundColor: p.panel, borderRadius: 18, paddingHorizontal: 12, paddingTop: 6, paddingBottom: 2, marginTop: 8 }}>
      <FlexWidget style={{ flexDirection: 'row', alignItems: 'center', width: 'match_parent', height: GHEAD - 6 }}>
        <TextWidget text={g.baslik.toLocaleUpperCase('tr-TR')} maxLines={1} style={{ fontSize: 10, fontWeight: '800', color: p.vurgu, letterSpacing: 0.4 }} />
      </FlexWidget>
      {ogeler.map((o, i) => <GSatir key={`${o.ad}${i}`} o={o} p={p} />)}
    </FlexWidget>
  );
}

// Güne göre gündem: sakin günde önce olağan dışı seviye, diğer günlerde önce günün gelişmeleri
export function gundemDuzenle(g?: WGundem | null): { baslik: string; ogeler: GOge[] } | null {
  if (!g) return null;
  const ek = [g.sonraki, g.dikkat].filter((x): x is GOge => !!x);
  const sakin = g.tur === 'sonraki' || g.tur === 'bos';
  const ogeler = sakin && g.dikkat ? [g.dikkat, ...g.ogeler] : [...g.ogeler, ...ek];
  const ppk = g.ogeler.find((o) => o.tur === 'toplanti' && o.kaynak === 'TCMB' && gunEtiketi(o.gun) === 'Bugün');
  const tekil = ogeler.filter((o, i) => ogeler.findIndex((x) => x.ad === o.ad && x.tur === o.tur) === i);
  if (!tekil.length) return null;
  return { baslik: ppk ? 'Bugün PPK günü' : sakin && g.dikkat ? 'Öne çıkanlar' : g.baslik, ogeler: tekil };
}

// Yüksekliğe göre içerik: önce gösterge satırları (en fazla 5), sonra gündem (en fazla 4), kalan yere ek göstergeler
export function yerlesim(h: number, kartSayisi: number, gundemSayisi: number) {
  const alan = Math.max(0, h - CHROME);
  const tam = Math.min(kartSayisi, WIDGET_MAX);
  let gundem = 0, kalan = alan - tam * ROW_H;
  if (gundemSayisi && kalan >= GHEAD + GITEM + GBOS) {
    gundem = Math.min(4, gundemSayisi, Math.floor((kalan - GHEAD - GBOS) / GITEM));
    kalan -= GHEAD + GBOS + gundem * GITEM;
  }
  if (kalan < 0) return { satir: Math.max(1, Math.floor(alan / ROW_H)), gundem: 0 };
  return { satir: Math.min(kartSayisi, tam + Math.floor(kalan / ROW_H)), gundem };
}

export function VeriWidget({ data, dark = false, note, ids = DEFAULT_WIDGET, busy = false, boyut, hata = false }: {
  data: WData | null; dark?: boolean; note?: string; ids?: string[]; busy?: boolean; boyut?: Boyut; hata?: boolean;
}) {
  const p = dark ? DARK : LIGHT;
  const tum = data ? [...new Set([...ids, ...WIDGET_EK])].map((id) => data.kartlar.find((k) => k.id === id)).filter((k): k is WCard => !!k) : [];
  const g = gundemDuzenle(data?.gundem);
  const yer = yerlesim(boyut?.h ?? 320, tum.length, g ? g.ogeler.length : 0);
  const cards = tum.slice(0, yer.satir);
  const alindi = data?.alindi ?? data?.guncelleme;
  const eski = !!alindi && Date.now() - Date.parse(alindi) > 3 * 3600000;
  const durum = !alindi ? '' : hata || eski ? `Son başarılı güncelleme ${bugun(alindi) ? hhmm(alindi) : new Date(alindi).toLocaleDateString('tr-TR')} · güncel olmayabilir` : `Güncellendi ${hhmm(alindi)}`;
  return (
    <FlexWidget clickAction="OPEN_APP" style={{ height: 'match_parent', width: 'match_parent', backgroundGradient: { from: p.ust, to: p.alt, orientation: 'TOP_BOTTOM' }, borderRadius: 26, flexDirection: 'column', paddingHorizontal: 8, paddingTop: 8 }}>
      <FlexWidget style={{ flexDirection: 'row', alignItems: 'center', width: 'match_parent', height: 42, backgroundGradient: { from: p.kirmizi, to: p.koyu, orientation: 'TL_BR' }, borderRadius: 18, paddingHorizontal: 14 }}>
        <TextWidget text="Veri Merkezi" style={{ fontSize: 14.5, fontWeight: '800', color: '#FFFFFF', letterSpacing: -0.2 }} />
        <FlexWidget style={{ flex: 1 }} />
        {data?.ppk ? (
          <FlexWidget style={{ flexDirection: 'row', alignItems: 'center' }}>
            <TextWidget text="Politika faizi" style={{ fontSize: 10.5, fontWeight: '500', color: '#FFD9E1', marginRight: 6 }} />
            <TextWidget text={`%${String(data.ppk.faiz).replace('.', ',')}`} style={{ fontSize: 16, fontWeight: '800', color: '#FFFFFF' }} />
          </FlexWidget>
        ) : null}
      </FlexWidget>
      <FlexWidget style={{ flex: 1, flexDirection: 'column', width: 'match_parent', paddingTop: 8 }}>
        <FlexWidget style={{ flexDirection: 'column', width: 'match_parent', backgroundColor: p.bg, borderRadius: 18, paddingHorizontal: 12, paddingVertical: 3 }}>
          {cards.length ? cards.map((k, i) => <Row key={k.id} k={k} p={p} last={i === cards.length - 1} />) : (
            <TextWidget text={note ?? 'Veriler için uygulamayı bir kez aç.'} style={{ fontSize: 13, color: p.muted, marginVertical: 10 }} />
          )}
        </FlexWidget>
        {g && yer.gundem > 0 ? <Gundem g={g} p={p} adet={yer.gundem} /> : null}
      </FlexWidget>
      <FlexWidget style={{ flexDirection: 'row', alignItems: 'center', width: 'match_parent', paddingHorizontal: 8, paddingBottom: 8, paddingTop: 4 }}>
        <TextWidget text={note && cards.length ? note : durum} maxLines={1} truncate="END" style={{ fontSize: 10, color: hata || eski ? WARN : p.faint }} />
        <FlexWidget style={{ flex: 1 }} />
        <FlexWidget clickAction="YENILE" style={{ paddingHorizontal: 8, paddingVertical: 3, borderRadius: 11, backgroundColor: p.bg }}>
          <TextWidget text={busy ? 'Yenileniyor…' : '↻ Yenile'} style={{ fontSize: 10.5, fontWeight: '700', color: p.vurgu }} />
        </FlexWidget>
      </FlexWidget>
    </FlexWidget>
  );
}

async function fetchData(): Promise<WData | null> {
  const token = await AsyncStorage.getItem(K_TOKEN);
  const chat: string = Constants.expoConfig?.extra?.chatUrl ?? '';
  if (!token || !chat) return null;
  await anahtarYukle();
  const r = await fetch(`${chat.replace(/\/chat$/, '')}/gostergeler?ozet=1`, { headers: basliklar(token) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const j = await r.json();
  if (!j || !Array.isArray(j.kartlar) || !j.kartlar.length) throw new Error('boş yanıt');
  const data: WData = { ...j, alindi: new Date().toISOString() };
  await AsyncStorage.setItem(K_WIDGET, JSON.stringify(data));
  return data;
}

async function cached(): Promise<WData | null> {
  try { const v = await AsyncStorage.getItem(K_WIDGET); return v ? JSON.parse(v) : null; } catch { return null; }
}

let widgetIds: string[] = DEFAULT_WIDGET;
async function loadIds() {
  try { const v = await AsyncStorage.getItem(K_IND_FAV); const f = v ? JSON.parse(v) : []; const l: string[] = Array.isArray(f) ? f : []; widgetIds = [...new Set([...widgetIdsFrom(l), ...l])]; } catch {}
}
const render = (data: WData | null, boyut: Boyut | undefined, o: { note?: string; busy?: boolean; hata?: boolean } = {}) => ({
  light: <VeriWidget data={data} ids={widgetIds} boyut={boyut} {...o} />,
  dark: <VeriWidget data={data} dark ids={widgetIds} boyut={boyut} {...o} />,
});

export async function widgetTaskHandler(props: WidgetTaskHandlerProps) {
  if (props.widgetAction === 'WIDGET_DELETED') return;
  await loadIds();
  const boyut = { w: props.widgetInfo.width, h: props.widgetInfo.height };
  const old = await cached();
  props.renderWidget(render(old, boyut, { busy: props.widgetAction === 'WIDGET_CLICK' && props.clickAction === 'YENILE' }));
  try {
    const fresh = await fetchData();
    props.renderWidget(render(fresh ?? old, boyut));
  } catch {
    // Son doğrulanmış veri korunur; güncellik durumu altta belirtilir
    props.renderWidget(render(old, boyut, { hata: true }));
  }
}

// Uygulama içinden çağrılır (Göstergeler yüklenince). Gündem, son widget yanıtından korunur.
export async function updateWidgetFromData(full?: { guncelleme: string; ppk?: any; kartlar: any[]; gundem?: WGundem }) {
  let data: WData | null = null;
  const old = await cached();
  if (full) {
    data = {
      guncelleme: full.guncelleme, alindi: new Date().toISOString(), ppk: full.ppk ? { faiz: full.ppk.faiz, sonraki: full.ppk.sonraki } : null,
      kartlar: full.kartlar.map(({ gecmis, ...k }) => k), gundem: full.gundem ?? old?.gundem,
    };
    await AsyncStorage.setItem(K_WIDGET, JSON.stringify(data)).catch(() => {});
  } else data = old;
  await loadIds();
  await requestWidgetUpdate({ widgetName: WIDGET_NAME, renderWidget: (info) => render(data, { w: info.width, h: info.height }) });
}
