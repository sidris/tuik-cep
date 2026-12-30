import { useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { captureRef } from 'react-native-view-shot';
import * as Sharing from 'expo-sharing';
import { IconShare } from './Icons';
import { F, type Colors } from './theme';

// SVG şablonundan çizilen paylaşılabilir görsel (veri kartı, haftalık özet)
export function SvgCard({ xml, ratio, c, title, label = 'Kartı paylaş' }: { xml: string; ratio: number; c: Colors; title: string; label?: string }) {
  const ref = useRef<View>(null);
  const [w, setW] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const share = async () => {
    setBusy(true); setErr(null);
    try {
      const uri = await captureRef(ref, { format: 'png', quality: 1, result: 'tmpfile', width: 1080 });
      await Sharing.shareAsync(uri, { mimeType: 'image/png', dialogTitle: title });
    } catch (e: any) {
      setErr(e?.message ?? String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <View>
      <View ref={ref} collapsable={false} onLayout={(e) => setW(e.nativeEvent.layout.width)}
        style={{ borderRadius: 18, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth, borderColor: c.line, backgroundColor: '#fff' }}>
        {w > 0 && <SvgXml xml={xml} width={w} height={w * ratio} />}
      </View>
      <Pressable onPress={share} disabled={busy} hitSlop={8} style={({ pressed }) => [st.btn, { backgroundColor: c.surface, boxShadow: c.golge }, pressed && { opacity: 0.7 }]}>
        {busy ? <ActivityIndicator size="small" color={c.accent} /> : <IconShare size={16} color={c.text} />}
        <Text style={[st.btnText, { color: c.text }]}>{label}</Text>
      </Pressable>
      {err && <Text style={{ color: c.accent, fontFamily: F.m, fontSize: 12, marginTop: 6 }}>{err}</Text>}
    </View>
  );
}

const st = StyleSheet.create({
  btn: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', marginTop: 10, paddingVertical: 8, paddingHorizontal: 14, borderRadius: 999 },
  btnText: { fontFamily: F.sb, fontSize: 13 },
});
