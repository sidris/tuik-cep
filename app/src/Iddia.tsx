// İddia kontrolü: haber, paylaşım ya da ekran görüntüsündeki rakamlar resmî veriyle karşılaştırılır.
// Hükmü sunucudaki kurallar verir (bot/iddia.js); burada yalnızca girdi alınır ve sonuç gösterilir.
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, Keyboard, Pressable, Share, Text, TextInput, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import * as ImagePicker from 'expo-image-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { File } from 'expo-file-system';
import { useIncomingShare } from 'expo-sharing';
import { Durum, Ekran, ortak } from './Ekran';
import { IconClose, IconDoc, IconKamera, IconPlus } from './Icons';
import { akisliIstek, AG_HATASI, type Adim } from './kimlik';
import { Adimlar } from './Adimlar';
import { F, type Colors } from './theme';

export type IddiaGirdi = { metin?: string; gorsel?: string };
type Hukum = 'dogru' | 'baglam' | 'yanlis' | 'belirsiz';
type Iddia = { alinti: string; konu: string; hukum: Hukum; not: string; resmi?: string; donem?: string; gosterge?: string; kaynak?: string; id?: string; bulten?: number };
type Sonuc = { iddialar: Iddia[]; cevap: string; okunan?: string };

const AD: Record<Hukum, string> = { dogru: 'Doğru', baglam: 'Eksik bağlam', yanlis: 'Yanlış', belirsiz: 'Doğrulanamadı' };
const ISARET: Record<Hukum, string> = { dogru: '✓', baglam: '!', yanlis: '✕', belirsiz: '?' };
const EN_BUYUK = 6_500_000; // base64 karakter; sunucudaki sınırla aynı

// Kameradan ya da galeriden gelen büyük fotoğrafı yazı okunur kalacak kadar küçültür; yönünü de düzeltir
const EN_UZUN = 2200;
async function kucult(a: ImagePicker.ImagePickerAsset): Promise<string> {
  const m = ImageManipulator.manipulate(a.uri);
  if (Math.max(a.width, a.height) > EN_UZUN) m.resize(a.width >= a.height ? { width: EN_UZUN } : { height: EN_UZUN });
  const r = await (await m.renderAsync()).saveAsync({ base64: true, compress: 0.8, format: SaveFormat.JPEG });
  if (!r.base64) throw new Error('Görsel okunamadı.');
  return r.base64;
}

const turu = (b64: string) => (b64.startsWith('/9j/') ? 'image/jpeg' : b64.startsWith('iVBOR') ? 'image/png' : b64.startsWith('UklGR') ? 'image/webp' : null);

// Android'in Paylaş menüsünden gelen metin, bağlantı ya da görsel
export function PaylasimDinle({ onGirdi }: { onGirdi: (g: IddiaGirdi) => void }) {
  const { sharedPayloads, resolvedSharedPayloads, clearSharedPayloads, error } = useIncomingShare();
  const islenen = useRef('');
  const ilk = sharedPayloads[0], cozulen = resolvedSharedPayloads[0];
  useEffect(() => {
    if (!ilk) { islenen.current = ''; return; }
    const anahtar = `${ilk.shareType}|${ilk.value}`;
    if (islenen.current === anahtar) return;
    if (ilk.shareType === 'text' || ilk.shareType === 'url') {
      islenen.current = anahtar;
      onGirdi({ metin: ilk.value });
      clearSharedPayloads();
      return;
    }
    const uri = cozulen?.contentUri ?? (error ? ilk.value : null);
    if (ilk.shareType !== 'image' || !uri) return;
    islenen.current = anahtar;
    new File(uri).base64().then((b) => onGirdi({ gorsel: b })).catch(() => onGirdi({})).finally(clearSharedPayloads);
  }, [ilk, cozulen, error, onGirdi, clearSharedPayloads]);
  return null;
}

export function IddiaKontrol({ c, visible, onClose, token, girdi, onGosterge, onBulten }: {
  c: Colors; visible: boolean; onClose: () => void; token: string | null; girdi: IddiaGirdi | null; onGosterge: (id: string) => void; onBulten: (id: number) => void;
}) {
  const s = ortak(c);
  const [metin, setMetin] = useState('');
  const [gorsel, setGorsel] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [adimlar, setAdimlar] = useState<Adim[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [v, setV] = useState<Sonuc | null>(null);
  const [kopya, setKopya] = useState(false);
  const sira = useRef(0);

  const kontrol = useCallback(async (g: IddiaGirdi) => {
    Keyboard.dismiss();
    const no = ++sira.current;
    setBusy(true); setErr(null); setV(null); setKopya(false); setAdimlar([]);
    const adim = (l: Adim[]) => { if (no === sira.current) setAdimlar(l); };
    try {
      let j: Sonuc;
      if (g.gorsel) {
        const mime = turu(g.gorsel);
        if (!mime) throw new Error('Bu görsel türü okunamıyor. PNG ya da JPEG dene.');
        if (g.gorsel.length > EN_BUYUK) throw new Error('Görsel çok büyük. İlgili bölümü kırpıp yeniden dene.');
        j = await akisliIstek(token, '/iddia', { headers: { 'x-mime': mime, 'content-type': 'text/plain' }, body: g.gorsel }, adim, 90000);
      } else j = await akisliIstek(token, '/iddia', { body: JSON.stringify({ metin: g.metin }) }, adim, 75000);
      if (no === sira.current) setV(j);
    } catch (e: any) { if (no === sira.current) setErr(AG_HATASI.test(String(e?.message)) ? 'Sunucuya ulaşılamadı. İnternet bağlantını kontrol edip tekrar dene.' : e?.message ?? String(e)); } finally { if (no === sira.current) setBusy(false); }
  }, [token]);

  // Paylaş menüsünden gelen içerik doğrudan kontrol edilir
  useEffect(() => {
    if (!visible || !girdi) return;
    setMetin(girdi.metin ?? ''); setGorsel(girdi.gorsel ?? null); setV(null); setErr(null);
    if (!girdi.metin && !girdi.gorsel) { setErr('Paylaşılan içerik okunamadı. Metni yapıştırmayı ya da görseli buradan seçmeyi dene.'); return; }
    if (token) kontrol(girdi);
  }, [girdi, visible, token]); // eslint-disable-line react-hooks/exhaustive-deps

  const temizle = () => { sira.current++; setMetin(''); setGorsel(null); setV(null); setErr(null); setBusy(false); };
  const yapistir = async () => { const t = await Clipboard.getStringAsync().catch(() => ''); if (t.trim()) { setGorsel(null); setMetin(t.trim()); setV(null); setErr(null); } else setErr('Panoda metin yok.'); };
  const sec = async (kamera: boolean) => {
    setErr(null);
    try {
      if (kamera && !(await ImagePicker.requestCameraPermissionsAsync()).granted) { setErr('Fotoğraf çekmek için kamera izni gerekiyor. İzni telefonun Ayarlar > Uygulamalar > Veri Merkezi bölümünden açabilirsin.'); return; }
      const r = await (kamera ? ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 1 }) : ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 }));
      const a = r.canceled ? null : r.assets[0];
      if (a) { const b = await kucult(a); setMetin(''); setGorsel(b); kontrol({ gorsel: b }); }
    } catch (e: any) { setErr(e?.message ?? String(e)); }
  };
  const renk = (h: Hukum) => ({ dogru: c.olumlu, baglam: c.warn, yanlis: c.accent, belirsiz: c.muted })[h];
  const hazir = !!gorsel || metin.trim().length >= 8;
  const say = (h: Hukum) => v?.iddialar.filter((x) => x.hukum === h).length ?? 0;
  const ozet = v ? (['yanlis', 'baglam', 'dogru', 'belirsiz'] as Hukum[]).filter((h) => say(h)).map((h) => `${say(h)} ${AD[h].toLocaleLowerCase('tr')}`).join(', ') : '';

  return (
    <Ekran c={c} visible={visible} onClose={onClose} baslik="İddia kontrolü" alt="Bir haberin ya da paylaşımın içindeki rakamları resmî veriyle karşılaştırır.">
      <View style={[s.panel, { padding: 14 }]}>
        {gorsel ? (
          <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
            <Image source={{ uri: `data:${turu(gorsel) ?? 'image/jpeg'};base64,${gorsel}` }} style={{ width: 72, height: 96, borderRadius: 12, backgroundColor: c.raised }} resizeMode="cover" />
            <Text style={[s.govde, { flex: 1 }]}>Görsel eklendi</Text>
            <Pressable onPress={temizle} hitSlop={10} accessibilityLabel="Görseli kaldır"><IconClose size={20} color={c.muted} /></Pressable>
          </View>
        ) : (
          <TextInput value={metin} onChangeText={(t) => { setMetin(t); if (err) setErr(null); }} multiline maxLength={6000} placeholder="Haber metnini, tweet’i ya da bağlantıyı yapıştır" placeholderTextColor={c.faint}
            style={{ minHeight: 96, maxHeight: 220, color: c.text, fontFamily: F.m, fontSize: 15.5, lineHeight: 22, textAlignVertical: 'top', padding: 2 }} />
        )}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
          {!gorsel && <Pressable onPress={yapistir} style={[s.cip, ust.cip, { backgroundColor: c.raised }]}><IconDoc size={15} color={c.navy} /><Text style={s.cipYazi}>Yapıştır</Text></Pressable>}
          <Pressable onPress={() => sec(true)} disabled={busy} style={[s.cip, ust.cip, { backgroundColor: c.raised }]}><IconKamera size={16} color={c.navy} /><Text style={s.cipYazi}>Fotoğraf çek</Text></Pressable>
          <Pressable onPress={() => sec(false)} disabled={busy} style={[s.cip, ust.cip, { backgroundColor: c.raised }]}><IconPlus size={15} color={c.navy} /><Text style={s.cipYazi}>Galeri</Text></Pressable>
          <Pressable onPress={() => kontrol(gorsel ? { gorsel } : { metin: metin.trim() })} disabled={!hazir || busy || !token}
            style={({ pressed }) => [s.dugme, { flexGrow: 1, borderRadius: 999, minHeight: 40 }, (!hazir || busy || !token) && { opacity: 0.45 }, pressed && { opacity: 0.8 }]}>
            {busy ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Text style={s.dugmeYazi}>Kontrol et</Text>}
          </Pressable>
        </View>
      </View>
      {!token && <Text style={s.not}>Kontrol için bu cihazın erişiminin açık olması gerekiyor.</Text>}
      {busy && <View style={[s.panel, { padding: 16, marginTop: 14 }]}><Adimlar c={c} l={adimlar} bos="Gönderiliyor…" /></View>}
      <Durum c={c} busy={false} err={busy ? null : err} />

      {v && !busy && (v.iddialar.length === 0 ? (
        <View style={[s.panel, { marginTop: 6 }]}><Text style={s.govde}>Sınanabilir bir veri iddiası bulunamadı. Rakam içeren bir cümle ya da daha net bir görüntü dene.</Text></View>
      ) : (
        <>
          <Text style={s.bolum}>{ozet.charAt(0).toLocaleUpperCase('tr') + ozet.slice(1)}</Text>
          {!!v.okunan && <Text style={[s.kucuk, { marginBottom: 10 }]}>Bağlantının yalnızca başlığı ve tanıtım cümlesi okundu.</Text>}
          {v.iddialar.map((x, i) => (
            <View key={i} style={s.panel}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <View style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: renk(x.hukum), alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: c.surface, fontFamily: F.xb, fontSize: 13, lineHeight: 17 }}>{ISARET[x.hukum]}</Text></View>
                <Text style={{ color: renk(x.hukum), fontFamily: F.xb, fontSize: 15 }}>{AD[x.hukum]}</Text>
              </View>
              <Text style={[s.govde, { marginTop: 10, fontFamily: F.sb }]}>“{x.alinti}”</Text>
              <Text style={[s.govde, { marginTop: 6 }]}>{x.not}</Text>
              {!!x.kaynak && <Text style={[s.kucuk, { marginTop: 8 }]}>{x.gosterge} · {x.kaynak}</Text>}
              {(x.id || x.bulten) && (
                <Pressable onPress={() => { onClose(); if (x.id) onGosterge(x.id); else onBulten(x.bulten!); }} hitSlop={8} style={{ alignSelf: 'flex-start' }}>
                  <Text style={[s.cipYazi, { color: c.accent, marginTop: 10 }]}>{x.id ? 'Göstergeyi aç ›' : 'Bülteni aç ›'}</Text>
                </Pressable>
              )}
            </View>
          ))}
          {!!v.cevap && (
            <>
              <Text style={s.bolum}>Cevap taslağı</Text>
              <View style={s.panel}>
                <Text selectable style={s.govde}>{v.cevap}</Text>
                <View style={{ flexDirection: 'row', gap: 8, marginTop: 14 }}>
                  <Pressable onPress={async () => { await Clipboard.setStringAsync(v.cevap); setKopya(true); }} style={[s.cip, { backgroundColor: c.raised, boxShadow: 'none' }]}><Text style={s.cipYazi}>{kopya ? 'Kopyalandı' : 'Kopyala'}</Text></Pressable>
                  <Pressable onPress={() => { Share.share({ message: v.cevap }).catch(() => {}); }} style={[s.cip, { backgroundColor: c.raised, boxShadow: 'none' }]}><Text style={s.cipYazi}>Paylaş</Text></Pressable>
                </View>
              </View>
            </>
          )}
        </>
      ))}
      <Text style={s.not}>
        Yapay zekâ yalnızca iddiaları metinden ayıklar; hükmü rakam eşleşmesi verir. Yanlış seriyle eşleşme olabilir, paylaşmadan önce kaynağa bak. Metin ve görseller Google Gemini’ye gönderilir; kurum içi belge ekleme.
      </Text>
    </Ekran>
  );
}

const ust = { cip: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 40, boxShadow: 'none' } } as const;
