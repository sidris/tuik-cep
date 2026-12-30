// Zaman makinesi: seçilen günün ekonomik koşulları, bugünle karşılaştırma ve o gün geçerli olan TCMB kararı
import { useCallback, useEffect, useState } from 'react';
import { Keyboard, Linking, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import Svg, { Circle, Polyline } from 'react-native-svg';
import { Durum, Ekran, MAVI, ortak } from './Ekran';
import { Gecis } from './Gecis';
import { SonraTablo, type Sonra, type Yakin, YakinListe } from './Benzer';
import { api } from './kimlik';
import { F, type Colors } from './theme';

type Kart = { id: string; ad: string; grup: string; o: string; o_tarih: string; b?: string; b_tarih?: string; fark?: string; seri?: { t: string[]; v: number[] } };
type Cift = { o: string; b: string; ay?: string; hesap?: boolean };
type Veri = {
  tarih: string; ad: string; ay: string; kartlar: Kart[];
  alim: { ucret: Cift; dolar: Cift; altin?: Cift; bugunku?: string; sepet?: string } | null;
  karar: { tarih: string; url: string; metin: string | null } | null;
  benzerlik: { yuzde: number; ayrinti: Yakin[] } | null; sonra: Sonra[] | null; not: string; aciklama: string;
};

const AYLAR = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
const HAZIR: [string, string][] = [['2008-10-15', 'Ekim 2008'], ['2013-06-14', 'Haziran 2013'], ['2018-05-25', 'Mayıs 2018'], ['2018-08-15', 'Ağustos 2018'], ['2020-04-15', 'Nisan 2020'], ['2021-12-17', 'Aralık 2021'], ['2023-06-15', 'Haziran 2023']];
const gun = (iso: string) => `${Number(iso.slice(8, 10))} ${AYLAR[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;

// "25.05.2018", "05.2018", "Mayıs 2018", "2018" → YYYY-AA-GG
export function tarihCoz(t: string): string | null {
  const s = t.trim().toLocaleLowerCase('tr-TR');
  let m = s.match(/^(\d{1,2})[./\-\s](\d{1,2})[./\-\s](\d{4})$/);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  m = s.match(/^(?:(\d{1,2})\s+)?([a-zçğıöşü]+)\s+(\d{4})$/);
  if (m) { const i = AYLAR.findIndex((a) => a.toLocaleLowerCase('tr-TR').startsWith(m![2].slice(0, 3))); return i < 0 ? null : `${m[3]}-${String(i + 1).padStart(2, '0')}-${(m[1] ?? '15').padStart(2, '0')}`; }
  m = s.match(/^(\d{1,2})[./\-](\d{4})$/);
  if (m) return `${m[2]}-${m[1].padStart(2, '0')}-15`;
  m = s.match(/^(\d{4})$/);
  return m ? `${m[1]}-06-15` : null;
}

function Cizgi({ v, renk, w = 92, h = 34 }: { v: number[]; renk: string; w?: number; h?: number }) {
  const lo = Math.min(...v), r = Math.max(...v) - lo || 1;
  const p = v.map((y, i) => [3 + (i / (v.length - 1)) * (w - 8), h - 4 - ((y - lo) / r) * (h - 8)]);
  const [x, y] = p[p.length - 1];
  return <Svg width={w} height={h}><Polyline points={p.map((q) => q.map((n) => n.toFixed(1)).join(',')).join(' ')} fill="none" stroke={renk} strokeWidth={1.8} strokeLinejoin="round" strokeLinecap="round" /><Circle cx={x} cy={y} r={2.8} fill={renk} /></Svg>;
}

export function ZamanMakinesi({ c, visible, onClose, token, onAsk, baslangic }: { c: Colors; visible: boolean; onClose: () => void; token: string | null; onAsk: (q: string) => void; baslangic?: string | null }) {
  const s = ortak(c);
  const [giris, setGiris] = useState('');
  const [veri, setVeri] = useState<Veri | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [son, setSon] = useState<string | null>(null);
  const [uzun, setUzun] = useState(false);

  const git = useCallback(async (iso: string) => {
    Keyboard.dismiss(); setBusy(true); setErr(null); setSon(iso); setUzun(false); setVeri(null);
    try { setVeri(await api(token, `/zaman?tarih=${iso}`)); } catch (e: any) { setErr(e?.message ?? String(e)); } finally { setBusy(false); }
  }, [token]);
  useEffect(() => { if (visible && baslangic) git(baslangic); }, [visible, baslangic, git]);
  const ara = () => {
    const iso = tarihCoz(giris);
    if (!iso) { setErr('Tarihi “Mayıs 2018” ya da “25.05.2018” biçiminde yaz.'); return; }
    git(iso);
  };
  const v = veri;
  return (
    <Ekran c={c} visible={visible} onClose={onClose} baslik={v ? v.ad : 'Zaman makinesi'} alt={v ? 'O gün bilinen verilerle Türkiye ekonomisi' : 'Bir tarih seç; ekonomi o güne dönsün, sonra bugünle karşılaştır.'}>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <TextInput style={s.giris} value={giris} onChangeText={setGiris} onSubmitEditing={ara} placeholder="Mayıs 2018 ya da 25.05.2018" placeholderTextColor={c.faint} returnKeyType="go" />
        <Pressable style={s.dugme} onPress={ara}><Text style={s.dugmeYazi}>Git</Text></Pressable>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 10, marginHorizontal: -20 }} contentContainerStyle={{ gap: 8, paddingHorizontal: 20 }} keyboardShouldPersistTaps="handled">
        {v && <Pressable onPress={() => { setVeri(null); setGiris(''); setErr(null); }} style={[s.cip, { backgroundColor: c.navySoft }]}><Text style={[s.cipYazi, { color: c.navy }]}>Bugüne dön</Text></Pressable>}
        {HAZIR.map(([iso, ad]) => <Pressable key={iso} onPress={() => { setGiris(''); git(iso); }} style={[s.cip, v?.tarih === iso && s.cipAcik]}><Text style={[s.cipYazi, v?.tarih === iso && s.cipYaziAcik]}>{ad}</Text></Pressable>)}
      </ScrollView>
      <Durum c={c} busy={busy} err={err} onRetry={son && !busy ? () => git(son) : undefined} metin="O günün verileri toplanıyor…" />
      {v && !busy && (
        <>
          {v.benzerlik && (
            <View style={[s.kirmizi, { marginTop: 16 }]}>
              <Gecis c={c} r={22} />
              <Text style={{ color: '#FFFFFF', fontFamily: F.sb, fontSize: 13 }}>{v.ay} ekonomisi bugüne ne kadar benziyor?</Text>
              <Text style={{ color: '#FFFFFF', fontFamily: F.xb, fontSize: 44, letterSpacing: -1 }}>%{v.benzerlik.yuzde}</Text>
            </View>
          )}
          <Text style={s.bolum}>O gün ve bugün</Text>
          {v.kartlar.map((k) => (
            <View key={k.id} style={s.panel}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={[s.ad, { flex: 1 }]}>{k.ad}</Text>
                {k.seri && <Cizgi v={k.seri.v} renk={c.accent} />}
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 12, marginTop: 6 }}>
                <View style={{ flex: 1 }}>
                  <Text style={[s.deger, { fontSize: 23 }]} numberOfLines={1} adjustsFontSizeToFit>{k.o}</Text>
                  <Text style={s.kucuk}>{k.o_tarih}</Text>
                </View>
                {!!k.b && (
                  <View style={{ flex: 1, alignItems: 'flex-end' }}>
                    <Text style={[s.deger, { color: c.muted }]} numberOfLines={1} adjustsFontSizeToFit>{k.b}</Text>
                    <Text style={s.kucuk}>{k.b_tarih}</Text>
                  </View>
                )}
              </View>
              {!!k.fark && <Text style={[s.kucuk, { color: c.accent, fontFamily: F.b, marginTop: 6 }]}>O günden bugüne {k.fark}</Text>}
            </View>
          ))}

          {v.alim && (
            <>
              <Text style={s.bolum}>Asgari ücret ne alıyordu?</Text>
              <View style={s.panel}>
                <View style={{ flexDirection: 'row' }}><Text style={{ flex: 1.3 }} /><Text style={[s.kucuk, { flex: 1, textAlign: 'right' }]}>{v.ay}</Text><Text style={[s.kucuk, { flex: 1, textAlign: 'right' }]}>Bugün</Text></View>
                {([['Net asgari ücret', v.alim.ucret], ['Dolar karşılığı', v.alim.dolar], ...(v.alim.altin ? [['Gram altın karşılığı', v.alim.altin]] : [])] as [string, Cift][]).map(([ad, x]) => (
                  <View key={ad} style={s.satir}>
                    <Text style={[s.ad, { flex: 1.3 }]}>{ad}</Text>
                    <Text style={[s.deger, { flex: 1, textAlign: 'right', fontSize: 15 }]} numberOfLines={1} adjustsFontSizeToFit>{x.o}</Text>
                    <Text style={[s.deger, { flex: 1, textAlign: 'right', fontSize: 15, color: c.muted }]} numberOfLines={1} adjustsFontSizeToFit>{x.b}</Text>
                  </View>
                ))}
                {!!v.alim.bugunku && <Text style={[s.govde, { marginTop: 10 }]}>O günkü asgari ücretin tüketici fiyatlarıyla bugünkü karşılığı {v.alim.bugunku}. O gün 100 TL olan ortalama tüketim sepeti bugün {v.alim.sepet}.</Text>}
                <Text style={[s.kucuk, { marginTop: 8 }]}>Altın, külçe altının {v.alim.altin?.ay ?? 'o ay'} değeriyle hesaplandı.{v.alim.altin?.hesap ? ' Bugünkü gram altın, ons fiyatı ve dolar kurundan hesaplandı.' : ''}</Text>
              </View>
            </>
          )}

          <Text style={s.bolum}>Merkez Bankası ne diyordu?</Text>
          <View style={s.panel}>
            {v.karar ? (
              <>
                <Text style={[s.ad, { color: c.navy }]}>{gun(v.karar.tarih)} Para Politikası Kurulu kararı</Text>
                {v.karar.metin
                  ? <><Text style={[s.govde, { marginTop: 8 }]} numberOfLines={uzun ? undefined : 9}>{v.karar.metin}</Text>
                    <Pressable onPress={() => setUzun(!uzun)} hitSlop={8}><Text style={[s.cipYazi, { color: c.navy, marginTop: 8 }]}>{uzun ? 'Kısalt' : 'Devamını oku'}</Text></Pressable></>
                  : <Text style={[s.govde, { marginTop: 8 }]}>Bu tarihteki duyuru yalnızca PDF olarak yayımlanmış.</Text>}
                <Pressable onPress={() => Linking.openURL(v.karar!.url)} hitSlop={8}><Text style={[s.cipYazi, { marginTop: 10 }]}>TCMB sitesinde aç ›</Text></Pressable>
              </>
            ) : <Text style={s.govde}>Bu tarih için karar duyurusuna şu an ulaşılamadı.</Text>}
          </View>

          {v.sonra && <><Text style={s.bolum}>Sonrasında ne oldu?</Text><SonraTablo c={c} satirlar={v.sonra} ilk={v.ay} /></>}
          {v.benzerlik && <><Text style={s.bolum}>Bugünle nerede benzeşiyor?</Text><YakinListe c={c} l={v.benzerlik.ayrinti} ilk={v.ay} /></>}
          <Pressable style={[s.dugme, { marginTop: 14 }]} onPress={() => { onClose(); onAsk(`${v.ay} ile bugünü karşılaştır: dolar kuru, yıllık enflasyon ve politika faizi o zaman kaçtı, bugün kaç?`); }}><Text style={s.dugmeYazi}>Bu dönemi asistana sor</Text></Pressable>
          <Text style={s.not}>{v.not}</Text>
          <Text style={s.not}>{v.aciklama}</Text>
          <Text style={s.not}>Kaynak: TCMB EVDS, TÜİK, Borsa İstanbul, BIS; asgari ücret için Çalışma ve Sosyal Güvenlik Bakanlığı.</Text>
        </>
      )}
    </Ekran>
  );
}
