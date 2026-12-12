import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import Svg, { Polyline } from 'react-native-svg';
import type { ChartData } from './Chart';
import { ShareableChart } from './ShareChart';
import { IconChevronLeft, IconSpark } from './Icons';
import { F, type Colors } from './theme';

type Card = {
  id: string;
  ad: string;
  deger: string;
  tarih: string;
  degisim: { metin: string; yon: number; kiyas: string };
  not: string;
  kod: string;
  grafik: ChartData;
};

const CHAT_URL: string = Constants.expoConfig?.extra?.chatUrl ?? '';
const API = CHAT_URL.replace(/\/chat$/, '/gostergeler');
const K_CACHE = 'indicators-cache-v1';

function Spark({ data, color, width = 120, height = 34 }: { data: number[]; color: string; width?: number; height?: number }) {
  if (data.length < 2) return null;
  const min = Math.min(...data);
  const max = Math.max(...data);
  const span = max - min || 1;
  const pts = data.map((v, i) => `${(i / (data.length - 1)) * width},${height - 3 - ((v - min) / span) * (height - 6)}`).join(' ');
  return (
    <Svg width={width} height={height}>
      <Polyline points={pts} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
    </Svg>
  );
}

export function IndicatorsScreen({ c, token, onAsk }: { c: Colors; token: string | null; onAsk: (q: string) => void }) {
  const s = makeStyles(c);
  const [cards, setCards] = useState<Card[]>([]);
  const [updated, setUpdated] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState<Card | null>(null);
  const [cardW, setCardW] = useState(0);

  const load = useCallback(async (fresh = false) => {
    if (!token) { setErr('Bildirim kimliği henüz alınmadı; birazdan aşağı çekip yenile.'); return; }
    setLoading(true);
    setErr(null);
    try {
      const r = await fetch(`${API}${fresh ? '?yenile=1' : ''}`, { headers: { 'x-device': token } });
      const j = await r.json().catch(() => ({}));
      if (r.status === 403) throw new Error('Bu cihaz yetkili değil. Ayarlar’daki kimlik GitHub’daki EXPO_PUSH_TOKENS kaydında olmalı.');
      if (!r.ok) throw new Error(j.hata || `Sunucu hatası (HTTP ${r.status})`);
      setCards(j.kartlar || []);
      setUpdated(j.guncelleme || '');
      AsyncStorage.setItem(K_CACHE, JSON.stringify(j)).catch(() => {});
    } catch (e: any) {
      setErr(e?.message ?? String(e));
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    AsyncStorage.getItem(K_CACHE).then((v) => {
      if (v) { const j = JSON.parse(v); setCards(j.kartlar || []); setUpdated(j.guncelleme || ''); }
    }).catch(() => {});
  }, []);
  useEffect(() => { if (token) load(); }, [token, load]);

  const upd = updated ? new Date(updated) : null;
  const updText = upd ? `${String(upd.getHours()).padStart(2, '0')}:${String(upd.getMinutes()).padStart(2, '0')} itibarıyla · TCMB EVDS` : 'TCMB EVDS';

  return (
    <>
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 28 }}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={() => load(true)} colors={[c.accent]} tintColor={c.accent} />}
      >
        <View style={s.head}>
          <Text style={s.title}>Göstergeler</Text>
          <Text style={s.sub}>{updText}</Text>
        </View>
        {err && <Text style={s.err}>{err}</Text>}
        {!cards.length && loading && <ActivityIndicator style={{ marginTop: 40 }} color={c.accent} />}
        <View style={s.grid} onLayout={(e) => setCardW((e.nativeEvent.layout.width - 12) / 2)}>
          {cards.map((k) => (
            <Pressable key={k.id} style={({ pressed }) => [s.card, pressed && { opacity: 0.8 }]} onPress={() => setOpen(k)}>
              <Text style={s.cardName} numberOfLines={1}>{k.ad}</Text>
              <Text style={s.cardValue} numberOfLines={1} adjustsFontSizeToFit>{k.deger}</Text>
              <View style={s.changeRow}>
                <Text style={[s.change, { color: k.degisim.yon > 0 ? c.accent : k.degisim.yon < 0 ? '#2F6FD0' : c.muted }]}>
                  {k.degisim.yon > 0 ? '▲' : k.degisim.yon < 0 ? '▼' : '•'} {k.degisim.metin}
                </Text>
              </View>
              <View style={{ marginTop: 10 }}>
                {cardW > 0 && <Spark data={k.grafik.series[0].data.filter((v): v is number => v != null)} color={c.accent} width={cardW - 32} />}
              </View>
              <Text style={s.cardDate}>{k.tarih}</Text>
            </Pressable>
          ))}
        </View>
        {!!cards.length && <Text style={s.foot}>Değişimler: oranlarda önceki döneme göre puan farkı, kur ve rezervde dönem başına göre yüzde değişim. ▲/▼ yalnızca yönü gösterir.</Text>}
      </ScrollView>

      <Modal visible={!!open} animationType="slide" onRequestClose={() => setOpen(null)}>
        {open && (
          <View style={[s.modal, { paddingTop: Constants.statusBarHeight }]}>
            <View style={s.modalBar}>
              <Pressable style={s.circleBtn} onPress={() => setOpen(null)} hitSlop={8}>
                <IconChevronLeft size={22} color={c.text} />
              </Pressable>
            </View>
            <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 40 }}>
              <Text style={s.mName}>{open.ad}</Text>
              <Text style={s.mValue}>{open.deger}</Text>
              <Text style={s.mMeta}>{open.tarih} · {open.degisim.metin} {open.degisim.kiyas}</Text>
              <View style={s.panel}>
                <ShareableChart chart={open.grafik} c={c} source={`Kaynak: TCMB EVDS (${open.kod})`} />
              </View>
              {!!open.not && <Text style={s.note}>{open.not}</Text>}
              <Text style={s.note}>Seri kodu: {open.kod}</Text>
              <Pressable
                style={({ pressed }) => [s.askBtn, pressed && { opacity: 0.8 }]}
                onPress={() => { const q = `${open.ad} son 1 yılda nasıl seyretti?`; setOpen(null); onAsk(q); }}
              >
                <IconSpark size={18} color={c.onAccent} stroke={2} />
                <Text style={s.askText}>Asistan’a sor</Text>
              </Pressable>
            </ScrollView>
          </View>
        )}
      </Modal>
    </>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    head: { paddingTop: 22, paddingBottom: 18 },
    title: { color: c.text, fontFamily: F.xb, fontSize: 32, letterSpacing: -0.8 },
    sub: { color: c.muted, fontFamily: F.m, fontSize: 14, marginTop: 4 },
    err: { color: c.accent, fontFamily: F.m, fontSize: 14, marginBottom: 12 },
    grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 12 },
    card: { width: '48.5%', backgroundColor: c.surface, borderRadius: 24, padding: 16 },
    cardName: { color: c.muted, fontFamily: F.sb, fontSize: 13 },
    cardValue: { color: c.text, fontFamily: F.xb, fontSize: 24, marginTop: 6, letterSpacing: -0.5, fontVariant: ['tabular-nums'] },
    changeRow: { flexDirection: 'row', marginTop: 4 },
    change: { fontFamily: F.b, fontSize: 12, fontVariant: ['tabular-nums'] },
    cardDate: { color: c.faint, fontFamily: F.m, fontSize: 11, marginTop: 6 },
    foot: { color: c.faint, fontFamily: F.m, fontSize: 11, lineHeight: 16, marginTop: 16 },
    modal: { flex: 1, backgroundColor: c.bg },
    modalBar: { flexDirection: 'row', paddingHorizontal: 16, paddingTop: 8, paddingBottom: 8 },
    circleBtn: { width: 42, height: 42, borderRadius: 21, backgroundColor: c.surface, alignItems: 'center', justifyContent: 'center' },
    mName: { color: c.muted, fontFamily: F.sb, fontSize: 15, marginTop: 6 },
    mValue: { color: c.text, fontFamily: F.xb, fontSize: 40, letterSpacing: -1, marginTop: 4, fontVariant: ['tabular-nums'] },
    mMeta: { color: c.muted, fontFamily: F.m, fontSize: 14, marginTop: 4, marginBottom: 18 },
    panel: { backgroundColor: c.raised, borderRadius: 22, padding: 14, borderWidth: StyleSheet.hairlineWidth, borderColor: c.line },
    note: { color: c.faint, fontFamily: F.m, fontSize: 12, marginTop: 12 },
    askBtn: { flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: c.accent, borderRadius: 999, paddingVertical: 15, marginTop: 24 },
    askText: { color: c.onAccent, fontFamily: F.b, fontSize: 16 },
  });
