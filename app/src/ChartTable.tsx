import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { F, type Colors } from './theme';

type Tablo = { basliklar: string[]; satirlar: string[][]; not?: string };

// Yanıt grafiğinin altındaki veri tablosu (en yeni üstte); uzun tablolar açılıp kapanır
export function ChartTable({ t, c, first = 12 }: { t: Tablo; c: Colors; first?: number }) {
  const [all, setAll] = useState(false);
  const rows = all ? t.satirlar : t.satirlar.slice(0, first);
  const last = t.basliklar.length - 1;
  const isChange = /Fark|Değişim/.test(t.basliklar[last] ?? '');
  return (
    <View style={{ marginTop: 12 }}>
      <View style={[st.row, { borderBottomColor: c.line }]}>
        {t.basliklar.map((h, j) => (
          <Text key={j} style={[st.cell, j === 0 ? st.first : st.num, { color: c.muted, fontFamily: F.sb, fontSize: 11 }]} numberOfLines={2}>{h}</Text>
        ))}
      </View>
      {rows.map((r, i) => (
        <View key={i} style={[st.row, { borderBottomColor: c.line }]}>
          {r.map((x, j) => (
            <Text key={j} numberOfLines={1}
              style={[st.cell, j === 0 ? [st.first, { color: c.muted, fontFamily: F.m }] : [st.num, { color: c.text, fontFamily: F.sb }],
                isChange && j === last && x.startsWith('+') && { color: c.accent }, isChange && j === last && x.startsWith('−') && { color: '#2F6FD0' }]}>
              {x}
            </Text>
          ))}
        </View>
      ))}
      {t.satirlar.length > first && (
        <Pressable onPress={() => setAll(!all)} hitSlop={6} style={{ paddingVertical: 10 }}>
          <Text style={{ color: c.accent, fontFamily: F.b, fontSize: 13 }}>{all ? 'Daha az göster' : `Tümünü göster (${t.satirlar.length} satır)`}</Text>
        </Pressable>
      )}
      {!!t.not && <Text style={{ color: c.faint, fontFamily: F.m, fontSize: 11, marginTop: 4 }}>{t.not}</Text>}
    </View>
  );
}

const st = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  cell: { flex: 1, fontSize: 13, fontVariant: ['tabular-nums'] },
  first: { flex: 1.1, textAlign: 'left' },
  num: { textAlign: 'right' },
});
