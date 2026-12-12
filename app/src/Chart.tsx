import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, PanResponder, Platform, Pressable, Text, View } from 'react-native';
import Svg, { Circle, Defs, Line, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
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
};

export function spanLabel(days: number) {
  if (days >= 330) return `${Math.round(days / 365.25)}Y`;
  if (days >= 150) return `${Math.round(days / 30.4)}A`;
  return 'Tümü';
}

type Colors = { text: string; muted: string; line: string; accent: string; card: string; faint?: string; raised?: string; surface?: string };

const AnimatedPath = Animated.createAnimatedComponent(Path);
const AnimatedCircle = Animated.createAnimatedComponent(Circle);

const PAD = { top: 12, right: 10, bottom: 6, left: 6 };
export const SERIES_COLORS = (accent: string) => [accent, '#2F6FD0', '#1F9D74', '#E08A00', '#7A5AE0', '#6E737B', '#C2185B', '#00838F'];

export function fmtNum(v: number, birim?: string) {
  const d = birim === 'TL' ? 4 : Math.abs(v) >= 1000 ? 1 : 2;
  const s = v.toLocaleString('tr-TR', { minimumFractionDigits: birim ? Math.min(d, 2) : 0, maximumFractionDigits: d });
  if (birim === '%') return `%${s}`;
  return birim ? `${s} ${birim}` : s;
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

const AY = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];
export function labelFromIso(iso: string, monthly: boolean) {
  const [y, m, d] = iso.split('-');
  return monthly ? `${AY[Number(m) - 1]} ${y.slice(2)}` : `${d}.${m}.${y.slice(2)}`;
}

let gid = 0;

export function MiniChart({
  chart, c, height = 170, interactive = true, defaultPeriod,
}: { chart: ChartData; c: Colors; height?: number; interactive?: boolean; defaultPeriod?: string }) {
  const [w, setW] = useState(0);
  const [active, setActive] = useState<number | null>(null);
  const idRef = useRef(`g${++gid}`);
  const palette = SERIES_COLORS(c.accent);

  // Dönem seçimi (yalnızca tarih bilgisi varsa)
  const dates = chart.dates && chart.dates.length === chart.labels.length ? chart.dates : null;
  const spanDays = dates ? (Date.parse(dates[dates.length - 1]) - Date.parse(dates[0])) / 86400000 : 0;
  const periods = useMemo(() => {
    if (!dates || dates.length < 12) return [];
    const ps = PERIODS.filter((p) => p.days < spanDays * 0.9 || p.key === 'T');
    // aylık serilerde 1A anlamsız
    const monthly = dates.every((d) => d.endsWith('-01'));
    const out = ps.filter((p) => !(monthly && p.days < 100));
    // "Tümü" düğmesi istenen aralığın adını taşır (ör. 2Y)
    const full = spanLabel(spanDays);
    return out.map((p) => (p.key === 'T' && !out.some((q) => q.key !== 'T' && q.label === full) ? { ...p, label: full } : p));
  }, [dates, spanDays]);
  const [period, setPeriod] = useState<string>(defaultPeriod ?? 'T');
  useEffect(() => {
    if (!periods.length) return;
    const want = defaultPeriod && periods.some((p) => p.key === defaultPeriod) ? defaultPeriod : periods.some((p) => p.key === '1Y') ? '1Y' : 'T';
    setPeriod(want);
  }, [periods.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const start = useMemo(() => {
    if (!dates || !periods.length) return 0;
    const p = PERIODS.find((x) => x.key === period);
    if (!p || p.key === 'T') return 0;
    const from = new Date(Date.parse(dates[dates.length - 1]) - p.days * 86400000).toISOString().slice(0, 10);
    const i = dates.findIndex((d) => d >= from);
    return Math.max(0, Math.min(i, dates.length - 2));
  }, [dates, period, periods.length]);

  const monthly = !!dates && dates.every((d) => d.endsWith('-01'));
  const labels = dates ? dates.slice(start).map((d) => labelFromIso(d, monthly)) : chart.labels;
  const series = chart.series.map((s) => ({ ...s, data: s.data.slice(start) }));
  const n = labels.length;

  const all = series.flatMap((s) => s.data).filter((v): v is number => v != null);
  let min = all.length ? Math.min(...all) : 0;
  let max = all.length ? Math.max(...all) : 1;
  if (chart.type === 'bar') { min = Math.min(0, min); max = Math.max(0, max); }
  if (min === max) { min -= 1; max += 1; }
  const padY = (max - min) * 0.08;
  const lo = chart.type === 'bar' ? min : min - padY;
  const hi = max + padY;

  const iw = Math.max(0, w - PAD.left - PAD.right);
  const ih = height - PAD.top - PAD.bottom;
  const x = (i: number) => PAD.left + (n <= 1 ? iw / 2 : (i * iw) / (n - 1));
  const y = (v: number) => PAD.top + ih - ((v - lo) / (hi - lo)) * ih;

  const main = series[0];
  const lastIdx = (() => { for (let i = main.data.length - 1; i >= 0; i--) if (main.data[i] != null) return i; return -1; })();
  const shown = active ?? lastIdx;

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
  const geo = useRef({ n, padL: PAD.left, iw });
  geo.current = { n, padL: PAD.left, iw };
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

  const lines = useMemo(() => series.map((s) => {
    const pts: [number, number][] = [];
    s.data.forEach((v, i) => { if (v != null) pts.push([x(i), y(v)]); });
    return { pts, d: smoothPath(pts), len: polyLen(pts) };
  }), [w, start, chart, lo, hi]); // eslint-disable-line react-hooks/exhaustive-deps

  const area = useMemo(() => {
    const p = lines[0]?.pts;
    if (!p || p.length < 2 || chart.type !== 'line') return '';
    return `${lines[0].d}L${p[p.length - 1][0].toFixed(1)},${height - PAD.bottom}L${p[0][0].toFixed(1)},${height - PAD.bottom}Z`;
  }, [lines, height, chart.type]);

  const headVal = shown >= 0 ? main.data[shown] : null;
  const firstVal = main.data.find((v) => v != null) ?? null;
  const chg = headVal != null && firstVal != null && chart.type === 'line' && active == null ? headVal - firstVal : null;
  const grid = [0.25, 0.5, 0.75].map((f) => lo + (hi - lo) * f);
  const gradId = idRef.current;

  return (
    <View>
      {!!chart.title && <Text style={{ color: c.muted, fontSize: 13, fontFamily: F.sb }}>{chart.title}</Text>}
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', marginTop: 2, marginBottom: 6, minHeight: 34 }}>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8, flexShrink: 1 }}>
          {headVal != null && series.length === 1 && (
            <Text style={{ color: c.text, fontSize: 24, fontFamily: F.xb, letterSpacing: -0.5, fontVariant: ['tabular-nums'] }}>{fmtNum(headVal, chart.birim)}</Text>
          )}
          {chg != null && Math.abs(chg) > 0 && (
            <Text style={{ color: chg > 0 ? c.accent : '#2F6FD0', fontSize: 12, fontFamily: F.b, fontVariant: ['tabular-nums'] }}>
              {chg > 0 ? '▲' : '▼'} {chart.birim === '%' ? `${fmtNum(Math.abs(chg))} puan` : firstVal ? `%${fmtNum(Math.abs((chg / firstVal) * 100))}` : ''}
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
                  {s.label}{v != null ? `  ${fmtNum(v, chart.birim)}` : ''}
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
            {grid.map((g, i) => (
              <Line key={i} x1={PAD.left} x2={w - PAD.right} y1={y(g)} y2={y(g)} stroke={c.line} strokeWidth={1} strokeDasharray="2,5" />
            ))}
            {chart.type === 'bar' && lo < 0 && <Line x1={PAD.left} x2={w - PAD.right} y1={y(0)} y2={y(0)} stroke={c.muted} strokeWidth={1} />}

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
                  {lines.map((l, si) => (
                    <AnimatedPath key={si} d={l.d} fill="none" stroke={palette[si % palette.length]} strokeWidth={si === 0 ? 2.5 : 2}
                      strokeLinejoin="round" strokeLinecap="round" strokeDasharray={[l.len, l.len]}
                      strokeDashoffset={prog.interpolate({ inputRange: [0, 1], outputRange: [l.len, 0] })} />
                  ))}
                </>
              )}

            {active != null && (
              <Line x1={x(active)} x2={x(active)} y1={PAD.top - 4} y2={height - PAD.bottom} stroke={c.text} strokeOpacity={0.35} strokeWidth={1} />
            )}
            {chart.type === 'line' && active != null && series.map((s, si) => {
              const v = s.data[active];
              return v == null ? null : (
                <Circle key={si} cx={x(active)} cy={y(v)} r={5} fill={palette[si % palette.length]} stroke={c.card} strokeWidth={2.5} />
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

      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 6 }}>
        <Text style={{ color: c.muted, fontSize: 11, fontFamily: F.m }}>{labels[0]}</Text>
        <Text style={{ color: c.muted, fontSize: 11, fontFamily: F.m, fontVariant: ['tabular-nums'] }}>
          {all.length && w >= 330 ? `en düşük ${fmtNum(Math.min(...all), chart.birim)} · en yüksek ${fmtNum(Math.max(...all), chart.birim)}` : ''}
        </Text>
        <Text style={{ color: c.muted, fontSize: 11, fontFamily: F.m }}>{labels[n - 1]}</Text>
      </View>

      {periods.length > 1 && (
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 12, backgroundColor: c.surface ?? c.card, borderRadius: 999, padding: 3 }}>
          {periods.map((p) => {
            const on = p.key === period;
            return (
              <Pressable key={p.key} onPress={() => { tick(); setPeriod(p.key); }} hitSlop={4}
                style={{ flex: 1, alignItems: 'center', paddingVertical: 7, borderRadius: 999, backgroundColor: on ? (c.raised ?? '#fff') : 'transparent' }}>
                <Text style={{ color: on ? c.text : c.muted, fontSize: 12, fontFamily: on ? F.b : F.sb }}>{p.label}</Text>
              </Pressable>
            );
          })}
        </View>
      )}
    </View>
  );
}
