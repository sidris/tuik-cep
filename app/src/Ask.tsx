import { useEffect, useRef, useState, type ReactNode } from 'react';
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
import { basliklar } from './kimlik';
import { IconArrowUp, IconBank, IconClock, IconClose, IconCompare, IconDoc, IconKontrol, IconMic, IconPlus, IconPulse, IconSoru, IconSpark } from './Icons';
import { Bas } from './Hareket';
import Svg, { Polyline } from 'react-native-svg';
import { PromptCards } from './PromptCards';
import { shareBrifingPdf } from './pdf';
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from 'expo-speech-recognition';

type Kart = { id: string; ad: string; deger: string; tarih: string; degisim?: { metin: string; yon: number; kiyas?: string }; kaynak?: string; uc?: string; spark?: number[] };
type Msg = {
  id: string; role: 'user' | 'bot'; text: string; charts?: ChartData[]; warn?: boolean; error?: boolean;
  mod?: 'toplanti'; kartlar?: Kart[]; retryQ?: string; retryMod?: 'toplanti'; model?: string;
};
type Conv = { id: string; baslik: string; zaman: number; msgs: Msg[] };
const DOWN = '#2F6FD0';

const CHAT_URL: string = Constants.expoConfig?.extra?.chatUrl ?? '';
const K_MSGS = 'ask-msgs-v1';
const K_SESSION = 'ask-session-v1';
const K_HIST = 'ask-history-v1';
const HIST_MAX = 30;

// Ağ hatalarını (java.net…, Network request failed) kullanıcıya anlaşılır yaz
const AG_HATASI = /network request failed|fetch failed|java\.net|socket|connect|unable to resolve|timed? ?out|ssl/i;
const AG_MESAJI = 'Sunucuya ulaşılamadı. İnternet bağlantını kontrol edip tekrar dener misin? Kurum, otel ya da misafir Wi‑Fi ağları bu adresi engelliyor olabilir; mobil veriyle denemek işe yarar.';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const tarihYaz = (t: number) => {
  const d = new Date(t), n = new Date();
  const saat = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  if (d.toDateString() === n.toDateString()) return `Bugün ${saat}`;
  const dun = new Date(n.getTime() - 864e5);
  if (d.toDateString() === dun.toDateString()) return `Dün ${saat}`;
  return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getFullYear()).slice(2)} ${saat}`;
};

function MiniSpark({ data, color }: { data: number[]; color: string }) {
  const v = data.filter((x) => typeof x === 'number' && Number.isFinite(x));
  if (v.length < 2) return null;
  const W = 64, H = 26, lo = Math.min(...v), hi = Math.max(...v), r = hi - lo || 1;
  const pts = v.map((y, i) => `${((i / (v.length - 1)) * W).toFixed(1)},${(H - 2 - ((y - lo) / r) * (H - 4)).toFixed(1)}`).join(' ');
  return (
    <Svg width={W} height={H}>
      <Polyline points={pts} fill="none" stroke={color} strokeWidth={1.8} strokeLinejoin="round" strokeLinecap="round" />
    </Svg>
  );
}


const ARACLAR: { id: AracId | 'toplanti'; ad: string; Icon: typeof IconDoc }[] = [
  { id: 'iddia', ad: 'İddia kontrolü', Icon: IconKontrol },
  { id: 'toplanti', ad: 'Toplantıya hazırlan', Icon: IconDoc },
  { id: 'zaman', ad: 'Zaman makinesi', Icon: IconClock },
  { id: 'benzer', ad: 'Benzer dönemler', Icon: IconCompare },
  { id: 'senaryo', ad: 'Senaryolar', Icon: IconPulse },
  { id: 'ppk', ad: 'PPK', Icon: IconBank },
];

const newId = () => Math.random().toString(36).slice(2, 12);

export type AracId = 'yarisma' | 'iddia' | 'zaman' | 'benzer' | 'senaryo' | 'ppk';

export function AskScreen({ c, token, tokenErr, name, pendingQ, onPendingDone, onArac, ust, ppkBugun, yarisma }: {
  onArac?: (a: AracId) => void; ust?: ReactNode; ppkBugun?: boolean;
  yarisma?: { bekliyor: boolean } | null; // açıksa araçların başında durur
  c: Colors; token: string | null; tokenErr: string | null; name: string; pendingQ?: string | null; onPendingDone?: () => void;
}) {
  const s = makeStyles(c);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [session, setSession] = useState<string>(newId());
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [kbPad, setKbPad] = useState(0);
  const [mode, setMode] = useState<'sor' | 'toplanti'>('sor');
  const [homeH, setHomeH] = useState(0);
  const [hist, setHist] = useState<Conv[]>([]);
  const [showHist, setShowHist] = useState(false);
  const textRef = useRef<TextInput>(null);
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
        const h = await AsyncStorage.getItem(K_HIST);
        let list: Conv[] = h ? JSON.parse(h) : [];
        // İlk açılış: geçmiş özelliğinden önceki son sohbeti de geçmişe al
        if (!h && m && ss) {
          const eski: Msg[] = JSON.parse(m);
          const ilk = eski.find((x) => x.role === 'user');
          if (ilk) list = [{ id: ss, baslik: ilk.text.slice(0, 90), zaman: Date.now(), msgs: eski }];
          await AsyncStorage.setItem(K_HIST, JSON.stringify(list));
        }
        setHist(list);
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

  const persist = (next: Msg[], sid: string = session) => {
    const son = next.slice(-40);
    AsyncStorage.setItem(K_MSGS, JSON.stringify(son)).catch(() => {});
    const ilk = son.find((x) => x.role === 'user');
    if (!ilk) return;
    setHist((h) => {
      const eski = h.find((x) => x.id === sid);
      const baslik = eski?.baslik ?? `${ilk.mod === 'toplanti' ? 'Toplantı: ' : ''}${ilk.text}`.slice(0, 90);
      // Yeni sohbet en üstte; eski sohbetlerin grafikleri yer kaplamasın diye 10. sıradan sonrası grafiksiz tutulur
      const list = [{ id: sid, baslik, zaman: Date.now(), msgs: son }, ...h.filter((x) => x.id !== sid)]
        .slice(0, HIST_MAX)
        .map((cv, i) => (i < 10 ? cv : { ...cv, msgs: cv.msgs.map(({ charts, ...m }) => m) }));
      AsyncStorage.setItem(K_HIST, JSON.stringify(list)).catch(() => {});
      return list;
    });
  };

  const reset = async () => {
    const ns = newId();
    setSession(ns);
    setMsgs([]);
    setMode('sor');
    setShowHist(false);
    try {
      await AsyncStorage.multiSet([[K_SESSION, ns], [K_MSGS, '[]']]);
    } catch {}
  };

  const openConv = async (cv: Conv) => {
    setSession(cv.id);
    setMsgs(cv.msgs);
    setShowHist(false);
    setMode('sor');
    try {
      await AsyncStorage.multiSet([[K_SESSION, cv.id], [K_MSGS, JSON.stringify(cv.msgs)]]);
    } catch {}
  };

  const deleteConv = (id: string) => {
    setHist((h) => {
      const list = h.filter((x) => x.id !== id);
      AsyncStorage.setItem(K_HIST, JSON.stringify(list)).catch(() => {});
      return list;
    });
    if (id === session) reset();
  };

  const send = async (q: string, modOverride?: 'sor' | 'toplanti', base?: Msg[]) => {
    const question = q.trim();
    if (!question || busy) return;
    const m = modOverride ?? mode;
    setInput('');
    setShowHist(false);
    if (m === 'toplanti') setMode('sor'); // brifingden sonra sorular normal akışta sürer
    const userMsg: Msg = { id: newId(), role: 'user', text: question, ...(m === 'toplanti' ? { mod: 'toplanti' as const } : {}) };
    const prev = base ?? msgs;
    let current = [...prev, userMsg];
    setMsgs(current);
    persist(current);
    setBusy(true);
    let bot: Msg;
    // Sunucudaki bağlamın süresi dolmuş olabilir: son mesajları da gönder (gerekirse kullanılır)
    const gecmis = prev.filter((x) => !x.error).slice(-8).map((x) => ({ rol: x.role, metin: x.text.slice(0, 1500) }));
    const istek = async () => {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), m === 'toplanti' ? 100000 : 75000);
      try {
        return await fetch(CHAT_URL, {
          method: 'POST',
          headers: { 'content-type': 'application/json', ...basliklar(token) },
          body: JSON.stringify({ soru: question, oturum: session, gecmis, ...(m === 'toplanti' ? { mod: 'toplanti' } : {}) }),
          signal: ctrl.signal,
        });
      } finally {
        clearTimeout(timer);
      }
    };
    try {
      if (!CHAT_URL) throw new Error('Sohbet sunucusu adresi tanımlı değil.');
      if (!token) throw new Error(tokenErr ?? 'Cihaz kaydı tamamlanmadı; birkaç saniye sonra tekrar dene.');
      let r: Response;
      try {
        r = await istek();
      } catch (e: any) {
        // Kısa kopmalarda bir kez daha dene
        if (e?.name === 'AbortError' || !AG_HATASI.test(String(e?.message ?? e))) throw e;
        await sleep(1500);
        r = await istek();
      }
      const j = await r.json().catch(() => ({}));
      if (r.status === 403) throw new Error('Bu cihazın erişimi açık değil. Ayarlar ekranından erişim durumuna bakabilirsin.');
      if (!r.ok) throw new Error(j.hata || `Sunucu hatası (HTTP ${r.status})`);
      bot = {
        id: newId(), role: 'bot', text: j.yanit || '', charts: j.grafikler || [], warn: (j.dogrulanamayan || []).length > 0,
        ...(j.mod === 'toplanti' ? { mod: 'toplanti' as const, kartlar: j.kartlar || [], model: j.model } : {}),
      };
    } catch (e: any) {
      const raw = String(e?.message ?? e);
      const t = e?.name === 'AbortError' ? 'Yanıt çok uzun sürdü; soruyu daraltıp tekrar dener misin?' : AG_HATASI.test(raw) ? AG_MESAJI : raw;
      bot = { id: newId(), role: 'bot', text: t, error: true, retryQ: question, ...(m === 'toplanti' ? { retryMod: 'toplanti' as const } : {}) };
    }
    current = [...current, bot];
    setMsgs(current);
    persist(current);
    setBusy(false);
  };

  // Hatalı yanıtı ve sorusunu kaldırıp soruyu yeniden gönder
  const retry = (item: Msg) => {
    if (!item.retryQ || busy) return;
    const i = msgs.findIndex((x) => x.id === item.id);
    const base = msgs.slice(0, Math.max(0, i - 1));
    send(item.retryQ, item.retryMod ?? 'sor', base);
  };

  const [pdfBusy, setPdfBusy] = useState<string | null>(null);
  const brifingPdf = async (item: Msg) => {
    const i = msgs.findIndex((x) => x.id === item.id);
    const konu = [...msgs.slice(0, i)].reverse().find((x) => x.role === 'user')?.text ?? 'Toplantı';
    setPdfBusy(item.id);
    try {
      await shareBrifingPdf(konu, item.text, item.kartlar ?? [], item.model);
    } catch (e: any) {
      setMicErr(`PDF hazırlanamadı: ${e?.message ?? e}`);
    } finally {
      setPdfBusy(null);
    }
  };

  const renderKart = (k: Kart) => {
    const renk = k.degisim && k.degisim.yon < 0 ? DOWN : k.degisim && k.degisim.yon > 0 ? c.accent : c.muted;
    return (
      <View key={k.id} style={s.kart}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.kartAd} numberOfLines={2}>{k.ad}</Text>
          <Text style={s.kartAlt} numberOfLines={1}>{k.tarih}{k.kaynak ? ` · ${k.kaynak}` : ''}</Text>
          {!!k.uc && <Text style={[s.kartUc, { color: renk === c.muted ? c.accent : renk }]} numberOfLines={2}>{k.uc}</Text>}
        </View>
        {!!k.spark && <MiniSpark data={k.spark} color={renk === c.muted ? c.accent : renk} />}
        <View style={{ alignItems: 'flex-end', marginLeft: 10 }}>
          <Text style={s.kartDeger}>{k.deger}</Text>
          {!!k.degisim && (
            <Text style={[s.kartDeg, { color: renk }]}>
              {k.degisim.yon > 0 ? '▲' : k.degisim.yon < 0 ? '▼' : '•'} {k.degisim.metin}
            </Text>
          )}
        </View>
      </View>
    );
  };

  const renderItem = ({ item }: { item: Msg }) =>
    item.role === 'user' ? (
      <View style={s.userBubble}>
        {item.mod === 'toplanti' && <Text style={s.userTag}>TOPLANTIYA HAZIRLAN</Text>}
        <Text style={s.userText}>{item.text}</Text>
      </View>
    ) : (
      <View style={s.botRow}>
        <View style={[s.botAvatar, { backgroundColor: c.accentSoft }]}>
          <IconSpark size={16} color={c.accent} />
        </View>
        <View style={[s.botBubble, item.error && { backgroundColor: c.accentSoft }]}>
          {item.mod === 'toplanti' && (item.kartlar ?? []).length > 0 && (
            <View style={s.kartlar}>
              <Text style={s.kartBaslik}>İlgili göstergeler</Text>
              {(item.kartlar ?? []).map(renderKart)}
            </View>
          )}
          <Text selectable style={[s.botText, item.error && { color: c.accent }]}>{item.text}</Text>
          {item.mod === 'toplanti' && !item.error && (
            <Pressable onPress={() => brifingPdf(item)} disabled={!!pdfBusy} hitSlop={6} style={({ pressed }) => [s.retryBtn, { flexDirection: 'row', alignItems: 'center', gap: 6 }, (pressed || !!pdfBusy) && { opacity: 0.6 }]}>
              {pdfBusy === item.id ? <ActivityIndicator size="small" color={c.onAccent} /> : <IconDoc size={15} color={c.onAccent} />}
              <Text style={s.retryText}>PDF olarak paylaş</Text>
            </Pressable>
          )}
          {item.error && !!item.retryQ && (
            <Pressable onPress={() => retry(item)} disabled={busy} hitSlop={6} style={({ pressed }) => [s.retryBtn, (pressed || busy) && { opacity: 0.6 }]}>
              <Text style={s.retryText}>Tekrar dene</Text>
            </Pressable>
          )}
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
  // Kart yüksekliği ekrana göre: araç satırı yazı kutusunun altında kalmasın (karşılama 92 + iki sıra araç 108 + boşluklar 38)
  const cardH = homeH ? Math.max(168, Math.min(210, Math.floor((homeH - 180) / 2))) : 188;
  const toplantiAc = () => { setMode('toplanti'); setTimeout(() => textRef.current?.focus(), 80); };

  const histRow = (cv: Conv) => (
    <Pressable key={cv.id} onPress={() => openConv(cv)} style={({ pressed }) => [s.histRow, pressed && { opacity: 0.7 }]}>
      <View style={s.histIcon}>
        {cv.baslik.startsWith('Toplantı: ') ? <IconDoc size={16} color={c.navy} /> : <IconSpark size={16} color={c.navy} />}
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={s.histTitle} numberOfLines={2}>{cv.baslik}</Text>
        <Text style={s.histSub}>{tarihYaz(cv.zaman)} · {cv.msgs.filter((x) => x.role === 'user').length} soru</Text>
      </View>
      <Pressable onPress={() => deleteConv(cv.id)} hitSlop={10} accessibilityLabel="Sohbeti sil" style={{ padding: 4 }}>
        <IconClose size={16} color={c.faint} />
      </Pressable>
    </Pressable>
  );

  if (showHist)
    return (
      <View style={{ flex: 1 }}>
        <View style={s.chatTop}>
          <Text style={s.chatTitle}>Sohbet geçmişi</Text>
          <Pressable onPress={() => setShowHist(false)} hitSlop={10} style={({ pressed }) => [s.newBtn, pressed && { opacity: 0.7 }]}>
            <IconClose size={14} color={c.text} />
            <Text style={s.newText}>Kapat</Text>
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 24 }}>
          <Pressable onPress={reset} style={({ pressed }) => [s.histNew, pressed && { opacity: 0.7 }]}>
            <IconPlus size={16} color={c.onAccent} />
            <Text style={s.histNewText}>Yeni sohbet</Text>
          </Pressable>
          {hist.length === 0 ? <Text style={s.histEmpty}>Henüz kayıtlı sohbet yok.</Text> : hist.map(histRow)}
          <Text style={s.histNote}>Son {HIST_MAX} sohbet bu telefonda saklanır. Eski bir sohbete dönünce kaldığın yerden sorabilirsin.</Text>
        </ScrollView>
      </View>
    );

  return (
    <View style={{ flex: 1, paddingBottom: kbPad }}>
      {empty ? (
        <ScrollView contentContainerStyle={s.homeWrap} keyboardShouldPersistTaps="handled" onLayout={(e) => setHomeH(e.nativeEvent.layout.height)}>
          <View style={s.helloRow}>
            <View style={{ flex: 1 }}>
              <Text style={s.hello} maxFontSizeMultiplier={1.15}>Merhaba{name ? <Text style={{ color: c.accent }}> {name}</Text> : ''}</Text>
              <Text style={s.helloSub} maxFontSizeMultiplier={1.15}>Neye bakalım?</Text>
            </View>
            {hist.length > 0 && (
              <Pressable onPress={() => setShowHist(true)} hitSlop={8} accessibilityLabel="Sohbet geçmişi" style={({ pressed }) => [s.iconBtn, { width: 42, height: 42, borderRadius: 21 }, pressed && { opacity: 0.7 }]}>
                <IconClock size={19} color={c.text} />
              </Pressable>
            )}
          </View>
          {ust}
          <PromptCards c={c} token={token} onSend={(q) => send(q, 'sor')} cardH={cardH} />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.araclar} contentContainerStyle={s.araclarIc}>
            {yarisma && (
              <Bas onPress={() => onArac?.('yarisma')} style={s.arac} accessibilityLabel={yarisma.bekliyor ? 'Günün soruları, bekliyor' : 'Günün soruları'}>
                <IconSoru size={17} color={c.accent} />
                <Text style={s.aracAd} maxFontSizeMultiplier={1.15}>Günün soruları</Text>
                {yarisma.bekliyor && <View style={{ width: 8, height: 8, borderRadius: 4, overflow: 'hidden', backgroundColor: c.accent }} />}
              </Bas>
            )}
            {ARACLAR.filter((a) => a.id !== 'ppk' || !ppkBugun).map(({ id, ad, Icon }) => (
              <Bas key={id} onPress={() => (id === 'toplanti' ? toplantiAc() : onArac?.(id))} style={s.arac}>
                <Icon size={17} color={c.accent} />
                <Text style={s.aracAd} maxFontSizeMultiplier={1.15}>{ad}</Text>
              </Bas>
            ))}
          </ScrollView>
          {hist.length > 0 && (
            <View style={{ marginTop: 22 }}>
              <View style={s.recentHead}>
                <Text style={s.recentTitle}>Son sohbetler</Text>
                <Pressable onPress={() => setShowHist(true)} hitSlop={10}>
                  <Text style={s.recentAll}>Tümü</Text>
                </Pressable>
              </View>
              {hist.slice(0, 3).map(histRow)}
            </View>
          )}
        </ScrollView>
      ) : (
        <>
          <View style={s.chatTop}>
            <Text style={s.chatTitle}>Asistan</Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Pressable onPress={toplantiAc} disabled={busy} hitSlop={8} accessibilityLabel="Toplantıya hazırlan" style={({ pressed }) => [s.newBtn, mode === 'toplanti' && { backgroundColor: c.accentSoft }, pressed && { opacity: 0.7 }]}>
                <IconDoc size={16} color={c.navy} />
                <Text style={[s.newText, { color: c.navy }]}>Toplantı</Text>
              </Pressable>
              <Pressable onPress={() => setShowHist(true)} hitSlop={8} accessibilityLabel="Sohbet geçmişi" style={({ pressed }) => [s.iconBtn, pressed && { opacity: 0.7 }]}>
                <IconClock size={17} color={c.text} />
              </Pressable>
              <Pressable onPress={reset} hitSlop={8} accessibilityLabel="Yeni sohbet" style={({ pressed }) => [s.iconBtn, pressed && { opacity: 0.7 }]}>
                <IconPlus size={17} color={c.text} />
              </Pressable>
            </View>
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
                    <IconSpark size={16} color={c.navy} />
                  </View>
                  <View style={[s.botBubble, { flexDirection: 'row', alignItems: 'center', gap: 10 }]}>
                    <ActivityIndicator color={c.accent} />
                    <Text style={[s.botText, { color: c.muted }]}>{msgs[msgs.length - 1]?.mod === 'toplanti' ? 'Konuyla ilgili göstergeler toplanıyor…' : 'Veriler getiriliyor…'}</Text>
                  </View>
                </View>
              ) : null
            }
          />
        </>
      )}

      <View ref={inputRef} style={s.inputWrap} collapsable={false}>
        {mode === 'toplanti' && (
          <View style={s.modeRow}>
            <Pressable onPress={() => setMode('sor')} disabled={busy} hitSlop={6} style={({ pressed }) => [s.modeChip, s.modeChipOn, pressed && { opacity: 0.75 }]}>
              <IconDoc size={15} color={c.onAccent} />
              <Text style={[s.modeText, { color: c.onAccent }]}>Toplantıya hazırlan</Text>
              <IconClose size={13} color={c.onAccent} />
            </Pressable>
            <Text style={s.modeHint} numberOfLines={2}>Konuyu yaz; ilgili göstergeleri özetleyeyim.</Text>
          </View>
        )}
        <View style={s.inputPill}>
          <TextInput
            ref={textRef}
            style={s.input}
            value={input}
            onChangeText={setInput}
            placeholder={listening ? 'Dinliyorum…' : mode === 'toplanti' ? 'Toplantının konusu, ör. konut piyasası' : 'Veri Merkezi’ne sor'}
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
    homeWrap: { flexGrow: 1, paddingHorizontal: 20, paddingTop: 12, paddingBottom: 8 },
    hello: { color: c.navy, fontFamily: F.xb, fontSize: 38, letterSpacing: -0.8, lineHeight: 46 },
    helloSub: { color: c.muted, fontFamily: F.m, fontSize: 18 },
    helloRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 10 },
    araclar: { marginHorizontal: -20, marginTop: 4, flexGrow: 0 },
    araclarIc: { paddingHorizontal: 20, paddingVertical: 10, gap: 8 },
    arac: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: c.surface, boxShadow: c.golge, borderRadius: 999, paddingHorizontal: 15, height: 42 },
    aracAd: { color: c.navy, fontFamily: F.b, fontSize: 13 },
    grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 12 },
    card: { width: '48.5%', height: 150, backgroundColor: c.surface, boxShadow: c.golge, borderRadius: 26, padding: 18, justifyContent: 'space-between' },
    cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
    cardGo: { width: 34, height: 34, borderRadius: 17, backgroundColor: c.raised, alignItems: 'center', justifyContent: 'center' },
    cardTitle: { color: c.text, fontFamily: F.b, fontSize: 18, letterSpacing: -0.2 },
    cardSub: { color: c.muted, fontFamily: F.m, fontSize: 14, marginTop: 4 },
    chatTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, paddingTop: 10, paddingBottom: 6 },
    chatTitle: { color: c.text, fontFamily: F.xb, fontSize: 22, letterSpacing: -0.4 },
    newBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: c.surface, boxShadow: c.golge, borderRadius: 999, paddingVertical: 8, paddingHorizontal: 14 },
    newText: { color: c.text, fontFamily: F.sb, fontSize: 13 },
    userBubble: { alignSelf: 'flex-end', maxWidth: '84%', backgroundColor: c.navyFill, borderRadius: 22, borderBottomRightRadius: 6, paddingVertical: 11, paddingHorizontal: 16, marginBottom: 14 },
    userText: { color: c.onAccent, fontFamily: F.sb, fontSize: 15, lineHeight: 21 },
    botRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginBottom: 16 },
    botAvatar: { width: 30, height: 30, borderRadius: 15, backgroundColor: c.navySoft, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
    botBubble: { flex: 1, backgroundColor: c.surface, boxShadow: c.golge, borderRadius: 22, borderTopLeftRadius: 6, padding: 16 },
    botText: { color: c.text, fontFamily: F.m, fontSize: 15, lineHeight: 23 },
    chartBox: { marginTop: 14, paddingTop: 14, borderTopWidth: 1, borderTopColor: c.line },
    warn: { color: c.warn, fontFamily: F.m, fontSize: 12, marginTop: 10, lineHeight: 17 },
    inputWrap: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 14 },
    inputPill: {
      flexDirection: 'row', alignItems: 'flex-end', gap: 8, backgroundColor: c.surface, boxShadow: c.golge, borderRadius: 30,
      paddingLeft: 20, paddingRight: 7, paddingVertical: 7,
    },
    input: { flex: 1, maxHeight: 120, color: c.text, fontFamily: F.m, fontSize: 16, paddingTop: 10, paddingBottom: 10 },
    sendBtn: { width: 44, height: 44, borderRadius: 22, backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center' },
    iconBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: c.surface, boxShadow: c.golge, alignItems: 'center', justifyContent: 'center' },
    userTag: { color: c.onAccent, opacity: 0.8, fontFamily: F.b, fontSize: 10.5, letterSpacing: 1, marginBottom: 3 },
    kartlar: { marginBottom: 14, gap: 8 },
    kartBaslik: { color: c.muted, fontFamily: F.b, fontSize: 11, letterSpacing: 1, textTransform: 'uppercase', marginBottom: 2 },
    kart: { flexDirection: 'row', alignItems: 'center', backgroundColor: c.raised, borderRadius: 16, paddingVertical: 11, paddingHorizontal: 13, gap: 8 },
    kartAd: { color: c.text, fontFamily: F.b, fontSize: 14, lineHeight: 18 },
    kartAlt: { color: c.faint, fontFamily: F.m, fontSize: 11.5, marginTop: 2 },
    kartUc: { fontFamily: F.sb, fontSize: 11.5, marginTop: 3, lineHeight: 15 },
    kartDeger: { color: c.text, fontFamily: F.xb, fontSize: 15 },
    kartDeg: { fontFamily: F.b, fontSize: 12, marginTop: 2 },
    retryBtn: { alignSelf: 'flex-start', marginTop: 12, backgroundColor: c.navyFill, borderRadius: 999, paddingVertical: 8, paddingHorizontal: 16 },
    retryText: { color: c.onAccent, fontFamily: F.b, fontSize: 13 },
    modeRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 8, paddingLeft: 4 },
    modeChip: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 999, borderWidth: 1, borderColor: c.navySoft, backgroundColor: c.navySoft, paddingVertical: 6, paddingHorizontal: 12 },
    modeChipOn: { backgroundColor: c.navyFill, borderColor: c.navyFill },
    modeText: { color: c.navy, fontFamily: F.b, fontSize: 12.5 },
    modeHint: { flex: 1, color: c.muted, fontFamily: F.m, fontSize: 12 },
    recentHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
    recentTitle: { color: c.muted, fontFamily: F.b, fontSize: 12, letterSpacing: 1, textTransform: 'uppercase' },
    recentAll: { color: c.navy, fontFamily: F.b, fontSize: 13 },
    histRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: c.line },
    histIcon: { width: 34, height: 34, borderRadius: 17, backgroundColor: c.navySoft, alignItems: 'center', justifyContent: 'center' },
    histTitle: { color: c.text, fontFamily: F.sb, fontSize: 14.5, lineHeight: 19 },
    histSub: { color: c.faint, fontFamily: F.m, fontSize: 12, marginTop: 2 },
    histNew: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: c.navyFill, borderRadius: 999, paddingVertical: 12, marginTop: 6, marginBottom: 8 },
    histNewText: { color: c.onAccent, fontFamily: F.b, fontSize: 14 },
    histEmpty: { color: c.muted, fontFamily: F.m, fontSize: 14, marginTop: 20, textAlign: 'center' },
    histNote: { color: c.faint, fontFamily: F.m, fontSize: 12, marginTop: 16, lineHeight: 17 },
  });
