// "Son PPK'dan bu yana" ve benzeri karşılaştırmalar: referans tarihteki değer ile son değer
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Keyboard, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { captureRef } from 'react-native-view-shot';
import * as Sharing from 'expo-sharing';
import { File, Paths } from 'expo-file-system';
import { IconShare } from './Icons';
import { F, type Colors } from './theme';

type Row = {
  id: string; ad: string; kisa?: string; birim?: string; ref_tarih: string; ref_deger: string; son_tarih: string; son_deger: string;
  degisim: { metin: string; yon: number }; not?: string;
};
type Data = { referans: { tur: string; tarih: string; ad: string }; satirlar: Row[]; olusturma: string };

const AY = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];
const tr = (iso: string) => { const [y, m, d] = iso.split('-'); return `${Number(d)} ${AY[Number(m) - 1]} ${y.slice(2)}`; };
const REFS = [['ppk', 'Son PPK'], ['er', 'Son Enflasyon Raporu'], ['yilbasi', 'Yılbaşı'], ['tarih', 'Tarih seç']] as const;

export function SinceView({ c, api, extraIds = [] }: { c: Colors; api: (p: string) => Promise<any>; extraIds?: string[] }) {
  const s = makeStyles(c);
  const [ref, setRef] = useState<string>('ppk');
  const [dateIn, setDateIn] = useState('');
  const [data, setData] = useState<Data | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const shot = useRef<View>(null);

  const load = useCallback(async (r: string) => {
    setBusy(true); setErr(null);
    try {
      const q = `/karsilastir?ref=${encodeURIComponent(r)}${extraIds.length ? `&ids=${encodeURIComponent(extraIds.join(','))}` : ''}`;
      setData(await api(q));
    } catch (e: any) { setErr(e?.message ?? String(e)); }
    finally { setBusy(false); }
  }, [api, extraIds.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (ref !== 'tarih') load(ref); }, [ref]); // eslint-disable-line react-hooks/exhaustive-deps

  const applyDate = () => {
    const m = dateIn.trim().match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
    if (!m) { setErr('Tarihi GG.AA.YYYY biçiminde yaz (ör. 31.03.2026)'); return; }
    Keyboard.dismiss();
    load(`${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`);
  };

  const share = async () => {
    try {
      const uri = await captureRef(shot, { format: 'png', quality: 1, result: 'tmpfile' });
      await Sharing.shareAsync(uri, { mimeType: 'image/png' });
    } catch (e: any) { setErr(e?.message ?? String(e)); }
  };
  const csv = async () => {
    if (!data) return;
    const lines = [
      `# Veri Merkezi · ${data.referans.ad} (${data.referans.tarih}) bu yana`,
      `# Oluşturma: ${new Date(data.olusturma).toLocaleString('tr-TR')} · Kaynak: TCMB EVDS, FRED`,
      'Gösterge;Referans tarihi;Referans değeri;Son tarih;Son değer;Değişim;Not',
      ...data.satirlar.map((r) => [r.ad, r.ref_tarih, r.ref_deger, r.son_tarih, r.son_deger, r.degisim.metin, r.not ?? ''].map((v) => (/[;"]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)).join(';')),
    ];
    try {
      const f = new File(Paths.cache, `karsilastirma_${data.referans.tarih}.csv`);
      try { f.create({ overwrite: true }); } catch {}
      f.write('﻿' + lines.join('\r\n'));
      await Sharing.shareAsync(f.uri, { mimeType: 'text/csv' });
    } catch (e: any) { setErr(e?.message ?? String(e)); }
  };

  return (
    <View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }} style={{ marginBottom: 12 }}>
        {REFS.map(([k, l]) => (
          <Pressable key={k} onPress={() => setRef(k)} style={[s.chip, ref === k && s.chipOn]}>
            <Text style={[s.chipText, ref === k && s.chipTextOn]}>{l}</Text>
          </Pressable>
        ))}
      </ScrollView>
      {ref === 'tarih' && (
        <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
          <TextInput value={dateIn} onChangeText={setDateIn} placeholder="GG.AA.YYYY" placeholderTextColor={c.faint} keyboardType="numbers-and-punctuation"
            style={s.input} onSubmitEditing={applyDate} />
          <Pressable onPress={applyDate} style={s.go}><Text style={s.goText}>Getir</Text></Pressable>
        </View>
      )}
      {err && <Text style={s.err}>{err}</Text>}
      {busy && <ActivityIndicator style={{ marginVertical: 24 }} color={c.accent} />}
      {data && !busy && (
        <>
          <View ref={shot} collapsable={false} style={s.sheet}>
            <Text style={s.title}>{data.referans.ad}: {tr(data.referans.tarih)} → bugün</Text>
            <View style={s.headRow}>
              <Text style={[s.h, { flex: 1.5 }]}>Gösterge</Text>
              <Text style={[s.h, s.num]}>{data.referans.tur === 'ppk' ? 'PPK günü' : 'Referans'}</Text>
              <Text style={[s.h, s.num]}>Son</Text>
              <Text style={[s.h, s.num]}>Değişim</Text>
            </View>
            {data.satirlar.map((r) => (
              <View key={r.id} style={s.row}>
                <View style={{ flex: 1.5 }}>
                  <Text style={s.name} numberOfLines={2}>{r.kisa || r.ad}</Text>
                  {r.not ? <Text style={s.sub}>gözlem {tr(r.ref_tarih)}</Text> : null}
                </View>
                <Text style={[s.val, s.num]} numberOfLines={1} adjustsFontSizeToFit>{r.ref_deger}</Text>
                <View style={s.num}>
                  <Text style={s.val} numberOfLines={1} adjustsFontSizeToFit>{r.son_deger}</Text>
                  <Text style={s.sub}>{tr(r.son_tarih)}</Text>
                </View>
                <Text style={[s.chg, s.num, { color: r.degisim.yon > 0 ? c.accent : r.degisim.yon < 0 ? '#2F6FD0' : c.muted }]} numberOfLines={2}>{r.degisim.metin}</Text>
              </View>
            ))}
            <Text style={s.foot}>Veri Merkezi · TCMB EVDS, FRED · Faizlerde baz puan, oranlarda puan, fiyatlarda yüzde değişim. Referans günü gözlem yoksa en yakın önceki gözlem kullanılır.</Text>
          </View>
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
            <Pressable onPress={share} style={s.btn}><IconShare size={15} color={c.text} /><Text style={s.btnText}>Paylaş</Text></Pressable>
            <Pressable onPress={csv} style={s.btn}><Text style={s.btnText}>Excel / CSV</Text></Pressable>
          </View>
        </>
      )}
    </View>
  );
}

const makeStyles = (c: Colors) => StyleSheet.create({
  chip: { backgroundColor: c.surface, boxShadow: c.golge, borderRadius: 999, paddingHorizontal: 13, paddingVertical: 8 },
  chipOn: { backgroundColor: c.navyFill },
  chipText: { color: c.muted, fontFamily: F.sb, fontSize: 13 },
  chipTextOn: { color: c.onAccent },
  input: { flex: 1, backgroundColor: c.surface, boxShadow: c.golge, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 10, color: c.text, fontFamily: F.sb, fontSize: 15 },
  go: { backgroundColor: c.navyFill, borderRadius: 14, paddingHorizontal: 18, justifyContent: 'center' },
  goText: { color: c.onAccent, fontFamily: F.b, fontSize: 14 },
  err: { color: c.accent, fontFamily: F.m, fontSize: 13, marginBottom: 10 },
  sheet: { backgroundColor: c.raised, borderRadius: 18, padding: 12, borderWidth: StyleSheet.hairlineWidth, borderColor: c.line },
  title: { color: c.text, fontFamily: F.b, fontSize: 14, marginBottom: 8 },
  headRow: { flexDirection: 'row', paddingBottom: 6, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.line },
  h: { color: c.faint, fontFamily: F.b, fontSize: 11 },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.line },
  num: { flex: 1, textAlign: 'right', alignItems: 'flex-end' },
  name: { color: c.text, fontFamily: F.sb, fontSize: 12.5 },
  sub: { color: c.faint, fontFamily: F.m, fontSize: 10 },
  val: { color: c.text, fontFamily: F.m, fontSize: 12, fontVariant: ['tabular-nums'], textAlign: 'right' },
  chg: { fontFamily: F.b, fontSize: 12, fontVariant: ['tabular-nums'] },
  foot: { color: c.faint, fontFamily: F.m, fontSize: 10, marginTop: 8, lineHeight: 14 },
  btn: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: c.surface, boxShadow: c.golge, borderRadius: 999, paddingVertical: 8, paddingHorizontal: 13 },
  btnText: { color: c.text, fontFamily: F.sb, fontSize: 12.5 },
});
