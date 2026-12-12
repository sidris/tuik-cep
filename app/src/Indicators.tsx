import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Keyboard, Linking, Modal, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import Svg, { Polyline } from 'react-native-svg';
import { fmtNum, type ChartData } from './Chart';
import { ShareableChart } from './ShareChart';
import { IconBell, IconCalendarPlus, IconChevronLeft, IconClock, IconClose, IconCompare, IconPlus, IconSpark, IconStar } from './Icons';
import { K_IND, trParts } from './cb';
import { F, type Colors } from './theme';

export type Hist = { t: string[]; v: number[] };
export type Card = {
  id: string;
  grup?: 'tr' | 'dunya';
  ad: string;
  deger: string;
  son?: number;
  tarih: string;
  degisim: { metin: string; yon: number; kiyas: string };
  not: string;
  kod: string;
  kaynak?: string;
  birim?: string;
  frekans?: 'a' | 'g';
  gecmis?: Hist;
  grafik: ChartData;
  ozel?: boolean;
};
type Ppk = {
  faiz: number; son_karar: string; degisim: number; sonraki: string | null;
  beklenti: { deger: number; anket: string } | null; gelecek_yil_sonu_beklenti: number | null;
  kararlar: { t: string; v: number }[]; not: string;
};
type Peer = { kod: string; ad: string; son: number; tarih: string; gecmis: Hist; guncel?: boolean; not?: string };
type Kaynak = 'evds' | 'fred';
type Donusum = 'duzey' | 'aylik' | 'yillik';
type Preview = { def: { ad: string; grup: 'tr' | 'dunya'; birim: string; frekans: string; not: string }; kart: { ad: string; deger: string; tarih: string; degisim: { metin: string; yon: number }; kaynakAd: string } | null };
type Peers = { baslik: string; kaynak: string; ulkeler: Peer[] };
type Alarm = { no: string; id: string; ad: string; esik: number; yon: 'yukari' | 'asagi'; kuruldu: string };
type Data = { guncelleme: string; kartlar: Card[]; ppk?: Ppk | null; faizler?: Peers | null };

const CHAT_URL: string = Constants.expoConfig?.extra?.chatUrl ?? '';
const BASE = CHAT_URL.replace(/\/chat$/, '');
const AY = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];

const unit = (b?: string) => (b ? b : undefined);

export function cardChart(k: Card): ChartData {
  if (k.gecmis && k.gecmis.t.length > 1) {
    return { title: '', type: 'line', labels: k.gecmis.t, dates: k.gecmis.t, series: [{ label: k.ad, data: k.gecmis.v }], birim: unit(k.birim) };
  }
  return { ...k.grafik, title: '', birim: unit(k.birim) };
}

// Aylık hizalama: her seri için ayın son değeri
function monthly(h: Hist) {
  const m = new Map<string, number>();
  h.t.forEach((t, i) => m.set(t.slice(0, 7), h.v[i]));
  return m;
}

// Birimler aynıysa olduğu gibi; farklıysa yüzde olmayan seriler yıllık % değişime çevrilir (ör. kur değişimi vs enflasyon)
export function compareChart(a: { ad: string; birim?: string; h: Hist }, b: { ad: string; birim?: string; h: Hist }): ChartData & { donusum: boolean } {
  const same = (a.birim ?? '') === (b.birim ?? '');
  const prep = (x: { ad: string; birim?: string; h: Hist }) => {
    const m = monthly(x.h);
    if (same || x.birim === '%') return { label: x.ad, m };
    const yoy = new Map<string, number>();
    for (const [k, v] of m) {
      const [y, mo] = k.split('-');
      const prev = m.get(`${Number(y) - 1}-${mo}`);
      if (prev) yoy.set(k, Math.round(((v / prev) - 1) * 10000) / 100);
    }
    return { label: `${x.ad} (yıllık % değişim)`, m: yoy };
  };
  const pa = prep(a), pb = prep(b);
  const months = [...pa.m.keys()].filter((k) => pb.m.has(k)).sort();
  const dates = months.map((k) => `${k}-01`);
  return {
    title: '', type: 'line', labels: dates, dates, donusum: !same, birim: same ? unit(a.birim) : '%',
    series: [{ label: pa.label, data: months.map((k) => pa.m.get(k)!) }, { label: pb.label, data: months.map((k) => pb.m.get(k)!) }],
  };
}

function Spark({ data, color, width = 120, height = 34 }: { data: number[]; color: string; width?: number; height?: number }) {
  if (data.length < 2 || width <= 0) return null;
  const min = Math.min(...data);
  const max = Math.max(...data);
  const span = max - min || 1;
  const pts = data.map((v, i) => `${((i / (data.length - 1)) * width).toFixed(1)},${(height - 3 - ((v - min) / span) * (height - 6)).toFixed(1)}`).join(' ');
  return (
    <Svg width={width} height={height}>
      <Polyline points={pts} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
    </Svg>
  );
}

function countdown(iso: string, now: Date) {
  const ms = new Date(iso).getTime() - now.getTime();
  if (ms <= 0) return 'bugün';
  const d = Math.floor(ms / 86400000);
  const h = Math.floor((ms % 86400000) / 3600000);
  return d > 0 ? `${d} gün` : `${h} saat`;
}

const trDate = (iso: string) => { const [y, m, d] = iso.slice(0, 10).split('-'); return `${Number(d)} ${AY[Number(m) - 1]}${y !== String(new Date().getFullYear()) ? ` ${y}` : ''}`; };

export async function refreshWidget(data?: Data) {
  if (Platform.OS !== 'android') return;
  try {
    const { updateWidgetFromData } = require('./widget');
    await updateWidgetFromData(data);
  } catch {}
}

export function IndicatorsScreen({
  c, token, onAsk, favs = [], onToggleFav, onNames,
}: {
  c: Colors; token: string | null; onAsk: (q: string) => void;
  favs?: string[]; onToggleFav?: (id: string) => void; onNames?: (m: Record<string, string>) => void;
}) {
  const s = makeStyles(c);
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState<Card | null>(null);
  const [cardW, setCardW] = useState(0);
  const [grup, setGrup] = useState<'tr' | 'dunya'>('tr');
  const [cmpMode, setCmpMode] = useState(false);
  const [cmpSel, setCmpSel] = useState<Card[]>([]);
  const [cmpOpen, setCmpOpen] = useState(false);
  const [peersOpen, setPeersOpen] = useState(false);
  const [alarms, setAlarms] = useState<Alarm[]>([]);
  const [alarmInput, setAlarmInput] = useState('');
  const [alarmBusy, setAlarmBusy] = useState(false);
  const [alarmErr, setAlarmErr] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [fKaynak, setFKaynak] = useState<Kaynak>('evds');
  const [fKod, setFKod] = useState('');
  const [fDon, setFDon] = useState<Donusum>('duzey');
  const [fAd, setFAd] = useState('');
  const [fBirim, setFBirim] = useState('');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [addBusy, setAddBusy] = useState(false);
  const [addErr, setAddErr] = useState<string | null>(null);
  const now = new Date();

  const api = useCallback(async (path: string, init?: RequestInit) => {
    const r = await fetch(`${BASE}${path}`, { ...init, headers: { 'x-device': token ?? '', 'content-type': 'application/json', ...(init?.headers || {}) } });
    const j = await r.json().catch(() => ({}));
    if (r.status === 403) throw new Error('Bu cihaz yetkili değil. Ayarlar’daki kimlik GitHub’daki EXPO_PUSH_TOKENS kaydında olmalı.');
    if (!r.ok) throw new Error(j.hata || `Sunucu hatası (HTTP ${r.status})`);
    return j;
  }, [token]);

  const load = useCallback(async (fresh = false) => {
    if (!token) { setErr('Bildirim kimliği henüz alınmadı; birazdan aşağı çekip yenile.'); return; }
    setLoading(true);
    setErr(null);
    try {
      const j = await api(`/gostergeler${fresh ? '?yenile=1' : ''}`);
      setData(j);
      AsyncStorage.setItem(K_IND, JSON.stringify(j)).catch(() => {});
      refreshWidget(j);
      api('/alarmlar').then((a) => setAlarms(a.alarmlar || [])).catch(() => {});
    } catch (e: any) {
      setErr(e?.message ?? String(e));
    } finally {
      setLoading(false);
    }
  }, [token, api]);

  useEffect(() => {
    AsyncStorage.getItem(K_IND).then((v) => { if (v) setData(JSON.parse(v)); }).catch(() => {});
  }, []);
  useEffect(() => { if (token) load(); }, [token, load]);

  const cards = (data?.kartlar ?? []).filter((k) => (k.grup ?? 'tr') === grup)
    .map((k, i) => ({ k, i, f: favs.indexOf(k.id) }))
    .sort((a, b) => (a.f < 0 ? 1e3 + a.i : a.f) - (b.f < 0 ? 1e3 + b.i : b.f))
    .map((x) => x.k);
  useEffect(() => {
    if (data?.kartlar && onNames) onNames(Object.fromEntries(data.kartlar.map((k) => [k.id, k.ad])));
  }, [data]); // eslint-disable-line react-hooks/exhaustive-deps
  const upd = data?.guncelleme ? new Date(data.guncelleme) : null;
  const updText = upd ? `${String(upd.getHours()).padStart(2, '0')}:${String(upd.getMinutes()).padStart(2, '0')} itibarıyla · ${grup === 'tr' ? 'TCMB EVDS' : 'FRED, BIS, Borsa İstanbul'}` : '';

  const pressCard = (k: Card) => {
    if (!cmpMode) { setAlarmInput(''); setAlarmErr(null); setOpen(k); return; }
    const has = cmpSel.some((x) => x.id === k.id);
    const next = has ? cmpSel.filter((x) => x.id !== k.id) : [...cmpSel, k].slice(-2);
    setCmpSel(next);
    if (next.length === 2) { setCmpOpen(true); }
  };

  const addAlarm = async () => {
    if (!open) return;
    const esik = Number(alarmInput.replace(/\./g, '').replace(',', '.'));
    if (!Number.isFinite(esik)) { setAlarmErr('Geçerli bir sayı yaz (ör. 52,5)'); return; }
    setAlarmBusy(true); setAlarmErr(null);
    try {
      const j = await api('/alarmlar', { method: 'POST', body: JSON.stringify({ id: open.id, esik, son: open.son }) });
      setAlarms(j.alarmlar || []);
      setAlarmInput('');
      Keyboard.dismiss();
    } catch (e: any) {
      setAlarmErr(e?.message ?? String(e));
    } finally {
      setAlarmBusy(false);
    }
  };
  const delAlarm = async (no: string) => {
    try { const j = await api(`/alarmlar?no=${encodeURIComponent(no)}`, { method: 'DELETE' }); setAlarms(j.alarmlar || []); } catch {}
  };

  const openAdd = () => {
    setFKaynak(grup === 'dunya' ? 'fred' : 'evds'); setFKod(''); setFDon('duzey'); setFAd(''); setFBirim('');
    setPreview(null); setAddErr(null); setAddOpen(true);
  };
  const formBody = (onizleme: boolean) => JSON.stringify({ kaynak: fKaynak, kod: fKod.trim(), donusum: fDon, ad: fAd.trim(), birim: fBirim.trim(), grup, onizleme });
  const doPreview = async () => {
    if (!fKod.trim()) { setAddErr('Seri kodunu yaz'); return; }
    Keyboard.dismiss(); setAddBusy(true); setAddErr(null); setPreview(null);
    try { setPreview(await api('/ozel-gosterge', { method: 'POST', body: formBody(true) })); }
    catch (e: any) { setAddErr(e?.message ?? String(e)); }
    finally { setAddBusy(false); }
  };
  const doAdd = async () => {
    setAddBusy(true); setAddErr(null);
    try {
      const j = await api('/ozel-gosterge', { method: 'POST', body: formBody(false) });
      setAddOpen(false);
      if (j.eklendi?.grup) setGrup(j.eklendi.grup);
      await load();
    } catch (e: any) { setAddErr(e?.message ?? String(e)); }
    finally { setAddBusy(false); }
  };
  const removeCustom = async (k: Card) => {
    try {
      await api(`/ozel-gosterge?id=${encodeURIComponent(k.id)}`, { method: 'DELETE' });
      if (favs.includes(k.id)) onToggleFav?.(k.id);
      setOpen(null);
      await load();
    } catch (e: any) { setAlarmErr(e?.message ?? String(e)); }
  };

  const ppk = data?.ppk;
  const peers = data?.faizler;
  const cmp = useMemo(() => {
    if (cmpSel.length !== 2) return null;
    const [a, b] = cmpSel;
    if (!a.gecmis || !b.gecmis) return null;
    return compareChart({ ad: a.ad, birim: a.birim, h: a.gecmis }, { ad: b.ad, birim: b.birim, h: b.gecmis });
  }, [cmpSel]);
  const peersChart = useMemo<ChartData | null>(() => {
    if (!peers || !peers.ulkeler.length) return null;
    const pick = peers.ulkeler.filter((u) => ['TUR', 'BRA', 'MEX', 'USA', 'XM'].includes(u.kod));
    const months = [...new Set(pick.flatMap((u) => u.gecmis.t))].sort();
    return {
      title: '', type: 'line', labels: months, dates: months, birim: '%',
      series: pick.map((u) => { const m = new Map(u.gecmis.t.map((t, i) => [t, u.gecmis.v[i]])); return { label: u.ad, data: months.map((t) => m.get(t) ?? null) }; }),
    };
  }, [peers]);

  const myAlarms = open ? alarms.filter((a) => a.id === open.id) : [];

  return (
    <>
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 28 }}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={() => load(true)} colors={[c.accent]} tintColor={c.accent} />}
      >
        <View style={s.head}>
          <View style={{ flex: 1 }}>
            <Text style={s.title}>Göstergeler</Text>
            <Text style={s.sub}>{updText}</Text>
          </View>
          <Pressable onPress={() => { setCmpMode(!cmpMode); setCmpSel([]); }} style={[s.pillBtn, cmpMode && { backgroundColor: c.text }]} hitSlop={6}>
            <IconCompare size={16} color={cmpMode ? c.bg : c.text} />
            <Text style={[s.pillText, cmpMode && { color: c.bg }]}>{cmpMode ? 'Vazgeç' : 'Karşılaştır'}</Text>
          </Pressable>
        </View>

        <View style={s.seg}>
          {([['tr', 'Türkiye'], ['dunya', 'Dünya']] as const).map(([k, l]) => (
            <Pressable key={k} onPress={() => setGrup(k)} style={[s.segItem, grup === k && s.segOn]}>
              <Text style={[s.segText, grup === k && s.segTextOn]}>{l}</Text>
            </Pressable>
          ))}
        </View>

        {cmpMode && (
          <View style={s.cmpBanner}>
            <Text style={s.cmpBannerText}>Karşılaştırmak için iki gösterge seç ({cmpSel.length}/2). Türkiye ve Dünya’dan karışık seçebilirsin.</Text>
          </View>
        )}
        {err && <Text style={s.err}>{err}</Text>}
        {!data && loading && <ActivityIndicator style={{ marginTop: 40 }} color={c.accent} />}

        {grup === 'tr' && ppk && !cmpMode && (
          <View style={s.ppk}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <View>
                <Text style={s.ppkLabel}>Politika faizi</Text>
                <Text style={s.ppkValue}>%{fmtNum(ppk.faiz)}</Text>
                <Text style={s.ppkMeta}>
                  {trDate(ppk.son_karar)} kararı · {ppk.degisim === 0 ? 'sabit' : `${ppk.degisim > 0 ? '+' : '−'}${Math.abs(ppk.degisim)} baz puan`}
                </Text>
              </View>
              {ppk.sonraki && (
                <View style={s.ppkPill}>
                  <IconClock size={14} color={c.onAccent} />
                  <Text style={s.ppkPillText}>{countdown(ppk.sonraki, now)}</Text>
                </View>
              )}
            </View>
            <View style={s.ppkDivider} />
            <View style={{ flexDirection: 'row', gap: 16 }}>
              {ppk.sonraki && (
                <View style={{ flex: 1 }}>
                  <Text style={s.ppkSmall}>Sonraki PPK</Text>
                  <Text style={s.ppkStrong}>{trDate(ppk.sonraki)} · {trParts(ppk.sonraki).time}</Text>
                </View>
              )}
              {ppk.beklenti && (
                <View style={{ flex: 1 }}>
                  <Text style={s.ppkSmall}>Anket beklentisi ({ppk.beklenti.anket})</Text>
                  <Text style={s.ppkStrong}>
                    %{fmtNum(ppk.beklenti.deger)}{' '}
                    <Text style={s.ppkSmall}>
                      {Math.abs(ppk.beklenti.deger - ppk.faiz) < 0.01 ? '(sabit)' : `(${ppk.beklenti.deger < ppk.faiz ? '−' : '+'}${Math.round(Math.abs(ppk.beklenti.deger - ppk.faiz) * 100)} bp)`}
                    </Text>
                  </Text>
                </View>
              )}
            </View>
            {ppk.sonraki && (
              <Pressable style={s.ppkAdd} hitSlop={6} onPress={() => {
                const st = ppk.sonraki!.replace(/[-:]/g, '').slice(0, 15) + 'Z';
                const en = new Date(new Date(ppk.sonraki!).getTime() + 15 * 60000).toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
                Linking.openURL(`https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent('TCMB PPK faiz kararı')}&dates=${st}/${en}&details=${encodeURIComponent('Veri Merkezi uygulamasından eklendi.')}`);
              }}>
                <IconCalendarPlus size={15} color={c.onAccent} />
                <Text style={s.ppkAddText}>Takvime ekle</Text>
              </Pressable>
            )}
          </View>
        )}

        {grup === 'dunya' && peers && peers.ulkeler.length > 0 && !cmpMode && (
          <Pressable style={({ pressed }) => [s.peers, pressed && { opacity: 0.85 }]} onPress={() => setPeersOpen(true)}>
            <Text style={s.peersTitle}>Politika faizleri</Text>
            <Text style={s.peersSub}>{peers.kaynak}</Text>
            {(() => {
              const sorted = [...peers.ulkeler].sort((a, b) => b.son - a.son);
              const mx = Math.max(...sorted.map((u) => u.son), 1);
              return sorted.map((u) => (
                <View key={u.kod} style={s.peerRow}>
                  <View style={{ width: 92 }}>
                    <Text style={[s.peerName, u.kod === 'TUR' && { color: c.text, fontFamily: F.b }]} numberOfLines={1}>{u.ad}</Text>
                    <Text style={s.peerDate} numberOfLines={1}>{u.tarih}</Text>
                  </View>
                  <View style={s.peerTrack}>
                    <View style={[s.peerBar, { width: `${Math.max(3, (u.son / mx) * 100)}%`, backgroundColor: u.kod === 'TUR' ? c.accent : c.faint }]} />
                  </View>
                  <Text style={[s.peerVal, u.kod === 'TUR' && { color: c.accent }]}>%{fmtNum(u.son)}</Text>
                </View>
              ));
            })()}
            <Text style={s.peersFoot}>Dokun: 5 yıllık seyir</Text>
          </Pressable>
        )}

        <View style={s.grid} onLayout={(e) => setCardW((e.nativeEvent.layout.width - 12) / 2)}>
          {cards.map((k) => {
            const sel = cmpSel.some((x) => x.id === k.id);
            const hasAlarm = alarms.some((a) => a.id === k.id);
            return (
              <Pressable key={k.id} style={({ pressed }) => [s.card, sel && { borderColor: c.accent }, pressed && { opacity: 0.8 }]} onPress={() => pressCard(k)}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <Text style={[s.cardName, { flex: 1 }]} numberOfLines={1}>{k.ad}</Text>
                  {hasAlarm && <IconBell size={13} color={c.accent} />}
                  {!cmpMode && (
                    <Pressable onPress={() => onToggleFav?.(k.id)} hitSlop={10}>
                      <IconStar size={15} color={favs.includes(k.id) ? c.accent : c.faint} filled={favs.includes(k.id)} />
                    </Pressable>
                  )}
                </View>
                <Text style={s.cardValue} numberOfLines={1} adjustsFontSizeToFit>{k.deger}</Text>
                <Text style={[s.change, { color: k.degisim.yon > 0 ? c.accent : k.degisim.yon < 0 ? '#2F6FD0' : c.muted }]} numberOfLines={1}>
                  {k.degisim.yon > 0 ? '▲' : k.degisim.yon < 0 ? '▼' : '•'} {k.degisim.metin}
                </Text>
                <View style={{ marginTop: 10 }}>
                  {cardW > 0 && <Spark data={k.grafik.series[0].data.filter((v): v is number => v != null)} color={k.degisim.yon < 0 ? '#2F6FD0' : c.accent} width={cardW - 32} />}
                </View>
                <Text style={s.cardDate}>{k.tarih} · {k.kaynak ?? 'TCMB EVDS'}</Text>
              </Pressable>
            );
          })}
          {!!data && !cmpMode && (
            <Pressable style={({ pressed }) => [s.card, s.addCard, pressed && { opacity: 0.7 }]} onPress={openAdd}>
              <View style={s.addCircle}><IconPlus size={22} color={c.accent} /></View>
              <Text style={s.addTitle}>Gösterge ekle</Text>
              <Text style={s.addSub}>EVDS veya FRED seri koduyla</Text>
            </Pressable>
          )}
        </View>
        {grup === 'dunya' && data && !cards.length && !loading && (
          <Text style={s.note}>Dünya verileri için sunucuda FRED anahtarı gerekiyor; eklendiyse aşağı çekip yenile.</Text>
        )}

        {alarms.length > 0 && !cmpMode && (
          <>
            <Text style={s.section}>Alarmlarım</Text>
            {alarms.map((a) => {
              const k = data?.kartlar.find((x) => x.id === a.id);
              return (
                <View key={a.no} style={s.alarmRow}>
                  <IconBell size={16} color={c.accent} />
                  <Text style={s.alarmText} numberOfLines={1}>
                    {a.ad} {a.yon === 'yukari' ? '≥' : '≤'} {fmtNum(a.esik, unit(k?.birim))}
                  </Text>
                  <Text style={s.alarmNow}>{k ? `şu an ${k.deger}` : ''}</Text>
                  <Pressable onPress={() => delAlarm(a.no)} hitSlop={10}><IconClose size={16} color={c.muted} /></Pressable>
                </View>
              );
            })}
            <Text style={s.note}>Alarmlar saatte bir kontrol edilir; tetiklenen alarm bildirim gönderir ve silinir.</Text>
          </>
        )}

        {!!cards.length && <Text style={s.foot}>Değişimler: oranlarda puan farkı, fiyat ve endekslerde yüzde değişim. ▲/▼ yalnızca yönü gösterir, iyi/kötü anlamı taşımaz.</Text>}
      </ScrollView>

      {/* Gösterge ayrıntısı */}
      <Modal visible={!!open} animationType="slide" onRequestClose={() => setOpen(null)}>
        {open && (
          <View style={[s.modal, { paddingTop: Constants.statusBarHeight }]}>
            <View style={[s.modalBar, { justifyContent: 'space-between' }]}>
              <Pressable style={s.circleBtn} onPress={() => setOpen(null)} hitSlop={8}>
                <IconChevronLeft size={22} color={c.text} />
              </Pressable>
              <Pressable style={s.circleBtn} onPress={() => onToggleFav?.(open.id)} hitSlop={8} accessibilityLabel="Favori">
                <IconStar size={20} color={favs.includes(open.id) ? c.accent : c.text} filled={favs.includes(open.id)} />
              </Pressable>
            </View>
            <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
              <Text style={s.mName}>{open.ad}</Text>
              <Text style={s.mMeta}>{open.tarih} · {open.degisim.metin} {open.degisim.kiyas}</Text>
              <View style={s.panel}>
                <ShareableChart chart={cardChart(open)} c={c} source={`Kaynak: ${open.kaynak ?? 'TCMB EVDS'} (${open.kod})`} />
              </View>
              <Text style={s.hint}>Grafiğin üzerinde parmağını kaydırarak tarih tarih gezebilirsin.</Text>

              <Text style={s.section}>Alarm</Text>
              <View style={s.alarmBox}>
                <TextInput
                  value={alarmInput}
                  onChangeText={setAlarmInput}
                  keyboardType="decimal-pad"
                  placeholder={open.son != null ? `Eşik (şu an ${fmtNum(open.son)})` : 'Eşik değeri'}
                  placeholderTextColor={c.faint}
                  style={s.alarmInput}
                  onSubmitEditing={addAlarm}
                />
                <Pressable onPress={addAlarm} disabled={alarmBusy || !alarmInput.trim()} style={[s.alarmBtn, (!alarmInput.trim() || alarmBusy) && { opacity: 0.5 }]}>
                  {alarmBusy ? <ActivityIndicator size="small" color={c.onAccent} /> : <Text style={s.alarmBtnText}>Kur</Text>}
                </Pressable>
              </View>
              <Text style={s.note}>Eşik şimdiki değerin üstündeyse “üstüne çıkınca”, altındaysa “altına inince” bildirim gelir.</Text>
              {alarmErr && <Text style={s.err}>{alarmErr}</Text>}
              {myAlarms.map((a) => (
                <View key={a.no} style={s.alarmRow}>
                  <IconBell size={16} color={c.accent} />
                  <Text style={s.alarmText}>{a.yon === 'yukari' ? 'Üstüne çıkınca' : 'Altına inince'}: {fmtNum(a.esik, unit(open.birim))}</Text>
                  <Pressable onPress={() => delAlarm(a.no)} hitSlop={10}><IconClose size={16} color={c.muted} /></Pressable>
                </View>
              ))}

              {!!open.not && <Text style={[s.note, { marginTop: 18 }]}>{open.not}</Text>}
              <Text style={s.note}>Seri kodu: {open.kod} · {open.kaynak ?? 'TCMB EVDS'}{open.ozel ? ' · senin eklediğin gösterge' : ''}</Text>
              {open.ozel && (
                <Pressable style={({ pressed }) => [s.removeBtn, pressed && { opacity: 0.7 }]} onPress={() => removeCustom(open)}>
                  <IconClose size={16} color={c.accent} />
                  <Text style={s.removeText}>Göstergeyi kaldır</Text>
                </Pressable>
              )}
              <Pressable
                style={({ pressed }) => [s.askBtn, pressed && { opacity: 0.8 }]}
                onPress={() => { const q = `${open.ad} son 1 yılda nasıl seyretti?`; setOpen(null); onAsk(q); }}
              >
                <IconSpark size={18} color={c.onAccent} stroke={2} />
                <Text style={s.askText}>Asistan’a sor</Text>
              </Pressable>
            </ScrollView>
          </View>
        )}
      </Modal>

      {/* Gösterge ekle */}
      <Modal visible={addOpen} animationType="slide" onRequestClose={() => setAddOpen(false)}>
        <View style={[s.modal, { paddingTop: Constants.statusBarHeight }]}>
          <View style={s.modalBar}>
            <Pressable style={s.circleBtn} onPress={() => setAddOpen(false)} hitSlop={8}>
              <IconChevronLeft size={22} color={c.text} />
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
            <Text style={s.mName}>Gösterge ekle</Text>
            <Text style={s.mTitle}>{grup === 'tr' ? 'Türkiye' : 'Dünya'} listesine eklenir. Yalnızca bu telefonda görünür.</Text>

            <Text style={s.section}>Kaynak</Text>
            <View style={s.seg}>
              {([['evds', 'TCMB EVDS'], ['fred', 'FRED']] as const).map(([k, l]) => (
                <Pressable key={k} onPress={() => { setFKaynak(k); setPreview(null); }} style={[s.segItem, fKaynak === k && s.segOn]}>
                  <Text style={[s.segText, fKaynak === k && s.segTextOn]}>{l}</Text>
                </Pressable>
              ))}
            </View>

            <Text style={s.section}>Seri kodu</Text>
            <TextInput
              value={fKod}
              onChangeText={(t) => { setFKod(t); setPreview(null); }}
              autoCapitalize="characters"
              autoCorrect={false}
              placeholder={fKaynak === 'evds' ? 'ör. TP.DK.GBP.A.YTL' : 'ör. PAYEMS'}
              placeholderTextColor={c.faint}
              style={s.alarmInput}
              onSubmitEditing={doPreview}
            />
            <Text style={s.note}>
              {fKaynak === 'evds'
                ? 'evds3.tcmb.gov.tr’de seriyi açınca “Seri kodu” yazar (TP. ile başlar). TÜİK’in açık bir veri servisi yok; TÜFE, ÜFE, sanayi üretimi, işgücü gibi TÜİK verileri EVDS’de de yayımlanır, onları buradan ekleyebilirsin. Kodu bilmiyorsan Asistan’a “… için EVDS kodu ne?” diye sor.'
                : 'fred.stlouisfed.org’da seri sayfasının adresindeki son parça koddur (ör. …/series/UNRATE → UNRATE).'}
            </Text>

            <Text style={s.section}>Gösterim</Text>
            <View style={s.seg}>
              {([['duzey', 'Düzey'], ['aylik', 'Dönemlik %'], ['yillik', 'Yıllık %']] as const).map(([k, l]) => (
                <Pressable key={k} onPress={() => { setFDon(k); setPreview(null); }} style={[s.segItem, fDon === k && s.segOn]}>
                  <Text style={[s.segText, fDon === k && s.segTextOn]}>{l}</Text>
                </Pressable>
              ))}
            </View>
            <Text style={s.note}>Dönemlik %: bir önceki aya/çeyreğe göre değişim (ör. aylık enflasyon). Yıllık %: geçen yılın aynı dönemine göre.</Text>

            <Text style={s.section}>Ad ve birim (isteğe bağlı)</Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <TextInput value={fAd} onChangeText={setFAd} placeholder="Kartta görünecek ad" placeholderTextColor={c.faint} style={[s.alarmInput, { flex: 2 }]} maxLength={60} />
              {fDon === 'duzey' && <TextInput value={fBirim} onChangeText={setFBirim} placeholder="Birim (TL, $, %)" placeholderTextColor={c.faint} style={[s.alarmInput, { flex: 1 }]} maxLength={8} />}
            </View>

            {addErr && <Text style={[s.err, { marginTop: 12 }]}>{addErr}</Text>}

            {preview?.kart && (
              <View style={[s.card, s.previewCard]}>
                <Text style={s.cardName} numberOfLines={1}>{fAd.trim() || preview.kart.ad}</Text>
                <Text style={s.cardValue}>{preview.kart.deger}</Text>
                <Text style={[s.change, { color: preview.kart.degisim.yon > 0 ? c.accent : preview.kart.degisim.yon < 0 ? '#2F6FD0' : c.muted }]}>
                  {preview.kart.degisim.yon > 0 ? '▲' : preview.kart.degisim.yon < 0 ? '▼' : '•'} {preview.kart.degisim.metin}
                </Text>
                <Text style={s.cardDate}>{preview.kart.tarih}{preview.def.not ? ` · ${preview.def.not}` : ''}</Text>
              </View>
            )}

            <Pressable
              style={({ pressed }) => [s.askBtn, (addBusy || !fKod.trim()) && { opacity: 0.5 }, pressed && { opacity: 0.8 }]}
              disabled={addBusy || !fKod.trim()}
              onPress={preview ? doAdd : doPreview}
            >
              {addBusy ? <ActivityIndicator color={c.onAccent} /> : (
                <>
                  <IconPlus size={18} color={c.onAccent} />
                  <Text style={s.askText}>{preview ? 'Göstergelere ekle' : 'Kodu dene'}</Text>
                </>
              )}
            </Pressable>
            <Text style={s.hint}>Önce kod denenir ve son değer gösterilir; doğruysa ekleyebilirsin. En fazla 20 gösterge.</Text>
          </ScrollView>
        </View>
      </Modal>

      {/* Karşılaştırma */}
      <Modal visible={cmpOpen} animationType="slide" onRequestClose={() => { setCmpOpen(false); setCmpSel([]); }}>
        <View style={[s.modal, { paddingTop: Constants.statusBarHeight }]}>
          <View style={s.modalBar}>
            <Pressable style={s.circleBtn} onPress={() => { setCmpOpen(false); setCmpSel([]); }} hitSlop={8}>
              <IconChevronLeft size={22} color={c.text} />
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 40 }}>
            <Text style={s.mName}>Karşılaştırma</Text>
            <Text style={s.mTitle}>{cmpSel.map((x) => x.ad).join(' · ')}</Text>
            {cmp ? (
              <>
                <View style={[s.panel, { marginTop: 14 }]}>
                  <ShareableChart chart={cmp} c={c} source={`Kaynak: ${[...new Set(cmpSel.map((x) => x.kaynak ?? 'TCMB EVDS'))].join(', ')}`} />
                </View>
                <Text style={s.note}>
                  {cmp.donusum
                    ? 'Birimler farklı olduğu için yüzde cinsinden olmayan seri, bir önceki yılın aynı ayına göre yüzde değişime çevrildi; böylece iki seri aynı ölçekte (%) okunur. Aylık değerler ayın son gözlemidir.'
                    : 'İki seri aynı birimde, olduğu gibi gösteriliyor. Aylık değerler ayın son gözlemidir.'}
                </Text>
              </>
            ) : (
              <Text style={s.note}>Bu iki seri için karşılaştırılabilir geçmiş bulunamadı.</Text>
            )}
          </ScrollView>
        </View>
      </Modal>

      {/* Politika faizleri */}
      <Modal visible={peersOpen} animationType="slide" onRequestClose={() => setPeersOpen(false)}>
        <View style={[s.modal, { paddingTop: Constants.statusBarHeight }]}>
          <View style={s.modalBar}>
            <Pressable style={s.circleBtn} onPress={() => setPeersOpen(false)} hitSlop={8}>
              <IconChevronLeft size={22} color={c.text} />
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 40 }}>
            <Text style={s.mName}>Politika faizleri</Text>
            <Text style={s.mTitle}>Türkiye ve seçili ülkeler</Text>
            {peersChart && (
              <View style={[s.panel, { marginTop: 14 }]}>
                <ShareableChart chart={peersChart} c={c} source={`Kaynak: ${peers?.kaynak ?? 'BIS'}`} />
              </View>
            )}
            <Text style={s.note}>Türkiye’nin değeri son PPK kararından, ABD’ninki Fed hedef aralığının üst sınırından, Euro Bölgesi’ninki ECB mevduat faizinden (FRED, günlük) gelir. Diğer ülkeler BIS’in ay sonu verisidir ve birkaç ay gecikmeli olabilir; her ülkenin altında son veri tarihi yazar.</Text>
          </ScrollView>
        </View>
      </Modal>
    </>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    head: { flexDirection: 'row', alignItems: 'flex-end', paddingTop: 22, paddingBottom: 14 },
    title: { color: c.text, fontFamily: F.xb, fontSize: 32, letterSpacing: -0.8 },
    sub: { color: c.muted, fontFamily: F.m, fontSize: 13, marginTop: 4 },
    pillBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: c.surface, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8, marginBottom: 4 },
    pillText: { color: c.text, fontFamily: F.sb, fontSize: 13 },
    seg: { flexDirection: 'row', backgroundColor: c.surface, borderRadius: 999, padding: 4, marginBottom: 14 },
    segItem: { flex: 1, alignItems: 'center', paddingVertical: 9, borderRadius: 999 },
    segOn: { backgroundColor: c.raised, shadowColor: '#000', shadowOpacity: 0.06, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, elevation: 1 },
    segText: { color: c.muted, fontFamily: F.sb, fontSize: 14 },
    segTextOn: { color: c.text, fontFamily: F.b },
    cmpBanner: { backgroundColor: c.accentSoft, borderRadius: 16, padding: 12, marginBottom: 12 },
    cmpBannerText: { color: c.text, fontFamily: F.m, fontSize: 13, lineHeight: 18 },
    err: { color: c.accent, fontFamily: F.m, fontSize: 14, marginBottom: 12 },
    ppk: { backgroundColor: c.accent, borderRadius: 26, padding: 18, marginBottom: 12 },
    ppkLabel: { color: c.onAccent, opacity: 0.85, fontFamily: F.sb, fontSize: 13 },
    ppkValue: { color: c.onAccent, fontFamily: F.xb, fontSize: 40, letterSpacing: -1, marginTop: 2 },
    ppkMeta: { color: c.onAccent, opacity: 0.85, fontFamily: F.m, fontSize: 13 },
    ppkPill: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(255,255,255,0.18)', borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
    ppkPillText: { color: c.onAccent, fontFamily: F.b, fontSize: 13 },
    ppkDivider: { height: StyleSheet.hairlineWidth, backgroundColor: 'rgba(255,255,255,0.35)', marginVertical: 14 },
    ppkSmall: { color: c.onAccent, opacity: 0.8, fontFamily: F.m, fontSize: 12 },
    ppkStrong: { color: c.onAccent, fontFamily: F.b, fontSize: 15, marginTop: 3 },
    ppkAdd: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 14 },
    ppkAddText: { color: c.onAccent, fontFamily: F.sb, fontSize: 12 },
    peers: { backgroundColor: c.surface, borderRadius: 24, padding: 16, marginBottom: 12 },
    peersTitle: { color: c.text, fontFamily: F.xb, fontSize: 18 },
    peersSub: { color: c.muted, fontFamily: F.m, fontSize: 12, marginTop: 2, marginBottom: 10 },
    peerRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 5 },
    peerName: { width: 92, color: c.muted, fontFamily: F.sb, fontSize: 13 },
    peerTrack: { flex: 1, height: 8, borderRadius: 4, backgroundColor: c.line, overflow: 'hidden' },
    peerBar: { height: 8, borderRadius: 4 },
    peerVal: { width: 58, textAlign: 'right', color: c.text, fontFamily: F.b, fontSize: 13, fontVariant: ['tabular-nums'] },
    peersFoot: { color: c.faint, fontFamily: F.m, fontSize: 11, marginTop: 8 },
    grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 12 },
    card: { width: '48.5%', backgroundColor: c.surface, borderRadius: 24, padding: 16, borderWidth: 1.5, borderColor: 'transparent' },
    cardName: { color: c.muted, fontFamily: F.sb, fontSize: 13 },
    cardValue: { color: c.text, fontFamily: F.xb, fontSize: 23, marginTop: 6, letterSpacing: -0.5, fontVariant: ['tabular-nums'] },
    change: { fontFamily: F.b, fontSize: 12, marginTop: 4, fontVariant: ['tabular-nums'] },
    cardDate: { color: c.faint, fontFamily: F.m, fontSize: 10.5, marginTop: 6 },
    section: { color: c.faint, fontFamily: F.b, fontSize: 12, textTransform: 'uppercase', letterSpacing: 0.6, marginTop: 24, marginBottom: 10 },
    alarmRow: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: c.surface, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 12, marginBottom: 8 },
    alarmText: { flex: 1, color: c.text, fontFamily: F.sb, fontSize: 14 },
    alarmNow: { color: c.muted, fontFamily: F.m, fontSize: 12 },
    alarmBox: { flexDirection: 'row', gap: 8 },
    alarmInput: { flex: 1, backgroundColor: c.surface, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 12, color: c.text, fontFamily: F.sb, fontSize: 15 },
    alarmBtn: { backgroundColor: c.accent, borderRadius: 16, paddingHorizontal: 20, alignItems: 'center', justifyContent: 'center' },
    alarmBtnText: { color: c.onAccent, fontFamily: F.b, fontSize: 15 },
    foot: { color: c.faint, fontFamily: F.m, fontSize: 11, lineHeight: 16, marginTop: 16 },
    note: { color: c.faint, fontFamily: F.m, fontSize: 12, lineHeight: 17, marginTop: 8 },
    hint: { color: c.faint, fontFamily: F.m, fontSize: 11, marginTop: 8, textAlign: 'center' },
    modal: { flex: 1, backgroundColor: c.bg },
    modalBar: { flexDirection: 'row', paddingHorizontal: 16, paddingTop: 8, paddingBottom: 8 },
    circleBtn: { width: 42, height: 42, borderRadius: 21, backgroundColor: c.surface, alignItems: 'center', justifyContent: 'center' },
    mName: { color: c.text, fontFamily: F.xb, fontSize: 26, letterSpacing: -0.5, marginTop: 4 },
    mTitle: { color: c.muted, fontFamily: F.m, fontSize: 14, marginTop: 4 },
    mMeta: { color: c.muted, fontFamily: F.m, fontSize: 14, marginTop: 4, marginBottom: 16 },
    panel: { backgroundColor: c.raised, borderRadius: 22, padding: 14, borderWidth: StyleSheet.hairlineWidth, borderColor: c.line },
    askBtn: { flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: c.accent, borderRadius: 999, paddingVertical: 15, marginTop: 24 },
    askText: { color: c.onAccent, fontFamily: F.b, fontSize: 16 },
    addCard: { borderStyle: 'dashed', borderColor: c.line, backgroundColor: 'transparent', alignItems: 'flex-start', justifyContent: 'center', minHeight: 150 },
    addCircle: { width: 40, height: 40, borderRadius: 20, backgroundColor: c.accentSoft, alignItems: 'center', justifyContent: 'center' },
    addTitle: { color: c.text, fontFamily: F.b, fontSize: 15, marginTop: 12 },
    addSub: { color: c.muted, fontFamily: F.m, fontSize: 12, marginTop: 2 },
    previewCard: { width: '100%', marginTop: 16, borderColor: c.accent },
    removeBtn: { flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', borderRadius: 999, paddingVertical: 12, marginTop: 16, borderWidth: 1.5, borderColor: c.accent },
    removeText: { color: c.accent, fontFamily: F.b, fontSize: 14 },
    peerDate: { color: c.faint, fontFamily: F.m, fontSize: 10 },
  });

