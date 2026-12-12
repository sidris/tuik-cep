import { useEffect, useMemo, useRef, useState } from 'react';
import { Linking, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { IconCalendarPlus, IconChevronLeft, IconChevronRight, IconClock } from './Icons';
import { F, type Colors } from './theme';

export type CalEntry = { title: string; date: string; source_id?: number | null };
type FeedLike = { id: number; title: string; period: string; date: string | null };
type Ev = { title: string; date: string; past: boolean; major: boolean; item?: FeedLike };

const AYLAR = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
const GUN_KISA = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'];
const GUNLER = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'];
const MAJOR = ['Tüketici Fiyat Endeksi', 'Yurt İçi Üretici Fiyat Endeksi', 'Dönemsel Gayrisafi Yurt İçi Hasıla', 'İşgücü İstatistikleri', 'Sanayi Üretim Endeksi', 'Dış Ticaret İstatistikleri'];

const isMajor = (t: string) => MAJOR.some((m) => t.startsWith(m));
const pad = (n: number) => String(n).padStart(2, '0');
const isoOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const short = (t: string) =>
  t.replace('Tüketici Fiyat Endeksi', 'TÜFE').replace('Yurt İçi Üretici Fiyat Endeksi', 'Yİ-ÜFE').replace('Dönemsel Gayrisafi Yurt İçi Hasıla', 'GSYH');

// Yayım anı: TR saatiyle 10:00 (UTC+3)
const releaseAt = (iso: string) => new Date(`${iso}T10:00:00+03:00`);

function countdown(target: Date, now: Date) {
  const ms = target.getTime() - now.getTime();
  if (ms <= 0) return 'şimdi';
  const m = Math.floor(ms / 60000);
  const d = Math.floor(m / 1440);
  const h = Math.floor((m % 1440) / 60);
  const mm = m % 60;
  return d > 0 ? `${d} gün ${h} sa` : h > 0 ? `${h} sa ${mm} dk` : `${mm} dk`;
}

function addToCalendar(ev: Ev) {
  const ymd = ev.date.replace(/-/g, '');
  const text = encodeURIComponent(`${short(ev.title)} (TÜİK) açıklanıyor`);
  const details = encodeURIComponent('Veri Merkezi uygulamasından eklendi. Yayım saati 10:00.');
  // 10:00–10:15 TR = 07:00–07:15 UTC
  Linking.openURL(`https://calendar.google.com/calendar/render?action=TEMPLATE&text=${text}&dates=${ymd}T070000Z/${ymd}T071500Z&details=${details}`);
}

export function CalendarScreen({
  c, calendar, feed, loading, onRefresh, onOpenItem,
}: {
  c: Colors; calendar: CalEntry[]; feed: FeedLike[]; loading: boolean; onRefresh: () => void; onOpenItem: (id: number) => void;
}) {
  const s = makeStyles(c);
  const [now, setNow] = useState(new Date());
  const [onlyMajor, setOnlyMajor] = useState(false);
  const [month, setMonth] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); });
  const [selected, setSelected] = useState(isoOf(new Date()));

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(t);
  }, []);

  const todayIso = isoOf(now);

  // Gelecek yayınlar takvimden, geçmiş yayınlar bülten arşivinden
  const events = useMemo(() => {
    const out: Ev[] = [];
    for (const e of calendar) out.push({ title: e.title, date: e.date, past: e.date < todayIso, major: isMajor(e.title) });
    for (const it of feed) {
      if (!it.date) continue;
      const d = it.date.slice(0, 10);
      if (out.some((o) => o.date === d && o.title === it.title)) continue;
      out.push({ title: it.title, date: d, past: true, major: isMajor(it.title), item: it });
    }
    return out.filter((e) => !onlyMajor || e.major).sort((a, b) => (a.date + a.title).localeCompare(b.date + b.title));
  }, [calendar, feed, onlyMajor, todayIso]);

  const byDate = useMemo(() => {
    const m: Record<string, Ev[]> = {};
    for (const e of events) (m[e.date] ||= []).push(e);
    return m;
  }, [events]);

  const next = useMemo(() => {
    const up = events.filter((e) => !e.past && releaseAt(e.date).getTime() > now.getTime()).sort((a, b) => a.date.localeCompare(b.date));
    return up.find((e) => e.major) ?? up[0];
  }, [events, now]);

  // Ay ızgarası (Pazartesi başlangıçlı)
  const cells = useMemo(() => {
    const first = new Date(month.getFullYear(), month.getMonth(), 1);
    const offset = (first.getDay() + 6) % 7;
    const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
    const arr: (string | null)[] = Array(offset).fill(null);
    for (let d = 1; d <= days; d++) arr.push(isoOf(new Date(month.getFullYear(), month.getMonth(), d)));
    while (arr.length % 7) arr.push(null);
    return arr;
  }, [month]);

  // Bugün yayın yoksa ilk açılışta sıradaki yayın gününü seç
  const autoPicked = useRef(false);
  useEffect(() => {
    if (autoPicked.current || !events.length) return;
    autoPicked.current = true;
    if (!byDate[todayIso]) {
      const up = events.find((e) => e.date > todayIso);
      if (up) {
        setSelected(up.date);
        const d = new Date(`${up.date}T12:00:00`);
        setMonth(new Date(d.getFullYear(), d.getMonth(), 1));
      }
    }
  }, [events, byDate, todayIso]);

  const selEvents = byDate[selected] ?? [];
  const selDate = new Date(`${selected}T12:00:00`);
  const upcomingWeek = events.filter((e) => !e.past && e.date >= todayIso).slice(0, 6);

  return (
    <ScrollView
      contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 28 }}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={onRefresh} colors={[c.accent]} tintColor={c.accent} />}
    >
      <View style={s.head}>
        <Text style={s.title}>Takvim</Text>
        <Text style={s.sub}>TÜİK yayım takvimi · yayımlar genellikle 10:00’da</Text>
      </View>

      {next && (
        <View style={s.countCard}>
          <View style={{ flex: 1 }}>
            <Text style={s.countLabel}>Sıradaki {next.major ? 'ana gösterge' : 'yayın'}</Text>
            <Text style={s.countTitle} numberOfLines={2}>{short(next.title)}</Text>
            <Text style={s.countDate}>
              {Number(next.date.slice(8))} {AYLAR[Number(next.date.slice(5, 7)) - 1]} {GUNLER[releaseAt(next.date).getDay()]} · 10:00
            </Text>
          </View>
          <View style={{ alignItems: 'flex-end', gap: 10 }}>
            <View style={s.countPill}>
              <IconClock size={15} color={c.onAccent} />
              <Text style={s.countPillText}>{countdown(releaseAt(next.date), now)}</Text>
            </View>
            <Pressable onPress={() => addToCalendar(next)} hitSlop={8} style={s.countAdd}>
              <IconCalendarPlus size={16} color={c.onAccent} />
              <Text style={s.countAddText}>Takvime ekle</Text>
            </Pressable>
          </View>
        </View>
      )}

      <View style={s.chips}>
        {[{ k: false, l: 'Tümü' }, { k: true, l: 'Ana göstergeler' }].map((o) => (
          <Pressable key={String(o.k)} onPress={() => setOnlyMajor(o.k)} style={[s.chip, onlyMajor === o.k && s.chipActive]}>
            <Text style={[s.chipText, onlyMajor === o.k && s.chipTextActive]}>{o.l}</Text>
          </Pressable>
        ))}
      </View>

      <View style={s.monthCard}>
        <View style={s.monthHead}>
          <Pressable style={s.navBtn} hitSlop={8} onPress={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}>
            <IconChevronLeft size={18} color={c.text} />
          </Pressable>
          <Text style={s.monthTitle}>{AYLAR[month.getMonth()]} {month.getFullYear()}</Text>
          <Pressable style={s.navBtn} hitSlop={8} onPress={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}>
            <IconChevronRight size={18} color={c.text} />
          </Pressable>
        </View>
        <View style={s.weekRow}>
          {GUN_KISA.map((g) => <Text key={g} style={s.weekDay}>{g}</Text>)}
        </View>
        <View style={s.gridWrap}>
          {cells.map((iso, i) => {
            if (!iso) return <View key={i} style={s.cell} />;
            const evs = byDate[iso] ?? [];
            const isSel = iso === selected;
            const isToday = iso === todayIso;
            return (
              <Pressable key={iso} style={s.cell} onPress={() => setSelected(iso)}>
                <View style={[s.dayCircle, isToday && !isSel && { borderWidth: 1.5, borderColor: c.accent }, isSel && { backgroundColor: c.accent }]}>
                  <Text style={[s.dayNum, iso < todayIso && { color: c.faint }, isSel && { color: c.onAccent, fontFamily: F.b }]}>{Number(iso.slice(8))}</Text>
                </View>
                <View style={s.dots}>
                  {evs.slice(0, 3).map((e, j) => (
                    <View key={j} style={[s.dot, { backgroundColor: e.major ? c.accent : c.faint }, e.past && { opacity: 0.45 }]} />
                  ))}
                </View>
              </Pressable>
            );
          })}
        </View>
      </View>

      <Text style={s.section}>{selDate.getDate()} {AYLAR[selDate.getMonth()]} {GUNLER[selDate.getDay()]}</Text>
      {selEvents.length === 0 ? (
        <Text style={s.empty}>Bu gün için yayın yok.</Text>
      ) : (
        selEvents.map((e, i) => (
          <Pressable
            key={i}
            disabled={!e.item}
            onPress={() => e.item && onOpenItem(e.item.id)}
            style={({ pressed }) => [s.evCard, pressed && e.item && { opacity: 0.8 }]}
          >
            <View style={[s.evBar, { backgroundColor: e.major ? c.accent : c.faint }]} />
            <View style={{ flex: 1 }}>
              <Text style={s.evTitle}>{short(e.title)}</Text>
              <Text style={s.evMeta}>{e.past ? (e.item ? 'Açıklandı · özeti görmek için dokun' : 'Açıklandı') : '10:00 · açıklanacak'}</Text>
            </View>
            {!e.past && (
              <Pressable onPress={() => addToCalendar(e)} hitSlop={8} style={s.addBtn}>
                <IconCalendarPlus size={18} color={c.accent} />
              </Pressable>
            )}
            {e.past && e.item && <IconChevronRight size={18} color={c.faint} />}
          </Pressable>
        ))
      )}

      {upcomingWeek.length > 0 && (
        <>
          <Text style={s.section}>Yaklaşan yayınlar</Text>
          {upcomingWeek.map((e, i) => {
            const d = releaseAt(e.date);
            return (
              <Pressable key={i} style={s.upRow} onPress={() => { setSelected(e.date); setMonth(new Date(d.getFullYear(), d.getMonth(), 1)); }}>
                <View style={s.upDate}>
                  <Text style={s.upDay}>{d.getDate()}</Text>
                  <Text style={s.upMon}>{AYLAR[d.getMonth()].slice(0, 3)}</Text>
                </View>
                <Text style={[s.upTitle, e.major && { fontFamily: F.b }]} numberOfLines={1}>{short(e.title)}</Text>
                <Text style={s.upIn}>{countdown(d, now)}</Text>
              </Pressable>
            );
          })}
        </>
      )}
    </ScrollView>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    head: { paddingTop: 22, paddingBottom: 18 },
    title: { color: c.text, fontFamily: F.xb, fontSize: 32, letterSpacing: -0.8 },
    sub: { color: c.muted, fontFamily: F.m, fontSize: 14, marginTop: 4 },
    countCard: { flexDirection: 'row', backgroundColor: c.accent, borderRadius: 24, padding: 18, gap: 12 },
    countLabel: { color: c.onAccent, opacity: 0.8, fontFamily: F.sb, fontSize: 12 },
    countTitle: { color: c.onAccent, fontFamily: F.xb, fontSize: 20, lineHeight: 25, marginTop: 4, letterSpacing: -0.4 },
    countDate: { color: c.onAccent, opacity: 0.85, fontFamily: F.m, fontSize: 13, marginTop: 4 },
    countPill: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(255,255,255,0.18)', borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
    countPillText: { color: c.onAccent, fontFamily: F.b, fontSize: 13 },
    countAdd: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    countAddText: { color: c.onAccent, fontFamily: F.sb, fontSize: 12 },
    chips: { flexDirection: 'row', gap: 8, marginTop: 16, marginBottom: 12 },
    chip: { paddingVertical: 8, paddingHorizontal: 16, borderRadius: 999, backgroundColor: c.surface },
    chipActive: { backgroundColor: c.text },
    chipText: { color: c.text, fontFamily: F.sb, fontSize: 14 },
    chipTextActive: { color: c.bg },
    monthCard: { backgroundColor: c.surface, borderRadius: 24, padding: 14 },
    monthHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
    navBtn: { width: 34, height: 34, borderRadius: 17, backgroundColor: c.raised, alignItems: 'center', justifyContent: 'center' },
    monthTitle: { color: c.text, fontFamily: F.b, fontSize: 16 },
    weekRow: { flexDirection: 'row', marginBottom: 4 },
    weekDay: { width: `${100 / 7}%`, textAlign: 'center', color: c.faint, fontFamily: F.sb, fontSize: 11 },
    gridWrap: { flexDirection: 'row', flexWrap: 'wrap' },
    cell: { width: `${100 / 7}%`, alignItems: 'center', paddingVertical: 4, height: 50 },
    dayCircle: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
    dayNum: { color: c.text, fontFamily: F.sb, fontSize: 14 },
    dots: { flexDirection: 'row', gap: 3, marginTop: 3, height: 5 },
    dot: { width: 5, height: 5, borderRadius: 3 },
    section: { color: c.faint, fontFamily: F.b, fontSize: 12, textTransform: 'uppercase', letterSpacing: 0.6, marginTop: 24, marginBottom: 10 },
    empty: { color: c.muted, fontFamily: F.m, fontSize: 14 },
    evCard: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: c.surface, borderRadius: 18, padding: 14, marginBottom: 8 },
    evBar: { width: 4, alignSelf: 'stretch', borderRadius: 2 },
    evTitle: { color: c.text, fontFamily: F.b, fontSize: 15 },
    evMeta: { color: c.muted, fontFamily: F.m, fontSize: 12, marginTop: 3 },
    addBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: c.accentSoft, alignItems: 'center', justifyContent: 'center' },
    upRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.line },
    upDate: { width: 44, alignItems: 'center' },
    upDay: { color: c.text, fontFamily: F.xb, fontSize: 18 },
    upMon: { color: c.muted, fontFamily: F.sb, fontSize: 11 },
    upTitle: { flex: 1, color: c.text, fontFamily: F.m, fontSize: 15 },
    upIn: { color: c.accent, fontFamily: F.b, fontSize: 12 },
  });
