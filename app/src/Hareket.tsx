// Küçük hareketler: sekme geçişi, kayan seçici, dokununca hafif küçülen kartlar.
// Telefonda "animasyonları azalt" açıksa hepsi anında gerçekleşir.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, Easing, Pressable, StyleSheet, Text, View, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import type { IconSpark } from './Icons';
import { F, type Colors } from './theme';

let az = false;
AccessibilityInfo.isReduceMotionEnabled().then((v) => { az = v; }).catch(() => {});
AccessibilityInfo.addEventListener('reduceMotionChanged', (v) => { az = v; });

const kay = (v: Animated.Value, toValue: number) => { if (az) v.setValue(toValue); else Animated.spring(v, { toValue, stiffness: 260, damping: 26, mass: 0.9, useNativeDriver: true }).start(); };

// Ekrana girerken hafifçe kayarak belirir. Yeniden oynaması için key değiştirilir.
export function Giris({ dx = 0, dy = 0, style, children }: { dx?: number; dy?: number; style?: StyleProp<ViewStyle>; children: ReactNode }) {
  const v = useRef(new Animated.Value(az ? 1 : 0)).current;
  useEffect(() => { if (!az) Animated.timing(v, { toValue: 1, duration: 260, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start(); }, [v]);
  return (
    <Animated.View style={[{ flex: 1, opacity: v, transform: [{ translateX: v.interpolate({ inputRange: [0, 1], outputRange: [dx, 0] }) }, { translateY: v.interpolate({ inputRange: [0, 1], outputRange: [dy, 0] }) }] }, style]}>
      {children}
    </Animated.View>
  );
}

// Alt menü sayfası: bir kez açılınca bellekte kalır, geçişte yeniden kurulmaz; kaydırma yeri korunur ve yumuşakça belirir.
export function Sekme({ acik, children }: { acik: boolean; children: ReactNode }) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!acik) { v.setValue(0); return; }
    if (az) v.setValue(1); else Animated.timing(v, { toValue: 1, duration: 170, easing: Easing.out(Easing.quad), useNativeDriver: true }).start();
  }, [acik, v]);
  return <Animated.View style={[StyleSheet.absoluteFill, { opacity: v, display: acik ? 'flex' : 'none' }]}>{children}</Animated.View>;
}

const ABasilan = Animated.createAnimatedComponent(Pressable);
// Basılınca hafif küçülen kart ya da düğme
export function Bas({ style, onPressIn, onPressOut, ...p }: Omit<PressableProps, 'style'> & { style?: StyleProp<ViewStyle> }) {
  const v = useRef(new Animated.Value(1)).current;
  return <ABasilan {...p} style={[style, { transform: [{ scale: v }] }]} onPressIn={(e) => { kay(v, 0.965); onPressIn?.(e); }} onPressOut={(e) => { kay(v, 1); onPressOut?.(e); }} />;
}

// Kayan seçici (ör. Favoriler / Türkiye / Dünya)
export function Secici<T extends string>({ c, liste, secili, onSec, style }: { c: Colors; liste: readonly (readonly [T, string])[]; secili: T; onSec: (k: T) => void; style?: StyleProp<ViewStyle> }) {
  const [w, setW] = useState(0);
  const en = w ? (w - 8) / liste.length : 0, i = Math.max(0, liste.findIndex(([k]) => k === secili));
  const x = useRef(new Animated.Value(0)).current, hazir = useRef(false);
  useEffect(() => { if (!en) return; if (hazir.current) kay(x, i * en); else { x.setValue(i * en); hazir.current = true; } }, [i, en, x]);
  return (
    <View onLayout={(e) => setW(e.nativeEvent.layout.width)} style={[{ flexDirection: 'row', backgroundColor: c.surface, boxShadow: c.golge, borderRadius: 999, padding: 4, marginBottom: 14 }, style]}>
      {en > 0 && <Animated.View style={{ position: 'absolute', left: 4, top: 4, bottom: 4, width: en, borderRadius: 999, overflow: 'hidden', backgroundColor: c.navyFill, transform: [{ translateX: x }] }} />}
      {liste.map(([k, ad]) => (
        <Pressable key={k} onPress={() => { if (k !== secili) onSec(k); }} accessibilityRole="tab" accessibilityState={{ selected: k === secili }} style={{ flex: 1, alignItems: 'center', paddingVertical: 9 }}>
          <Text numberOfLines={1} style={{ color: k === secili ? c.onAccent : c.muted, fontFamily: k === secili ? F.b : F.sb, fontSize: 14 }}>{ad}</Text>
        </Pressable>
      ))}
    </View>
  );
}

// ---------------------------------------------------------------- alt menü

const HAP = 58;
function Ikon({ Icon, acik, c }: { Icon: typeof IconSpark; acik: boolean; c: Colors }) {
  const v = useRef(new Animated.Value(1)).current, ilk = useRef(true);
  useEffect(() => {
    if (ilk.current) { ilk.current = false; return; }
    if (!acik || az) return;
    v.setValue(0.78);
    Animated.spring(v, { toValue: 1, stiffness: 320, damping: 13, mass: 0.7, useNativeDriver: true }).start();
  }, [acik, v]);
  return <Animated.View style={{ height: 32, justifyContent: 'center', transform: [{ scale: v }] }}><Icon size={23} color={acik ? c.accent : c.faint} stroke={acik ? 2.1 : 1.8} /></Animated.View>;
}

export function AltMenu<T extends string>({ c, liste, secili, onSec, alt }: { c: Colors; liste: { key: T; label: string; Icon: typeof IconSpark }[]; secili: T; onSec: (k: T) => void; alt: number }) {
  const [w, setW] = useState(0);
  const en = w / liste.length, i = Math.max(0, liste.findIndex((t) => t.key === secili)), hedef = i * en + (en - HAP) / 2;
  const x = useRef(new Animated.Value(0)).current, hazir = useRef(false);
  useEffect(() => { if (!w) return; if (hazir.current) kay(x, hedef); else { x.setValue(hedef); hazir.current = true; } }, [hedef, w, x]);
  return (
    <View onLayout={(e) => setW(e.nativeEvent.layout.width)} style={[st.bar, { backgroundColor: c.tab, paddingBottom: alt }]}>
      {w > 0 && <Animated.View style={[st.hap, { backgroundColor: c.accentSoft, transform: [{ translateX: x }] }]} />}
      {liste.map(({ key, label, Icon }) => {
        const acik = key === secili;
        return (
          <Pressable key={key} style={st.oge} onPress={() => onSec(key)} hitSlop={4} accessibilityRole="tab" accessibilityState={{ selected: acik }} accessibilityLabel={label}>
            <Ikon Icon={Icon} acik={acik} c={c} />
            <Text style={{ color: acik ? c.text : c.faint, fontFamily: acik ? F.b : F.sb, fontSize: 11.5 }}>{label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const st = StyleSheet.create({
  bar: { flexDirection: 'row', borderTopLeftRadius: 26, borderTopRightRadius: 26, boxShadow: '0px -6px 22px rgba(28,49,68,0.07)', paddingTop: 10 },
  hap: { position: 'absolute', top: 10, left: 0, width: HAP, height: 32, borderRadius: 16, overflow: 'hidden' },
  oge: { flex: 1, alignItems: 'center', gap: 3 },
});
