import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { Card } from './Indicators';
import { F, type Colors } from './theme';

const IYI = [30, 142, 90]; // yeşil
const KOTU = [213, 0, 50]; // kurumsal kırmızı
const ARTIS = [213, 0, 50];
const DUSUS = [47, 111, 208];
const NOTR = [110, 115, 123];

// Etki görünümü: hangi yönün genel olarak olumlu okunduğu. Belirsiz olanlar (faiz, kur, borsa, emtia…) nötr.
// Ölçüt: fiyat istikrarı, dış denge, büyüme ve istihdam. Kurum görüşü değildir.
const DUSUS_OLUMLU = new Set([
  'beklenti', 'bek_gelecek_yil', 'bek_12ay', 'bek_24ay', 'bek_pka_12', 'bek_reel_12', 'bek_hane_12',
  'issizlik', 'abd_tufe', 'abd_tufe_aylik', 'abd_cekirdek', 'abd_pce', 'abd_cekirdek_pce', 'euro_tufe', 'abd_issizlik', 'abd_basvuru',
]);
const ARTIS_OLUMLU = new Set([
  'rezerv', 'rezerv_doviz', 'rezerv_altin', 'resmi_rezerv',
  'gsyh_yillik', 'gsyh_ceyrek', 'sanayi', 'kko', 'rkge', 'tuketici_guven', 'ekonomik_guven', 'perakende', 'istihdam',
  'cari_12ay', 'cari', 'cari_cekirdek', 'ihracat', 'turizm', 'butce', 'faiz_disi', 'abd_istihdam', 'abd_gsyh', 'euro_gsyh',
]);
export function olumluYon(k: Card): 1 | -1 | 0 {
  if (k.kategori === 'enflasyon' || DUSUS_OLUMLU.has(k.id)) return -1;
  if (ARTIS_OLUMLU.has(k.id)) return 1;
  return 0;
}

// Karşılaştırma penceresi frekansa göre: her gösterge kendi temposundaki "olağan" ile kıyaslanır
const PENCERE: Record<string, number> = { g: 250, h: 52, a: 36, c: 20 };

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
  const pencere = L === 1 ? PENCERE[k.frekansK ?? k.frekans ?? 'a'] ?? 36 : 250;
  const gecmis = ch.slice(Math.max(0, ch.length - 1 - pencere), -1);
  if (!gecmis.length) return 0;
  const sd = Math.sqrt(gecmis.reduce((a, x) => a + x * x, 0) / gecmis.length);
  if (!(sd > 0)) return 0;
  return Math.max(-4, Math.min(4, son / sd));
}

type Gorunum = 'yon' | 'etki';

// Renk koyuluğu: |z| 0 → açık, 3+ → tam renk
function renk(c: Colors, z: number, yon: number, k: Card, gor: Gorunum) {
  const a = Math.min(1, Math.abs(z) / 3);
  if (yon === 0 || a < 0.08) return { bg: c.surface, fg: c.text, sub: c.muted };
  let base: number[];
  if (gor === 'yon') base = yon > 0 ? ARTIS : DUSUS;
  else { const o = olumluYon(k); base = o === 0 ? NOTR : o === yon ? IYI : KOTU; }
  const alpha = 0.12 + a * 0.83;
  const koyu = alpha > 0.55;
  return { bg: `rgba(${base[0]},${base[1]},${base[2]},${alpha.toFixed(2)})`, fg: koyu ? '#FFFFFF' : c.text, sub: koyu ? 'rgba(255,255,255,0.85)' : c.muted };
}

export function HeatMap({ c, cards, onOpen }: { c: Colors; cards: Card[]; onOpen: (k: Card) => void }) {
  const s = makeStyles(c);
  const [gor, setGor] = useState<Gorunum>('yon');
  const rgba = (b: number[], a: number) => `rgba(${b[0]},${b[1]},${b[2]},${a})`;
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
      <View style={s.seg}>
        {([['yon', 'Yön'], ['etki', 'Etki']] as const).map(([k, l]) => (
          <Pressable key={k} onPress={() => setGor(k)} style={[s.segItem, gor === k && s.segOn]}>
            <Text style={[s.segText, gor === k && s.segTextOn]}>{l}</Text>
          </Pressable>
        ))}
      </View>
      <Text style={s.lead}>
        {gor === 'yon'
          ? 'Renk son değişimin yönünü, koyuluk bu değişimin göstergenin kendi geçmişine göre ne kadar olağan dışı olduğunu gösterir. En hareketli göstergeler en üstte.'
          : 'Yeşil genel olarak olumlu, kırmızı olumsuz okunan hareketleri gösterir (enflasyon ve işsizlikte düşüş; rezerv, büyüme ve cari dengede artış). Faiz, kur, borsa ve emtia gibi yoruma açık göstergeler gri.'}
      </Text>
      <View style={s.legend}>
        {(gor === 'yon' ? [rgba(DUSUS, 0.95), rgba(DUSUS, 0.35), c.surface, rgba(ARTIS, 0.35), rgba(ARTIS, 0.95)] : [rgba(KOTU, 0.95), rgba(KOTU, 0.35), rgba(NOTR, 0.5), rgba(IYI, 0.35), rgba(IYI, 0.95)]).map((b, i) => (
          <View key={i} style={[s.legBox, { backgroundColor: b }]} />
        ))}
        <Text style={s.legText}>{gor === 'yon' ? 'düşüş · olağan · artış' : 'olumsuz · nötr · olumlu'}</Text>
      </View>
      {gruplar.map(([ad, list]) =>
        list.length ? (
          <View key={ad} style={{ marginTop: 16 }}>
            <Text style={s.section}>{ad}</Text>
            <View style={s.grid}>
              {list.map(({ k, z }, i) => {
                const r = renk(c, z, k.degisim.yon, k, gor);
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
      <Text style={s.foot}>
        Ölçü: son değişim ÷ göstergenin kendi geçmiş değişimlerinin tipik büyüklüğü. Kıyas penceresi frekansa göre: günlük ve haftalık veride son 1 yıl, aylıkta son 3 yıl, çeyreklikte son 5 yıl.
        {gor === 'etki' ? ' Etki renkleri genel ekonomik okumayı yansıtır; kurum görüşü değildir.' : ' Renk yalnızca yönü gösterir; iyi ya da kötü anlamı taşımaz.'}
      </Text>
    </View>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    seg: { flexDirection: 'row', backgroundColor: c.surface, borderRadius: 999, padding: 4, marginBottom: 12 },
    segItem: { flex: 1, paddingVertical: 8, borderRadius: 999, alignItems: 'center' },
    segOn: { backgroundColor: c.raised, shadowColor: '#000', shadowOpacity: 0.06, shadowRadius: 6, elevation: 1 },
    segText: { color: c.muted, fontFamily: F.sb, fontSize: 14 },
    segTextOn: { color: c.text },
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
