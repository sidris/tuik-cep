// Bilgi yarışması: günde üç soru. Soru havuzu sunucudan gelir (bot/yarisma.js), seçim ve puan yalnızca bu telefonda tutulur.
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Pressable, Switch, Text, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Haptics from 'expo-haptics';
import * as Notifications from 'expo-notifications';
import Svg, { Circle, Polyline } from 'react-native-svg';
import { Durum, Ekran, ortak } from './Ekran';
import { Bas, Giris } from './Hareket';
import { api } from './kimlik';
import { F, type Colors } from './theme';

export type Soru = { anahtar: string; id: string; ad: string; onem: number; yeni: boolean; soru: string; secenekler: string[]; dogru: number; dogruMetin: string; donem: string; onceki?: { deger: string; donem: string }; seri?: number[]; kaynak: string };
export type Kayit = {
  acik: boolean; saat: string;
  gun: { tarih: string; sorular: Soru[]; cevaplar: number[] } | null;
  aylar: Record<string, { d: number; t: number }>;
  tekrar: Record<string, string>; // yanlış bilinen soru → yeniden sorulacağı gün
  son: Record<string, string>; // soru → en son sorulduğu gün
};
const K = 'yarisma-v1';
const BOS: Kayit = { acik: false, saat: '12:30', gun: null, aylar: {}, tekrar: {}, son: {} };
const SAATLER = ['09:30', '12:30', '15:30', '18:00', '20:30'];
const ADET = 3, TEKRAR_GUN = 3, ARA_GUN = 4, ILERI_GUN = 14;

export const yerelGun = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const gunEkle = (g: string, n: number) => { const [y, m, d] = g.split('-').map(Number); return yerelGun(new Date(y, m - 1, d + n)); };

// Sıra: tekrar günü gelenler, yeni açıklananlar, sonra önem ağırlıklı rastgele. Aynı gösterge aynı gün iki kez sorulmaz.
export function gununSorulari(havuz: Soru[], k: Pick<Kayit, 'tekrar' | 'son'>, gun: string, rastgele: () => number = Math.random): Soru[] {
  const sec: Soru[] = [];
  const ekle = (q?: Soru) => { if (q && sec.length < ADET && !sec.some((x) => x.id === q.id)) sec.push(q); };
  const karistir = (l: Soru[]) => l.map((q) => ({ q, r: Math.pow(rastgele(), 1 / Math.max(1, q.onem)) })).sort((a, b) => b.r - a.r).map((x) => x.q);
  havuz.filter((q) => k.tekrar[q.anahtar] && k.tekrar[q.anahtar] <= gun).slice(0, 2).forEach(ekle);
  const taze = (q: Soru) => !k.son[q.anahtar] || k.son[q.anahtar] <= gunEkle(gun, -ARA_GUN);
  karistir(havuz.filter((q) => q.yeni && taze(q))).slice(0, 2).forEach(ekle);
  karistir(havuz.filter(taze)).forEach(ekle);
  karistir(havuz).forEach(ekle); // havuz küçükse aralık koşulu aranmaz
  return sec;
}

export function cevapla(k: Kayit, secim: number): Kayit {
  const g = k.gun;
  if (!g || g.cevaplar.length >= g.sorular.length) return k;
  const q = g.sorular[g.cevaplar.length], dogru = secim === q.dogru, ay = g.tarih.slice(0, 7), a = k.aylar[ay] ?? { d: 0, t: 0 };
  const tekrar = { ...k.tekrar };
  if (dogru) delete tekrar[q.anahtar]; else tekrar[q.anahtar] = gunEkle(g.tarih, TEKRAR_GUN);
  return { ...k, gun: { ...g, cevaplar: [...g.cevaplar, secim] }, aylar: { ...k.aylar, [ay]: { d: a.d + (dogru ? 1 : 0), t: a.t + 1 } }, tekrar, son: { ...k.son, [q.anahtar]: g.tarih } };
}

// Hatırlatmalar telefonda kurulur: önümüzdeki iki hafta için günde bir. Uygulama hiç açılmazsa kendiliğinden biter.
let planSirasi: Promise<void> = Promise.resolve();
function planla(k: Kayit) {
  planSirasi = planSirasi.then(async () => {
    const l = await Notifications.getAllScheduledNotificationsAsync();
    await Promise.all(l.filter((n) => n.identifier.startsWith('yarisma-')).map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier)));
    if (!k.acik) return;
    await Notifications.setNotificationChannelAsync('yarisma', { name: 'Bilgi yarışması', importance: Notifications.AndroidImportance.DEFAULT });
    const bugun = yerelGun(), bitti = k.gun?.tarih === bugun && k.gun.cevaplar.length >= k.gun.sorular.length;
    const [sa, dk] = k.saat.split(':').map(Number), n = new Date();
    for (let i = 0; i < ILERI_GUN; i++) {
      const t = new Date(n.getFullYear(), n.getMonth(), n.getDate() + i, sa, dk);
      if (t.getTime() <= Date.now() + 60000 || (i === 0 && bitti)) continue;
      await Notifications.scheduleNotificationAsync({
        identifier: `yarisma-${yerelGun(t)}`, content: { title: 'Günün üç sorusu', body: 'Son rakamlar aklında mı?', data: { tab: 'yarisma' } },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: t, channelId: 'yarisma' },
      });
    }
  }).catch(() => {});
}

export function useYarisma() {
  const [k, setK] = useState<Kayit>(BOS);
  const ref = useRef(k);
  const [bugun, setBugun] = useState(yerelGun());
  const yaz = useCallback((n: Kayit, plan = false) => { ref.current = n; setK(n); AsyncStorage.setItem(K, JSON.stringify(n)).catch(() => {}); if (plan) planla(n); }, []);
  useEffect(() => {
    AsyncStorage.getItem(K).then((v) => { const n = { ...BOS, ...(v ? JSON.parse(v) : {}) }; ref.current = n; setK(n); if (n.acik) planla(n); }).catch(() => {});
    const s = AppState.addEventListener('change', (d) => { if (d === 'active') { setBugun(yerelGun()); if (ref.current.acik) planla(ref.current); } });
    return () => s.remove();
  }, []);
  const bekliyor = k.acik && !(k.gun?.tarih === bugun && k.gun.cevaplar.length >= k.gun.sorular.length);
  return { k, ref, yaz, bekliyor };
}
export type YarismaDurum = ReturnType<typeof useYarisma>;

// ---------------------------------------------------------------- ekran

function Cizgi({ v, c }: { v: number[]; c: Colors }) {
  const W = 260, H = 46, a = Math.min(...v), b = Math.max(...v), p = v.map((y, i) => [4 + (i / (v.length - 1)) * (W - 10), H - 6 - ((y - a) / (b - a || 1)) * (H - 12)]);
  const son = p[p.length - 1];
  return (
    <Svg width="100%" height={H} viewBox={`0 0 ${W} ${H}`}>
      <Polyline points={p.map((x) => x.map((n) => n.toFixed(1)).join(',')).join(' ')} fill="none" stroke={c.navy} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
      <Circle cx={son[0]} cy={son[1]} r={4} fill={c.accent} />
    </Svg>
  );
}

export function Yarisma({ c, visible, onClose, token, d, onGosterge }: { c: Colors; visible: boolean; onClose: () => void; token: string | null; d: YarismaDurum; onGosterge: (id: string) => void }) {
  const s = ortak(c), { k, ref, yaz } = d;
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [i, setI] = useState(0); // ekrandaki soru; cevap verildikten sonra "Sonraki"ye kadar aynı kalır
  const hazirla = useCallback(async () => {
    const gun = yerelGun(), g = ref.current.gun;
    if (g?.tarih === gun) { setI(g.cevaplar.length); return; }
    setBusy(true); setErr(null);
    try {
      const h: Soru[] = (await api(token, '/yarisma')).sorular ?? [];
      const l = gununSorulari(h, ref.current, gun);
      if (l.length < ADET) throw new Error('Bugünün soruları hazırlanamadı. Birazdan tekrar dene.');
      yaz({ ...ref.current, gun: { tarih: gun, sorular: l, cevaplar: [] } }); setI(0);
    } catch (e: any) { setErr(e?.message ?? String(e)); } finally { setBusy(false); }
  }, [token, ref, yaz]);
  useEffect(() => { if (visible && token) hazirla(); }, [visible, token, hazirla]);

  const g = k.gun?.tarih === yerelGun() ? k.gun : null, q = g?.sorular[i], secim = g?.cevaplar[i], cevapli = secim !== undefined;
  const sec = (n: number) => {
    if (!q || cevapli) return;
    const y = cevapla(ref.current, n);
    try { (n === q.dogru ? Haptics.selectionAsync() : Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning)).catch(() => {}); } catch {}
    yaz(y, y.gun!.cevaplar.length >= y.gun!.sorular.length); // gün bittiyse bugünkü hatırlatma kaldırılır
  };
  const say = g ? g.cevaplar.filter((x, n) => x === g.sorular[n].dogru).length : 0;
  const ay = g ? k.aylar[g.tarih.slice(0, 7)] : undefined;

  return (
    <Ekran c={c} visible={visible} onClose={onClose} baslik="Günün üç sorusu" alt="Sorular resmî verilerden gelir. Bilemediklerin üç gün sonra yeniden sorulur.">
      {!token && <Text style={s.not}>Sorular için bu cihazın erişiminin açık olması gerekiyor.</Text>}
      <Durum c={c} busy={busy} err={err} onRetry={hazirla} />
      {g && q && !busy && (
        <Giris key={q.anahtar} dx={i ? 24 : 0} dy={i ? 0 : 12} style={{ flex: 0 }}>
          <View style={{ flexDirection: 'row', gap: 6, marginBottom: 14 }}>
            {g.sorular.map((x, n) => <View key={x.anahtar} style={{ flex: 1, height: 5, borderRadius: 3, overflow: 'hidden', backgroundColor: g.cevaplar[n] === undefined ? (n === i ? c.navy : c.line) : g.cevaplar[n] === x.dogru ? c.olumlu : c.accent }} />)}
          </View>
          <View style={[s.panel, { padding: 20 }]}>
            {q.yeni && <Text style={{ color: c.accent, fontFamily: F.b, fontSize: 13, marginBottom: 6 }}>Yeni açıklandı</Text>}
            <Text style={{ color: c.text, fontFamily: F.xb, fontSize: 23, lineHeight: 30, letterSpacing: -0.4 }}>{q.soru}</Text>
          </View>
          {q.secenekler.map((x, n) => {
            const dogru = cevapli && n === q.dogru, yanlis = cevapli && n === secim && n !== q.dogru;
            return (
              <Bas key={x} disabled={cevapli} onPress={() => sec(n)} accessibilityLabel={`${x}${dogru ? ', doğru cevap' : yanlis ? ', yanlış' : ''}`}
                style={{ flexDirection: 'row', alignItems: 'center', minHeight: 58, paddingHorizontal: 20, borderRadius: 20, marginBottom: 10, overflow: 'hidden', borderWidth: 2, borderColor: dogru ? c.olumlu : yanlis ? c.accent : c.surface, backgroundColor: c.surface, opacity: cevapli && !dogru && !yanlis ? 0.5 : 1 }}>
                <Text style={{ flex: 1, color: dogru ? c.olumlu : yanlis ? c.accent : c.text, fontFamily: F.b, fontSize: 18, fontVariant: ['tabular-nums'] }}>{x}</Text>
                {(dogru || yanlis) && <Text style={{ color: dogru ? c.olumlu : c.accent, fontFamily: F.b, fontSize: 14 }}>{dogru ? 'Doğru' : 'Senin cevabın'}</Text>}
              </Bas>
            );
          })}
          {cevapli && (
            <Giris dy={10} style={{ flex: 0 }}>
              <View style={[s.panel, { marginTop: 4 }]}>
                <Text style={s.kucuk}>{q.ad}</Text>
                <Text style={[s.deger, { fontSize: 22, marginTop: 2 }]}>{q.dogruMetin} <Text style={[s.kucuk, { fontSize: 13 }]}>{q.donem}</Text></Text>
                {q.onceki && <Text style={[s.govde, { marginTop: 2 }]}>Önceki: {q.onceki.deger} ({q.onceki.donem})</Text>}
                {!!q.seri && q.seri.length > 3 && <View style={{ marginTop: 10 }}><Cizgi v={q.seri} c={c} /></View>}
                <Text style={[s.kucuk, { marginTop: 8 }]}>Kaynak: {q.kaynak}</Text>
              </View>
              <Pressable onPress={() => setI(i + 1)} style={({ pressed }) => [s.dugme, { borderRadius: 999, minHeight: 52, marginTop: 6 }, pressed && { opacity: 0.85 }]}><Text style={[s.dugmeYazi, { fontSize: 16 }]}>{i + 1 < g.sorular.length ? 'Sonraki soru' : 'Sonucu gör'}</Text></Pressable>
            </Giris>
          )}
        </Giris>
      )}
      {g && !q && !busy && (
        <Giris dy={12} style={{ flex: 0 }}>
          <View style={[s.panel, { padding: 22 }]}>
            <Text style={{ color: c.text, fontFamily: F.xb, fontSize: 38, letterSpacing: -1 }}>{g.sorular.length} soruda {say} doğru</Text>
            {!!ay && <Text style={[s.govde, { marginTop: 4 }]}>Bu ay {ay.t} sorunun {ay.d} tanesini bildin, %{Math.round((ay.d / ay.t) * 100)}.</Text>}
          </View>
          <View style={s.panel}>
            {g.sorular.map((x, n) => {
              const iyi = g.cevaplar[n] === x.dogru, acilir = !['politika_faizi', 'ppk_tarih'].includes(x.id);
              return (
                <Pressable key={x.anahtar} disabled={!acilir} onPress={() => { onClose(); onGosterge(x.id); }} style={[s.satir, n === 0 && { borderTopWidth: 0 }]}>
                  <Text style={{ width: 18, color: iyi ? c.olumlu : c.accent, fontFamily: F.xb, fontSize: 15 }}>{iyi ? '✓' : '✕'}</Text>
                  <View style={{ flex: 1 }}><Text style={s.ad}>{x.ad}</Text><Text style={s.kucuk}>{x.donem}</Text></View>
                  <Text style={s.deger}>{x.dogruMetin}</Text>
                </Pressable>
              );
            })}
          </View>
          <Text style={s.not}>Yeni sorular yarın.</Text>
        </Giris>
      )}
    </Ekran>
  );
}

// ---------------------------------------------------------------- ayar

export function YarismaAyar({ c, d }: { c: Colors; d: YarismaDurum }) {
  const s = ortak(c), { k, ref, yaz } = d;
  return (
    <View style={[s.panel, { marginTop: 14 }]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ flex: 1 }}><Text style={[s.ad, { fontFamily: F.b, fontSize: 15 }]}>Bilgi yarışması</Text><Text style={s.kucuk}>Günde üç soruyla son rakamları hatırlatır. Puanın yalnızca bu telefonda kalır.</Text></View>
        <Switch value={k.acik} onValueChange={(v) => yaz({ ...ref.current, acik: v }, true)} trackColor={{ true: '#D50032', false: c.line }} thumbColor="#FFFFFF" accessibilityLabel="Bilgi yarışması" />
      </View>
      {k.acik && (
        <>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 }}>
            {SAATLER.map((t) => <Pressable key={t} onPress={() => yaz({ ...ref.current, saat: t }, true)} style={[s.cip, { backgroundColor: c.raised, boxShadow: 'none' }, k.saat === t && s.cipAcik]}><Text style={[s.cipYazi, k.saat === t && s.cipYaziAcik]}>{t}</Text></Pressable>)}
          </View>
          <Text style={[s.kucuk, { marginTop: 12 }]}>Hatırlatma günde bir kez gelir; o günün sorularını çözdüysen gelmez. Asistan ekranındaki “Günün soruları” düğmesinden de açabilirsin.</Text>
        </>
      )}
    </View>
  );
}
