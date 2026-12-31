// Yanıt hazırlanırken sunucunun o an gerçekten yaptığı işler. Uydurma adım gösterilmez.
import { useEffect, useRef } from 'react';
import { ActivityIndicator, Animated, Text, View } from 'react-native';
import Svg, { Polyline } from 'react-native-svg';
import { F, type Colors } from './theme';
import type { Adim } from './kimlik';

const EN_COK = 7;

function Satir({ c, a, son }: { c: Colors; a: Adim; son: boolean }) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => { Animated.timing(v, { toValue: 1, duration: 220, useNativeDriver: true }).start(); }, [v]);
  const suruyor = a.durum === 'suruyor';
  return (
    <Animated.View style={{ flexDirection: 'row', gap: 11, opacity: v }}>
      <View style={{ alignItems: 'center', width: 22 }}>
        <View style={{ width: 22, height: 22, borderRadius: 11, backgroundColor: suruyor ? 'transparent' : c.navySoft, alignItems: 'center', justifyContent: 'center' }}>
          {suruyor ? <ActivityIndicator size="small" color={c.accent} style={{ transform: [{ scale: 0.8 }] }} />
            : a.durum === 'hata' ? <Text style={{ color: c.warn, fontFamily: F.b, fontSize: 12, lineHeight: 16 }}>!</Text>
              : <Svg width={12} height={12} viewBox="0 0 24 24" fill="none" stroke={c.navy} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round"><Polyline points="20 6 9 17 4 12" /></Svg>}
        </View>
        {!son && <View style={{ width: 2, flex: 1, minHeight: 8, marginVertical: 3, borderRadius: 1, backgroundColor: c.line }} />}
      </View>
      <View style={{ flex: 1, paddingBottom: son ? 0 : 10 }}>
        <Text style={{ color: suruyor ? c.text : c.muted, fontFamily: suruyor ? F.sb : F.m, fontSize: 14.5, lineHeight: 22 }}>{a.metin}{a.durum === 'hata' ? ' (sonuç yok)' : ''}</Text>
        {!!a.kaynak && <Text style={{ color: c.faint, fontFamily: F.m, fontSize: 12, lineHeight: 16 }}>{a.kaynak}</Text>}
      </View>
    </Animated.View>
  );
}

export function Adimlar({ c, l, bos }: { c: Colors; l: Adim[]; bos: string }) {
  const g = l.slice(-EN_COK), once = l.length - g.length;
  if (!g.length) return <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}><ActivityIndicator size="small" color={c.accent} /><Text style={{ flex: 1, color: c.muted, fontFamily: F.m, fontSize: 14.5 }}>{bos}</Text></View>;
  return (
    <View accessibilityLiveRegion="polite">
      {once > 0 && <Text style={{ color: c.faint, fontFamily: F.m, fontSize: 12.5, marginBottom: 8, marginLeft: 33 }}>{once} adım tamamlandı</Text>}
      {g.map((a, i) => <Satir key={a.no} c={c} a={a} son={i === g.length - 1} />)}
    </View>
  );
}
