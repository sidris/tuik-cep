import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, PanResponder, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import Svg, { Circle, Defs, Line, LinearGradient, Path, Rect, Stop, Text as SvgText } from 'react-native-svg';
import { F } from './theme';

export type ChartData = {
  title: string;
  type: 'line' | 'bar';
  labels: string[];
  series: { label: string; data: (number | null)[] }[];
  /** ISO tarihler (YYYY-MM-DD); varsa dönem seçici gösterilir */
  dates?: string[];
  /** '%', 'TL', '$', 'mlr $' … değer biçimi için */
  birim?: string;
  kaynak_adi?: string;
  /** Sunucunun hazırladığı tablo (en yeni üstte) */
  tablo?: { basliklar: string[]; satirlar: string[][]; not?: string } | null;
  /** İkinci seri sağ eksende kendi ölçeğiyle çizilir (çift eksen) */
  eksen2?: boolean;
  birim2?: string;
};

export type ChartEvents = { ppk?: string[]; er?: string[] };

export function spanLabel(days: number) {
  if (days >= 330) return `${Math.round(days / 365.25)}Y`;
  if (days >= 150) return `${Math.round(days / 30.4)}A`;
  return 'Tümü';
}

type Colors = { text: string; muted: string; line: string; accent: string; navyFill?: string; card: string; faint?: string; raised?: string; surface?: string };

const AnimatedPath = Animated.createAnimatedComponent(Path);
const AnimatedCircle = Animated.createAnimatedComponent(Circle);

const PAD = { top: 22, right: 10, bottom: 24, left: 6 };
export const SERIES_COLORS = (accent: string) => [accent, '#2F6FD0', '#1F9D74', '#E08A00', '#7A5AE0', '#6E737B', '#C2185B', '#00838F'];

export function fmtNum(v: number, birim?: string) {
  const d = birim === 'TL' ? 4 : Math.abs(v) >= 1000 ? 1 : 2;
  const s = v.toLocaleString('tr-TR', { minimumFractionDigits: birim ? Math.min(d, 2) : 0, maximumFractionDigits: d });
  if (birim === '%') return `%${s}`;
  return birim ? `${s} ${birim}` : s;
}

// Y ekseni: okunaklı (1-2-5) adımlarla 3-5 işaret ve kısa etiketler
export function eksenTikleri(lo: number, hi: number, hedef = 4) {
  const span = hi - lo;
  if (!(span > 0) || !isFinite(span)) return { t: [lo], d: 0 };
  const raw = span / hedef;
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const f = raw / p;
  const step = (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * p;
  const t: number[] = [];
  for (let k = Math.ceil(lo / step - 1e-9); k * step <= hi + step * 1e-9; k++) t.push(k * step || 0);
  const d = Math.max(0, Math.min(4, -Math.floor(Math.log10(step) + 1e-9)));
  return { t, d };
}
export function eksenEtiket(v: number, d: number, birim?: string) {
  const a = Math.abs(v);
  const s = a >= 1e6 ? `${(v / 1e6).toLocaleString('tr-TR', { maximumFractionDigits: 2 })} mn`
    : a >= 1e4 && d === 0 ? `${(v / 1e3).toLocaleString('tr-TR', { maximumFractionDigits: 2 })} bin`
    : v.toLocaleString('tr-TR', { minimumFractionDigits: d, maximumFractionDigits: d });
  return birim === '%' ? `%${s}` : s;
}

let haptics: any = null;
function tick() {
  if (Platform.OS === 'web') return;
  try {
    haptics = haptics ?? require('expo-haptics');
    haptics.selectionAsync();
  } catch {}
}

// Taşmasız yumuşak eğri (monoton kübik, Fritsch–Carlson)
function smoothPath(pts: [number, number][]) {
  const n = pts.length;
  if (n < 2) return '';
  if (n === 2) return `M${pts[0][0]},${pts[0][1]}L${pts[1][0]},${pts[1][1]}`;
  const dx: number[] = [], dy: number[] = [], m: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    dx.push(pts[i + 1][0] - pts[i][0]);
    dy.push(pts[i + 1][1] - pts[i][1]);
    m.push(dx[i] === 0 ? 0 : dy[i] / dx[i]);
  }
  const t: number[] = [m[0]];
  for (let i = 1; i < n - 1; i++) t.push(m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2);
  t.push(m[n - 2]);
  for (let i = 0; i < n - 1; i++) {
    if (m[i] === 0) { t[i] = 0; t[i + 1] = 0; continue; }
    const a = t[i] / m[i], b = t[i + 1] / m[i], h = a * a + b * b;
    if (h > 9) { const k = 3 / Math.sqrt(h); t[i] = k * a * m[i]; t[i + 1] = k * b * m[i]; }
  }
  let d = `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`;
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i] / 3;
    d += `C${(pts[i][0] + h).toFixed(1)},${(pts[i][1] + t[i] * h).toFixed(1)} ${(pts[i + 1][0] - h).toFixed(1)},${(pts[i + 1][1] - t[i + 1] * h).toFixed(1)} ${pts[i + 1][0].toFixed(1)},${pts[i + 1][1].toFixed(1)}`;
  }
  return d;
}

const polyLen = (pts: [number, number][]) => pts.reduce((a, p, i) => (i ? a + Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0), 0) * 1.08 + 10;

type Period = { key: string; label: string; days: number };
const PERIODS: Period[] = [
  { key: '1A', label: '1A', days: 31 },
  { key: '6A', label: '6A', days: 183 },
  { key: '1Y', label: '1Y', days: 366 },
  { key: '5Y', label: '5Y', days: 1830 },
  { key: 'T', label: 'Tümü', days: 1e6 },
];
// Gelişmiş görünüm (gösterge ayrıntısı): daha fazla dönem ve özel başlangıçlar
const PERIODS_FULL: Period[] = [
  { key: '1H', label: '1H', days: 7 },
  { key: '1A', label: '1A', days: 31 },
  { key: '3A', label: '3A', days: 92 },
  { key: '6A', label: '6A', days: 183 },
  { key: 'YB', label: 'Yılbaşı', days: -1 },
  { key: 'PPK', label: 'Son PPK', days: -1 },
  { key: 'ER', label: 'Son ER', days: -1 },
  { key: '1Y', label: '1Y', days: 366 },
  { key: '3Y', label: '3Y', days: 1096 },
  { key: '5Y', label: '5Y', days: 1830 },
  { key: '10Y', label: '10Y', days: 3653 },
  { key: 'T', label: 'Tümü', days: 1e6 },
];
const MAX_POINTS = 900;

const AY = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];
export function labelFromIso(iso: string, monthly: boolean | 'c') {
  const [y, m, d] = iso.split('-');
  if (monthly === 'c') return `${y}-Ç${Math.floor((Number(m) - 1) / 3) + 1}`;
  return monthly ? `${AY[Number(m) - 1]} ${y.slice(2)}` : `${d}.${m}.${y.slice(2)}`;
}

// Çeyreklik seri mi: tarihler çeyrek başı (Oca/Nis/Tem/Eki) ve aralar en az ~80 gün
export function ceyrekMi(dates: string[]) {
  return dates.length > 1 && dates.every((d) => /-(01|04|07|10)-01$/.test(d)) && dates.slice(1).every((d, i) => (Date.parse(d) - Date.parse(dates[i])) / 86400000 > 80);
}

let gid = 0;

export function MiniChart({
  chart, c, height = 170, interactive = true, defaultPeriod, tools = false, events,
}: { chart: ChartData; c: Colors; height?: number; interactive?: boolean; defaultPeriod?: string; tools?: boolean; events?: ChartEvents }) {
  const [ma, setMa] = useState(false);
  const [avgOn, setAvgOn] = useState(false);
  const [mmOn, setMmOn] = useState(false);
  const [evOn, setEvOn] = useState(false);
  const [idx100, setIdx100] = useState(false);
  const [w, setW] = useState(0);
  const [active, setActive] = useState<number | null>(null);
  const idRef = useRef(`g${++gid}`);
  const palette = SERIES_COLORS(c.accent);

  // Dönem seçimi (yalnızca tarih bilgisi varsa)
  const dates = chart.dates && chart.dates.length === chart.labels.length ? chart.dates : null;
  const spanDays = dates ? (Date.parse(dates[dates.length - 1]) - Date.parse(dates[0])) / 86400000 : 0;
  const lastDate = dates ? dates[dates.length - 1] : '';
  const specialStart = (key: string): string | null => {
    if (!dates) return null;
    if (key === 'YB') return `${lastDate.slice(0, 4)}-01-01`;
    const list = key === 'PPK' ? events?.ppk : key === 'ER' ? events?.er : null;
    const d = list ? [...list].filter((x) => x <= lastDate).pop() : null;
    return d ?? null;
  };
  const periods = useMemo(() => {
    if (!dates || dates.length < 12) return [];
    if (tools) {
      const monthlyT = dates.every((d) => d.endsWith('-01'));
      return PERIODS_FULL.filter((p) => {
        if (p.days === -1) { const st = specialStart(p.key); return !!st && st > dates[0] && dates.filter((d) => d >= st).length >= 2; }
        if (monthlyT && p.days < 100) return false;
        return p.days < spanDays * 0.95 || p.key === 'T';
      });
    }
    const ps = PERIODS.filter((p) => p.days < spanDays * 0.9 || p.key === 'T');
    // aylık serilerde 1A anlamsız
    const monthly = dates.every((d) => d.endsWith('-01'));
    const out = ps.filter((p) => !(monthly && p.days < 100));
    // "Tümü" düğmesi istenen aralığın adını taşır (ör. 2Y)
    const full = spanLabel(spanDays);
    return out.map((p) => (p.key === 'T' && !out.some((q) => q.key !== 'T' && q.label === full) ? { ...p, label: full } : p));
  }, [dates, spanDays, tools, events]); // eslint-disable-line react-hooks/exhaustive-deps
  const [period, setPeriod] = useState<string>(defaultPeriod ?? 'T');
  useEffect(() => {
    if (!periods.length) return;
    const want = defaultPeriod && periods.some((p) => p.key === defaultPeriod) ? defaultPeriod : periods.some((p) => p.key === '1Y') ? '1Y' : 'T';
    setPeriod(want);
  }, [periods.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const start = useMemo(() => {
    if (!dates || !periods.length) return 0;
    const p = PERIODS_FULL.find((x) => x.key === period);
    if (!p || p.key === 'T') return 0;
    const from = p.days === -1 ? specialStart(p.key) ?? dates[0] : new Date(Date.parse(dates[dates.length - 1]) - p.days * 86400000).toISOString().slice(0, 10);
    const i = dates.findIndex((d) => d >= from);
    return Math.max(0, Math.min(i, dates.length - 2));
  }, [dates, period, periods.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const monthly: boolean | 'c' = !!dates && dates.every((d) => d.endsWith('-01')) ? (ceyrekMi(dates) ? 'c' : true) : false;
  // Hareketli ortalama penceresi: çeyreklik 4, aylık 3, haftalık 4, günlük 20 gözlem
  const maWin = monthly === 'c' ? 4 : monthly ? 3 : dates && dates.length > 1 && (Date.parse(dates[dates.length - 1]) - Date.parse(dates[dates.length - 2])) / 86400000 >= 5 ? 4 : 20;
  const { labels, series, visDates, dashed } = useMemo(() => {
    let idx: number[] = [];
    const total = (dates ? dates.length : chart.labels.length) - start;
    const step = total > MAX_POINTS ? Math.ceil(total / MAX_POINTS) : 1;
    for (let i = start; i < start + total; i += step) idx.push(i);
    if (idx[idx.length - 1] !== start + total - 1) idx.push(start + total - 1);
    const base = chart.series.map((s) => ({ label: s.label, data: idx.map((i) => s.data[i] ?? null) }));
    const dashedL: boolean[] = base.map(() => false);
    if (tools && ma && chart.series[0]) {
      const src = chart.series[0].data;
      const maFull = src.map((_, i) => {
        if (i < maWin - 1) return null;
        const w = src.slice(i - maWin + 1, i + 1);
        return w.some((v) => v == null) ? null : (w as number[]).reduce((a, b) => a + b, 0) / maWin;
      });
      base.push({ label: `Hareketli ort. (${maWin} ${monthly === 'c' ? 'çeyrek' : monthly ? 'ay' : 'gözlem'})`, data: idx.map((i) => maFull[i]) });
      dashedL.push(true);
    }
    const out = tools && idx100 ? base.map((s) => { const b = s.data.find((v) => v != null && v !== 0); return { ...s, data: s.data.map((v) => (v == null || !b ? null : Math.round((v / b) * 10000) / 100)) }; }) : base;
    const vd = dates ? idx.map((i) => dates[i]) : null;
    return { labels: vd ? vd.map((d) => labelFromIso(d, monthly)) : idx.map((i) => chart.labels[i]), series: out, visDates: vd, dashed: dashedL };
  }, [chart, start, dates, tools, ma, idx100, maWin, monthly]);
  const birim = tools && idx100 ? undefined : chart.birim;
  const n = labels.length;

  const dual = !!chart.eksen2 && series.length >= 2 && !(tools && idx100);
  const all = series.filter((_, i) => !(dual && i === 1)).flatMap((s) => s.data).filter((v): v is number => v != null);
  const all2 = dual ? series[1].data.filter((v): v is number => v != null) : [];
  let lo2 = all2.length ? Math.min(...all2) : 0, hi2 = all2.length ? Math.max(...all2) : 1;
  if (lo2 === hi2) { lo2 -= 1; hi2 += 1; }
  { const p2 = (hi2 - lo2) * 0.08; lo2 -= p2; hi2 += p2; }
  let min = all.length ? Math.min(...all) : 0;
  let max = all.length ? Math.max(...all) : 1;
  if (chart.type === 'bar') { min = Math.min(0, min); max = Math.max(0, max); }
  if (min === max) { min -= 1; max += 1; }
  const padY = (max - min) * 0.08;
  const lo = chart.type === 'bar' ? min : min - padY;
  const hi = max + padY;

  const tk = eksenTikleri(lo, hi);
  const tkEt = tk.t.map((v) => eksenEtiket(v, tk.d, birim));
  const tk2 = dual ? eksenTikleri(lo2, hi2) : null;
  const tk2Et = tk2 ? tk2.t.map((v) => eksenEtiket(v, tk2.d, chart.birim2)) : [];
  const padL = Math.max(...tkEt.map((e) => e.length)) * 6 + 8;
  const padR = tk2 ? Math.max(...tk2Et.map((e) => e.length)) * 6 + 8 : PAD.right;
  const iw = Math.max(0, w - padL - padR);
  // x ekseni: eşit aralıklı tarih etiketleri
  const xTik = (() => {
    if (n < 1) return [] as number[];
    const lw = Math.max(...labels.map((t) => String(t ?? '').length)) * 6.2 + 16;
    const nT = Math.max(2, Math.min(5, Math.floor(iw / lw) + 1));
    const adim = Math.max(1, Math.ceil((n - 1) / (nT - 1)));
    const out: number[] = [];
    for (let i = 0; i < n - 1; i += adim) out.push(i);
    if (out.length > 1 && ((n - 1 - out[out.length - 1]) * iw) / Math.max(1, n - 1) < lw) out.pop();
    out.push(n - 1);
    // Kenara yaslanan etiketler kayabilir: yerleşimden sonra çakışan ara etiketi at (son etiket hep kalır)
    const xp = (i: number) => { const yar = String(labels[i] ?? '').length * 3.1; return Math.max(padL + yar, Math.min(padL + iw - yar, padL + (n <= 1 ? iw / 2 : (i * iw) / (n - 1)))); };
    const tut: number[] = [];
    out.forEach((i, j) => {
      if (j === out.length - 1) { while (tut.length > 1 && xp(i) - xp(tut[tut.length - 1]) < lw - 10) tut.pop(); tut.push(i); }
      else if (!tut.length || xp(i) - xp(tut[tut.length - 1]) >= lw - 10) tut.push(i);
    });
    return tut;
  })();
  const ih = height - PAD.top - PAD.bottom;
  const x = (i: number) => padL + (n <= 1 ? iw / 2 : (i * iw) / (n - 1));
  const y = (v: number) => PAD.top + ih - ((v - lo) / (hi - lo)) * ih;
  const y2 = (v: number) => PAD.top + ih - ((v - lo2) / (hi2 - lo2)) * ih;
  const yOf = (si: number) => (dual && si === 1 ? y2 : y);

  const main = series[0];
  const lastIdx = (() => { for (let i = main.data.length - 1; i >= 0; i--) if (main.data[i] != null) return i; return -1; })();
  const shown = active ?? lastIdx;
  // En yüksek / en düşük: grafiğin içinde, noktanın yanında (araç modunda kendi işaretleri var)
  const uc = (() => {
    if (tools) return null;
    let ia = -1, ib = -1;
    main.data.forEach((v, i) => { if (v == null) return; if (ia < 0 || v > (main.data[ia] as number)) ia = i; if (ib < 0 || v < (main.data[ib] as number)) ib = i; });
    return ia >= 0 && ib >= 0 && ia !== ib ? { max: ia, min: ib } : null;
  })();

  // Çizim animasyonu (dönem değişince yeniden)
  const prog = useRef(new Animated.Value(0)).current;
  const pulse = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!w) return;
    prog.setValue(0);
    Animated.timing(prog, { toValue: 1, duration: 750, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start();
  }, [w, start, chart]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(pulse, { toValue: 1, duration: 1300, easing: Easing.out(Easing.quad), useNativeDriver: false }),
      Animated.timing(pulse, { toValue: 0, duration: 0, useNativeDriver: false }),
      Animated.delay(900),
    ]));
    loop.start();
    return () => loop.stop();
  }, [pulse]);

  // Parmakla gezinme
  const geo = useRef({ n, padL: padL, iw });
  geo.current = { n, padL: padL, iw };
  const lastTick = useRef(-1);
  const pick = (px: number) => {
    const g = geo.current;
    const i = Math.max(0, Math.min(g.n - 1, Math.round(((px - g.padL) / Math.max(1, g.iw)) * (g.n - 1))));
    if (i !== lastTick.current) { lastTick.current = i; tick(); }
    setActive(i);
  };
  const responder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => interactive,
    onMoveShouldSetPanResponder: (_, gs) => interactive && Math.abs(gs.dx) > Math.abs(gs.dy),
    onPanResponderTerminationRequest: (_, gs) => Math.abs(gs.dy) > Math.abs(gs.dx) * 1.5,
    onPanResponderGrant: (e) => pick(e.nativeEvent.locationX),
    onPanResponderMove: (e) => pick(e.nativeEvent.locationX),
    onPanResponderRelease: () => { setActive(null); lastTick.current = -1; },
    onPanResponderTerminate: () => { setActive(null); lastTick.current = -1; },
  }), [interactive]); // eslint-disable-line react-hooks/exhaustive-deps

  const lines = useMemo(() => series.map((s, si) => {
    const pts: [number, number][] = [];
    const yy = yOf(si);
    s.data.forEach((v, i) => { if (v != null) pts.push([x(i), yy(v)]); });
    return { pts, d: smoothPath(pts), len: polyLen(pts) };
  }), [w, series, lo, hi, lo2, hi2]); // eslint-disable-line react-hooks/exhaustive-deps

  // İstatistikler (seçili dönem, ana seri)
  const mainVals = series[0] ? series[0].data.map((v, i) => [v, i] as [number | null, number]).filter((p): p is [number, number] => p[0] != null) : [];
  const stats = useMemo(() => {
    if (!mainVals.length) return null;
    let mi = mainVals[0], mx = mainVals[0], sum = 0;
    for (const p of mainVals) { if (p[0] < mi[0]) mi = p; if (p[0] > mx[0]) mx = p; sum += p[0]; }
    const last = mainVals[mainVals.length - 1][0];
    const below = mainVals.filter((p) => p[0] < last).length;
    return { min: mi, max: mx, avg: sum / mainVals.length, pct: Math.round((below / Math.max(1, mainVals.length - 1)) * 100) };
  }, [series]); // eslint-disable-line react-hooks/exhaustive-deps
  const eventMarks = useMemo(() => {
    if (!tools || !evOn || !visDates || !events) return [] as { i: number; k: string }[];
    const out: { i: number; k: string }[] = [];
    for (const [k, list] of [['PPK', events.ppk ?? []], ['ER', events.er ?? []]] as const) {
      for (const d of list) {
        if (d < visDates[0] || d > visDates[visDates.length - 1]) continue;
        const i = visDates.findIndex((v) => v >= d);
        if (i >= 0) out.push({ i, k });
      }
    }
    return out;
  }, [tools, evOn, visDates, events]);

  const area = useMemo(() => {
    const p = lines[0]?.pts;
    if (!p || p.length < 2 || chart.type !== 'line') return '';
    return `${lines[0].d}L${p[p.length - 1][0].toFixed(1)},${height - PAD.bottom}L${p[0][0].toFixed(1)},${height - PAD.bottom}Z`;
  }, [lines, height, chart.type]);

  const headVal = shown >= 0 ? main.data[shown] : null;
  const firstVal = main.data.find((v) => v != null) ?? null;
  const chg = headVal != null && firstVal != null && chart.type === 'line' && active == null ? headVal - firstVal : null;
  const gradId = idRef.current;

  return (
    <View>
      {!!chart.title && <Text style={{ color: c.muted, fontSize: 13, fontFamily: F.sb }}>{chart.title}</Text>}
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', marginTop: 2, marginBottom: 6, minHeight: 34 }}>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8, flexShrink: 1 }}>
          {headVal != null && series.length === 1 && (
            <Text style={{ color: c.text, fontSize: 24, fontFamily: F.xb, letterSpacing: -0.5, fontVariant: ['tabular-nums'] }}>{fmtNum(headVal, birim)}</Text>
          )}
          {chg != null && Math.abs(chg) > 0 && (
            <Text style={{ color: chg > 0 ? c.accent : '#2F6FD0', fontSize: 12, fontFamily: F.b, fontVariant: ['tabular-nums'] }}>
              {chg > 0 ? '▲' : '▼'} {birim === '%' ? `${fmtNum(Math.abs(chg))} puan` : firstVal ? `%${fmtNum(Math.abs((chg / firstVal) * 100))}` : ''}
            </Text>
          )}
        </View>
        <Text style={{ color: active != null ? c.text : c.muted, fontSize: 12, fontFamily: active != null ? F.b : F.m }}>
          {shown >= 0 ? labels[shown] : ''}
        </Text>
      </View>
      {series.length > 1 && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 14, rowGap: 4, marginBottom: 8 }}>
          {series.map((s, si) => {
            const v = shown >= 0 ? s.data[shown] : null;
            return (
              <View key={si} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: palette[si % palette.length] }} />
                <Text style={{ color: c.text, fontSize: 12, fontFamily: F.m }} numberOfLines={1}>
                  {s.label}{dual && si === 1 ? ' (sağ eksen)' : ''}{v != null ? `  ${fmtNum(v, dual && si === 1 ? chart.birim2 : birim)}` : ''}
                </Text>
              </View>
            );
          })}
        </View>
      )}

      <View onLayout={(e) => setW(e.nativeEvent.layout.width)} style={{ height }} {...responder.panHandlers}>
        {w > 0 && (
          <Svg width={w} height={height}>
            <Defs>
              <LinearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={palette[0]} stopOpacity={0.22} />
                <Stop offset="1" stopColor={palette[0]} stopOpacity={0} />
              </LinearGradient>
            </Defs>
            {tk.t.map((g, i) => (
              <Line key={i} x1={padL} x2={w - padR} y1={y(g)} y2={y(g)} stroke={c.line} strokeWidth={1} strokeDasharray="2,5" />
            ))}
            {tk.t.map((g, i) => (
              <SvgText key={`yl${i}`} x={padL - 6} y={y(g) + 3.5} fontSize={10} fill={c.muted} textAnchor="end">{tkEt[i]}</SvgText>
            ))}
            {tk2 && tk2.t.map((g, i) => (
              <SvgText key={`yr${i}`} x={w - padR + 6} y={y2(g) + 3.5} fontSize={10} fill={palette[1]} textAnchor="start">{tk2Et[i]}</SvgText>
            ))}
            {xTik.map((i) => {
              const t = String(labels[i] ?? ''), yar = t.length * 3.1;
              return <SvgText key={`xl${i}`} x={Math.max(padL + yar, Math.min(w - padR - yar, x(i)))} y={height - 6} fontSize={10.5} fill={c.muted} textAnchor="middle">{t}</SvgText>;
            })}
            {uc && (['max', 'min'] as const).map((k) => {
              const i = uc[k], v = main.data[i] as number, px = x(i);
              const an = px < padL + 60 ? 'start' : px > w - padR - 60 ? 'end' : 'middle';
              const yy = k === 'max' || (chart.type === 'bar' && v >= 0) ? y(v) - 9 : y(v) + 17;
              const metin = (k === 'max' ? 'en yüksek ' : 'en düşük ') + fmtNum(v, birim);
              return (
                <Fragment key={`uc${k}`}>
                  <SvgText x={px} y={yy} fontSize={10.5} fontWeight="700" fill={c.card} stroke={c.card} strokeWidth={3} textAnchor={an}>{metin}</SvgText>
                  <SvgText x={px} y={yy} fontSize={10.5} fontWeight="700" fill={c.muted} textAnchor={an}>{metin}</SvgText>
                </Fragment>
              );
            })}
            {chart.type === 'bar' && lo < 0 && <Line x1={padL} x2={w - padR} y1={y(0)} y2={y(0)} stroke={c.muted} strokeWidth={1} />}

            {chart.type === 'bar'
              ? (() => {
                  const bw = Math.max(2, (iw / n) * 0.62);
                  return main.data.map((v, i) => {
                    if (v == null) return null;
                    const on = i === shown;
                    return (
                      <Rect key={i} x={x(i) - bw / 2} y={Math.min(y(v), y(0))} width={bw} height={Math.max(1, Math.abs(y(v) - y(0)))} rx={Math.min(3, bw / 2)}
                        fill={on ? c.accent : c.muted} opacity={on ? 1 : 0.38} />
                    );
                  });
                })()
              : (
                <>
                  {!!area && series.length === 1 && (
                    <AnimatedPath d={area} fill={`url(#${gradId})`} opacity={prog.interpolate({ inputRange: [0, 0.6, 1], outputRange: [0, 0, 1] })} />
                  )}
                  {lines.map((l, si) => dashed[si] ? (
                    <Path key={si} d={l.d} fill="none" stroke={c.muted} strokeWidth={1.6} strokeDasharray="5,4" strokeLinecap="round" />
                  ) : (
                    <AnimatedPath key={si} d={l.d} fill="none" stroke={palette[si % palette.length]} strokeWidth={si === 0 ? 2.5 : 2}
                      strokeLinejoin="round" strokeLinecap="round" strokeDasharray={[l.len, l.len]}
                      strokeDashoffset={prog.interpolate({ inputRange: [0, 1], outputRange: [l.len, 0] })} />
                  ))}
                </>
              )}

            {eventMarks.map((e, k) => (
              <Line key={`e${k}`} x1={x(e.i)} x2={x(e.i)} y1={PAD.top} y2={height - PAD.bottom} stroke={e.k === 'PPK' ? c.accent : '#2F6FD0'} strokeOpacity={0.45} strokeWidth={1} strokeDasharray="3,3" />
            ))}
            {tools && avgOn && stats && (
              <Line x1={padL} x2={w - padR} y1={y(stats.avg)} y2={y(stats.avg)} stroke={c.text} strokeOpacity={0.5} strokeWidth={1} strokeDasharray="6,4" />
            )}
            {tools && mmOn && stats && chart.type === 'line' && (
              <>
                <Circle cx={x(stats.max[1])} cy={y(stats.max[0])} r={4.5} fill="none" stroke={c.accent} strokeWidth={2} />
                <Circle cx={x(stats.min[1])} cy={y(stats.min[0])} r={4.5} fill="none" stroke="#2F6FD0" strokeWidth={2} />
              </>
            )}
            {active != null && (
              <Line x1={x(active)} x2={x(active)} y1={PAD.top - 4} y2={height - PAD.bottom} stroke={c.text} strokeOpacity={0.35} strokeWidth={1} />
            )}
            {chart.type === 'line' && active != null && series.map((s, si) => {
              const v = s.data[active];
              return v == null ? null : (
                <Circle key={si} cx={x(active)} cy={yOf(si)(v)} r={5} fill={palette[si % palette.length]} stroke={c.card} strokeWidth={2.5} />
              );
            })}
            {chart.type === 'line' && active == null && lastIdx >= 0 && main.data[lastIdx] != null && (
              <>
                <AnimatedCircle cx={x(lastIdx)} cy={y(main.data[lastIdx] as number)} fill={palette[0]}
                  r={pulse.interpolate({ inputRange: [0, 1], outputRange: [4, 13] })}
                  opacity={pulse.interpolate({ inputRange: [0, 1], outputRange: [0.35, 0] })} />
                <Circle cx={x(lastIdx)} cy={y(main.data[lastIdx] as number)} r={4} fill={palette[0]} stroke={c.card} strokeWidth={2} />
              </>
            )}
          </Svg>
        )}
      </View>


      {dual && (
        <Text style={{ color: c.muted, fontSize: 11, fontFamily: F.m, marginTop: 4 }}>
          Sol eksen: {series[0].label} ({fmtNum(lo, birim)} – {fmtNum(hi, birim)}) · Sağ eksen: {series[1].label} ({fmtNum(lo2, chart.birim2)} – {fmtNum(hi2, chart.birim2)})
        </Text>
      )}
      {tools && stats && (
        <View style={{ marginTop: 8, gap: 2 }}>
          <Text style={{ color: c.muted, fontSize: 11.5, fontFamily: F.m, fontVariant: ['tabular-nums'] }}>
            En düşük {fmtNum(stats.min[0], birim)} ({labels[stats.min[1]]}) · En yüksek {fmtNum(stats.max[0], birim)} ({labels[stats.max[1]]})
          </Text>
          <Text style={{ color: c.muted, fontSize: 11.5, fontFamily: F.m, fontVariant: ['tabular-nums'] }}>
            Dönem ortalaması {fmtNum(stats.avg, birim)} · Son değer dönemin %{stats.pct} yüzdelik diliminde
          </Text>
        </View>
      )}
      {tools && periods.length > 1 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 12 }} contentContainerStyle={{ gap: 6 }}>
          {periods.map((p) => {
            const on = p.key === period;
            return (
              <Pressable key={p.key} onPress={() => { tick(); setPeriod(p.key); }} hitSlop={4}
                style={{ paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, backgroundColor: on ? (c.navyFill ?? c.text) : (c.raised ?? c.card) }}>
                <Text style={{ color: on ? '#fff' : c.muted, fontSize: 12, fontFamily: on ? F.b : F.sb }}>{p.label}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
      )}
      {tools && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 8 }} contentContainerStyle={{ gap: 6 }}>
          {([
            ['ma', 'Hareketli ort.', ma, setMa],
            ['avg', 'Ortalama', avgOn, setAvgOn],
            ['mm', 'En düşük/yüksek', mmOn, setMmOn],
            ...(events && ((events.ppk?.length ?? 0) + (events.er?.length ?? 0)) ? [['ev', 'PPK · ER', evOn, setEvOn]] : []),
            ['idx', "100'e endeksle", idx100, setIdx100],
          ] as [string, string, boolean, (v: boolean) => void][]).map(([k, l, on, set]) => (
            <Pressable key={k} onPress={() => { tick(); set(!on); }} hitSlop={4}
              style={{ paddingHorizontal: 11, paddingVertical: 6, borderRadius: 999, borderWidth: 1.2, borderColor: on ? (c.navyFill ?? c.accent) : c.line, backgroundColor: on ? (c.navyFill ?? c.accent) : 'transparent' }}>
              <Text style={{ color: on ? '#fff' : c.text, fontSize: 12, fontFamily: F.sb }}>{l}</Text>
            </Pressable>
          ))}
        </ScrollView>
      )}
      {tools && evOn && <Text style={{ color: c.muted, fontSize: 11, fontFamily: F.m, marginTop: 6 }}>Kırmızı kesikli: PPK kararları · Mavi kesikli: Enflasyon Raporu</Text>}
      {!tools && periods.length > 1 && (
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 12, backgroundColor: c.raised ?? c.card, borderRadius: 999, padding: 3 }}>
          {periods.map((p) => {
            const on = p.key === period;
            return (
              <Pressable key={p.key} onPress={() => { tick(); setPeriod(p.key); }} hitSlop={4}
                style={{ flex: 1, alignItems: 'center', paddingVertical: 7, borderRadius: 999, backgroundColor: on ? (c.navyFill ?? c.text) : 'transparent' }}>
                <Text style={{ color: on ? '#fff' : c.muted, fontSize: 12, fontFamily: on ? F.b : F.sb }}>{p.label}</Text>
              </Pressable>
            );
          })}
        </View>
      )}
    </View>
  );
}
