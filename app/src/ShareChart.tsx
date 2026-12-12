import { useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { captureRef } from 'react-native-view-shot';
import * as Sharing from 'expo-sharing';
import { MiniChart, type ChartData } from './Chart';
import { IconShare } from './Icons';
import { F, type Colors } from './theme';

// Grafiği (başlık ve kaynak satırıyla birlikte) resim olarak paylaşılabilir hale getirir.
export function ShareableChart({ chart, c, source, bg, defaultPeriod }: { chart: ChartData; c: Colors; source?: string; bg?: string; defaultPeriod?: string }) {
  const ref = useRef<View>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const share = async () => {
    setErr(null);
    setBusy(true);
    try {
      const uri = await captureRef(ref, { format: 'png', quality: 1, result: 'tmpfile' });
      await Sharing.shareAsync(uri, { mimeType: 'image/png', dialogTitle: chart.title });
    } catch (e: any) {
      setErr(e?.message ?? String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View>
      <View ref={ref} collapsable={false} style={{ backgroundColor: bg ?? c.raised, padding: 4 }}>
        <MiniChart chart={chart} c={c} defaultPeriod={defaultPeriod} />
        <Text style={[styles.src, { color: c.faint }]}>Veri Merkezi · {source ?? 'Kaynak: TCMB EVDS'}</Text>
      </View>
      <Pressable onPress={share} disabled={busy} hitSlop={8} style={({ pressed }) => [styles.btn, { backgroundColor: c.surface }, pressed && { opacity: 0.7 }]}>
        {busy ? <ActivityIndicator size="small" color={c.accent} /> : <IconShare size={16} color={c.text} />}
        <Text style={[styles.btnText, { color: c.text }]}>Grafiği paylaş</Text>
      </Pressable>
      {err && <Text style={[styles.src, { color: c.accent }]}>{err}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  src: { fontFamily: F.m, fontSize: 10, marginTop: 8 },
  btn: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', marginTop: 10, paddingVertical: 7, paddingHorizontal: 12, borderRadius: 999 },
  btnText: { fontFamily: F.sb, fontSize: 12 },
});
