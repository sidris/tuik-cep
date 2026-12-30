// PPK günü, hazır senaryolar, "ben yokken ne değişti" ve sabah brifingi ayarı
import { useCallback, useEffect, useState } from 'react';
import { AppState, Keyboard, Pressable, ScrollView, Switch, Text, TextInput, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { MiniChart } from './Chart';
import { Durum, Ekran, MAVI, ortak } from './Ekran';
import { IconClose } from './Icons';
import { Gecis } from './Gecis';
import { api } from './kimlik';
import { trParts } from './cb';
import { F, type Colors } from './theme';

const AYLAR = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
const gun = (iso: string) => `${Number(iso.slice(8, 10))} ${AYLAR[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
const renk = (c: Colors, y: number) => (y > 0 ? c.accent : y < 0 ? MAVI : c.muted);

// ---------------------------------------------------------------- PPK günü

type Karar = { id: string; baslik: string; ozet: string; tarih: string; one_cikanlar: string[]; degisen_ifadeler: { once: string; simdi: string }[] };
type Ppk = {
  toplanti: { zaman: string; gun: string; bugun: boolean; gecti: boolean } | null; faiz_metin: string; aciklandi: boolean; degisim: number; son_karar: string;
  beklenti: { metin: string; anket: string } | null; gostergeler: { ad: string; deger: string; tarih: string }[];
  secenekler: { bp: number; faiz: string; reel: string }[]; gecmis: { t: string; v: number }[]; karar: Karar | null; onceki: Karar | null;
  piyasa: { id: string; ad: string; once: string; simdi: string; degisim: string; yon: number }[] | null; not: string;
};

export const geriSayim = (iso: string, now: number) => {
  const d = Math.max(0, Date.parse(iso) - now), g = Math.floor(d / 864e5), h = Math.floor(d / 36e5) % 24, m = Math.floor(d / 6e4) % 60;
  return g ? `${g} gün ${h} saat` : h ? `${h} saat ${m} dk` : `${m} dk`;
};

export function PpkGunu({ c, visible, onClose, token, onKarar, onAsk }: { c: Colors; visible: boolean; onClose: () => void; token: string | null; onKarar: (id: string) => void; onAsk: (q: string) => void }) {
  const s = ortak(c);
  const [v, setV] = useState<Ppk | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());
  const yukle = useCallback(async (sessiz = false) => {
    if (!sessiz) setBusy(true);
    setErr(null);
    try { setV(await api(token, '/ppk')); } catch (e: any) { if (!sessiz) setErr(e?.message ?? String(e)); } finally { setBusy(false); }
  }, [token]);
  useEffect(() => { if (visible) yukle(!!v); }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps
  // Ekran açıkken: sayaç 20 saniyede bir, karar saatinden sonra veri dakikada bir yenilenir
  useEffect(() => {
    if (!visible) return;
    const a = setInterval(() => setNow(Date.now()), 20000);
    const canli = v?.toplanti?.bugun;
    const b = canli ? setInterval(() => { if (AppState.currentState === 'active' && Date.now() > Date.parse(v!.toplanti!.zaman)) yukle(true); }, 60000) : null;
    return () => { clearInterval(a); if (b) clearInterval(b); };
  }, [visible, v?.toplanti?.bugun, yukle]); // eslint-disable-line react-hooks/exhaustive-deps
  const t = v?.toplanti;
  const kutu = (k: Karar, ad: string) => (
    <>
      <Text style={s.bolum}>{ad}</Text>
      <View style={s.panel}>
        <Text style={s.deger}>{k.baslik}</Text>
        <Text style={[s.kucuk, { marginTop: 2 }]}>{gun(k.tarih)}</Text>
        <Text style={[s.govde, { marginTop: 8 }]}>{k.ozet}</Text>
        {k.degisen_ifadeler.map((x, i) => (
          <View key={i} style={{ marginTop: 10, backgroundColor: c.raised, borderRadius: 14, padding: 12 }}>
            <Text style={[s.kucuk, { textDecorationLine: 'line-through' }]}>{x.once}</Text>
            <Text style={[s.govde, { fontSize: 13.5, marginTop: 4 }]}>{x.simdi}</Text>
          </View>
        ))}
        <Pressable onPress={() => { onClose(); onKarar(k.id); }} hitSlop={8}><Text style={[s.cipYazi, { color: c.navy, marginTop: 12 }]}>Karar metnini aç ›</Text></Pressable>
      </View>
    </>
  );
  return (
    <Ekran c={c} visible={visible} onClose={onClose} baslik="PPK günü" alt={t ? `${t.bugun ? 'Bugün' : gun(t.gun)}, saat ${trParts(t.zaman).time}` : 'Yaklaşan toplantı tarihi henüz açıklanmadı.'}>
      <Durum c={c} busy={busy} err={err} onRetry={() => yukle()} />
      {v && !busy && (
        <>
          <View style={s.kirmizi}>
            <Gecis c={c} r={22} />
            <Text style={{ color: '#FFFFFF', fontFamily: F.sb, fontSize: 13 }}>{v.aciklandi ? 'Karar açıklandı' : t && !t.gecti ? 'Karara kalan süre' : t?.bugun ? 'Karar bekleniyor' : 'Politika faizi'}</Text>
            <Text style={{ color: '#FFFFFF', fontFamily: F.xb, fontSize: 38, letterSpacing: -1 }}>{!v.aciklandi && t && !t.gecti ? geriSayim(t.zaman, now) : v.faiz_metin}</Text>
            <View style={{ flexDirection: 'row', gap: 24, marginTop: 10 }}>
              <View><Text style={{ color: '#FFFFFF', opacity: 0.85, fontFamily: F.m, fontSize: 12 }}>Politika faizi</Text><Text style={{ color: '#FFFFFF', fontFamily: F.b, fontSize: 18 }}>{v.faiz_metin}{v.aciklandi ? ` (${v.degisim === 0 ? 'sabit' : `${v.degisim > 0 ? '+' : '−'}${Math.abs(v.degisim)} bp`})` : ''}</Text></View>
              {v.beklenti && <View><Text style={{ color: '#FFFFFF', opacity: 0.85, fontFamily: F.m, fontSize: 12 }}>Anket beklentisi ({v.beklenti.anket})</Text><Text style={{ color: '#FFFFFF', fontFamily: F.b, fontSize: 18 }}>{v.beklenti.metin}</Text></View>}
            </View>
          </View>
          {v.karar && kutu(v.karar, 'Kararın metni')}
          {v.aciklandi && !v.karar && <Text style={s.kucuk}>Karar metni alınınca özeti burada görünecek.</Text>}
          {v.piyasa && v.piyasa.length > 0 && (
            <>
              <Text style={s.bolum}>Karardan bu yana piyasa</Text>
              <View style={s.panel}>{v.piyasa.map((p, i) => (
                <View key={p.id} style={[s.satir, i === 0 && { borderTopWidth: 0 }]}><Text style={[s.ad, { flex: 1 }]}>{p.ad}</Text><Text style={s.kucuk}>{p.once} → {p.simdi}</Text><Text style={[s.deger, { fontSize: 15, color: renk(c, p.yon) }]}>{p.degisim}</Text></View>
              ))}<Text style={[s.kucuk, { marginTop: 6 }]}>Karardan önceki son yarım saatteki fiyata göre; anlık piyasa verisi, gecikmeli olabilir.</Text></View>
            </>
          )}
          <Text style={s.bolum}>Karar öncesi tablo</Text>
          <View style={s.panel}>{v.gostergeler.map((g, i) => (
            <View key={g.ad} style={[s.satir, i === 0 && { borderTopWidth: 0 }]}><Text style={[s.ad, { flex: 1 }]}>{g.ad}</Text><Text style={s.kucuk}>{g.tarih}</Text><Text style={[s.deger, { fontSize: 15, minWidth: 74, textAlign: 'right' }]}>{g.deger}</Text></View>
          ))}</View>
          {!v.aciklandi && v.secenekler.length > 0 && (
            <>
              <Text style={s.bolum}>Karar şöyle olursa reel faiz</Text>
              <View style={s.panel}>{v.secenekler.map((x, i) => (
                <View key={x.bp} style={[s.satir, i === 0 && { borderTopWidth: 0 }]}><Text style={[s.ad, { flex: 1 }]}>{x.bp === 0 ? 'Sabit' : `${x.bp > 0 ? '+' : '−'}${Math.abs(x.bp)} bp`}</Text><Text style={s.kucuk}>politika {x.faiz}</Text><Text style={[s.deger, { fontSize: 15, minWidth: 74, textAlign: 'right' }]}>{x.reel}</Text></View>
              ))}</View>
            </>
          )}
          {!v.karar && v.onceki && kutu(v.onceki, 'Önceki karar ne diyordu?')}
          <Text style={s.bolum}>Son kararlar</Text>
          <View style={s.panel}>{v.gecmis.map((g, i) => { const o = v.gecmis[i + 1]; const d = o ? Math.round((g.v - o.v) * 100) : 0; return (
            <View key={g.t} style={[s.satir, i === 0 && { borderTopWidth: 0 }]}><Text style={[s.ad, { flex: 1 }]}>{gun(g.t)}</Text><Text style={[s.kucuk, { color: renk(c, d) }]}>{o ? (d === 0 ? 'sabit' : `${d > 0 ? '+' : '−'}${Math.abs(d)} bp`) : ''}</Text><Text style={[s.deger, { fontSize: 15, minWidth: 74, textAlign: 'right' }]}>%{String(g.v).replace('.', ',')}</Text></View>); })}</View>
          <Pressable style={[s.dugme, { marginTop: 8 }]} onPress={() => { onClose(); onAsk('Son PPK karar metninde önceki metne göre ne değişti ve son enflasyon verileri nasıl?'); }}><Text style={s.dugmeYazi}>Asistana sor</Text></Pressable>
          <Text style={s.not}>{v.not}</Text>
        </>
      )}
    </Ekran>
  );
}

// ---------------------------------------------------------------- senaryolar

type Hazir = { tip: 'aylik' | 'hedef' | 'faiz'; x: number; ad: string; alt: string };
type Sonuc = { baslik: string; sonuc: string; sonucAd: string; cumle: string; grafik?: { labels: string[]; v: number[] }; satirlar?: [string, string, string][]; not: string };
const TIPLER = [['aylik', 'Aylık enflasyon (%)', '1,5'], ['hedef', 'Yıl sonu hedefi (%)', '20'], ['faiz', 'Faiz değişimi (bp)', '-150']] as const;

export function Senaryolar({ c, visible, onClose, token }: { c: Colors; visible: boolean; onClose: () => void; token: string | null }) {
  const s = ortak(c);
  const [hazir, setHazir] = useState<Hazir[]>([]);
  const [sonuc, setSonuc] = useState<Sonuc | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [tip, setTip] = useState<(typeof TIPLER)[number][0]>('aylik');
  const [x, setX] = useState('');
  const [secili, setSecili] = useState('');
  const liste = useCallback(async () => {
    setBusy(true); setErr(null);
    try { setHazir((await api(token, '/senaryo')).hazir || []); } catch (e: any) { setErr(e?.message ?? String(e)); } finally { setBusy(false); }
  }, [token]);
  useEffect(() => { if (visible && !hazir.length) liste(); }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps
  const calistir = async (t: string, deger: string) => {
    Keyboard.dismiss(); setBusy(true); setErr(null); setSecili(`${t}:${deger}`);
    try { setSonuc(await api(token, `/senaryo?tip=${t}&x=${encodeURIComponent(deger.replace('−', '-'))}`)); } catch (e: any) { setSonuc(null); setErr(e?.message ?? String(e)); } finally { setBusy(false); }
  };
  const T = TIPLER.find((t) => t[0] === tip)!;
  return (
    <Ekran c={c} visible={visible} onClose={onClose} baslik="Senaryolar" alt="Bir varsayım seç, sonucu hemen gör.">
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {hazir.map((h) => { const on = secili === `${h.tip}:${h.x}`; return (
          <Pressable key={`${h.tip}${h.x}`} onPress={() => calistir(h.tip, String(h.x))} style={({ pressed }) => [s.panel, { width: '48.5%', flexGrow: 1, marginBottom: 0, padding: 14 }, on && { backgroundColor: c.accentSoft }, pressed && { opacity: 0.8 }]}>
            <Text style={[s.ad, on && { color: c.accent }]}>{h.ad}</Text><Text style={[s.kucuk, { marginTop: 3 }]}>{h.alt}</Text>
          </Pressable>); })}
      </View>
      <Text style={s.bolum}>Kendi varsayımın</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }} keyboardShouldPersistTaps="handled">
        {TIPLER.map(([k, l]) => <Pressable key={k} onPress={() => { setTip(k); setX(''); }} style={[s.cip, tip === k && s.cipAcik]}><Text style={[s.cipYazi, tip === k && s.cipYaziAcik]}>{l}</Text></Pressable>)}
      </ScrollView>
      <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
        <TextInput style={s.giris} value={x} onChangeText={setX} placeholder={`ör. ${T[2]}`} placeholderTextColor={c.faint} keyboardType="numbers-and-punctuation" onSubmitEditing={() => x.trim() && calistir(tip, x.trim())} />
        <Pressable style={[s.dugme, !x.trim() && { opacity: 0.4 }]} disabled={!x.trim() || busy} onPress={() => calistir(tip, x.trim())}><Text style={s.dugmeYazi}>Hesapla</Text></Pressable>
      </View>
      <Durum c={c} busy={busy} err={err} onRetry={!hazir.length ? liste : undefined} />
      {sonuc && !busy && (
        <View style={[s.panel, { marginTop: 18 }]}>
          <Text style={s.ad}>{sonuc.baslik}</Text>
          <Text style={[s.buyuk, { color: c.accent, marginTop: 6 }]}>{sonuc.sonuc}</Text>
          <Text style={s.kucuk}>{sonuc.sonucAd}</Text>
          <Text style={[s.govde, { marginTop: 10 }]}>{sonuc.cumle}</Text>
          {sonuc.grafik && sonuc.grafik.v.length > 2 && <View style={{ marginTop: 12 }}><MiniChart c={c} chart={{ title: 'Yıllık enflasyon patikası', type: 'line', labels: sonuc.grafik.labels, series: [{ label: 'Yıllık enflasyon', data: sonuc.grafik.v }], birim: '%' }} /></View>}
          {sonuc.satirlar?.map(([ad, a, b]) => <View key={ad} style={s.satir}><Text style={[s.ad, { flex: 1 }]}>{ad}</Text><Text style={s.kucuk}>{a}</Text><Text style={[s.deger, { fontSize: 15 }]}>→ {b}</Text></View>)}
          <Text style={[s.kucuk, { marginTop: 12 }]}>{sonuc.not}</Text>
        </View>
      )}
    </Ekran>
  );
}

// ---------------------------------------------------------------- ben yokken ne değişti

const K_SON = 'son-giris-v1';
const ESIK_GUN = 2;
export type Yokken = {
  baslangic: string; gun: number; piyasa: { id: string; ad: string; once: string; simdi: string; degisim: { metin: string; yon: number } }[];
  veriler: { id: string; ad: string; deger: string; onceki: string; donem: string }[]; kararlar: { id: string; ad: string; baslik: string }[];
  bildirimler: { tur: string; baslik: string; metin: string; zaman: string }[];
};

// İki gün ya da daha uzun aradan sonra açılışta özet getirir. Kullanımda son giriş zamanı ilerletilir.
export function useYokken(token: string | null) {
  const [v, setV] = useState<Yokken | null>(null);
  const [once, setOnce] = useState<string | null>(null);
  useEffect(() => {
    const isle = async () => {
      try {
        const s = await AsyncStorage.getItem(K_SON);
        await AsyncStorage.setItem(K_SON, new Date().toISOString());
        if (s && Date.now() - Date.parse(s) >= ESIK_GUN * 864e5) setOnce(s);
      } catch {}
    };
    isle();
    const a = AppState.addEventListener('change', (st) => { if (st === 'active') isle(); else AsyncStorage.setItem(K_SON, new Date().toISOString()).catch(() => {}); });
    return () => a.remove();
  }, []);
  useEffect(() => { if (token && once) api(token, `/yokken?t=${encodeURIComponent(once)}`).then(setV).catch(() => {}); }, [token, once]);
  return { v, kapat: () => { setV(null); setOnce(null); } };
}

export function YokkenKart({ c, v, bulten, onAc, onKapat }: { c: Colors; v: Yokken; bulten: number; onAc: () => void; onKapat: () => void }) {
  const s = ortak(c);
  const p = [bulten && `${bulten} bülten`, v.veriler.length && `${v.veriler.length} yeni veri`, v.kararlar.length && `${v.kararlar.length} faiz kararı`].filter(Boolean).join(', ');
  return (
    <Pressable onPress={onAc} style={({ pressed }) => [s.panel, { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: c.navySoft }, pressed && { opacity: 0.85 }]}>
      <View style={{ flex: 1 }}><Text style={[s.ad, { color: c.navy, fontFamily: F.xb, fontSize: 15 }]}>Son {v.gun} günde ne değişti?</Text><Text style={[s.kucuk, { color: c.text }]}>{p || 'Piyasalardaki değişime bak'}</Text></View>
      <Pressable onPress={onKapat} hitSlop={12} accessibilityLabel="Kapat"><IconClose size={16} color={c.muted} /></Pressable>
    </Pressable>
  );
}

export function YokkenEkran({ c, v, visible, onClose, bultenler, onBulten, onKarar }: { c: Colors; v: Yokken | null; visible: boolean; onClose: () => void; bultenler: { id: number; baslik: string; metin: string }[]; onBulten: (id: number) => void; onKarar: (id: string) => void }) {
  const s = ortak(c);
  if (!v) return null;
  const ilk = (i: number) => i === 0 && { borderTopWidth: 0 };
  return (
    <Ekran c={c} visible={visible} onClose={onClose} baslik={`Son ${v.gun} günde`} alt={`${gun(v.baslangic.slice(0, 10))} tarihinden bu yana değişenler`}>
      {v.kararlar.length > 0 && <><Text style={s.bolum}>Faiz kararları</Text><View style={s.panel}>{v.kararlar.map((k, i) => <Pressable key={k.id} onPress={() => { onClose(); onKarar(k.id); }} style={[s.satir, ilk(i)]}><View style={{ flex: 1 }}><Text style={s.ad}>{k.baslik}</Text><Text style={s.kucuk}>{k.ad}</Text></View><Text style={s.kucuk}>›</Text></Pressable>)}</View></>}
      {v.veriler.length > 0 && <><Text style={s.bolum}>Açıklanan veriler</Text><View style={s.panel}>{v.veriler.map((k, i) => <View key={k.id} style={[s.satir, ilk(i)]}><View style={{ flex: 1 }}><Text style={s.ad}>{k.ad}</Text><Text style={s.kucuk}>{k.donem} · önceki {k.onceki}</Text></View><Text style={[s.deger, { fontSize: 15 }]}>{k.deger}</Text></View>)}</View></>}
      {v.piyasa.length > 0 && <><Text style={s.bolum}>Piyasa ve faizler</Text><View style={s.panel}>{v.piyasa.map((k, i) => <View key={k.id} style={[s.satir, ilk(i)]}><View style={{ flex: 1 }}><Text style={s.ad}>{k.ad}</Text><Text style={s.kucuk}>{k.once} → {k.simdi}</Text></View><Text style={[s.deger, { fontSize: 15, color: renk(c, k.degisim.yon) }]}>{k.degisim.metin}</Text></View>)}</View></>}
      {bultenler.length > 0 && <><Text style={s.bolum}>TÜİK bültenleri</Text><View style={s.panel}>{bultenler.map((b, i) => <Pressable key={b.id} onPress={() => { onClose(); onBulten(b.id); }} style={[s.satir, ilk(i)]}><View style={{ flex: 1 }}><Text style={s.ad}>{b.baslik}</Text><Text style={s.kucuk} numberOfLines={2}>{b.metin}</Text></View><Text style={s.kucuk}>›</Text></Pressable>)}</View></>}
      {v.bildirimler.length > 0 && <><Text style={s.bolum}>Alarm ve revizyonlar</Text><View style={s.panel}>{v.bildirimler.map((b, i) => <View key={i} style={[s.satir, ilk(i)]}><View style={{ flex: 1 }}><Text style={s.ad}>{b.baslik}</Text><Text style={s.kucuk}>{b.metin}</Text></View></View>)}</View></>}
    </Ekran>
  );
}

// ---------------------------------------------------------------- sabah brifingi ayarı

type Brifing = { acik: boolean; saat: string; gunler: 'haftaici' | 'hergun'; bolumler: string[]; gostergeler: string[] };
const SAATLER = ['07:00', '07:30', '08:00', '08:30', '09:00', '09:30', '10:00'];

export function BrifingAyar({ c, token, favs }: { c: Colors; token: string | null; favs: string[] }) {
  const s = ortak(c);
  const [b, setB] = useState<Brifing | null>(null);
  const [ad, setAd] = useState<Record<string, string>>({});
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { if (token) api(token, '/tercih').then((j) => { setB(j.brifing); setAd(j.bolumler || {}); setErr(null); }).catch((e) => setErr(e?.message ?? String(e))); }, [token]);
  const yaz = async (d: Partial<Brifing>) => {
    if (!b) return;
    const eski = b, y = { ...b, ...d, gostergeler: favs.filter((x) => !x.startsWith('oz_')).slice(0, 8) };
    setB(y); setErr(null);
    try { setB((await api(token, '/tercih', { method: 'POST', body: JSON.stringify({ brifing: y }) })).brifing); } catch (e: any) { setB(eski); setErr(e?.message ?? String(e)); }
  };
  // Favoriler değişince, brifingde favoriler açıksa liste güncellensin
  useEffect(() => { if (b?.bolumler.includes('favori')) yaz({}); }, [favs.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps
  const cip = (on: boolean, l: string, f: () => void) => <Pressable key={l} onPress={f} style={[s.cip, { backgroundColor: c.raised, boxShadow: 'none' }, on && s.cipAcik]}><Text style={[s.cipYazi, on && s.cipYaziAcik]}>{l}</Text></Pressable>;
  return (
    <View style={[s.panel, { marginTop: 14 }]}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <View style={{ flex: 1 }}><Text style={[s.ad, { fontFamily: F.b, fontSize: 15 }]}>Sabah brifingi</Text><Text style={s.kucuk}>Seçtiğin saatte bildirim olarak gelir.</Text></View>
        {b && <Switch value={b.acik} onValueChange={(v) => yaz({ acik: v })} trackColor={{ true: '#D50032', false: c.line }} thumbColor="#FFFFFF" />}
      </View>
      {b?.acik && (
        <>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 }}>{[...new Set([...SAATLER, b.saat])].sort().map((t) => cip(b.saat === t, t, () => yaz({ saat: t })))}</View>
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>{cip(b.gunler === 'haftaici', 'Hafta içi', () => yaz({ gunler: 'haftaici' }))}{cip(b.gunler === 'hergun', 'Her gün', () => yaz({ gunler: 'hergun' }))}</View>
          <View style={{ marginTop: 10 }}>{Object.entries(ad).map(([k, l]) => (
            <View key={k} style={s.satir}><Text style={[s.ad, { flex: 1 }]}>{l}</Text><Switch value={b.bolumler.includes(k)} onValueChange={(v) => yaz({ bolumler: v ? [...b.bolumler, k] : b.bolumler.filter((x) => x !== k) })} trackColor={{ true: '#D50032', false: c.line }} thumbColor="#FFFFFF" /></View>
          ))}</View>
          <Text style={s.kucuk}>Seçtiğin bölümlerde o gün yazılacak bir şey yoksa bildirim gelmez.</Text>
        </>
      )}
      {err && <Text style={[s.hata, { marginTop: 8, fontSize: 13 }]}>{err}</Text>}
    </View>
  );
}
