import { useRef, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { captureRef } from 'react-native-view-shot';
import * as Sharing from 'expo-sharing';
import { File, Paths } from 'expo-file-system';
import { MiniChart, type ChartData, type ChartEvents } from './Chart';
import { IconClose, IconShare } from './Icons';
import { F, type Colors } from './theme';

let orientation: any = null;
const getOrientation = () => {
  try { orientation = orientation ?? require('expo-screen-orientation'); } catch { orientation = null; }
  return orientation;
};

// Seriyi Excel'in açabileceği CSV'ye çevirir (noktalı virgül ayraçlı, Türkçe ondalık)
export function chartCsv(chart: ChartData, title: string, source?: string) {
  const dates = chart.dates && chart.dates.length === chart.labels.length ? chart.dates : chart.labels;
  const head = ['Tarih', ...chart.series.map((s, i) => `${s.label}${(i === 1 && chart.eksen2 ? chart.birim2 : chart.birim) ? ` (${i === 1 && chart.eksen2 ? chart.birim2 : chart.birim})` : ''}`)];
  const esc = (v: string) => (/[;"\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const rows = dates.map((d, i) => [d, ...chart.series.map((s) => (s.data[i] == null ? '' : String(s.data[i]).replace('.', ',')))]);
  const meta = [
    `# Veri Merkezi · ${title}`,
    `# ${source ?? 'Kaynak: TCMB EVDS'}`,
    `# Oluşturma: ${new Date().toLocaleString('tr-TR')}`,
  ];
  return '﻿' + [...meta, head.map(esc).join(';'), ...rows.map((r) => r.map(esc).join(';'))].join('\r\n');
}

async function shareCsv(chart: ChartData, title: string, source?: string) {
  const name = `${(title || 'veri').replace(/[^\p{L}\p{N}]+/gu, '_').slice(0, 40)}_${new Date().toISOString().slice(0, 10)}.csv`;
  const f = new File(Paths.cache, name);
  try { f.create({ overwrite: true }); } catch {}
  f.write(chartCsv(chart, title, source));
  await Sharing.shareAsync(f.uri, { mimeType: 'text/csv', dialogTitle: title, UTI: 'public.comma-separated-values-text' });
}

// Grafiği (başlık ve kaynak satırıyla birlikte) resim olarak paylaşılabilir hale getirir.
// tools: gelişmiş dönemler ve araçlar, tam ekran ve CSV.
export function ShareableChart({
  chart, c, source, bg, defaultPeriod, tools = false, events, title,
}: { chart: ChartData; c: Colors; source?: string; bg?: string; defaultPeriod?: string; tools?: boolean; events?: ChartEvents; title?: string }) {
  const ref = useRef<View>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [full, setFull] = useState(false);
  const { width, height } = useWindowDimensions();
  const name = title || chart.title || 'Grafik';

  const share = async () => {
    setErr(null);
    setBusy(true);
    try {
      const uri = await captureRef(ref, { format: 'png', quality: 1, result: 'tmpfile' });
      await Sharing.shareAsync(uri, { mimeType: 'image/png', dialogTitle: name });
    } catch (e: any) {
      setErr(e?.message ?? String(e));
    } finally {
      setBusy(false);
    }
  };
  const csv = async () => {
    setErr(null);
    try { await shareCsv(chart, name, source); } catch (e: any) { setErr(e?.message ?? String(e)); }
  };
  const openFull = async () => {
    setFull(true);
    const o = getOrientation();
    try { await o?.lockAsync(o.OrientationLock.LANDSCAPE); } catch {}
  };
  const closeFull = async () => {
    const o = getOrientation();
    try { await o?.lockAsync(o.OrientationLock.PORTRAIT_UP); } catch {}
    setFull(false);
  };

  return (
    <View>
      <View ref={ref} collapsable={false} style={{ backgroundColor: bg ?? c.surface, padding: 4 }}>
        <MiniChart chart={chart} c={c} defaultPeriod={defaultPeriod} tools={tools} events={events} height={tools ? 200 : 170} />
        <Text style={[styles.src, { color: c.faint }]}>Veri Merkezi · {source ?? 'Kaynak: TCMB EVDS'}</Text>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        <Pressable onPress={share} disabled={busy} hitSlop={8} style={({ pressed }) => [styles.btn, { backgroundColor: c.raised }, pressed && { opacity: 0.7 }]}>
          {busy ? <ActivityIndicator size="small" color={c.accent} /> : <IconShare size={16} color={c.text} />}
          <Text style={[styles.btnText, { color: c.text }]}>Paylaş</Text>
        </Pressable>
        {tools && (
          <>
            <Pressable onPress={openFull} hitSlop={8} style={({ pressed }) => [styles.btn, { backgroundColor: c.raised }, pressed && { opacity: 0.7 }]}>
              <Text style={[styles.btnText, { color: c.text }]}>⤢ Tam ekran</Text>
            </Pressable>
            <Pressable onPress={csv} hitSlop={8} style={({ pressed }) => [styles.btn, { backgroundColor: c.raised }, pressed && { opacity: 0.7 }]}>
              <Text style={[styles.btnText, { color: c.text }]}>Excel / CSV</Text>
            </Pressable>
          </>
        )}
      </View>
      {err && <Text style={[styles.src, { color: c.accent }]}>{err}</Text>}

      <Modal visible={full} animationType="fade" onRequestClose={closeFull} supportedOrientations={['landscape', 'portrait']}>
        <View style={{ flex: 1, backgroundColor: c.surface, paddingHorizontal: 24, paddingTop: 12 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 4 }}>
            <Text style={{ flex: 1, color: c.text, fontFamily: F.b, fontSize: 15 }} numberOfLines={1}>{name}</Text>
            <Pressable onPress={closeFull} hitSlop={10} style={[styles.close, { backgroundColor: c.surface, boxShadow: c.golge }]}>
              <IconClose size={18} color={c.text} />
            </Pressable>
          </View>
          <ScrollView>
            <MiniChart chart={chart} c={c} defaultPeriod={defaultPeriod} tools={tools} events={events} height={Math.max(180, Math.min(width, height) - 150)} />
            <Text style={[styles.src, { color: c.faint }]}>Veri Merkezi · {source ?? 'Kaynak: TCMB EVDS'}</Text>
          </ScrollView>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  src: { fontFamily: F.m, fontSize: 10, marginTop: 8 },
  btn: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', marginTop: 10, paddingVertical: 7, paddingHorizontal: 12, borderRadius: 999 },
  btnText: { fontFamily: F.sb, fontSize: 12 },
  close: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
});
