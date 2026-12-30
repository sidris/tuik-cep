import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Keyboard, Linking, Modal, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import Svg, { Polyline } from 'react-native-svg';
import { fmtNum, type ChartData } from './Chart';
import { ShareableChart } from './ShareChart';
import { SinceView } from './Since';
import { HeatMap } from './HeatMap';
import { api as apiCagir } from './kimlik';
import type { ChartEvents } from './Chart';
import { IconBell, IconCalendarPlus, IconChevronLeft, IconClock, IconClose, IconCompare, IconPlus, IconSpark, IconStar } from './Icons';
import { Gecis, Zemin } from './Gecis';
import { K_IND, K_IND_HIDDEN, trParts } from './cb';
import { F, type Colors } from './theme';

export type Hist = { t: string[]; v: number[] };
export type Card = {
  id: string;
  grup?: 'tr' | 'dunya';
  ad: string;
  deger: string;
  son?: number;
  tarih: string;
  degisim: { metin: string; yon: number; kiyas: string; tur?: string };
  degisim30?: { metin: string; yon: number; kiyas: string };
  not: string;
  kod: string;
  kaynak?: string;
  birim?: string;
  frekans?: 'a' | 'g';
  frekansK?: 'g' | 'h' | 'a' | 'c';
  gecmis?: Hist;
  grafik: ChartData;
  ozel?: boolean;
  secili?: boolean;
  varsayilan?: boolean;
  kategori?: string;
  kisaAd?: string;
  hesap?: string;
  mevsim?: string;
  cekim?: string | null;
  eski?: boolean;
  uc?: { metin: string; kisa?: string; yon: number; tur: string };
  anlik?: { deger: string; zaman: string; kaynak: string; mod: 'ana' | 'yan' };
};

// Anlık fiyat saati: bugünse 14:32, değilse 12 Ara 22:59
const AYK = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];
export function anlikSaat(iso: string) {
  const d = new Date(iso), n = new Date();
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  return d.toDateString() === n.toDateString() ? hm : `${d.getDate()} ${AYK[d.getMonth()]} ${hm}`;
}
type Ppk = {
  faiz: number; son_karar: string; degisim: number; sonraki: string | null;
  beklenti: { deger: number; anket: string } | null; gelecek_yil_sonu_beklenti: number | null;
  kararlar: { t: string; v: number }[]; not: string; ana_egilim?: { deger: number; tarih: string };
};
type Peer = { kod: string; ad: string; son: number; tarih: string; gecmis: Hist; guncel?: boolean; not?: string };
type Kaynak = 'evds' | 'fred';
type KatItem = { id: string; ad: string; kategori: string; grup: 'tr' | 'dunya'; kaynak: string; uretici: string; kod: string; frekans: string; mevsim?: string; varsayilan: boolean; secili: boolean; not?: string; hesap?: string };
type Grup = 'fav' | 'tr' | 'dunya';
const KATEGORI: Record<string, string> = {
  para: 'Para politikası', enflasyon: 'Enflasyon', beklenti: 'Beklentiler', rezerv: 'Rezerv ve likidite', piyasa: 'Piyasalar',
  banka: 'Bankacılık', faaliyet: 'İktisadi faaliyet', dis: 'Dış denge', kamu: 'Kamu maliyesi',
  mb: 'Merkez bankaları', kenf: 'Enflasyon ve istihdam', tahvil: 'Tahvil', doviz: 'Döviz', risk: 'Risk', hisse: 'Hisse senetleri', emtia: 'Emtia', kfaaliyet: 'Ekonomik faaliyet',
};
const FREKANS: Record<string, string> = { g: 'günlük', h: 'haftalık', a: 'aylık', c: 'çeyreklik' };
type Donusum = 'duzey' | 'aylik' | 'yillik';
type Preview = { def: { ad: string; grup: 'tr' | 'dunya'; birim: string; frekans: string; not: string }; kart: { ad: string; deger: string; tarih: string; degisim: { metin: string; yon: number }; kaynakAd: string } | null };
type Peers = { baslik: string; kaynak: string; ulkeler: Peer[] };
type Alarm = { no: string; id: string; ad: string; tur?: 'seviye' | 'hareket' | 'uc'; esik?: number; birim?: string; yon: 'yukari' | 'asagi' | 'ikisi'; kuruldu: string };
type AlarmTur = 'seviye' | 'hareket' | 'uc';
const YON_YAZI = { ikisi: 'her iki yönde', yukari: 'yükselişte', asagi: 'düşüşte' } as const;
// Hareket alarmının birimi (sunucudaki alarmBirim ile aynı)
const hareketBirim = (k: { degisim: { tur?: string }; birim?: string }) => {
  const t = k.degisim.tur;
  return t === 'yuzde' ? '%' : t === 'bp' ? 'bp' : t === 'puan' ? 'puan' : k.birim ?? '';
};
function alarmYazi(a: Alarm, birim?: string) {
  if (a.tur === 'hareket') return `Tek dönemde ${a.birim === '%' ? `%${String(a.esik).replace('.', ',')}` : `${String(a.esik).replace('.', ',')} ${a.birim ?? ''}`}+ hareket (${YON_YAZI[a.yon]})`;
  if (a.tur === 'uc') return `Tarihsel uç değerde (${a.yon === 'yukari' ? 'zirve' : a.yon === 'asagi' ? 'dip' : 'zirve ya da dip'})`;
  return `${a.yon === 'yukari' ? 'Üstüne çıkınca' : 'Altına inince'}: ${fmtNum(a.esik ?? 0, unit(birim))}`;
}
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
export type CmpMode = 'oto' | 'endeks' | 'cift';
export function compareChart(a: { ad: string; birim?: string; h: Hist }, b: { ad: string; birim?: string; h: Hist }, mode: CmpMode = 'oto'): ChartData & { donusum: boolean } {
  if (mode !== 'oto') {
    const ma = monthly(a.h), mb = monthly(b.h);
    const months = [...ma.keys()].filter((k) => mb.has(k)).sort();
    const dates = months.map((k) => `${k}-01`);
    if (mode === 'cift') {
      return { title: '', type: 'line', labels: dates, dates, donusum: false, birim: unit(a.birim), birim2: unit(b.birim), eksen2: true,
        series: [{ label: a.ad, data: months.map((k) => ma.get(k)!) }, { label: b.ad, data: months.map((k) => mb.get(k)!) }] };
    }
    const b0a = ma.get(months[0]) || 1, b0b = mb.get(months[0]) || 1;
    return { title: '', type: 'line', labels: dates, dates, donusum: false,
      series: [{ label: `${a.ad} (=100)`, data: months.map((k) => Math.round((ma.get(k)! / b0a) * 10000) / 100) }, { label: `${b.ad} (=100)`, data: months.map((k) => Math.round((mb.get(k)! / b0b) * 10000) / 100) }] };
  }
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
  c, token, onAsk, favs = [], onToggleFav, onNames, openId, onOpened,
}: {
  openId?: string | null; onOpened?: () => void;
  c: Colors; token: string | null; onAsk: (q: string) => void;
  favs?: string[]; onToggleFav?: (id: string) => void; onNames?: (m: Record<string, string>) => void;
}) {
  const s = makeStyles(c);
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState<Card | null>(null);
  const [cardW, setCardW] = useState(0);
  const [grup, setGrup] = useState<Grup>(favs.length ? 'fav' : 'tr');
  const [kat, setKat] = useState<string | null>(null);
  const [hidden, setHidden] = useState<string[]>([]);
  const [showHidden, setShowHidden] = useState(false);
  const [addTab, setAddTab] = useState<'katalog' | 'kod'>('katalog');
  const [katalog, setKatalog] = useState<KatItem[] | null>(null);
  const [katQuery, setKatQuery] = useState('');
  const [katBusy, setKatBusy] = useState<string | null>(null);
  const [katErr, setKatErr] = useState<string | null>(null);
  const katChanged = useRef(false);
  const migrated = useRef(false);
  const picked = useRef(false);
  useEffect(() => { if (!picked.current && favs.length) setGrup('fav'); }, [favs.length]);
  const [cmpMode, setCmpMode] = useState(false);
  const [cmpSel, setCmpSel] = useState<Card[]>([]);
  const [cmpOpen, setCmpOpen] = useState(false);
  const [cmpKip, setCmpKip] = useState<CmpMode>('oto');
  const [sinceOpen, setSinceOpen] = useState(false);
  const [heatOpen, setHeatOpen] = useState(false);
  const [fullHist, setFullHist] = useState<{ id: string; t: string[]; v: number[]; olaylar?: ChartEvents } | null>(null);
  const [peersOpen, setPeersOpen] = useState(false);
  const [alarms, setAlarms] = useState<Alarm[]>([]);
  const [alarmInput, setAlarmInput] = useState('');
  const [alarmBusy, setAlarmBusy] = useState(false);
  const [alarmErr, setAlarmErr] = useState<string | null>(null);
  const [alarmTur, setAlarmTur] = useState<AlarmTur>('seviye');
  const [alarmYon, setAlarmYon] = useState<'ikisi' | 'yukari' | 'asagi'>('ikisi');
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

  const api = useCallback((path: string, init?: RequestInit) => apiCagir(token, path, init), [token]);

  const load = useCallback(async (fresh = false) => {
    if (!token) { setErr('Bu cihazın erişimi henüz açılmadı.'); return; }
    setLoading(true);
    setErr(null);
    try {
      const j = await api(`/gostergeler${fresh ? '?yenile=1' : ''}`);
      setData(j);
      AsyncStorage.setItem(K_IND, JSON.stringify(j)).catch(() => {});
      refreshWidget(j);
      if (!migrated.current) {
        migrated.current = true;
        const have = new Set((j.kartlar || []).map((k: Card) => k.id));
        const missing = favs.filter((id) => !have.has(id) && !id.startsWith('oz_'));
        if (missing.length) {
          api('/katalog', { method: 'POST', body: JSON.stringify({ ids: missing }) })
            .then(() => api('/gostergeler')).then((j2) => { setData(j2); AsyncStorage.setItem(K_IND, JSON.stringify(j2)).catch(() => {}); refreshWidget(j2); })
            .catch(() => {});
        }
      }
      api('/alarmlar').then((a) => setAlarms(a.alarmlar || [])).catch(() => {});
    } catch (e: any) {
      setErr(e?.message ?? String(e));
    } finally {
      setLoading(false);
    }
  }, [token, api]);

  useEffect(() => {
    AsyncStorage.getItem(K_IND).then((v) => { if (v) setData(JSON.parse(v)); }).catch(() => {});
    AsyncStorage.getItem(K_IND_HIDDEN).then((v) => { if (v) setHidden(JSON.parse(v)); }).catch(() => {});
  }, []);
  const toggleHidden = (id: string) => {
    const next = hidden.includes(id) ? hidden.filter((x) => x !== id) : [...hidden, id];
    setHidden(next);
    AsyncStorage.setItem(K_IND_HIDDEN, JSON.stringify(next)).catch(() => {});
  };
  useEffect(() => { if (token) load(); }, [token, load]);

  const allCards = data?.kartlar ?? [];
  const groupCards = grup === 'fav'
    ? favs.map((id) => allCards.find((k) => k.id === id)).filter((k): k is Card => !!k)
    : allCards.filter((k) => (k.grup ?? 'tr') === grup)
      .map((k, i) => ({ k, i, f: favs.indexOf(k.id) }))
      .sort((a, b) => (a.f < 0 ? 1e3 + a.i : a.f) - (b.f < 0 ? 1e3 + b.i : b.f))
      .map((x) => x.k);
  const cats = grup === 'fav' ? [] : [...new Set(groupCards.map((k) => k.kategori).filter((x): x is string => !!x))];
  const inCat = groupCards.filter((k) => !kat || k.kategori === kat);
  const hiddenHere = grup === 'fav' ? [] : inCat.filter((k) => hidden.includes(k.id));
  const cards = grup === 'fav' || showHidden ? inCat : inCat.filter((k) => !hidden.includes(k.id));
  useEffect(() => {
    if (data?.kartlar && onNames) onNames(Object.fromEntries(data.kartlar.map((k) => [k.id, k.ad])));
  }, [data]); // eslint-disable-line react-hooks/exhaustive-deps
  const upd = data?.guncelleme ? new Date(data.guncelleme) : null;
  const updText = upd ? `${String(upd.getHours()).padStart(2, '0')}:${String(upd.getMinutes()).padStart(2, '0')} itibarıyla güncellendi` : '';

  const pressCard = (k: Card) => {
    if (!cmpMode) { setAlarmInput(''); setAlarmErr(null); setOpen(k); return; }
    const has = cmpSel.some((x) => x.id === k.id);
    const next = has ? cmpSel.filter((x) => x.id !== k.id) : [...cmpSel, k].slice(-2);
    setCmpSel(next);
    if (next.length === 2) { setCmpOpen(true); }
  };

  const addAlarm = async () => {
    if (!open) return;
    const esik = alarmTur === 'uc' ? null : Number(alarmInput.replace(/\./g, '').replace(',', '.'));
    if (esik !== null && (!Number.isFinite(esik) || (alarmTur === 'hareket' && esik <= 0))) { setAlarmErr(alarmTur === 'hareket' ? 'Pozitif bir eşik yaz (ör. 3)' : 'Geçerli bir sayı yaz (ör. 52,5)'); return; }
    setAlarmBusy(true); setAlarmErr(null);
    try {
      const body = alarmTur === 'seviye' ? { id: open.id, esik, son: open.son } : { id: open.id, tur: alarmTur, esik, yon: alarmYon };
      const j = await api('/alarmlar', { method: 'POST', body: JSON.stringify(body) });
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

  const loadKatalog = async () => {
    setKatErr(null);
    try { const j = await api('/katalog'); setKatalog(j.katalog || []); } catch (e: any) { setKatErr(e?.message ?? String(e)); }
  };
  const toggleKatalog = async (it: KatItem) => {
    if (it.varsayilan) { if (hidden.includes(it.id)) { toggleHidden(it.id); katChanged.current = true; } return; }
    setKatBusy(it.id); setKatErr(null);
    try {
      const j = await api('/katalog', { method: 'POST', body: JSON.stringify({ id: it.id, ekle: !it.secili }) });
      const sec: string[] = j.secim || [];
      setKatalog((prev) => (prev ?? []).map((x) => ({ ...x, secili: sec.includes(x.id) })));
      katChanged.current = true;
    } catch (e: any) { setKatErr(e?.message ?? String(e)); }
    finally { setKatBusy(null); }
  };
  const closeAdd = () => {
    setAddOpen(false);
    if (katChanged.current) { katChanged.current = false; load(); }
  };
  const removeSecili = async (k: Card) => {
    try {
      await api('/katalog', { method: 'POST', body: JSON.stringify({ id: k.id, ekle: false }) });
      if (favs.includes(k.id)) onToggleFav?.(k.id);
      setOpen(null);
      await load();
    } catch (e: any) { setAlarmErr(e?.message ?? String(e)); }
  };
  const openAdd = () => {
    setAddTab('katalog'); setKatQuery(''); katChanged.current = false;
    if (!katalog) loadKatalog(); else loadKatalog();
    setFKaynak(grup === 'dunya' ? 'fred' : 'evds'); setFKod(''); setFDon('duzey'); setFAd(''); setFBirim('');
    setPreview(null); setAddErr(null); setAddOpen(true);
  };
  const formBody = (onizleme: boolean) => JSON.stringify({ kaynak: fKaynak, kod: fKod.trim(), donusum: fDon, ad: fAd.trim(), birim: fBirim.trim(), grup: grup === 'fav' ? (fKaynak === 'fred' ? 'dunya' : 'tr') : grup, onizleme });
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
      if (j.eklendi?.grup && grup !== 'fav') setGrup(j.eklendi.grup);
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
    return compareChart({ ad: a.ad, birim: a.birim, h: a.gecmis }, { ad: b.ad, birim: b.birim, h: b.gecmis }, cmpKip);
  }, [cmpSel, cmpKip]);
  // Widget satırından gelindiyse: kart yüklenince ayrıntısını aç
  useEffect(() => {
    if (!openId || !data) return;
    const k = data.kartlar.find((x) => x.id === openId);
    if (k) { setCmpMode(false); setAlarmInput(''); setAlarmErr(null); setOpen(k); onOpened?.(); } else if (!loading) onOpened?.();
  }, [openId, data, loading]); // eslint-disable-line react-hooks/exhaustive-deps
  // Gösterge ayrıntısı açılınca tüm geçmişi (10 yıla kadar) ve PPK/ER tarihlerini getir
  useEffect(() => {
    if (!open || (fullHist && fullHist.id === open.id)) return;
    let iptal = false;
    api(`/seri?id=${encodeURIComponent(open.id)}`).then((j) => { if (!iptal && j.t?.length > 1) setFullHist({ id: j.id, t: j.t, v: j.v, olaylar: j.olaylar }); }).catch(() => {});
    return () => { iptal = true; };
  }, [open?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const detailChart = (k: Card): ChartData => {
    const base = cardChart(k);
    if (fullHist && fullHist.id === k.id) return { ...base, labels: fullHist.t, dates: fullHist.t, series: [{ label: k.ad, data: fullHist.v }] };
    return base;
  };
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
          {([['fav', 'Favoriler'], ['tr', 'Türkiye'], ['dunya', 'Dünya']] as const).map(([k, l]) => (
            <Pressable key={k} onPress={() => { picked.current = true; setGrup(k); setKat(null); setShowHidden(false); }} style={[s.segItem, grup === k && s.segOn]}>
              <Text style={[s.segText, grup === k && s.segTextOn]}>{l}</Text>
            </Pressable>
          ))}
        </View>
        {cats.length > 1 && !cmpMode && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12, marginHorizontal: -20 }} contentContainerStyle={{ paddingHorizontal: 20, gap: 8 }}>
            {[null, ...cats].map((ct) => (
              <Pressable key={ct ?? 'tum'} onPress={() => setKat(ct)} style={[s.chip, kat === ct && s.chipOn]}>
                <Text style={[s.chipText, kat === ct && s.chipTextOn]}>{ct ? KATEGORI[ct] ?? ct : 'Tümü'}</Text>
              </Pressable>
            ))}
          </ScrollView>
        )}
        {grup === 'fav' && data && !favs.length && (
          <Text style={[s.note, { marginBottom: 12 }]}>Henüz favori yok. Türkiye ve Dünya’daki kartlarda ☆ işaretine dokunarak ekleyebilirsin; favoriler burada ve widget’ta görünür.</Text>
        )}

        {cmpMode && (
          <View style={s.cmpBanner}>
            <Text style={s.cmpBannerText}>Karşılaştırmak için iki gösterge seç ({cmpSel.length}/2). Türkiye ve Dünya’dan karışık seçebilirsin.</Text>
          </View>
        )}
        {err && data && /network|fetch|java\.net|connect|socket|timed? ?out/i.test(err) ? (
          <Text style={s.err}>Sunucuya ulaşılamadı; telefonda kayıtlı son veriler gösteriliyor ({updText.replace(' itibarıyla güncellendi', '') || 'son güncelleme'}). Bağlantı gelince aşağı çekip yenileyebilirsin.</Text>
        ) : err ? <Text style={s.err}>{err}</Text> : null}
        {!data && loading && <ActivityIndicator style={{ marginTop: 40 }} color={c.accent} />}

        {grup === 'tr' && !kat && ppk && !cmpMode && (
          <View style={s.ppk}>
            <Gecis c={c} r={26} />
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <View>
                <Text style={s.ppkLabel}>Politika faizi</Text>
                <Text style={s.ppkValue}>%{fmtNum(ppk.faiz)}</Text>
                <Text style={s.ppkMeta}>
                  {trDate(ppk.son_karar)} kararı · {ppk.degisim === 0 ? 'sabit' : `${ppk.degisim > 0 ? '+' : '−'}${Math.abs(ppk.degisim)} baz puan`}
                </Text>
              </View>
              {ppk.ana_egilim && (
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={s.ppkLabel}>Ana eğilim (yıllık.)</Text>
                  <Text style={[s.ppkValue, { fontSize: 26 }]}>%{ppk.ana_egilim.deger.toLocaleString('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}</Text>
                  <Text style={s.ppkMeta}>{ppk.ana_egilim.tarih}</Text>
                </View>
              )}
              {ppk.sonraki && !ppk.ana_egilim && (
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

        {(grup === 'tr' || grup === 'fav') && !kat && !cmpMode && data && (
          <Pressable style={({ pressed }) => [s.since, pressed && { opacity: 0.85 }]} onPress={() => setSinceOpen(true)}>
            <View style={{ flex: 1 }}>
              <Text style={s.sinceTitle}>Son PPK’dan bu yana</Text>
              <Text style={s.sinceSub}>Kur, faiz, rezerv ve piyasalarda değişim · Enflasyon Raporu, yılbaşı veya seçtiğin tarihe göre de</Text>
            </View>
            <Text style={s.sinceArrow}>›</Text>
          </Pressable>
        )}
        {!kat && !cmpMode && data && (
          <Pressable style={({ pressed }) => [s.since, pressed && { opacity: 0.85 }]} onPress={() => setHeatOpen(true)}>
            <View style={{ flex: 1 }}>
              <Text style={s.sinceTitle}>Isı haritası</Text>
              <Text style={s.sinceSub}>Hangi göstergede olağan dışı hareket var? Tüm göstergeler tek ekranda, en hareketliler üstte</Text>
            </View>
            <Text style={s.sinceArrow}>›</Text>
          </Pressable>
        )}

        {grup === 'dunya' && (!kat || kat === 'mb') && peers && peers.ulkeler.length > 0 && !cmpMode && (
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
              <Pressable key={k.id} style={({ pressed }) => [s.card, sel && { borderColor: c.accent }, hidden.includes(k.id) && grup !== 'fav' && { opacity: 0.5 }, pressed && { opacity: 0.8 }]} onPress={() => pressCard(k)}>
                <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 4 }}>
                  <Text style={[s.cardName, { flex: 1 }]} numberOfLines={2}>{k.ad}</Text>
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
                <Text style={s.cardKiyas} numberOfLines={1}>{k.degisim.kiyas}</Text>
                {!!k.uc && <Text style={[s.ucBadge, { color: k.uc.yon > 0 ? c.accent : '#2F6FD0' }]} numberOfLines={1}>{k.uc.tur === 'zirve' || k.uc.tur === 'dip' ? '★ ' : ''}{k.uc.kisa ?? k.uc.metin}</Text>}
                <View style={{ marginTop: 8 }}>
                  {cardW > 0 && <Spark data={k.grafik.series[0].data.filter((v): v is number => v != null)} color={k.degisim.yon < 0 ? '#2F6FD0' : c.accent} width={cardW - 32} />}
                </View>
                {k.anlik?.mod === 'yan' && <Text style={s.cardLive} numberOfLines={1}>Piyasa {k.anlik.deger} · {anlikSaat(k.anlik.zaman)}</Text>}
                {k.anlik?.mod === 'ana'
                  ? <Text style={s.cardLive} numberOfLines={1}>● Anlık · {anlikSaat(k.anlik.zaman)}</Text>
                  : <Text style={[s.cardDate, k.eski && { color: c.accent }]} numberOfLines={1}>{k.eski ? '⚠ ' : ''}{k.tarih} · {k.kaynak ?? 'TCMB EVDS'}</Text>}
              </Pressable>
            );
          })}
          {!!data && !cmpMode && (
            <Pressable style={({ pressed }) => [s.card, s.addCard, pressed && { opacity: 0.7 }]} onPress={openAdd}>
              <View style={s.addCircle}><IconPlus size={22} color={c.navy} /></View>
              <Text style={s.addTitle}>Gösterge ekle</Text>
              <Text style={s.addSub}>Katalogdan veya seri koduyla</Text>
            </Pressable>
          )}
        </View>
        {hiddenHere.length > 0 && !cmpMode && (
          <Pressable onPress={() => setShowHidden(!showHidden)} hitSlop={6} style={{ marginTop: 14 }}>
            <Text style={s.linkText}>{showHidden ? 'Gizli kartları sakla' : `${hiddenHere.length} gizli kart · göster`}</Text>
          </Pressable>
        )}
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
                  <Text style={s.alarmText} numberOfLines={2}>
                    {a.ad} · {alarmYazi(a, k?.birim)}
                  </Text>
                  <Text style={s.alarmNow}>{k ? `şu an ${k.deger}` : ''}</Text>
                  <Pressable onPress={() => delAlarm(a.no)} hitSlop={10}><IconClose size={16} color={c.muted} /></Pressable>
                </View>
              );
            })}
            <Text style={s.note}>Alarmlar saatte bir kontrol edilir. Seviye alarmı tetiklenince silinir; hareket ve uç değer alarmları kalıcıdır, her yeni gözlemde en fazla bir kez bildirir.</Text>
          </>
        )}

        {!!cards.length && <Text style={s.foot}>Değişimler: oranlarda puan farkı, fiyat ve endekslerde yüzde değişim. ▲/▼ yalnızca yönü gösterir, iyi/kötü anlamı taşımaz.</Text>}
      </ScrollView>

      {/* Gösterge ayrıntısı */}
      <Modal visible={!!open} animationType="slide" onRequestClose={() => setOpen(null)}>
        {open && (
          <View style={[s.modal, { paddingTop: Constants.statusBarHeight }]}>
            <Zemin c={c} />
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
              <Text style={s.mMeta}>{open.tarih} · {open.degisim.metin} {open.degisim.kiyas}{open.degisim30 ? ` · ${open.degisim30.kiyas} ${open.degisim30.metin}` : ''}</Text>
              {!!open.uc && <Text style={[s.ucLine, { color: open.uc.yon > 0 ? c.accent : '#2F6FD0' }]}>{open.uc.metin}</Text>}
              {!!open.anlik && <Text style={s.liveLine}>{open.anlik.mod === 'yan' ? `Piyasada şu an ${open.anlik.deger}` : 'Son değer anlık piyasa fiyatı'} · {anlikSaat(open.anlik.zaman)} · {open.anlik.kaynak}</Text>}
              <View style={s.panel}>
                <ShareableChart chart={detailChart(open)} c={c} tools title={open.ad} defaultPeriod="1Y"
                  events={fullHist && fullHist.id === open.id ? fullHist.olaylar : undefined}
                  source={`Kaynak: ${open.kaynak ?? 'TCMB EVDS'} (${open.kod})`} />
              </View>
              <Text style={s.hint}>Grafiğin üzerinde parmağını kaydırarak tarih tarih gezebilirsin.</Text>

              <Text style={s.section}>Alarm</Text>
              <View style={s.atSeg}>
                {([['seviye', 'Seviye'], ['hareket', 'Sert hareket'], ['uc', 'Uç değer']] as const).map(([k, l]) => (
                  <Pressable key={k} onPress={() => { setAlarmTur(k); setAlarmErr(null); setAlarmInput(''); }} style={[s.atItem, alarmTur === k && s.atItemOn]}>
                    <Text style={[s.atText, alarmTur === k && s.atTextOn]}>{l}</Text>
                  </Pressable>
                ))}
              </View>
              {alarmTur !== 'seviye' && (
                <View style={s.atYon}>
                  {([['ikisi', 'Her iki yön'], ['yukari', alarmTur === 'uc' ? 'Zirve' : 'Yükseliş'], ['asagi', alarmTur === 'uc' ? 'Dip' : 'Düşüş']] as const).map(([k, l]) => (
                    <Pressable key={k} onPress={() => setAlarmYon(k)} style={[s.atChip, alarmYon === k && s.atChipOn]}>
                      <Text style={[s.atChipText, alarmYon === k && s.atChipTextOn]}>{l}</Text>
                    </Pressable>
                  ))}
                </View>
              )}
              <View style={s.alarmBox}>
                {alarmTur !== 'uc' ? (
                  <TextInput
                    value={alarmInput}
                    onChangeText={setAlarmInput}
                    keyboardType="decimal-pad"
                    placeholder={alarmTur === 'hareket' ? `Eşik (${hareketBirim(open)}, ör. ${hareketBirim(open) === 'bp' ? '50' : hareketBirim(open) === 'puan' ? '0,5' : '3'})` : open.son != null ? `Eşik (şu an ${fmtNum(open.son)})` : 'Eşik değeri'}
                    placeholderTextColor={c.faint}
                    style={s.alarmInput}
                    onSubmitEditing={addAlarm}
                  />
                ) : <View style={{ flex: 1 }} />}
                <Pressable onPress={addAlarm} disabled={alarmBusy || (alarmTur !== 'uc' && !alarmInput.trim())} style={[s.alarmBtn, ((alarmTur !== 'uc' && !alarmInput.trim()) || alarmBusy) && { opacity: 0.5 }]}>
                  {alarmBusy ? <ActivityIndicator size="small" color={c.onAccent} /> : <Text style={s.alarmBtnText}>Kur</Text>}
                </Pressable>
              </View>
              <Text style={s.note}>{alarmTur === 'seviye'
                ? 'Eşik şimdiki değerin üstündeyse “üstüne çıkınca”, altındaysa “altına inince” bildirim gelir.'
                : alarmTur === 'hareket'
                  ? `İki gözlem arasındaki değişim (${open.frekansK === 'a' ? 'aydan aya' : open.frekansK === 'c' ? 'çeyrekten çeyreğe' : open.frekansK === 'h' ? 'haftadan haftaya' : 'günden güne'}) eşiği aşınca bildirim gelir. Kalıcıdır.`
                  : 'Değer, geçmişine göre dikkat çekici bir zirve ya da dibe gelince (ör. “17 ayın en düşüğü”) bildirim gelir. Kalıcıdır.'}</Text>
              {alarmErr && <Text style={s.err}>{alarmErr}</Text>}
              {myAlarms.map((a) => (
                <View key={a.no} style={s.alarmRow}>
                  <IconBell size={16} color={c.accent} />
                  <Text style={s.alarmText}>{alarmYazi(a, open.birim)}</Text>
                  <Pressable onPress={() => delAlarm(a.no)} hitSlop={10}><IconClose size={16} color={c.muted} /></Pressable>
                </View>
              ))}

              {!!open.not && <Text style={[s.note, { marginTop: 18 }]}>{open.not}</Text>}
              <Text style={s.note}>Son gözlem: {open.tarih}{open.cekim ? ` · Kaynaktan çekildi: ${(() => { const d = new Date(open.cekim!); return `${d.getDate()}.${d.getMonth() + 1} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; })()}` : ''}</Text>
              {!!open.anlik && <Text style={s.note}>Anlık fiyat açık piyasa kaynağından yaklaşık 5 dakikada bir alınır; resmî seri değildir ve arşive yazılmaz. Geçmiş ve karşılaştırmalar resmî seriye dayanır.</Text>}
              {open.eski && <Text style={[s.note, { color: c.accent }]}>Bu seri beklenen sürede güncellenmedi: kaynakta yeni veri yayımlanmamış ya da yayım gecikmiş olabilir. Gösterilen değer son doğrulanmış gözlemdir.</Text>}
              {!!open.hesap && <Text style={s.note}>Hesaplama: {open.hesap}</Text>}
              <Text style={s.note}>Seri kodu: {open.kod} · {open.kaynak ?? 'TCMB EVDS'}{open.mevsim ? ` · ${open.mevsim === 'MA' ? 'mevsimsellikten arındırılmış' : 'mevsim ve takvim etkisinden arındırılmış'}` : ''}{open.ozel ? ' · senin eklediğin gösterge' : open.secili ? ' · katalogdan eklendi' : ''}</Text>
              {!open.ozel && !open.secili && (
                <Pressable style={({ pressed }) => [s.removeBtn, { borderColor: c.line }, pressed && { opacity: 0.7 }]} onPress={() => { toggleHidden(open.id); setOpen(null); }}>
                  <Text style={[s.removeText, { color: c.text }]}>{hidden.includes(open.id) ? 'Kartı yeniden göster' : 'Kartı gizle'}</Text>
                </Pressable>
              )}
              {open.secili && (
                <Pressable style={({ pressed }) => [s.removeBtn, pressed && { opacity: 0.7 }]} onPress={() => removeSecili(open)}>
                  <IconClose size={16} color={c.accent} />
                  <Text style={s.removeText}>Göstergelerden kaldır</Text>
                </Pressable>
              )}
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
      <Modal visible={addOpen} animationType="slide" onRequestClose={closeAdd}>
        <View style={[s.modal, { paddingTop: Constants.statusBarHeight }]}>
          <Zemin c={c} />
          <View style={s.modalBar}>
            <Pressable style={s.circleBtn} onPress={closeAdd} hitSlop={8}>
              <IconChevronLeft size={22} color={c.text} />
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
            <Text style={s.mName}>Gösterge ekle</Text>
            <View style={[s.seg, { marginTop: 14 }]}>
              {([['katalog', 'Katalog'], ['kod', 'Kod ile']] as const).map(([k, l]) => (
                <Pressable key={k} onPress={() => setAddTab(k)} style={[s.segItem, addTab === k && s.segOn]}>
                  <Text style={[s.segText, addTab === k && s.segTextOn]}>{l}</Text>
                </Pressable>
              ))}
            </View>
            {addTab === 'katalog' ? (
              <>
                <TextInput value={katQuery} onChangeText={setKatQuery} placeholder="Ara: kira, PCE, rezerv…" placeholderTextColor={c.faint} style={s.alarmInput} autoCorrect={false} />
                <Text style={s.note}>Doğrulanmış resmi kaynaklı seriler. ✓ olanlar listende; varsayılanlar her zaman listededir.</Text>
                {katErr && <Text style={[s.err, { marginTop: 10 }]}>{katErr}</Text>}
                {!katalog && !katErr && <ActivityIndicator style={{ marginTop: 30 }} color={c.accent} />}
                {katalog && (() => {
                  const q = katQuery.trim().toLocaleLowerCase('tr');
                  const list = katalog.filter((it) => (grup === 'fav' || it.grup === grup) && (!q || `${it.ad} ${it.kod} ${it.uretici} ${KATEGORI[it.kategori] ?? ''}`.toLocaleLowerCase('tr').includes(q)));
                  const groups = [...new Set(list.map((it) => it.kategori))];
                  if (!list.length) return <Text style={[s.note, { marginTop: 16 }]}>Sonuç yok. Kod ile ekleme sekmesini deneyebilirsin.</Text>;
                  return groups.map((g) => (
                    <View key={g}>
                      <Text style={s.section}>{KATEGORI[g] ?? g}{grup === 'fav' ? '' : ''}</Text>
                      {list.filter((it) => it.kategori === g).map((it) => {
                        const on = it.varsayilan ? !hidden.includes(it.id) : it.secili;
                        return (
                          <Pressable key={it.id} onPress={() => toggleKatalog(it)} disabled={katBusy === it.id || (it.varsayilan && on)} style={({ pressed }) => [s.katRow, pressed && { opacity: 0.7 }]}>
                            <View style={{ flex: 1 }}>
                              <Text style={s.katName}>{it.ad}</Text>
                              <Text style={s.katMeta} numberOfLines={1}>{it.uretici} · {FREKANS[it.frekans] ?? it.frekans}{it.mevsim && it.mevsim !== 'ham' ? ' · MA' : ''}{it.hesap ? ' · hesaplama' : ''}</Text>
                            </View>
                            {katBusy === it.id ? <ActivityIndicator size="small" color={c.accent} /> : it.varsayilan && on ? (
                              <Text style={s.katDefault}>varsayılan</Text>
                            ) : (
                              <View style={[s.katBtn, on && { backgroundColor: c.navyFill, borderColor: c.navyFill }]}>
                                {on ? <Text style={[s.katBtnText, { color: c.onAccent }]}>✓</Text> : <IconPlus size={16} color={c.navy} />}
                              </View>
                            )}
                          </Pressable>
                        );
                      })}
                    </View>
                  ));
                })()}
              </>
            ) : (
            <>
            <Text style={s.mTitle}>{grup === 'dunya' ? 'Dünya' : grup === 'tr' ? 'Türkiye' : fKaynak === 'fred' ? 'Dünya' : 'Türkiye'} listesine eklenir. Yalnızca bu telefonda görünür.</Text>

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
            <Text style={s.hint}>Önce kod denenir ve son değer gösterilir; doğruysa ekleyebilirsin.</Text>
            </>
            )}
          </ScrollView>
        </View>
      </Modal>

      {/* Isı haritası */}
      <Modal visible={heatOpen} animationType="slide" onRequestClose={() => setHeatOpen(false)}>
        <View style={[s.modal, { paddingTop: Constants.statusBarHeight }]}>
          <Zemin c={c} />
          <View style={s.modalBar}>
            <Pressable style={s.circleBtn} onPress={() => setHeatOpen(false)} hitSlop={8}>
              <IconChevronLeft size={22} color={c.text} />
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 40 }}>
            <Text style={[s.mName, { marginBottom: 8 }]}>Isı haritası</Text>
            {heatOpen && <HeatMap c={c} cards={allCards.filter((k) => !hidden.includes(k.id))} onOpen={(k) => { setHeatOpen(false); setTimeout(() => setOpen(k), 250); }} />}
          </ScrollView>
        </View>
      </Modal>

      {/* Son PPK'dan bu yana */}
      <Modal visible={sinceOpen} animationType="slide" onRequestClose={() => setSinceOpen(false)}>
        <View style={[s.modal, { paddingTop: Constants.statusBarHeight }]}>
          <Zemin c={c} />
          <View style={s.modalBar}>
            <Pressable style={s.circleBtn} onPress={() => setSinceOpen(false)} hitSlop={8}>
              <IconChevronLeft size={22} color={c.text} />
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
            <Text style={[s.mName, { marginBottom: 12 }]}>Bu yana ne değişti?</Text>
            {sinceOpen && <SinceView c={c} api={api} extraIds={favs.filter((id) => !id.startsWith('oz_')).slice(0, 20)} />}
          </ScrollView>
        </View>
      </Modal>

      {/* Karşılaştırma */}
      <Modal visible={cmpOpen} animationType="slide" onRequestClose={() => { setCmpOpen(false); setCmpSel([]); }}>
        <View style={[s.modal, { paddingTop: Constants.statusBarHeight }]}>
          <Zemin c={c} />
          <View style={s.modalBar}>
            <Pressable style={s.circleBtn} onPress={() => { setCmpOpen(false); setCmpSel([]); }} hitSlop={8}>
              <IconChevronLeft size={22} color={c.text} />
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 40 }}>
            <Text style={s.mName}>Karşılaştırma</Text>
            <Text style={s.mTitle}>{cmpSel.map((x) => x.ad).join(' · ')}</Text>
            <View style={[s.seg, { marginTop: 14 }]}>
              {([['oto', 'Otomatik'], ['endeks', "100'e endeks"], ['cift', 'Çift eksen']] as const).map(([k, l]) => (
                <Pressable key={k} onPress={() => setCmpKip(k)} style={[s.segItem, cmpKip === k && s.segOn]}>
                  <Text style={[s.segText, cmpKip === k && s.segTextOn]}>{l}</Text>
                </Pressable>
              ))}
            </View>
            {cmp ? (
              <>
                <View style={[s.panel, { marginTop: 14 }]}>
                  <ShareableChart chart={cmp} c={c} source={`Kaynak: ${[...new Set(cmpSel.map((x) => x.kaynak ?? 'TCMB EVDS'))].join(', ')}`} />
                </View>
                <Text style={s.note}>
                  {cmpKip === 'cift'
                    ? 'Her seri kendi biriminde, ayrı eksende çizildi (soldaki ilk, sağdaki ikinci seri). Aylık değerler ayın son gözlemidir.'
                    : cmpKip === 'endeks'
                    ? 'İki seri de ortak dönemin ilk ayı 100 kabul edilerek endekslendi; böylece göreli değişimleri karşılaştırılır. Aylık değerler ayın son gözlemidir.'
                    : cmp.donusum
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
          <Zemin c={c} />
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
    pillBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: c.surface, boxShadow: c.golge, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8, marginBottom: 4 },
    pillText: { color: c.text, fontFamily: F.sb, fontSize: 13 },
    seg: { flexDirection: 'row', backgroundColor: c.surface, boxShadow: c.golge, borderRadius: 999, padding: 4, marginBottom: 14 },
    segItem: { flex: 1, alignItems: 'center', paddingVertical: 9, borderRadius: 999 },
    segOn: { backgroundColor: c.navyFill },
    segText: { color: c.muted, fontFamily: F.sb, fontSize: 14 },
    segTextOn: { color: c.onAccent, fontFamily: F.b },
    cmpBanner: { backgroundColor: c.navySoft, borderRadius: 16, padding: 12, marginBottom: 12 },
    cmpBannerText: { color: c.text, fontFamily: F.m, fontSize: 13, lineHeight: 18 },
    err: { color: c.accent, fontFamily: F.m, fontSize: 14, marginBottom: 12 },
    ppk: { backgroundColor: c.gecis1, borderRadius: 26, padding: 18, marginBottom: 12 },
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
    peers: { backgroundColor: c.surface, boxShadow: c.golge, borderRadius: 24, padding: 16, marginBottom: 12 },
    peersTitle: { color: c.text, fontFamily: F.xb, fontSize: 18 },
    peersSub: { color: c.muted, fontFamily: F.m, fontSize: 12, marginTop: 2, marginBottom: 10 },
    peerRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 5 },
    peerName: { width: 92, color: c.muted, fontFamily: F.sb, fontSize: 13 },
    peerTrack: { flex: 1, height: 8, borderRadius: 4, backgroundColor: c.line, overflow: 'hidden' },
    peerBar: { height: 8, borderRadius: 4 },
    peerVal: { width: 58, textAlign: 'right', color: c.text, fontFamily: F.b, fontSize: 13, fontVariant: ['tabular-nums'] },
    peersFoot: { color: c.faint, fontFamily: F.m, fontSize: 11, marginTop: 8 },
    grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 12 },
    card: { width: '48.5%', backgroundColor: c.surface, boxShadow: c.golge, borderRadius: 24, padding: 16, borderWidth: 1.5, borderColor: 'transparent' },
    cardName: { color: c.muted, fontFamily: F.sb, fontSize: 13 },
    cardValue: { color: c.text, fontFamily: F.xb, fontSize: 23, marginTop: 6, letterSpacing: -0.5, fontVariant: ['tabular-nums'] },
    change: { fontFamily: F.b, fontSize: 12, marginTop: 4, fontVariant: ['tabular-nums'] },
    cardDate: { color: c.faint, fontFamily: F.m, fontSize: 10.5, marginTop: 6 },
    section: { color: c.faint, fontFamily: F.b, fontSize: 12, textTransform: 'uppercase', letterSpacing: 0.6, marginTop: 24, marginBottom: 10 },
    alarmRow: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: c.surface, boxShadow: c.golge, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 12, marginBottom: 8 },
    alarmText: { flex: 1, color: c.text, fontFamily: F.sb, fontSize: 14 },
    alarmNow: { color: c.muted, fontFamily: F.m, fontSize: 12 },
    alarmBox: { flexDirection: 'row', gap: 8 },
    atSeg: { flexDirection: 'row', backgroundColor: c.surface, boxShadow: c.golge, borderRadius: 14, padding: 4, marginBottom: 10 },
    atItem: { flex: 1, paddingVertical: 8, borderRadius: 11, alignItems: 'center' },
    atItemOn: { backgroundColor: c.raised },
    atText: { color: c.muted, fontFamily: F.sb, fontSize: 13 },
    atTextOn: { color: c.text, fontFamily: F.b },
    atYon: { flexDirection: 'row', gap: 8, marginBottom: 10 },
    atChip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 14, borderWidth: 1, borderColor: c.line },
    atChipOn: { backgroundColor: c.text, borderColor: c.text },
    atChipText: { color: c.text, fontFamily: F.sb, fontSize: 12.5 },
    atChipTextOn: { color: c.bg },
    alarmInput: { flex: 1, backgroundColor: c.surface, boxShadow: c.golge, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 12, color: c.text, fontFamily: F.sb, fontSize: 15 },
    alarmBtn: { backgroundColor: c.navyFill, borderRadius: 16, paddingHorizontal: 20, alignItems: 'center', justifyContent: 'center' },
    alarmBtnText: { color: c.onAccent, fontFamily: F.b, fontSize: 15 },
    foot: { color: c.faint, fontFamily: F.m, fontSize: 11, lineHeight: 16, marginTop: 16 },
    note: { color: c.faint, fontFamily: F.m, fontSize: 12, lineHeight: 17, marginTop: 8 },
    hint: { color: c.faint, fontFamily: F.m, fontSize: 11, marginTop: 8, textAlign: 'center' },
    modal: { flex: 1, backgroundColor: c.bg },
    modalBar: { flexDirection: 'row', paddingHorizontal: 16, paddingTop: 8, paddingBottom: 8 },
    circleBtn: { width: 42, height: 42, borderRadius: 21, backgroundColor: c.surface, boxShadow: c.golge, alignItems: 'center', justifyContent: 'center' },
    mName: { color: c.text, fontFamily: F.xb, fontSize: 26, letterSpacing: -0.5, marginTop: 4 },
    mTitle: { color: c.muted, fontFamily: F.m, fontSize: 14, marginTop: 4 },
    mMeta: { color: c.muted, fontFamily: F.m, fontSize: 14, marginTop: 4, marginBottom: 16 },
    panel: { backgroundColor: c.surface, boxShadow: c.golge, borderRadius: 22, padding: 14 },
    askBtn: { flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: c.navyFill, borderRadius: 999, paddingVertical: 15, marginTop: 24 },
    askText: { color: c.onAccent, fontFamily: F.b, fontSize: 16 },
    addCard: { borderStyle: 'dashed', borderColor: c.line, backgroundColor: 'transparent', alignItems: 'flex-start', justifyContent: 'center', minHeight: 150 },
    addCircle: { width: 40, height: 40, borderRadius: 20, backgroundColor: c.navySoft, alignItems: 'center', justifyContent: 'center' },
    addTitle: { color: c.text, fontFamily: F.b, fontSize: 15, marginTop: 12 },
    addSub: { color: c.muted, fontFamily: F.m, fontSize: 12, marginTop: 2 },
    previewCard: { width: '100%', marginTop: 16, borderColor: c.accent },
    removeBtn: { flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', borderRadius: 999, paddingVertical: 12, marginTop: 16, borderWidth: 1.5, borderColor: c.accent },
    removeText: { color: c.accent, fontFamily: F.b, fontSize: 14 },
    peerDate: { color: c.faint, fontFamily: F.m, fontSize: 10 },
    since: { flexDirection: 'row', alignItems: 'center', backgroundColor: c.surface, boxShadow: c.golge, borderRadius: 22, padding: 16, marginBottom: 12 },
    sinceTitle: { color: c.text, fontFamily: F.xb, fontSize: 16 },
    sinceSub: { color: c.muted, fontFamily: F.m, fontSize: 12, marginTop: 3, lineHeight: 17 },
    sinceArrow: { color: c.accent, fontFamily: F.b, fontSize: 28, marginLeft: 10 },
    cardKiyas: { color: c.faint, fontFamily: F.m, fontSize: 10.5, marginTop: 1 },
    ucBadge: { fontFamily: F.sb, fontSize: 10.5, marginTop: 3 },
    cardLive: { color: '#1E9E5A', fontFamily: F.sb, fontSize: 10.5, marginTop: 6 },
    liveLine: { color: '#1E9E5A', fontFamily: F.sb, fontSize: 12.5, marginTop: 4 },
    ucLine: { fontFamily: F.sb, fontSize: 13, marginTop: 4 },
    chip: { backgroundColor: c.surface, boxShadow: c.golge, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 7 },
    chipOn: { backgroundColor: c.navyFill },
    chipText: { color: c.muted, fontFamily: F.sb, fontSize: 12.5 },
    chipTextOn: { color: c.onAccent },
    linkText: { color: c.navy, fontFamily: F.sb, fontSize: 13, textAlign: 'center' },
    katRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.line },
    katName: { color: c.text, fontFamily: F.sb, fontSize: 14.5 },
    katMeta: { color: c.muted, fontFamily: F.m, fontSize: 12, marginTop: 2 },
    katDefault: { color: c.faint, fontFamily: F.m, fontSize: 11.5 },
    katBtn: { width: 32, height: 32, borderRadius: 16, borderWidth: 1.5, borderColor: c.navy, alignItems: 'center', justifyContent: 'center' },
    katBtnText: { fontFamily: F.b, fontSize: 15 },
  });

