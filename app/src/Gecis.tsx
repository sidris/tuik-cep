// Dolu kartların geçişli zemini: kurumsal kırmızıdan koyu tonuna. Kartın ilk çocuğu olarak konur.
import { useId } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import type { Colors } from './theme';

export function Gecis({ c, r }: { c: Colors; r: number }) {
  const id = `g${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: r, overflow: 'hidden' }]}>
      <Svg width="100%" height="100%">
        <Defs>
          <LinearGradient id={id} x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0.15" stopColor={c.gecis1} />
            <Stop offset="1" stopColor={c.gecis2} />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${id})`} />
        {[46, 84, 122].map((q) => <Circle key={q} cx="96%" cy="92%" r={q} fill="#FFFFFF" fillOpacity={0.055} />)}
      </Svg>
    </View>
  );
}

// Sayfa zemini: yukarıdan aşağı çok yumuşak geçiş. Tam ekran görünümlerin ilk çocuğu olarak konur.
export function Zemin({ c }: { c: Colors }) {
  const id = `z${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Svg width="100%" height="100%">
        <Defs>
          <LinearGradient id={id} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={c.zemin[0]} />
            <Stop offset="0.55" stopColor={c.zemin[1]} />
            <Stop offset="1" stopColor={c.zemin[2]} />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${id})`} />
      </Svg>
    </View>
  );
}
