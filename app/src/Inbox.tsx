import { useMemo, useState } from 'react';
import { Modal, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import Constants from 'expo-constants';
import { SvgCard } from './SvgCard';
import { forRN, weeklySvg } from './cards';
import { IconBell, IconCalendar, IconChevronLeft, IconDoc, IconGlobe, IconPulse, IconSpark } from './Icons';
import { F, type Colors } from './theme';

export type InboxEntry = { no: string; tur: 'alarm' | 'sabah' | 'ppk' | 'haftalik' | 'bulten' | 'karar' | 'revizyon'; baslik: string; metin?: string; zaman: string; tab?: string; veri?: any; id?: number };

const AY = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];
function when(iso: string) {
  const d = new Date(iso);
  const now = new Date();
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  if (d.toDateString() === now.toDateString()) return `Bugün ${hm}`;
  const y = new Date(now.getTime() - 86400000);
  if (d.toDateString() === y.toDateString()) return `Dün ${hm}`;
  return `${d.getDate()} ${AY[d.getMonth()]} ${hm}`;
}

const ICON = { alarm: IconBell, sabah: IconCalendar, ppk: IconPulse, haftalik: IconSpark, bulten: IconDoc, karar: IconGlobe, revizyon: IconPulse } as const;
const LABEL = { alarm: 'Alarm', sabah: 'Sabah özeti', ppk: 'PPK', haftalik: 'Haftalık özet', bulten: 'TÜİK bülteni', karar: 'Faiz kararı', revizyon: 'Revizyon' } as const;

export function InboxModal({
  visible, onClose, c, items, seen, loading, onRefresh, onOpen,
}: {
  visible: boolean; onClose: () => void; c: Colors; items: InboxEntry[]; seen: string; loading: boolean;
  onRefresh: () => void; onOpen: (e: InboxEntry) => void;
}) {
  const s = makeStyles(c);
  const [weekly, setWeekly] = useState<InboxEntry | null>(null);
  const [filter, setFilter] = useState<'all' | 'bulten' | 'diger'>('all');
  const shown = useMemo(() => items.filter((e) => filter === 'all' || (filter === 'bulten' ? e.tur === 'bulten' : e.tur !== 'bulten')), [items, filter]);
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={() => (weekly ? setWeekly(null) : onClose())}>
      <View style={[s.root, { paddingTop: Constants.statusBarHeight }]}>
        <View style={s.bar}>
          <Pressable style={s.circle} onPress={() => (weekly ? setWeekly(null) : onClose())} hitSlop={8}>
            <IconChevronLeft size={22} color={c.text} />
          </Pressable>
        </View>
        {weekly ? (
          <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 40 }}>
            <Text style={s.title}>Haftalık özet</Text>
            <Text style={s.sub}>{weekly.metin}</Text>
            <View style={{ marginTop: 16 }}>
              <SvgCard xml={forRN(weeklySvg(weekly.veri))} ratio={1350 / 1080} c={c} title="Haftalık özet" label="Özeti paylaş" />
            </View>
          </ScrollView>
        ) : (
          <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 40 }}
            refreshControl={<RefreshControl refreshing={loading} onRefresh={onRefresh} colors={[c.accent]} tintColor={c.accent} />}>
            <Text style={s.title}>Bildirimler</Text>
            <Text style={s.sub}>Bültenler, alarmlar, PPK kararları ve özetler</Text>
            <View style={s.chips}>
              {([['all', 'Tümü'], ['bulten', 'Bültenler'], ['diger', 'Alarm ve özetler']] as const).map(([k, l]) => (
                <Pressable key={k} onPress={() => setFilter(k)} style={[s.chip, filter === k && s.chipOn]}>
                  <Text style={[s.chipText, filter === k && s.chipTextOn]}>{l}</Text>
                </Pressable>
              ))}
            </View>
            {shown.length === 0 && <Text style={s.empty}>Henüz bildirim yok.</Text>}
            {shown.map((e) => {
              const Icon = ICON[e.tur] ?? IconBell;
              const unread = e.zaman > seen;
              return (
                <Pressable key={e.no} style={({ pressed }) => [s.row, pressed && { opacity: 0.75 }]}
                  onPress={() => (e.tur === 'haftalik' && e.veri ? setWeekly(e) : onOpen(e))}>
                  <View style={[s.icon, e.tur === 'alarm' || e.tur === 'ppk' ? { backgroundColor: c.accentSoft } : null]}>
                    <Icon size={18} color={e.tur === 'alarm' || e.tur === 'ppk' ? c.accent : c.text} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <Text style={s.kind}>{LABEL[e.tur] ?? ''}</Text>
                      <Text style={s.time}>· {when(e.zaman)}</Text>
                    </View>
                    <Text style={[s.rowTitle, unread && { fontFamily: F.xb }]} numberOfLines={2}>{e.baslik}</Text>
                    {!!e.metin && <Text style={s.rowText} numberOfLines={3}>{e.metin}</Text>}
                  </View>
                  {unread && <View style={s.dot} />}
                </Pressable>
              );
            })}
          </ScrollView>
        )}
      </View>
    </Modal>
  );
}

const makeStyles = (c: Colors) => StyleSheet.create({
  root: { flex: 1, backgroundColor: c.bg },
  bar: { flexDirection: 'row', paddingHorizontal: 16, paddingTop: 8, paddingBottom: 8 },
  circle: { width: 42, height: 42, borderRadius: 21, backgroundColor: c.surface, alignItems: 'center', justifyContent: 'center' },
  title: { color: c.text, fontFamily: F.xb, fontSize: 30, letterSpacing: -0.6, marginTop: 4 },
  sub: { color: c.muted, fontFamily: F.m, fontSize: 14, marginTop: 4 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 16, marginBottom: 8 },
  chip: { paddingVertical: 8, paddingHorizontal: 14, borderRadius: 999, backgroundColor: c.surface },
  chipOn: { backgroundColor: c.text },
  chipText: { color: c.text, fontFamily: F.sb, fontSize: 13 },
  chipTextOn: { color: c.bg },
  empty: { color: c.muted, fontFamily: F.m, fontSize: 15, marginTop: 30, textAlign: 'center' },
  row: { flexDirection: 'row', gap: 12, paddingVertical: 14, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.line, alignItems: 'flex-start' },
  icon: { width: 38, height: 38, borderRadius: 19, backgroundColor: c.surface, alignItems: 'center', justifyContent: 'center' },
  kind: { color: c.muted, fontFamily: F.sb, fontSize: 12 },
  time: { color: c.faint, fontFamily: F.m, fontSize: 12 },
  rowTitle: { color: c.text, fontFamily: F.b, fontSize: 15, marginTop: 2 },
  rowText: { color: c.muted, fontFamily: F.m, fontSize: 13, lineHeight: 18, marginTop: 2 },
  dot: { width: 9, height: 9, borderRadius: 5, backgroundColor: c.accent, marginTop: 6 },
});
