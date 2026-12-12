import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Keyboard,
  KeyboardAvoidingView,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { initialWindowMetrics } from 'react-native-safe-area-context';
import { MiniChart, type ChartData } from './Chart';

type Colors = { bg: string; card: string; text: string; muted: string; line: string; accent: string; accentSoft: string; warn: string };
type Msg = { id: string; role: 'user' | 'bot'; text: string; charts?: ChartData[]; warn?: boolean; error?: boolean };

const CHAT_URL: string = Constants.expoConfig?.extra?.chatUrl ?? '';
const K_MSGS = 'ask-msgs-v1';
const K_SESSION = 'ask-session-v1';
const EXAMPLES = [
  'Son 1 yılda yıllık TÜFE nasıl seyretti?',
  'Dolar kuru bu ay ne kadar değişti?',
  'TCMB rezervleri son 8 haftada nasıl değişti?',
  'Bugünkü TÜİK bülteninde ne var?',
  'Yıllık TÜFE ile Yİ-ÜFE son 12 ayda nasıl seyretti?',
];

const newId = () => Math.random().toString(36).slice(2, 12);
// Android'in alt gezinme çubuğu (edge-to-edge) için alt boşluk
const BOTTOM_INSET = initialWindowMetrics?.insets.bottom ?? 0;

export function AskScreen({ c, token, tokenErr }: { c: Colors; token: string | null; tokenErr: string | null }) {
  const s = makeStyles(c);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [session, setSession] = useState<string>(newId());
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const listRef = useRef<FlatList<Msg>>(null);
  const [kbOpen, setKbOpen] = useState(false);

  useEffect(() => {
    const a = Keyboard.addListener('keyboardDidShow', () => setKbOpen(true));
    const b = Keyboard.addListener('keyboardDidHide', () => setKbOpen(false));
    return () => { a.remove(); b.remove(); };
  }, []);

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
      <View style={[s.botBubble, item.error && { borderColor: c.accent }]}>
        <Text selectable style={[s.botText, item.error && { color: c.accent }]}>{item.text}</Text>
        {(item.charts ?? []).map((ch, i) => (
          <View key={i} style={s.chartBox}>
            <MiniChart chart={ch} c={c} />
          </View>
        ))}
        {item.warn && <Text style={s.warn}>⚠ Yanıttaki bazı rakamlar veriyle birebir eşleştirilemedi; kontrol etmeni öneririm.</Text>}
      </View>
    );

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
      <View style={s.topRow}>
        <Text style={s.hint}>EVDS ve TÜİK bültenlerinden yanıtlar</Text>
        {msgs.length > 0 && (
          <Pressable onPress={reset} hitSlop={10}>
            <Text style={s.link}>Yeni sohbet</Text>
          </Pressable>
        )}
      </View>
      <FlatList
        ref={listRef}
        data={msgs}
        keyExtractor={(m) => m.id}
        renderItem={renderItem}
        contentContainerStyle={{ padding: 16, paddingBottom: 12, flexGrow: 1 }}
        keyboardShouldPersistTaps="handled"
        onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: true })}
        ListEmptyComponent={
          <View style={{ flex: 1, justifyContent: 'flex-end' }}>
            <Text style={s.emptyTitle}>Ne sormak istersin?</Text>
            <Text style={s.hint}>Türkiye ekonomisi verilerini sor; rakamlar TCMB EVDS’den ve TÜİK bültenlerinden gelir, sorguladığın serinin grafiği de çizilir.</Text>
            <View style={{ marginTop: 14, gap: 8 }}>
              {EXAMPLES.map((q) => (
                <Pressable key={q} style={({ pressed }) => [s.chip, pressed && { opacity: 0.7 }]} onPress={() => send(q)}>
                  <Text style={s.chipText}>{q}</Text>
                </Pressable>
              ))}
            </View>
          </View>
        }
        ListFooterComponent={
          busy ? (
            <View style={[s.botBubble, { flexDirection: 'row', alignItems: 'center', gap: 10 }]}>
              <ActivityIndicator color={c.accent} />
              <Text style={[s.botText, { color: c.muted }]}>Veriler getiriliyor…</Text>
            </View>
          ) : null
        }
      />
      <View style={[s.inputRow, { paddingBottom: 10 + (kbOpen ? 0 : BOTTOM_INSET) }]}>
        <TextInput
          style={s.input}
          value={input}
          onChangeText={setInput}
          placeholder="Bir soru yaz…"
          placeholderTextColor={c.muted}
          multiline
          maxLength={1000}
          editable={!busy}
          onSubmitEditing={() => send(input)}
        />
        <Pressable
          style={[s.sendBtn, (!input.trim() || busy) && { opacity: 0.4 }]}
          disabled={!input.trim() || busy}
          onPress={() => send(input)}
        >
          <Text style={s.sendText}>↑</Text>
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, paddingTop: 10 },
    hint: { color: c.muted, fontSize: 13, lineHeight: 18 },
    link: { color: c.accent, fontSize: 14, fontWeight: '700' },
    emptyTitle: { color: c.text, fontSize: 22, fontWeight: '800', marginBottom: 6 },
    chip: { backgroundColor: c.card, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, borderColor: c.line, paddingVertical: 12, paddingHorizontal: 14 },
    chipText: { color: c.text, fontSize: 15 },
    userBubble: { alignSelf: 'flex-end', maxWidth: '85%', backgroundColor: c.accent, borderRadius: 16, borderBottomRightRadius: 4, paddingVertical: 10, paddingHorizontal: 14, marginBottom: 10 },
    userText: { color: '#FFFFFF', fontSize: 15, lineHeight: 21 },
    botBubble: { alignSelf: 'stretch', backgroundColor: c.card, borderRadius: 16, borderBottomLeftRadius: 4, borderWidth: StyleSheet.hairlineWidth, borderColor: c.line, padding: 14, marginBottom: 10 },
    botText: { color: c.text, fontSize: 15, lineHeight: 22 },
    chartBox: { marginTop: 14, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.line },
    warn: { color: c.warn, fontSize: 12, marginTop: 10, lineHeight: 17 },
    inputRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, paddingHorizontal: 12, paddingTop: 8, paddingBottom: 14, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.line, backgroundColor: c.bg },
    input: { flex: 1, maxHeight: 120, backgroundColor: c.card, borderRadius: 20, borderWidth: 1, borderColor: c.line, paddingHorizontal: 14, paddingTop: 10, paddingBottom: 10, color: c.text, fontSize: 15 },
    sendBtn: { width: 42, height: 42, borderRadius: 21, backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center' },
    sendText: { color: '#FFFFFF', fontSize: 20, fontWeight: '800' },
  });
