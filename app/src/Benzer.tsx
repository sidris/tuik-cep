// Tarihsel benzerlik: bugüne en çok benzeyen dönemler ve sonrasında yaşananlar
import { useCallback, useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { MiniChart } from './Chart';
import { Durum, Ekran, MAVI, ortak } from './Ekran';
import { api } from './kimlik';
import { F, type Colors } from './theme';

export type Yakin = { id: string; ad: string; o: string; bugun: string; yakinlik: number };
export type Sonra = { id: string; ad: string; o: string | null; sonra: { ay: number; deger: string | null; yon: number }[] };
type Donem = { ay: string; ad: string; yuzde: number; duzey: string; ayrinti: Yakin[]; sonra: Sonra[] };
type Veri = { bugun: string; donemler: Donem[]; seyir: { t: string[]; v: number[] }; yontem: string; not: string };
const AY = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];

export function SonraTablo({ c, satirlar, ilk }: { c: Colors; satirlar: Sonra[]; ilk: string }) {
  const s = ortak(c);
  const h = [s.kucuk, { flex: 1, textAlign: 'right' as const }];
  return (
    <View style={s.panel}>
      <View style={{ flexDirection: 'row', gap: 6 }}><Text style={[s.kucuk, { flex: 1.25 }]}>{ilk} sonrası</Text><Text style={h}>O ay</Text><Text style={h}>3 ay</Text><Text style={h}>6 ay</Text><Text style={h}>12 ay</Text></View>
      {satirlar.map((r) => (
        <View key={r.id} style={[s.satir, { gap: 6 }]}>
          <Text style={[s.ad, { flex: 1.25, fontSize: 12.5 }]}>{r.ad}</Text>
          <Text style={[s.deger, { flex: 1, textAlign: 'right', fontSize: 12.5 }]} numberOfLines={1} adjustsFontSizeToFit>{r.o ?? '–'}</Text>
          {r.sonra.map((x) => <Text key={x.ay} style={[s.deger, { flex: 1, textAlign: 'right', fontSize: 12.5, color: x.yon > 0 ? c.accent : x.yon < 0 ? MAVI : c.text }]} numberOfLines={1} adjustsFontSizeToFit>{x.deger ?? '–'}</Text>)}
        </View>
      ))}
    </View>
  );
}

export function YakinListe({ c, l, ilk }: { c: Colors; l: Yakin[]; ilk: string }) {
  const s = ortak(c);
  return (
    <View style={s.panel}>
      {l.map((x, i) => (
        <View key={x.id} style={{ marginTop: i ? 12 : 0 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}><Text style={[s.ad, { flex: 1, fontSize: 13 }]}>{x.ad}</Text><Text style={s.kucuk}>{x.o} · bugün {x.bugun}</Text></View>
          <View style={{ height: 6, borderRadius: 3, backgroundColor: c.line, marginTop: 5 }}><View style={{ height: 6, borderRadius: 3, width: `${Math.max(2, x.yakinlik)}%`, backgroundColor: c.accent }} /></View>
        </View>
      ))}
      <Text style={[s.kucuk, { marginTop: 12 }]}>Çubuk ne kadar doluysa {ilk} değeri bugünküne o kadar yakın.</Text>
    </View>
  );
}

export function BenzerDonemler({ c, visible, onClose, token, onZaman }: { c: Colors; visible: boolean; onClose: () => void; token: string | null; onZaman: (iso: string) => void }) {
  const s = ortak(c);
  const [v, setV] = useState<Veri | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [acik, setAcik] = useState<string | null>(null);
  const yukle = useCallback(async () => {
    setBusy(true); setErr(null);
    try { setV(await api(token, '/benzer')); } catch (e: any) { setErr(e?.message ?? String(e)); } finally { setBusy(false); }
  }, [token]);
  useEffect(() => { if (visible && !v) yukle(); }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Ekran c={c} visible={visible} onClose={onClose} baslik="Benzer dönemler" alt="Türkiye ekonomisi bugün geçmişte en çok hangi döneme benziyor?">
      <Durum c={c} busy={busy} err={err} onRetry={yukle} metin="2006’dan bu yana her ay karşılaştırılıyor…" />
      {v && !busy && (
        <>
          <View style={[s.panel, { backgroundColor: c.accentSoft }]}><Text style={[s.govde, { fontSize: 13.5 }]}>{v.not}</Text></View>
          {v.donemler.map((d, i) => {
            const on = acik === d.ay;
            return (
              <View key={d.ay}>
                <Pressable style={({ pressed }) => [s.panel, { flexDirection: 'row', alignItems: 'center', gap: 12 }, pressed && { opacity: 0.8 }]} onPress={() => setAcik(on ? null : d.ay)}>
                  <Text style={[s.buyuk, { fontSize: i ? 24 : 34, color: c.accent, minWidth: 70 }]}>%{d.yuzde}</Text>
                  <View style={{ flex: 1 }}><Text style={[s.deger, { fontSize: i ? 16 : 19 }]}>{d.ad}</Text><Text style={s.kucuk}>{d.duzey}</Text></View>
                  <Text style={{ color: c.accent, fontFamily: F.b, fontSize: 24, transform: [{ rotate: on ? '90deg' : '0deg' }] }}>›</Text>
                </Pressable>
                {on && (
                  <View style={{ marginBottom: 12 }}>
                    <SonraTablo c={c} satirlar={d.sonra} ilk={d.ad} />
                    <YakinListe c={c} l={d.ayrinti} ilk={d.ad} />
                    <Pressable style={s.dugme} onPress={() => onZaman(`${d.ay}-25`)}><Text style={s.dugmeYazi}>{d.ad} tarihine git</Text></Pressable>
                  </View>
                )}
              </View>
            );
          })}
          <Text style={s.bolum}>Bugüne benzerlik, 2006’dan bu yana</Text>
          <View style={s.panel}><MiniChart c={c} defaultPeriod="T" chart={{ title: '', type: 'line', labels: v.seyir.t.map((t) => `${AY[Number(t.slice(5, 7)) - 1]} ${t.slice(2, 4)}`), dates: v.seyir.t.map((t) => `${t}-01`), series: [{ label: 'Benzerlik', data: v.seyir.v }], birim: '%' }} /></View>
          <Text style={s.not}>{v.yontem}</Text>
        </>
      )}
    </Ekran>
  );
}
