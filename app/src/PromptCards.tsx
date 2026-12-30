// Asistan ana ekranı: 2×2 dinamik soru önerisi kartları (Animated Prompt Cards)
//
// Kartların ikonu, başlığı, boyutu ve yeri sabittir; yalnızca alt satırdaki soru 9-12 sn'de bir
// hafif dikey kayma + solma ile değişir. Her kartın süresi ve başlangıç gecikmesi farklıdır (kademeli).
// Sorular sunucudaki /gundem uç noktasından gelir (veriden kurallarla üretilir, LLM yok) ve
// 15 dk önbelleğe alınır; animasyon döngüsü hiçbir ağ isteği yapmaz.
import { memo, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, AppState, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { F, type Colors } from './theme';
import { basliklar } from './kimlik';
import { IconArrowUp, IconBank, IconExchange, IconGauge, IconGlobe } from './Icons';
import { Bas } from './Hareket';
import { Gecis } from './Gecis';

export type Oneri = { soru: string; kisa?: string; oncelik?: number; neden?: string };
export type KatKey = 'enflasyon' | 'para' | 'piyasa' | 'makro';
type Gundem = { olusturma: string; oneriler: Record<KatKey, Oneri[]> };

const CHAT_URL: string = Constants.expoConfig?.extra?.chatUrl ?? '';
const K_GUNDEM = 'gundem-oneriler-v2';
const TAZE_MS = 15 * 60 * 1000;

const KARTLAR: { key: KatKey; title: string; Icon: typeof IconGauge; period: number; delay: number }[] = [
  // Okumaya yetecek süre: her kart 9-12 sn'de bir değişir, başlangıçları kaydırılmıştır
  { key: 'enflasyon', title: 'Enflasyon', Icon: IconGauge, period: 9500, delay: 2500 },
  { key: 'para', title: 'Para Politikası', Icon: IconBank, period: 11500, delay: 6000 },
  { key: 'piyasa', title: 'Finansal Piyasalar', Icon: IconExchange, period: 10500, delay: 8500 },
  { key: 'makro', title: 'Makro Görünüm', Icon: IconGlobe, period: 12000, delay: 4000 },
];

// Sunucuya ulaşılamazsa: asistanın her zaman yanıtlayabildiği genel analitik sorular
const YEDEK: Record<KatKey, Oneri[]> = {
  enflasyon: [
    { soru: 'Yıllık TÜFE ile ana eğilim arasındaki fark son 6 ayda nasıl değişti?', kisa: 'TÜFE ile ana eğilim farkı 6 ayda nasıl değişti?' },
    { soru: 'Piyasa katılımcıları, reel sektör ve hanehalkının 12 ay sonrası enflasyon beklentileri arasındaki fark nasıl seyrediyor?', kisa: 'Üç kesimin enflasyon beklentileri ne kadar ayrışıyor?' },
    { soru: 'Aylık TÜFE son 12 ayda nasıl seyretti? Geçen yılın aynı dönemiyle karşılaştırır mısın?', kisa: 'Aylık TÜFE son 12 ayda nasıl seyretti?' },
  ],
  para: [
    { soru: 'Reel politika faizi beklentiye ve gerçekleşen enflasyona göre şu an kaç, son bir yılda nasıl değişti?', kisa: 'Reel politika faizi şu an kaç, nasıl değişti?' },
    { soru: 'TLREF ile politika faizi arasındaki fark son 3 ayda nasıl seyretti?', kisa: 'TLREF ile politika faizi farkı nasıl seyretti?' },
    { soru: 'TCMB, Fed ve ECB politika faizleri son bir yılda nasıl değişti?', kisa: 'TCMB, Fed ve ECB faizleri bir yılda nasıl değişti?' },
  ],
  piyasa: [
    { soru: "USD/TL'nin son 30 günlük değişimi önceki aylarla karşılaştırıldığında nasıl?", kisa: "USD/TL'nin son 30 günü önceki aylardan farklı mı?" },
    { soru: 'BIST 100 son bir ayda DXY ve VIX ile birlikte nasıl hareket etti?', kisa: 'BIST 100, DXY ve VIX son ayda nasıl hareket etti?' },
    { soru: 'Brent petroldeki son değişim enflasyon görünümü açısından ne ifade ediyor?', kisa: "Brent'teki değişim enflasyon için ne ifade ediyor?" },
  ],
  makro: [
    { soru: 'GSYH yıllık büyümesi son dört çeyrekte nasıl bir eğilim izledi?', kisa: 'GSYH büyümesi son 4 çeyrekte nasıl seyretti?' },
    { soru: '12 aylık cari açık son bir yılda nasıl değişti?', kisa: '12 aylık cari açık bir yılda nasıl değişti?' },
    { soru: 'Büyüme, işsizlik ve enflasyon birlikte değerlendirildiğinde ekonomi nasıl bir görünümde?', kisa: 'Büyüme, işsizlik ve enflasyon birlikte ne söylüyor?' },
  ],
};

// Öneri havuzlarını getirir: önce önbellek, eskiyse sunucu; hata olursa son doğrulanmış havuz kalır
export function useOneriler(token: string | null) {
  const [havuz, setHavuz] = useState<Record<KatKey, Oneri[]>>(YEDEK);
  useEffect(() => {
    let iptal = false;
    const yukle = async () => {
      let eski: Gundem | null = null;
      try { const v = await AsyncStorage.getItem(K_GUNDEM); eski = v ? JSON.parse(v) : null; } catch {}
      if (eski && !iptal) setHavuz(birlestir(eski.oneriler));
      if (eski && Date.now() - Date.parse(eski.olusturma) < TAZE_MS) return;
      if (!token || !CHAT_URL) return;
      try {
        const r = await fetch(`${CHAT_URL.replace(/\/chat$/, '')}/gundem`, { headers: basliklar(token) });
        if (!r.ok) return;
        const g: Gundem = await r.json();
        if (!g || !g.oneriler) return;
        await AsyncStorage.setItem(K_GUNDEM, JSON.stringify({ olusturma: new Date().toISOString(), oneriler: g.oneriler })).catch(() => {});
        if (!iptal) setHavuz(birlestir(g.oneriler));
      } catch {}
    };
    yukle();
    const t = setInterval(yukle, TAZE_MS);
    return () => { iptal = true; clearInterval(t); };
  }, [token]);
  return havuz;
}

const birlestir = (o: Partial<Record<KatKey, Oneri[]>>) =>
  Object.fromEntries((Object.keys(YEDEK) as KatKey[]).map((k) => [k, o[k] && o[k]!.length ? o[k]! : YEDEK[k]])) as Record<KatKey, Oneri[]>;

const PromptCard = memo(function PromptCard({ c, title, Icon, sorular, period, delay, aktif, azHareket, onSend, h, sira }: {
  h: number; sira: number; c: Colors; title: string; Icon: typeof IconGauge; sorular: Oneri[]; period: number; delay: number; aktif: boolean; azHareket: boolean; onSend: (q: string) => void;
}) {
  const s = styles(c), dolu = sira === 0;
  const [i, setI] = useState(0);
  const iRef = useRef(0);
  const op = useRef(new Animated.Value(1)).current;
  const ty = useRef(new Animated.Value(0)).current;
  const listRef = useRef(sorular);
  listRef.current = sorular;

  // Havuz değişince en öncelikli sorudan başla
  useEffect(() => { iRef.current = 0; setI(0); }, [sorular]);

  useEffect(() => {
    if (!aktif || sorular.length < 2) return;
    let tick: ReturnType<typeof setInterval> | null = null;
    const degistir = () => {
      const sonraki = (iRef.current + 1) % listRef.current.length;
      if (azHareket) { iRef.current = sonraki; setI(sonraki); return; }
      Animated.parallel([
        Animated.timing(op, { toValue: 0, duration: 220, easing: Easing.in(Easing.quad), useNativeDriver: true }),
        Animated.timing(ty, { toValue: -8, duration: 220, easing: Easing.in(Easing.quad), useNativeDriver: true }),
      ]).start(() => {
        iRef.current = sonraki;
        setI(sonraki);
        ty.setValue(8);
        Animated.parallel([
          Animated.timing(op, { toValue: 1, duration: 320, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
          Animated.timing(ty, { toValue: 0, duration: 320, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
        ]).start();
      });
    };
    const bas = setTimeout(() => { degistir(); tick = setInterval(degistir, period); }, delay);
    return () => { clearTimeout(bas); if (tick) clearInterval(tick); op.stopAnimation(); ty.stopAnimation(); op.setValue(1); ty.setValue(0); };
  }, [aktif, azHareket, period, delay, sorular.length, op, ty]);

  const o = sorular[Math.min(i, sorular.length - 1)];
  return (
    <Bas
      style={[s.card, sira === 3 && { backgroundColor: c.navySoft }, { height: h }]}
      onPress={() => { const q = listRef.current[iRef.current]?.soru; if (q) onSend(q); }}
      accessibilityRole="button"
      accessibilityLabel={`${title}: ${o?.soru ?? ''}`}
    >
      {dolu && <Gecis c={c} r={26} />}
      <View style={s.top}>
        <View style={[s.iconWrap, { backgroundColor: dolu ? 'rgba(255,255,255,0.2)' : sira === 3 ? c.surface : c.navySoft }]}>
          <Icon size={22} color={dolu ? c.onAccent : c.navy} />
        </View>
        <View style={s.go}>
          <IconArrowUp size={16} color={c.navy} />
        </View>
      </View>
      <Text style={[s.title, dolu && { color: c.onAccent }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{title}</Text>
      <View style={[s.qBox, { height: h - 108 }]}>
        <Animated.View style={{ opacity: op, transform: [{ translateY: ty }] }}>
          {!!o?.neden && <Text style={[s.neden, dolu && { color: c.onAccent }]} numberOfLines={1}>● {o.neden}</Text>}
          <Text style={[s.q, dolu && { color: c.onAccent }]} numberOfLines={Math.floor((h - 108 - (o?.neden ? 15 : 0)) / 18.5)} maxFontSizeMultiplier={1.15} adjustsFontSizeToFit minimumFontScale={0.8}>{o?.kisa || o?.soru}</Text>
        </Animated.View>
      </View>
    </Bas>
  );
});

export function PromptCards({ c, token, onSend, cardH = 202 }: { cardH?: number; c: Colors; token: string | null; onSend: (q: string) => void }) {
  const havuz = useOneriler(token);
  const [aktif, setAktif] = useState(AppState.currentState === 'active');
  const [azHareket, setAzHareket] = useState(false);
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setAzHareket).catch(() => {});
    const a = AppState.addEventListener('change', (st) => setAktif(st === 'active'));
    const r = AccessibilityInfo.addEventListener('reduceMotionChanged', setAzHareket);
    return () => { a.remove(); r.remove(); };
  }, []);
  const s = styles(c);
  return (
    <View style={s.grid}>
      {KARTLAR.map((k, i) => (
        <PromptCard key={k.key} sira={i} h={cardH} c={c} title={k.title} Icon={k.Icon} sorular={havuz[k.key]} period={k.period} delay={k.delay} aktif={aktif} azHareket={azHareket} onSend={onSend} />
      ))}
    </View>
  );
}

const styles = (c: Colors) =>
  StyleSheet.create({
    grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 12 },
    card: { width: '48.5%', height: 202, backgroundColor: c.surface, boxShadow: c.golge, borderRadius: 26, padding: 16, overflow: 'hidden' },
    top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
    iconWrap: { width: 40, height: 40, borderRadius: 14, backgroundColor: c.navySoft, alignItems: 'center', justifyContent: 'center' },
    go: { width: 30, height: 30, borderRadius: 15, backgroundColor: c.raised, alignItems: 'center', justifyContent: 'center' },
    title: { color: c.text, fontFamily: F.b, fontSize: 14.5, letterSpacing: -0.2, marginTop: 12 },
    qBox: { height: 94, marginTop: 6, overflow: 'hidden' },
    neden: { color: c.accent, fontFamily: F.sb, fontSize: 11, lineHeight: 15 },
    q: { color: c.text, fontFamily: F.m, fontSize: 13.5, lineHeight: 18.5 },
  });
