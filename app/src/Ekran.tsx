// Tam ekran araç sayfalarının ortak kabuğu ve ortak stiller
import { type ReactNode } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Constants from 'expo-constants';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { IconChevronLeft } from './Icons';
import { Zemin } from './Gecis';
import { F, type Colors } from './theme';

export const MAVI = '#2F6FD0';

export function Ekran({ c, visible, onClose, baslik, alt, children }: { c: Colors; visible: boolean; onClose: () => void; baslik: string; alt?: string; children: ReactNode }) {
  const s = ortak(c), inset = useSafeAreaInsets();
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: Constants.statusBarHeight }}>
        <Zemin c={c} />
        <View style={{ paddingHorizontal: 16, paddingVertical: 8, flexDirection: 'row' }}>
          <Pressable style={s.daire} onPress={onClose} hitSlop={8} accessibilityLabel="Geri"><IconChevronLeft size={22} color={c.text} /></Pressable>
        </View>
        <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 40 + inset.bottom }} keyboardShouldPersistTaps="handled">
          <Text style={s.baslik}>{baslik}</Text>
          {!!alt && <Text style={s.alt}>{alt}</Text>}
          {children}
        </ScrollView>
      </View>
    </Modal>
  );
}

export function Durum({ c, busy, err, onRetry, metin }: { c: Colors; busy: boolean; err: string | null; onRetry?: () => void; metin?: string }) {
  const s = ortak(c);
  if (busy) return <View style={{ alignItems: 'center', marginVertical: 40, gap: 10 }}><ActivityIndicator color={c.accent} />{!!metin && <Text style={s.kucuk}>{metin}</Text>}</View>;
  if (!err) return null;
  return (
    <View style={{ marginTop: 14 }}>
      <Text style={s.hata}>{err}</Text>
      {onRetry && <Pressable onPress={onRetry} style={[s.cip, { alignSelf: 'flex-start', marginTop: 10 }]}><Text style={s.cipYazi}>Tekrar dene</Text></Pressable>}
    </View>
  );
}

export const ortak = (c: Colors) => StyleSheet.create({
  daire: { width: 42, height: 42, borderRadius: 21, backgroundColor: c.surface, boxShadow: c.golge, alignItems: 'center', justifyContent: 'center' },
  baslik: { color: c.text, fontFamily: F.xb, fontSize: 28, letterSpacing: -0.6, marginTop: 8 },
  alt: { color: c.muted, fontFamily: F.m, fontSize: 14, lineHeight: 20, marginTop: 4, marginBottom: 14 },
  bolum: { color: c.text, fontFamily: F.b, fontSize: 17, marginTop: 24, marginBottom: 10 },
  panel: { backgroundColor: c.surface, boxShadow: c.golge, borderRadius: 22, padding: 16, marginBottom: 10 },
  kirmizi: { backgroundColor: c.gecis1, borderRadius: 22, padding: 18, marginBottom: 10 },
  ad: { color: c.text, fontFamily: F.sb, fontSize: 14 },
  govde: { color: c.text, fontFamily: F.m, fontSize: 14.5, lineHeight: 21 },
  kucuk: { color: c.muted, fontFamily: F.m, fontSize: 12, lineHeight: 17 },
  deger: { color: c.text, fontFamily: F.xb, fontSize: 17, fontVariant: ['tabular-nums'] },
  buyuk: { color: c.text, fontFamily: F.xb, fontSize: 34, letterSpacing: -0.8, fontVariant: ['tabular-nums'] },
  satir: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.line },
  cip: { backgroundColor: c.surface, boxShadow: c.golge, borderRadius: 999, paddingVertical: 9, paddingHorizontal: 14 },
  cipAcik: { backgroundColor: c.navyFill },
  cipYazi: { color: c.text, fontFamily: F.sb, fontSize: 13 },
  cipYaziAcik: { color: c.onAccent },
  giris: { flex: 1, backgroundColor: c.surface, boxShadow: c.golge, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 11, color: c.text, fontFamily: F.sb, fontSize: 16 },
  dugme: { backgroundColor: c.navyFill, borderRadius: 14, paddingHorizontal: 18, justifyContent: 'center', minHeight: 44 },
  dugmeYazi: { color: '#FFFFFF', fontFamily: F.b, fontSize: 14, textAlign: 'center' },
  hata: { color: c.accent, fontFamily: F.m, fontSize: 14, lineHeight: 20 },
  not: { color: c.muted, fontFamily: F.m, fontSize: 12, lineHeight: 18, marginTop: 14 },
});
