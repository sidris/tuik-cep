// Merkez bankası faiz kararı metinleri (TCMB, Fed, ECB): liste ve detay
import { useCallback, useEffect, useState, type ReactElement } from 'react';
import { ActivityIndicator, FlatList, Linking, Modal, Pressable, RefreshControl, ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { IconChevronLeft, IconShare, IconSpark } from './Icons';
import { Zemin } from './Gecis';
import { F, type Colors } from './theme';
import { basliklar } from './kimlik';

const BASE: string = (Constants.expoConfig?.extra?.chatUrl ?? '').replace(/\/chat$/, '');
const K_KARAR = 'kararlar-cache-v1';

export type Karar = {
  id: string; banka: 'TCMB' | 'Fed' | 'ECB'; ad: string; tarih: string | null; url: string; dil: 'tr' | 'en';
  baslik: string; faiz?: string; yon?: 'indirim' | 'artis' | 'sabit' | null; ozet: string;
  one_cikanlar: string[]; degisen_ifadeler: { once: string; simdi: string }[];
  metin?: string; metin_uzunluk?: number; fark_sayisi?: { eklenen: number; cikan: number }; hata?: string;
};

const AY = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
const tarihYaz = (t: string | null) => { if (!t) return ''; const [y, m, d] = t.split('-').map(Number); return `${d} ${AY[m - 1]} ${y}`; };
const YON = { indirim: { l: 'İndirim', c: '#2F6FD0' }, artis: { l: 'Artış', c: '#D50032' }, sabit: { l: 'Sabit', c: '#6E737B' } } as const;
const BANKA_RENK = { TCMB: '#D50032', Fed: '#1F3A68', ECB: '#2B5DAA' } as const;

export function KararList({ c, token, header, openId, onOpened }: {
  c: Colors; token: string | null; header: ReactElement; openId?: string | null; onOpened?: () => void;
}) {
  const s = makeStyles(c);
  const [list, setList] = useState<Karar[]>([]);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | 'TCMB' | 'Fed' | 'ECB'>('all');
  const [open, setOpen] = useState<Karar | null>(null);
  const [full, setFull] = useState(false);

  const load = useCallback(async () => {
    if (!token || !BASE) { setErr('Bu cihaz henüz kayıtlı değil.'); return; }
    setLoading(true); setErr(null);
    try {
      const r = await fetch(`${BASE}/kararlar`, { headers: basliklar(token) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const j = await r.json();
      setList(j.kararlar ?? []);
      AsyncStorage.setItem(K_KARAR, JSON.stringify(j.kararlar ?? [])).catch(() => {});
    } catch (e: any) {
      setErr(`Kararlar alınamadı: ${e?.message ?? e}`);
    } finally { setLoading(false); }
  }, [token]);

  const openOne = useCallback(async (k: Karar) => {
    setOpen(k); setFull(false);
    if (k.metin || !token) return;
    try {
      const r = await fetch(`${BASE}/kararlar?id=${encodeURIComponent(k.id)}`, { headers: basliklar(token) });
      if (r.ok) setOpen(await r.json());
    } catch {}
  }, [token]);

  useEffect(() => {
    AsyncStorage.getItem(K_KARAR).then((v) => { if (v) setList(JSON.parse(v)); }).catch(() => {});
    load();
  }, [load]);

  // Bildirimden açılış
  useEffect(() => {
    if (!openId) return;
    const k = list.find((x) => x.id === openId);
    openOne(k ?? ({ id: openId } as Karar)).then(() => onOpened?.());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openId]);

  const shown = filter === 'all' ? list : list.filter((k) => k.banka === filter);

  const paylas = (k: Karar) => {
    const satir = [`${k.ad} kararı — ${tarihYaz(k.tarih)}`, k.baslik, '', k.ozet];
    if (k.one_cikanlar?.length) satir.push('', ...k.one_cikanlar.map((x) => `• ${x}`));
    if (k.degisen_ifadeler?.length) satir.push('', 'Önceki metne göre değişenler:', ...k.degisen_ifadeler.map((x) => `• ${x.once} → ${x.simdi}`));
    satir.push('', `Kaynak: ${k.url}`);
    Share.share({ message: satir.join('\n') }).catch(() => {});
  };

  return (
    <>
      <FlatList
        data={shown}
        keyExtractor={(k) => k.id}
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 24 }}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={load} colors={[c.accent]} tintColor={c.accent} />}
        ListHeaderComponent={
          <>
            {header}
            <View style={s.chips}>
              {(['all', 'TCMB', 'Fed', 'ECB'] as const).map((k) => (
                <Pressable key={k} onPress={() => setFilter(k)} style={[s.chip, filter === k && s.chipOn]}>
                  <Text style={[s.chipText, filter === k && s.chipTextOn]}>{k === 'all' ? 'Tümü' : k}</Text>
                </Pressable>
              ))}
            </View>
            {err && <Text style={s.err}>{err}</Text>}
          </>
        }
        ListEmptyComponent={loading ? <ActivityIndicator style={{ marginTop: 40 }} color={c.accent} /> : (
          <Text style={s.empty}>Henüz kayıtlı karar yok. Karar günlerinde metin açıklanınca burada görünür.</Text>
        )}
        renderItem={({ item: k }) => {
          const y = k.yon ? YON[k.yon] : null;
          return (
            <Pressable style={({ pressed }) => [s.card, pressed && { opacity: 0.8 }]} onPress={() => openOne(k)}>
              <View style={s.row}>
                <View style={[s.bank, { backgroundColor: BANKA_RENK[k.banka] }]}><Text style={s.bankText}>{k.banka}</Text></View>
                <Text style={s.kicker}>{tarihYaz(k.tarih)}</Text>
                <View style={{ flex: 1 }} />
                {y && <Text style={[s.yon, { color: y.c, borderColor: y.c }]}>{y.l}{k.faiz ? ` · ${k.faiz}` : ''}</Text>}
              </View>
              <Text style={s.title}>{k.baslik}</Text>
              <Text style={s.body} numberOfLines={3}>{k.ozet}</Text>
              {!!k.degisen_ifadeler?.length && <Text style={s.diffBadge}>{k.degisen_ifadeler.length} ifade değişti</Text>}
            </Pressable>
          );
        }}
      />

      <Modal visible={!!open} animationType="slide" onRequestClose={() => setOpen(null)}>
        {open && (
          <View style={[s.root, { paddingTop: Constants.statusBarHeight }]}>
            <Zemin c={c} />
            <View style={s.bar}>
              <Pressable style={s.circle} onPress={() => setOpen(null)} hitSlop={8}><IconChevronLeft size={22} color={c.text} /></Pressable>
              <Text style={s.barTitle} numberOfLines={1}>{open.ad ?? 'Karar'}</Text>
              <Pressable style={s.circle} onPress={() => paylas(open)} hitSlop={8}><IconShare size={20} color={c.text} /></Pressable>
            </View>
            <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 40 }}>
              <Text style={s.kicker}>{tarihYaz(open.tarih)}</Text>
              <Text style={s.bigTitle}>{open.baslik ?? ''}</Text>
              {!!open.ozet && <Text style={s.lead}>{open.ozet}</Text>}
              <View style={s.aiNote}><IconSpark size={12} color={c.navy} stroke={2} /><Text style={s.aiNoteText}>Özet ve çeviri YZ ile üretildi; esas metin aşağıda.</Text></View>

              {!!open.one_cikanlar?.length && (
                <>
                  <Text style={s.section}>Öne çıkanlar</Text>
                  {open.one_cikanlar.map((x, i) => <View key={i} style={s.bullet}><View style={s.dot} /><Text style={s.bulletText}>{x}</Text></View>)}
                </>
              )}

              {!!open.degisen_ifadeler?.length && (
                <>
                  <Text style={s.section}>Önceki karar metnine göre değişen ifadeler</Text>
                  {open.degisen_ifadeler.map((x, i) => (
                    <View key={i} style={s.diff}>
                      <Text style={s.diffLabel}>Önce</Text>
                      <Text style={[s.diffText, { textDecorationLine: 'line-through', color: c.muted }]}>{x.once}</Text>
                      <Text style={[s.diffLabel, { color: c.accent, marginTop: 8 }]}>Şimdi</Text>
                      <Text style={s.diffText}>{x.simdi}</Text>
                    </View>
                  ))}
                  {open.fark_sayisi && <Text style={s.small}>Metinde {open.fark_sayisi.eklenen} cümle eklendi, {open.fark_sayisi.cikan} cümle çıkarıldı.</Text>}
                </>
              )}

              <Text style={s.section}>Karar metni{open.dil === 'en' ? ' (İngilizce, orijinal)' : ''}</Text>
              {open.metin ? (
                <>
                  <Text style={s.fullText} numberOfLines={full ? undefined : 14}>{open.metin}</Text>
                  <Pressable onPress={() => setFull(!full)} hitSlop={6}><Text style={s.link}>{full ? 'Kısalt' : 'Tamamını göster'}</Text></Pressable>
                </>
              ) : <ActivityIndicator color={c.accent} style={{ marginTop: 12 }} />}
              {!!open.url && (
                <Pressable style={({ pressed }) => [s.btn, pressed && { opacity: 0.8 }]} onPress={() => Linking.openURL(open.url)}>
                  <Text style={s.btnText}>Kaynakta aç</Text>
                </Pressable>
              )}
            </ScrollView>
          </View>
        )}
      </Modal>
    </>
  );
}

function makeStyles(c: Colors) {
  return StyleSheet.create({
    chips: { flexDirection: 'row', gap: 8, marginBottom: 14, flexWrap: 'wrap' },
    chip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 18, backgroundColor: c.surface, boxShadow: c.golge },
    chipOn: { backgroundColor: c.navyFill },
    chipText: { color: c.text, fontFamily: F.sb, fontSize: 13 },
    chipTextOn: { color: c.onAccent },
    err: { color: c.accent, fontFamily: F.m, fontSize: 13, marginBottom: 12 },
    empty: { color: c.muted, fontFamily: F.m, fontSize: 14, textAlign: 'center', marginTop: 40, lineHeight: 20 },
    card: { backgroundColor: c.card, borderRadius: 20, padding: 18, marginBottom: 12 },
    row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    bank: { borderRadius: 7, paddingHorizontal: 7, paddingVertical: 2 },
    bankText: { color: '#FFFFFF', fontFamily: F.xb, fontSize: 11 },
    kicker: { color: c.muted, fontFamily: F.sb, fontSize: 12.5 },
    yon: { fontFamily: F.b, fontSize: 11, borderWidth: 1, borderRadius: 8, paddingHorizontal: 6, paddingVertical: 1 },
    title: { color: c.text, fontFamily: F.xb, fontSize: 17, lineHeight: 23, marginTop: 10 },
    body: { color: c.muted, fontFamily: F.m, fontSize: 14, lineHeight: 20, marginTop: 6 },
    diffBadge: { color: c.navy, fontFamily: F.b, fontSize: 12, marginTop: 10 },
    root: { flex: 1, backgroundColor: c.bg },
    bar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 8, gap: 10 },
    circle: { width: 40, height: 40, borderRadius: 20, backgroundColor: c.surface, boxShadow: c.golge, alignItems: 'center', justifyContent: 'center' },
    barTitle: { flex: 1, color: c.text, fontFamily: F.b, fontSize: 16, textAlign: 'center' },
    bigTitle: { color: c.text, fontFamily: F.xb, fontSize: 23, lineHeight: 30, marginTop: 6 },
    lead: { color: c.text, fontFamily: F.m, fontSize: 15.5, lineHeight: 23, marginTop: 12 },
    aiNote: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 10 },
    aiNoteText: { color: c.faint, fontFamily: F.m, fontSize: 12 },
    section: { color: c.text, fontFamily: F.xb, fontSize: 15, marginTop: 24, marginBottom: 10 },
    bullet: { flexDirection: 'row', gap: 10, marginBottom: 8 },
    dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: c.navy, marginTop: 8 },
    bulletText: { flex: 1, color: c.text, fontFamily: F.m, fontSize: 14.5, lineHeight: 21 },
    diff: { backgroundColor: c.surface, boxShadow: c.golge, borderRadius: 14, padding: 14, marginBottom: 10 },
    diffLabel: { color: c.faint, fontFamily: F.b, fontSize: 11, letterSpacing: 0.5 },
    diffText: { color: c.text, fontFamily: F.m, fontSize: 14, lineHeight: 20, marginTop: 2 },
    small: { color: c.faint, fontFamily: F.m, fontSize: 12, marginTop: 2 },
    fullText: { color: c.text, fontFamily: F.r, fontSize: 14, lineHeight: 21 },
    link: { color: c.navy, fontFamily: F.b, fontSize: 13.5, marginTop: 8 },
    btn: { marginTop: 22, backgroundColor: c.navyFill, borderRadius: 16, paddingVertical: 14, alignItems: 'center' },
    btnText: { color: c.onAccent, fontFamily: F.b, fontSize: 15 },
  });
}
