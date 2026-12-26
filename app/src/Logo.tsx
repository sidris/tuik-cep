// Marka: beyaz "Veri Merkezi" yazısı, kurumsal kırmızı zemin. Açılış animasyonu da burada.
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Image, StyleSheet, View } from 'react-native';
import * as SplashScreen from 'expo-splash-screen';
import { useFonts, Manrope_400Regular, Manrope_500Medium, Manrope_600SemiBold, Manrope_700Bold, Manrope_800ExtraBold } from '@expo-google-fonts/manrope';
import Svg, { Circle, Polyline } from 'react-native-svg';
import { ACCENT } from './theme';

export function Logo({ h = 40 }: { h?: number }) {
  return (
    <View style={{ height: h, paddingHorizontal: h * 0.24, borderRadius: h * 0.28, backgroundColor: ACCENT, justifyContent: 'center' }} accessible accessibilityRole="image" accessibilityLabel="Veri Merkezi">
      <Image source={require('../assets/logo-beyaz.png')} style={{ height: h * 0.62, width: h * 0.62 * (486 / 248) }} resizeMode="contain" fadeDuration={0} />
    </View>
  );
}

SplashScreen.preventAutoHideAsync().catch(() => {});

const W = 150, H = 54;
// Açılış: sistemin açılış ekranıyla aynı görüntüden başlar, çizgi çizilir ve kaybolur (~0,9 sn).
// Uygulama bu sırada altında yüklenmeyi sürdürür; hareket azaltma açıksa animasyon atlanır.
export function Acilis() {
  const [fontlar, fontHata] = useFonts({ Manrope_400Regular, Manrope_500Medium, Manrope_600SemiBold, Manrope_700Bold, Manrope_800ExtraBold });
  const [bitti, setBitti] = useState(false);
  const [cizildi, setCizildi] = useState(false);
  const x = useRef(new Animated.Value(0)).current, op = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    let iptal = false;
    AccessibilityInfo.isReduceMotionEnabled().catch(() => false).then((az) => {
      if (iptal) return;
      if (az) { x.setValue(1); setCizildi(true); return; }
      Animated.timing(x, { toValue: 1, duration: 620, easing: Easing.inOut(Easing.cubic), useNativeDriver: true }).start(() => setCizildi(true));
    });
    // Emniyet: ne olursa olsun 4 saniyede kalk
    const t = setTimeout(() => setBitti(true), 4000);
    return () => { iptal = true; clearTimeout(t); };
  }, [x]);
  useEffect(() => {
    if (cizildi && (fontlar || fontHata)) Animated.timing(op, { toValue: 0, duration: 240, easing: Easing.out(Easing.quad), useNativeDriver: true }).start(() => setBitti(true));
  }, [cizildi, fontlar, fontHata, op]);
  if (bitti) return null;
  return (
    <Animated.View pointerEvents="none" onLayout={() => { SplashScreen.hideAsync().catch(() => {}); }} style={[StyleSheet.absoluteFill, { backgroundColor: ACCENT, alignItems: 'center', justifyContent: 'center', opacity: op }]}>
      <Image source={require('../assets/acilis.png')} style={{ width: 240, height: 240 }} fadeDuration={0} />
      <View style={{ position: 'absolute', top: '50%', marginTop: 48, width: W, height: H, overflow: 'hidden' }}>
        <Svg width={W} height={H}>
          <Polyline points="4,46 30,36 52,41 78,22 100,28 122,12 142,8" fill="none" stroke="#FFFFFF" strokeWidth={3.5} strokeLinejoin="round" strokeLinecap="round" />
          <Circle cx={142} cy={8} r={5} fill="#FFFFFF" />
        </Svg>
        <Animated.View style={{ position: 'absolute', left: 0, top: 0, width: W + 4, height: H, backgroundColor: ACCENT, transform: [{ translateX: x.interpolate({ inputRange: [0, 1], outputRange: [0, W + 4] }) }] }} />
      </View>
    </Animated.View>
  );
}
