import { useMemo, useState } from 'react';
import { LayoutAnimation, Modal, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import Constants from 'expo-constants';
import { SvgCard } from './SvgCard';
import { forRN, weeklySvg } from './cards';
import { IconBell, IconCalendar, IconChevronLeft, IconDoc, IconGlobe, IconPulse, IconSpark } from './Icons';
import { Zemin } from './Gecis';
import { F, type Colors } from './theme';

export type InboxEntry = {
  no: string; tur: 'alarm' | 'sabah' | 'ppk' | 'haftalik' | 'bulten' | 'karar' | 'revizyon'; baslik: string; metin?: string; zaman: string; tab?: string; veri?: any; id?: number;
  konu?: string; // bültenin tam adı
  ek?: { metin: string; liste?: string }[]; // aynı günkü geçmiş veri güncellemeleri
};

const AY = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];
const saat = (iso: string) => { const d = new Date(iso); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
function gunAdi(iso: string) {
  const d = new Date(iso), now = new Date();
  if (d.toDateString() === now.toDateString()) return 'Bugün';
  if (d.toDateString() === new Date(now.getTime() - 86400000).toDateString()) return 'Dün';
  return `${d.getDate()} ${AY[d.getMonth()]}`;
}

// Bültenin ilk grafiğinde son değer dönemin ucundaysa kısa not (izleyicideki uc_notu ile aynı kural)
export function ucNotu(x: { charts?: { title?: string; labels?: string[]; series: { data: (number | null)[] }[] }[] }): string {
  const ch = x.charts?.[0], v = (ch?.series?.[0]?.data ?? []).filter((n): n is number => typeof n === 'number');
  if (!ch || v.length < 18 || !(ch.labels ?? ['-']).every((l) => /^\d{4}-\d{2}$/.test(l))) return '';
  const ad = String(ch.title ?? '').replace(/\s*\(%\)/, '').split(',')[0].trim(), once = v.slice(0, -1), son = v[v.length - 1];
  const sure = v.length % 12 === 0 ? `${v.length / 12} yılın` : `${v.length} ayın`;
  return son > Math.max(...once) ? `${ad}: son ${sure} en yükseği` : son < Math.min(...once) ? `${ad}: son ${sure} en düşüğü` : '';
}

// Revizyon, aynı gün yayımlanan bültenine aitse ayrı satır olmaz; bültenin altına eklenir
const REVIZYON_BULTEN: Record<string, string> = {
  issizlik: 'İşgücü İstatistikleri', istihdam: 'İşgücü İstatistikleri', sanayi: 'Sanayi Üretim Endeksi', perakende: 'Ticaret Satış Hacim Endeksi', ufe: 'Yurt İçi Üretici Fiyat Endeksi', aylik_ufe: 'Yurt İçi Üretici Fiyat Endeksi',
  tufe: 'Tüketici Fiyat Endeksi', aylik_tufe: 'Tüketici Fiyat Endeksi', gsyh_yillik: 'Dönemsel Gayrisafi', gsyh_ceyrek: 'Dönemsel Gayrisafi', ekonomik_guven: 'Ekonomik Güven', tuketici_guven: 'Tüketici Güven', konut_satis: 'Konut ve İş Yeri',
};
export function revizyonBirlestir(l: InboxEntry[]): InboxEntry[] {
  const gun = (z: string) => new Date(z).toDateString(), ek = new Map<string, { metin: string; liste?: string }[]>();
  const kalan = l.filter((e) => {
    const ad = e.tur === 'revizyon' && e.veri?.liste ? REVIZYON_BULTEN[e.veri.id] : undefined;
    const b = ad && l.find((x) => x.tur === 'bulten' && x.konu?.startsWith(ad) && gun(x.zaman) === gun(e.zaman));
    if (!b) return true;
    ek.set(b.no, [...(ek.get(b.no) ?? []), { metin: `${e.baslik}. ${e.metin ?? ''}`.trim(), liste: e.veri.liste }]);
    return false;
  });
  return kalan.map((e) => (ek.has(e.no) ? { ...e, ek: ek.get(e.no) } : e));
}

const ICON = { alarm: IconBell, sabah: IconCalendar, ppk: IconPulse, haftalik: IconSpark, bulten: IconDoc, karar: IconGlobe, revizyon: IconPulse } as const;
const LABEL = { alarm: 'Alarm', sabah: 'Sabah özeti', ppk: 'PPK', haftalik: 'Haftalık özet', bulten: 'TÜİK bülteni', karar: 'Faiz kararı', revizyon: 'Geçmiş veri güncellemesi' } as const;
const ONEMLI = ['Tüketici Fiyat Endeksi', 'Dönemsel Gayrisafi Yurt İçi Hasıla', 'İşgücü İstatistikleri', 'Yurt İçi Üretici Fiyat Endeksi', 'Sanayi Üretim Endeksi'];
const onemli = (e: InboxEntry) => ['alarm', 'ppk', 'karar'].includes(e.tur) || (e.tur === 'bulten' && ONEMLI.some((o) => e.konu?.startsWith(o)));

export function InboxModal({
  visible, onClose, c, items, seen, loading, onRefresh, onOpen,
}: {
  visible: boolean; onClose: () => void; c: Colors; items: InboxEntry[]; seen: string; loading: boolean;
  onRefresh: () => void; onOpen: (e: InboxEntry) => void;
}) {
  const s = makeStyles(c);
  const [weekly, setWeekly] = useState<InboxEntry | null>(null);
  const [filter, setFilter] = useState<'all' | 'onemli' | 'bulten' | 'diger'>('all');
  const [acik, setAcik] = useState<string | null>(null);
  const gruplar = useMemo(() => {
    const l = items.filter((e) => filter === 'all' || (filter === 'onemli' ? onemli(e) : filter === 'bulten' ? e.tur === 'bulten' : e.tur !== 'bulten'));
    const g: { ad: string; l: InboxEntry[] }[] = [];
    for (const e of l) { const ad = gunAdi(e.zaman); if (g[g.length - 1]?.ad === ad) g[g.length - 1].l.push(e); else g.push({ ad, l: [e] }); }
    return g;
  }, [items, filter]);
  const acKapa = (no: string) => { LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut); setAcik(acik === no ? null : no); };
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={() => (weekly ? setWeekly(null) : onClose())}>
      <View style={[s.root, { paddingTop: Constants.statusBarHeight }]}>
        <Zemin c={c} />
        <View style={s.bar}>
          <Pressable style={s.circle} onPress={() => (weekly ? setWeekly(null) : onClose())} hitSlop={8} accessibilityLabel="Geri">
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
          <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 60 }}
            refreshControl={<RefreshControl refreshing={loading} onRefresh={onRefresh} colors={[c.accent]} tintColor={c.accent} />}>
            <Text style={s.title}>Bildirimler</Text>
            <View style={s.chips}>
              {([['all', 'Tümü'], ['onemli', 'Önemli'], ['bulten', 'Bültenler'], ['diger', 'Alarm ve özetler']] as const).map(([k, l]) => (
                <Pressable key={k} onPress={() => setFilter(k)} style={[s.chip, filter === k && s.chipOn]}>
                  <Text style={[s.chipText, filter === k && s.chipTextOn]}>{l}</Text>
                </Pressable>
              ))}
            </View>
            {gruplar.length === 0 && <Text style={s.empty}>Henüz bildirim yok.</Text>}
            {gruplar.map((g, gi) => (
              <View key={`${g.ad}${gi}`}>
                <Text style={s.gun}>{g.ad}</Text>
                <View style={s.kutu}>
                  {g.l.map((e, i) => {
                    const Icon = ICON[e.tur] ?? IconBell, unread = e.zaman > seen, one = onemli(e);
                    const liste = e.tur === 'revizyon' ? e.veri?.liste : e.ek?.map((x) => x.liste).filter(Boolean).join('\n');
                    return (
                      <View key={e.no} style={i > 0 && s.cizgi}>
                        <Pressable style={({ pressed }) => [s.row, pressed && { opacity: 0.75 }]}
                          onPress={() => (e.tur === 'haftalik' && e.veri ? setWeekly(e) : onOpen(e))}>
                          <View style={[s.icon, one && { backgroundColor: c.accentSoft }]}>
                            <Icon size={18} color={one ? c.accent : c.navy} />
                          </View>
                          <View style={{ flex: 1 }}>
                            <Text style={s.kind}>{LABEL[e.tur] ?? ''} · {saat(e.zaman)}</Text>
                            <Text style={[s.rowTitle, unread && { fontFamily: F.xb }]}>{e.baslik}</Text>
                            {!!e.metin && <Text style={s.rowText} numberOfLines={4}>{e.metin}</Text>}
                            {e.ek?.map((x, k) => <Text key={k} style={[s.rowText, { marginTop: 6 }]}>{x.metin}</Text>)}
                          </View>
                          {unread && <View style={s.dot} />}
                        </Pressable>
                        {!!liste && (
                          <View style={{ paddingLeft: 50, paddingBottom: 14 }}>
                            <Pressable onPress={() => acKapa(e.no)} hitSlop={10} style={{ alignSelf: 'flex-start' }}><Text style={s.link}>{acik === e.no ? 'Gizle' : 'Değişen dönemleri göster'}</Text></Pressable>
                            {acik === e.no && <Text style={[s.rowText, { marginTop: 8 }]}>{liste}</Text>}
                          </View>
                        )}
                      </View>
                    );
                  })}
                </View>
              </View>
            ))}
          </ScrollView>
        )}
      </View>
    </Modal>
  );
}

const makeStyles = (c: Colors) => StyleSheet.create({
  root: { flex: 1, backgroundColor: c.bg },
  bar: { flexDirection: 'row', paddingHorizontal: 16, paddingTop: 8, paddingBottom: 8 },
  circle: { width: 42, height: 42, borderRadius: 21, backgroundColor: c.surface, boxShadow: c.golge, alignItems: 'center', justifyContent: 'center' },
  title: { color: c.text, fontFamily: F.xb, fontSize: 30, letterSpacing: -0.6, marginTop: 4 },
  sub: { color: c.muted, fontFamily: F.m, fontSize: 14, marginTop: 4 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 },
  chip: { paddingVertical: 8, paddingHorizontal: 14, borderRadius: 999, backgroundColor: c.surface, boxShadow: c.golge },
  chipOn: { backgroundColor: c.navyFill },
  chipText: { color: c.text, fontFamily: F.sb, fontSize: 13 },
  chipTextOn: { color: c.onAccent },
  empty: { color: c.muted, fontFamily: F.m, fontSize: 15, marginTop: 30, textAlign: 'center' },
  gun: { color: c.muted, fontFamily: F.b, fontSize: 14, marginTop: 22, marginBottom: 8, marginLeft: 4 },
  kutu: { backgroundColor: c.surface, boxShadow: c.golge, borderRadius: 24, paddingHorizontal: 14 },
  cizgi: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.line },
  row: { flexDirection: 'row', gap: 12, paddingVertical: 14, alignItems: 'flex-start' },
  icon: { width: 38, height: 38, borderRadius: 14, backgroundColor: c.navySoft, alignItems: 'center', justifyContent: 'center' },
  kind: { color: c.muted, fontFamily: F.sb, fontSize: 12 },
  rowTitle: { color: c.text, fontFamily: F.b, fontSize: 15.5, lineHeight: 21, marginTop: 2 },
  rowText: { color: c.muted, fontFamily: F.m, fontSize: 13, lineHeight: 18, marginTop: 3 },
  link: { color: c.accent, fontFamily: F.b, fontSize: 13 },
  dot: { width: 9, height: 9, borderRadius: 5, backgroundColor: c.accent, marginTop: 6 },
});
