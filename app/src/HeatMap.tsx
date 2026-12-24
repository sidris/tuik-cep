import { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { Card } from './Indicators';
import { F, type Colors } from './theme';

const DOWN = '#2F6FD0';

// Son değişimin, göstergenin kendi geçmiş değişimlerine göre ne kadar büyük olduğu (z benzeri ölçü).
// Kartta gösterilen karşılaştırmayla aynı aralık kullanılır: önceki gözlem, son 30 gün ya da son 6 ay.
export function hareketGucu(k: Card): number {
  const v = (k.gecmis?.v ?? []).filter((x) => typeof x === 'number' && Number.isFinite(x)).slice(-400);
  const kiyas = k.degisim?.kiyas ?? '';
  const L = /30 gün/.test(kiyas) ? 21 : /6 ay/.test(kiyas) ? 126 : 1;
  if (v.length < L + 8) return 0;
  const pct = k.degisim?.tur === 'yuzde';
  const ch: number[] = [];
  for (let i = L; i < v.length; i++) ch.push(pct ? ((v[i] - v[i - L]) / Math.abs(v[i - L] || 1)) * 100 : v[i] - v[i - L]);
  const son = ch[ch.length - 1];
  const gecmis = ch.slice(Math.max(0, ch.length - 1 - (L === 1 ? 60 : 250)), -1);
  if (!gecmis.length) return 0;
  const sd = Math.sqrt(gecmis.reduce((a, x) => a + x * x, 0) / gecmis.length);
  if (!(sd > 0)) return 0;
  return Math.max(-4, Math.min(4, son / sd));
}

// Renk koyuluğu: |z| 0 → açık, 3+ → tam renk
function renk(c: Colors, z: number, yon: number) {
  const a = Math.min(1, Math.abs(z) / 3);
  if (yon === 0 || a < 0.08) return { bg: c.surface, fg: c.text, sub: c.muted };
  const base = yon > 0 ? [213, 0, 50] : [47, 111, 208];
  const alpha = 0.12 + a * 0.83;
  const koyu = alpha > 0.55;
  return { bg: `rgba(${base[0]},${base[1]},${base[2]},${alpha.toFixed(2)})`, fg: koyu ? '#FFFFFF' : c.text, sub: koyu ? 'rgba(255,255,255,0.85)' : c.muted };
}

export function HeatMap({ c, cards, onOpen }: { c: Colors; cards: Card[]; onOpen: (k: Card) => void }) {
  const s = makeStyles(c);
  const gruplar = useMemo(() => {
    const ol = cards.filter((k) => k.degisim && k.gecmis).map((k) => ({ k, z: hareketGucu(k) }));
    const sirala = (a: { z: number }, b: { z: number }) => Math.abs(b.z) - Math.abs(a.z);
    return [
      ['Türkiye', ol.filter((x) => (x.k.grup ?? 'tr') === 'tr').sort(sirala)],
      ['Dünya', ol.filter((x) => x.k.grup === 'dunya').sort(sirala)],
    ] as const;
  }, [cards]);

  return (
    <View>
      <Text style={s.lead}>
        Kutuların rengi son değişimin yönünü, koyuluğu ise bu değişimin göstergenin kendi geçmişine göre ne kadar olağan dışı olduğunu gösterir. En hareketli göstergeler en üstte.
      </Text>
      <View style={s.legend}>
        <View style={[s.legBox, { backgroundColor: 'rgba(47,111,208,0.95)' }]} />
        <View style={[s.legBox, { backgroundColor: 'rgba(47,111,208,0.35)' }]} />
        <View style={[s.legBox, { backgroundColor: c.surface }]} />
        <View style={[s.legBox, { backgroundColor: 'rgba(213,0,50,0.35)' }]} />
        <View style={[s.legBox, { backgroundColor: 'rgba(213,0,50,0.95)' }]} />
        <Text style={s.legText}>düşüş · olağan · artış</Text>
      </View>
      {gruplar.map(([ad, list]) =>
        list.length ? (
          <View key={ad} style={{ marginTop: 16 }}>
            <Text style={s.section}>{ad}</Text>
            <View style={s.grid}>
              {list.map(({ k, z }, i) => {
                const r = renk(c, z, k.degisim.yon);
                return (
                  <Pressable key={k.id} onPress={() => onOpen(k)} style={({ pressed }) => [s.tile, { backgroundColor: r.bg, marginRight: i % 3 === 2 ? 0 : '2%' }, pressed && { opacity: 0.8 }]}>
                    <Text style={[s.tName, { color: r.fg }]} numberOfLines={2}>{k.kisaAd ?? k.ad}</Text>
                    <Text style={[s.tVal, { color: r.fg }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{k.deger}</Text>
                    <Text style={[s.tChg, { color: r.sub }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                      {k.degisim.yon > 0 ? '▲' : k.degisim.yon < 0 ? '▼' : '•'} {k.degisim.metin}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        ) : null,
      )}
      <Text style={s.foot}>Ölçü: son değişim ÷ geçmiş değişimlerin tipik büyüklüğü (kart ile aynı karşılaştırma aralığı). Renk yalnızca yönü gösterir; iyi ya da kötü anlamı taşımaz.</Text>
    </View>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    lead: { color: c.muted, fontFamily: F.m, fontSize: 13, lineHeight: 19 },
    legend: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 12 },
    legBox: { width: 22, height: 12, borderRadius: 3 },
    legText: { color: c.muted, fontFamily: F.m, fontSize: 11.5, marginLeft: 8 },
    section: { color: c.muted, fontFamily: F.b, fontSize: 12, letterSpacing: 1, textTransform: 'uppercase', marginBottom: 8 },
    grid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 8 },
    tile: { width: '32%', minHeight: 92, borderRadius: 14, padding: 10, justifyContent: 'space-between' },
    tName: { fontFamily: F.b, fontSize: 11.5, lineHeight: 14 },
    tVal: { fontFamily: F.xb, fontSize: 15, marginTop: 6 },
    tChg: { fontFamily: F.sb, fontSize: 11, marginTop: 2 },
    foot: { color: c.faint, fontFamily: F.m, fontSize: 11.5, lineHeight: 16, marginTop: 18 },
  });
