import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Keyboard,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { type ChartData } from './Chart';
import { ShareableChart } from './ShareChart';
import { ChartTable } from './ChartTable';
import { F, type Colors } from './theme';
import { IconArrowUp, IconBars, IconDoc, IconExchange, IconGauge, IconMic, IconPlus, IconSpark } from './Icons';
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from 'expo-speech-recognition';

type Msg = { id: string; role: 'user' | 'bot'; text: string; charts?: ChartData[]; warn?: boolean; error?: boolean };

const CHAT_URL: string = Constants.expoConfig?.extra?.chatUrl ?? '';
const K_MSGS = 'ask-msgs-v1';
const K_SESSION = 'ask-session-v1';

const CARDS = [
  { Icon: IconBars, title: 'Enflasyon', sub: 'Son 1 yılda TÜFE', q: 'Son 1 yılda yıllık TÜFE nasıl seyretti?' },
  { Icon: IconExchange, title: 'Kurlar', sub: 'Bu ay dolar ve euro', q: 'Dolar ve euro kurları bu ay nasıl değişti?' },
  { Icon: IconDoc, title: 'Bültenler', sub: 'Bugün ne açıklandı?', q: 'Bugünkü TÜİK bülteninde ne var?' },
  { Icon: IconGauge, title: 'Beklentiler', sub: 'Yıl sonu TÜFE beklentisi', q: 'Piyasa katılımcılarının yıl sonu TÜFE beklentisi son 6 ayda nasıl değişti?' },
  { Icon: IconSpark, title: 'Senaryo', sub: 'Aylık %1,5 gelirse?', q: 'Aylık enflasyon önümüzdeki 12 ay %1,5 gelirse yıllık TÜFE nasıl bir patika izler? Baz etkisini de göster.' },
  { Icon: IconBars, title: 'Reel faiz', sub: 'Beklentiye göre', q: 'Reel politika faizi beklentiye ve gerçekleşen enflasyona göre şu an kaç? Son 1 yılda nasıl değişti?' },
];

const newId = () => Math.random().toString(36).slice(2, 12);

export function AskScreen({ c, token, tokenErr, name, pendingQ, onPendingDone }: {
  c: Colors; token: string | null; tokenErr: string | null; name: string; pendingQ?: string | null; onPendingDone?: () => void;
}) {
  const s = makeStyles(c);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [session, setSession] = useState<string>(newId());
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [kbPad, setKbPad] = useState(0);
  const listRef = useRef<FlatList<Msg>>(null);
  const inputRef = useRef<View>(null);

  useEffect(() => {
    (async () => {
      try {
        const m = await AsyncStorage.getItem(K_MSGS);
        if (m) setMsgs(JSON.parse(m));
        const ss = await AsyncStorage.getItem(K_SESSION);
        if (ss) setSession(ss);
        else await AsyncStorage.setItem(K_SESSION, session);
      } catch {}
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Klavye: yazı kutusu klavyenin altında kalıyorsa aradaki fark kadar yukarı it
  // (pencere yeniden boyutlansa da boyutlanmasa da doğru çalışır).
  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', (e) => {
      const kbTop = e.endCoordinates.screenY;
      requestAnimationFrame(() =>
        inputRef.current?.measureInWindow((_x, y, _w, h) => {
          const overlap = y + h - kbTop;
          if (overlap > 0) setKbPad((p) => p + overlap + 6);
        }),
      );
    });
    const hide = Keyboard.addListener('keyboardDidHide', () => setKbPad(0));
    return () => { show.remove(); hide.remove(); };
  }, []);

  // Sesle sorma (Türkçe). Ara sonuçlar kutuya yazılır, konuşma bitince soru gönderilir.
  const [listening, setListening] = useState(false);
  const [micErr, setMicErr] = useState<string | null>(null);
  const finalText = useRef('');
  useSpeechRecognitionEvent('start', () => { setListening(true); setMicErr(null); finalText.current = ''; });
  useSpeechRecognitionEvent('end', () => {
    setListening(false);
    const t = finalText.current.trim();
    if (t) { finalText.current = ''; send(t); }
  });
  useSpeechRecognitionEvent('result', (e) => {
    const t = e.results?.[0]?.transcript ?? '';
    setInput(t);
    if (e.isFinal) finalText.current = t;
  });
  useSpeechRecognitionEvent('error', (e) => {
    setListening(false);
    if (e.error !== 'no-speech' && e.error !== 'aborted') setMicErr(e.error === 'not-allowed' ? 'Mikrofon izni verilmedi.' : 'Ses tanınamadı, tekrar dener misin?');
  });
  const toggleMic = async () => {
    try {
      if (listening) { ExpoSpeechRecognitionModule.stop(); return; }
      const perm = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
      if (!perm.granted) { setMicErr('Mikrofon izni verilmedi.'); return; }
      ExpoSpeechRecognitionModule.start({ lang: 'tr-TR', interimResults: true, continuous: false, addsPunctuation: true });
    } catch (e: any) {
      setMicErr('Sesle sorma bu cihazda kullanılamıyor.');
    }
  };

  // Başka ekrandan gelen soru (ör. Göstergeler → "Asistan'a sor")
  useEffect(() => {
    if (pendingQ && token && !busy) {
      onPendingDone?.();
      send(pendingQ);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingQ, token]);

  const persist = (next: Msg[]) => {
    AsyncStorage.setItem(K_MSGS, JSON.stringify(next.slice(-40))).catch(() => {});
  };

  const reset = async () => {
    const ns = newId();
    setSession(ns);
    setMsgs([]);
    try {
      await AsyncStorage.multiSet([[K_SESSION, ns], [K_MSGS, '[]']]);
    } catch {}
  };

  const send = async (q: string) => {
    const question = q.trim();
    if (!question || busy) return;
    setInput('');
    const userMsg: Msg = { id: newId(), role: 'user', text: question };
    let current = [...msgs, userMsg];
    setMsgs(current);
    persist(current);
    setBusy(true);
    let bot: Msg;
    try {
      if (!CHAT_URL) throw new Error('Sohbet sunucusu adresi tanımlı değil.');
      if (!token) throw new Error(tokenErr ?? 'Bildirim kimliği henüz alınmadı; birkaç saniye sonra tekrar dene.');
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 75000);
      const r = await fetch(CHAT_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-device': token },
        body: JSON.stringify({ soru: question, oturum: session }),
        signal: ctrl.signal,
      });
      clearTimeout(timer);
      const j = await r.json().catch(() => ({}));
      if (r.status === 403)
        throw new Error(
          `Bu cihaz sohbet için yetkili değil (sunucuda kayıtlı cihaz: ${j.kayitli_cihaz ?? '?'}). ` +
            'Ayarlar ekranındaki push token, GitHub’daki EXPO_PUSH_TOKENS listesinde olmalı.',
        );
      if (!r.ok) throw new Error(j.hata || `Sunucu hatası (HTTP ${r.status})`);
      bot = { id: newId(), role: 'bot', text: j.yanit || '', charts: j.grafikler || [], warn: (j.dogrulanamayan || []).length > 0 };
    } catch (e: any) {
      const m = e?.name === 'AbortError' ? 'Yanıt çok uzun sürdü; soruyu daraltıp tekrar dener misin?' : e?.message ?? String(e);
      bot = { id: newId(), role: 'bot', text: m, error: true };
    }
    current = [...current, bot];
    setMsgs(current);
    persist(current);
    setBusy(false);
  };

  const renderItem = ({ item }: { item: Msg }) =>
    item.role === 'user' ? (
      <View style={s.userBubble}>
        <Text style={s.userText}>{item.text}</Text>
      </View>
    ) : (
      <View style={s.botRow}>
        <View style={s.botAvatar}>
          <IconSpark size={16} color={c.accent} />
        </View>
        <View style={[s.botBubble, item.error && { backgroundColor: c.accentSoft }]}>
          <Text selectable style={[s.botText, item.error && { color: c.accent }]}>{item.text}</Text>
          {(item.charts ?? []).map((ch, i) => (
            <View key={i} style={s.chartBox}>
              <ShareableChart chart={ch} c={c} defaultPeriod="T" />
              {ch.tablo && ch.tablo.satirlar.length > 1 && <ChartTable t={ch.tablo} c={c} />}
            </View>
          ))}
          {item.warn && <Text style={s.warn}>Yanıttaki bazı rakamlar veriyle birebir eşleştirilemedi; kontrol etmeni öneririm.</Text>}
        </View>
      </View>
    );

  const empty = msgs.length === 0;

  return (
    <View style={{ flex: 1, paddingBottom: kbPad }}>
      {empty ? (
        <ScrollView contentContainerStyle={s.homeWrap} keyboardShouldPersistTaps="handled">
          <View style={{ flex: 1 }} />
          <Text style={s.hello}>Merhaba{name ? ` ${name}` : ''}</Text>
          <Text style={s.helloSub}>Neye bakalım?</Text>
          <View style={s.grid}>
            {CARDS.map(({ Icon, title, sub, q }) => (
              <Pressable key={title} style={({ pressed }) => [s.card, pressed && { opacity: 0.75 }]} onPress={() => send(q)}>
                <View style={s.cardTop}>
                  <Icon size={26} color={c.text} />
                  <View style={s.cardGo}>
                    <IconArrowUp size={18} color={c.accent} />
                  </View>
                </View>
                <View>
                  <Text style={s.cardTitle}>{title}</Text>
                  <Text style={s.cardSub} numberOfLines={1}>{sub}</Text>
                </View>
              </Pressable>
            ))}
          </View>
        </ScrollView>
      ) : (
        <>
          <View style={s.chatTop}>
            <Text style={s.chatTitle}>Asistan</Text>
            <Pressable onPress={reset} hitSlop={10} style={({ pressed }) => [s.newBtn, pressed && { opacity: 0.7 }]}>
              <IconPlus size={16} color={c.text} />
              <Text style={s.newText}>Yeni sohbet</Text>
            </Pressable>
          </View>
          <FlatList
            ref={listRef}
            data={msgs}
            keyExtractor={(m) => m.id}
            renderItem={renderItem}
            contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 8, paddingBottom: 16 }}
            keyboardShouldPersistTaps="handled"
            onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: true })}
            ListFooterComponent={
              busy ? (
                <View style={s.botRow}>
                  <View style={s.botAvatar}>
                    <IconSpark size={16} color={c.accent} />
                  </View>
                  <View style={[s.botBubble, { flexDirection: 'row', alignItems: 'center', gap: 10 }]}>
                    <ActivityIndicator color={c.accent} />
                    <Text style={[s.botText, { color: c.muted }]}>Veriler getiriliyor…</Text>
                  </View>
                </View>
              ) : null
            }
          />
        </>
      )}

      <View ref={inputRef} style={s.inputWrap} collapsable={false}>
        <View style={s.inputPill}>
          <TextInput
            style={s.input}
            value={input}
            onChangeText={setInput}
            placeholder={listening ? 'Dinliyorum…' : 'Veri Merkezi’ne sor'}
            placeholderTextColor={listening ? c.accent : c.faint}
            multiline
            maxLength={1000}
            editable={!busy}
          />
          {!input.trim() || listening ? (
            <Pressable
              style={[s.sendBtn, !listening && { backgroundColor: c.raised }, busy && { opacity: 0.35 }]}
              disabled={busy}
              onPress={toggleMic}
              hitSlop={6}
              accessibilityLabel="Sesle sor"
            >
              <IconMic size={20} color={listening ? c.onAccent : c.text} />
            </Pressable>
          ) : (
            <Pressable
              style={[s.sendBtn, busy && { opacity: 0.35 }]}
              disabled={busy}
              onPress={() => send(input)}
              hitSlop={6}
            >
              <IconArrowUp size={20} color={c.onAccent} stroke={2.4} />
            </Pressable>
          )}
        </View>
        {!!micErr && <Text style={{ color: c.accent, fontFamily: F.m, fontSize: 12, marginTop: 6, marginLeft: 8 }}>{micErr}</Text>}
      </View>
    </View>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    homeWrap: { flexGrow: 1, paddingHorizontal: 20, paddingTop: 24, paddingBottom: 12 },
    hello: { color: c.accent, fontFamily: F.xb, fontSize: 38, letterSpacing: -0.8, lineHeight: 46 },
    helloSub: { color: c.muted, fontFamily: F.m, fontSize: 19, marginTop: 4, marginBottom: 26 },
    grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 12 },
    card: { width: '48.5%', height: 150, backgroundColor: c.surface, borderRadius: 26, padding: 18, justifyContent: 'space-between' },
    cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
    cardGo: { width: 34, height: 34, borderRadius: 17, backgroundColor: c.raised, alignItems: 'center', justifyContent: 'center' },
    cardTitle: { color: c.text, fontFamily: F.b, fontSize: 18, letterSpacing: -0.2 },
    cardSub: { color: c.muted, fontFamily: F.m, fontSize: 14, marginTop: 4 },
    chatTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, paddingTop: 10, paddingBottom: 6 },
    chatTitle: { color: c.text, fontFamily: F.xb, fontSize: 22, letterSpacing: -0.4 },
    newBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: c.surface, borderRadius: 999, paddingVertical: 8, paddingHorizontal: 14 },
    newText: { color: c.text, fontFamily: F.sb, fontSize: 13 },
    userBubble: { alignSelf: 'flex-end', maxWidth: '84%', backgroundColor: c.accent, borderRadius: 22, borderBottomRightRadius: 6, paddingVertical: 11, paddingHorizontal: 16, marginBottom: 14 },
    userText: { color: c.onAccent, fontFamily: F.sb, fontSize: 15, lineHeight: 21 },
    botRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginBottom: 16 },
    botAvatar: { width: 30, height: 30, borderRadius: 15, backgroundColor: c.accentSoft, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
    botBubble: { flex: 1, backgroundColor: c.surface, borderRadius: 22, borderTopLeftRadius: 6, padding: 16 },
    botText: { color: c.text, fontFamily: F.m, fontSize: 15, lineHeight: 23 },
    chartBox: { marginTop: 14, padding: 14, backgroundColor: c.raised, borderRadius: 18 },
    warn: { color: c.warn, fontFamily: F.m, fontSize: 12, marginTop: 10, lineHeight: 17 },
    inputWrap: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 10, backgroundColor: c.bg },
    inputPill: {
      flexDirection: 'row', alignItems: 'flex-end', gap: 8, backgroundColor: c.raised, borderRadius: 30,
      borderWidth: 1, borderColor: c.line, paddingLeft: 20, paddingRight: 7, paddingVertical: 7,
      shadowColor: '#000', shadowOpacity: 0.06, shadowRadius: 12, shadowOffset: { width: 0, height: 2 }, elevation: 2,
    },
    input: { flex: 1, maxHeight: 120, color: c.text, fontFamily: F.m, fontSize: 16, paddingTop: 10, paddingBottom: 10 },
    sendBtn: { width: 44, height: 44, borderRadius: 22, backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center' },
  });
