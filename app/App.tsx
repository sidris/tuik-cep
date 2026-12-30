import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  AppState,
  BackHandler,
  FlatList,
  Linking,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useColorScheme,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { initialWindowMetrics, useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  useFonts,
  Manrope_400Regular,
  Manrope_500Medium,
  Manrope_600SemiBold,
  Manrope_700Bold,
  Manrope_800ExtraBold,
} from '@expo-google-fonts/manrope';
import { sharePdf } from './src/pdf';
import { MiniChart, type ChartData } from './src/Chart';
import { AskScreen, type AracId } from './src/Ask';
import { anahtarYukle, basliklar, kaydol, type Erisim } from './src/kimlik';
import { Logo } from './src/Logo';
import { Zemin } from './src/Gecis';
import { ZamanMakinesi } from './src/Zaman';
import { BenzerDonemler } from './src/Benzer';
import { BrifingAyar, PpkGunu, Senaryolar, YokkenEkran, YokkenKart, geriSayim, useYokken } from './src/Gunluk';
import { IndicatorsScreen, refreshWidget } from './src/Indicators';
import { InboxModal, revizyonBirlestir, ucNotu, type InboxEntry } from './src/Inbox';
import { KararList } from './src/Kararlar';
import { IddiaKontrol, PaylasimDinle, type IddiaGirdi } from './src/Iddia';
import { SvgCard } from './src/SvgCard';
import { cardSvg, forRN } from './src/cards';
import { Modal } from 'react-native';
import { CalendarScreen } from './src/Calendar';
import { CB_MEETINGS, K_IND, K_IND_FAV, K_INBOX_SEEN, K_TOKEN, WIDGET_MAX, widgetIdsFrom } from './src/cb';
import { ACCENT, F, darkColors, lightColors, type Colors } from './src/theme';
import { IconArrowDown, IconArrowUp, IconBell, IconCalendar, IconChevronLeft, IconClose, IconDoc, IconGear, IconPulse, IconSearch, IconSpark, IconStar } from './src/Icons';

// ---------------------------------------------------------------- tipler

type Figure = { etiket: string; deger: string; degisim: string };
type AI = {
  kisa?: string;
  baslik: string;
  ozet: string;
  one_cikanlar: string[];
  rakamlar: Figure[];
  yorum?: string;
  dogrulanamayan?: string[];
  model?: string;
};
type Item = {
  id: number;
  title: string;
  period: string;
  date: string | null;
  url: string;
  headline: string;
  next_release: string | null;
  beklenti?: { etiket: string; beklenen: string; gerceklesen?: string; fark?: string; kaynak: string } | null;
  ai: AI | null;
  detected_at: string;
  charts?: ChartData[];
};
type CalEntry = { title: string; date: string; source_id?: number | null };
type Tab = 'ask' | 'ind' | 'feed' | 'calendar';
const BASE_URL: string = (Constants.expoConfig?.extra?.chatUrl ?? '').replace(/\/chat$/, '');

const DEFAULT_REPO: string = Constants.expoConfig?.extra?.githubRepo ?? '';
const APP_VERSION: string = Constants.expoConfig?.version ?? '';
const K_FEED = 'feed-cache-v1';
const K_REPO = 'github-repo-v1';
const K_FAV = 'favorites-v1';
const K_CAL = 'calendar-cache-v1';
const K_NAME = 'user-name-v1';
const INITIAL_BOTTOM = initialWindowMetrics?.insets.bottom ?? 0;

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

// ---------------------------------------------------------------- yardımcılar

async function fetchData<T>(repo: string, file: string): Promise<T> {
  // GitHub API: önbelleksiz, en güncel dosya. Hata olursa raw adresini dene.
  const api = `https://api.github.com/repos/${repo}/contents/data/${file}?ref=main&t=${Date.now()}`;
  try {
    const r = await fetch(api, { headers: { Accept: 'application/vnd.github.raw+json' } });
    if (r.ok) return (await r.json()) as T;
  } catch {}
  const raw = `https://raw.githubusercontent.com/${repo}/main/data/${file}?t=${Date.now()}`;
  const r = await fetch(raw);
  if (!r.ok) throw new Error(`${file} alınamadı (HTTP ${r.status})`);
  return (await r.json()) as T;
}

const fetchFeed = (repo: string) => fetchData<Item[]>(repo, 'feed.json');

const GUNLER = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'];
const AYLAR = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];

function dayInfo(iso: string): { label: string; rel: string; diff: number } {
  const [y, m, d] = iso.split('-').map(Number);
  const target = new Date(y, m - 1, d);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diff = Math.round((target.getTime() - today.getTime()) / 86400000);
  const rel = diff === 0 ? 'Bugün' : diff === 1 ? 'Yarın' : `${diff} gün sonra`;
  return { label: `${d} ${AYLAR[m - 1]} ${GUNLER[target.getDay()]}`, rel, diff };
}

const trLower = (t: string) => t.replace(/I/g, 'ı').replace(/İ/g, 'i').toLowerCase();

async function registerForPush(): Promise<string> {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('tuik', {
      name: 'Önemli veriler ve alarmlar',
      importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: [0, 200, 120, 200],
      lightColor: ACCENT,
    });
    // İkincil bültenler ses çıkarmadan listeye düşer
    await Notifications.setNotificationChannelAsync('sessiz', { name: 'Diğer bültenler (sessiz)', importance: Notifications.AndroidImportance.LOW });
  }
  if (!Device.isDevice) throw new Error('Push bildirimleri yalnızca gerçek cihazda çalışır.');
  let { status } = await Notifications.getPermissionsAsync();
  if (status !== 'granted') status = (await Notifications.requestPermissionsAsync()).status;
  if (status !== 'granted') throw new Error('Bildirim izni verilmedi. Ayarlar > Uygulamalar > Veri Merkezi > Bildirimler.');
  const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
  if (!projectId) throw new Error('EAS projectId bulunamadı (eas init çalıştırıldı mı?).');
  return (await Notifications.getExpoPushTokenAsync({ projectId })).data;
}

function fmtDate(iso: string | null): string {
  if (!iso) return '';
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
  return m ? `${m[3]}.${m[2]}.${m[1]} ${m[4]}:${m[5]}` : iso;
}

function shortTitle(t: string): string {
  return t
    .replace('Tüketici Fiyat Endeksi', 'TÜFE')
    .replace('Yurt İçi Üretici Fiyat Endeksi', 'Yİ-ÜFE')
    .replace('Dönemsel Gayrisafi Yurt İçi Hasıla', 'GSYH');
}

// ---------------------------------------------------------------- uygulama

export default function App() {
  const [fontsLoaded] = useFonts({ Manrope_400Regular, Manrope_500Medium, Manrope_600SemiBold, Manrope_700Bold, Manrope_800ExtraBold });
  const dark = useColorScheme() === 'dark';
  // Android gezinme çubuğunun (üç tuş veya hareket çizgisi) yüksekliği; canlı değer
  const insets = useSafeAreaInsets();
  const BOTTOM_INSET = Math.max(insets.bottom, INITIAL_BOTTOM);
  const c = dark ? darkColors : lightColors;
  const s = useMemo(() => makeStyles(c), [c]);

  const [repo, setRepo] = useState<string>(DEFAULT_REPO);
  const [feed, setFeed] = useState<Item[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Item | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [tokenErr, setTokenErr] = useState<string | null>(null);
  const [erisim, setErisim] = useState<Erisim | null>(null);
  const [arac, setArac] = useState<AracId | 'yokken' | null>(null);
  const [acikGosterge, setAcikGosterge] = useState<string | null>(null);
  const [zamanBas, setZamanBas] = useState<string | null>(null);
  const [iddiaGirdi, setIddiaGirdi] = useState<IddiaGirdi | null>(null);
  // Başka uygulamadan paylaşılan metin ya da görsel doğrudan iddia kontrolünde açılır
  const paylasildi = useCallback((g: IddiaGirdi) => { setSelected(null); setSettingsOpen(false); setInboxOpen(false); setIddiaGirdi(g); setArac('iddia'); }, []);
  const gostergeAc = useCallback((id: string) => { setSelected(null); setAcikGosterge(id); setTab('ind'); }, []);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfErr, setPdfErr] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('ask');
  const [onlyFav, setOnlyFav] = useState(false);
  const [feedMode, setFeedMode] = useState<'tuik' | 'kb'>('tuik');
  const [openKarar, setOpenKarar] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [favs, setFavs] = useState<number[]>([]);
  const [calendar, setCalendar] = useState<CalEntry[]>([]);
  const [name, setName] = useState('Sefa');
  const [savedNote, setSavedNote] = useState(false);
  const [pendingQ, setPendingQ] = useState<string | null>(null);
  const askAbout = useCallback((q: string) => { setPendingQ(q); setTab('ask'); }, []);
  const saveToken = useCallback((t: string) => { setToken(t); AsyncStorage.setItem(K_TOKEN, t).catch(() => {}); }, []);
  const yokken = useYokken(token);
  // Cihazı sunucuya tanıt. Onaylıysa push adresi (yoksa sunucu kimliği) oturum belirteci olur; asıl giriş anahtarı güvenli depodadır.
  const pushRef = useRef<string | null>(null);
  const tanit = useCallback(async () => {
    try {
      const e = await kaydol(pushRef.current);
      setErisim(e); setTokenErr(null);
      if (e.durum === 'onayli') saveToken(e.kimlik ?? 'cihaz');
      else { setToken(null); AsyncStorage.removeItem(K_TOKEN).catch(() => {}); setTokenErr(e.durum === 'bekliyor' ? 'Bu cihaz yönetici onayı bekliyor.' : 'Bu cihazın erişimi kapalı.'); }
    } catch (e: any) {
      // Sunucuya ulaşılamadı: daha önce onaylanmış cihaz kayıtlı verilerle açılır
      const eski = await AsyncStorage.getItem(K_TOKEN).catch(() => null);
      if (eski) setToken(eski); else setTokenErr(e?.message ?? String(e));
    }
  }, [saveToken]);
  const baglan = useCallback(async () => {
    // Daha önce açılmış cihaz: bildirim kaydı beklenmeden hemen çalışmaya başlar
    await anahtarYukle();
    const eski = await AsyncStorage.getItem(K_TOKEN).catch(() => null);
    if (eski) setToken(eski);
    try { pushRef.current = await registerForPush(); setPushErr(null); } catch (e: any) { setPushErr(e?.message ?? String(e)); }
    await tanit();
  }, [tanit]);
  const [pushErr, setPushErr] = useState<string | null>(null);
  // Onay beklerken 8 saniyede bir durum sorulur
  useEffect(() => {
    if (erisim?.durum !== 'bekliyor') return;
    const t = setInterval(() => { if (AppState.currentState === 'active') tanit(); }, 8000);
    return () => clearInterval(t);
  }, [erisim?.durum, tanit]);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [inboxOpen, setInboxOpen] = useState(false);
  const [serverInbox, setServerInbox] = useState<InboxEntry[]>([]);
  const [inboxLoading, setInboxLoading] = useState(false);
  const [seen, setSeen] = useState('');
  const [indFavs, setIndFavs] = useState<string[]>([]);
  const [indNames, setIndNames] = useState<Record<string, string>>({});

  const saveIndFavs = useCallback((next: string[]) => {
    setIndFavs(next);
    AsyncStorage.setItem(K_IND_FAV, JSON.stringify(next)).then(() => refreshWidget()).catch(() => {});
  }, []);
  const toggleIndFav = useCallback((id: string) => {
    setIndFavs((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
      AsyncStorage.setItem(K_IND_FAV, JSON.stringify(next)).then(() => refreshWidget()).catch(() => {});
      return next;
    });
  }, []);
  const moveIndFav = (id: string, d: number) => {
    const i = indFavs.indexOf(id), j = i + d;
    if (i < 0 || j < 0 || j >= indFavs.length) return;
    const next = [...indFavs]; [next[i], next[j]] = [next[j], next[i]];
    saveIndFavs(next);
  };

  const loadInbox = useCallback(async () => {
    if (!token || !BASE_URL) return;
    setInboxLoading(true);
    try {
      const r = await fetch(`${BASE_URL}/bildirimler`, { headers: basliklar(token) });
      if (r.ok) setServerInbox((await r.json()).bildirimler || []);
    } catch {} finally { setInboxLoading(false); }
  }, [token]);
  useEffect(() => { loadInbox(); }, [loadInbox]);

  // Widget bağlantıları: verimerkezi://sor?q=... → asistan o soruyla, verimerkezi://gosterge?id=... → göstergenin ayrıntısı
  useEffect(() => {
    const ac = (url: string | null) => {
      if (!url) return;
      const g = url.match(/^verimerkezi:\/\/gosterge\?(?:.*&)?id=([^&]+)/);
      if (g) { setSelected(null); setArac(null); setSettingsOpen(false); setInboxOpen(false); setAcikGosterge(decodeURIComponent(g[1])); setTab('ind'); return; }
      const m = url.match(/^verimerkezi:\/\/sor\?(?:.*&)?q=([^&]+)/);
      if (!m) return;
      try { askAbout(decodeURIComponent(m[1].replace(/\+/g, ' '))); } catch {}
    };
    Linking.getInitialURL().then(ac).catch(() => {});
    const sub = Linking.addEventListener('url', (e) => ac(e.url));
    return () => sub.remove();
  }, [askAbout]);

  const toggleFav = useCallback((id: number) => {
    setFavs((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [id, ...prev];
      AsyncStorage.setItem(K_FAV, JSON.stringify(next)).catch(() => {});
      return next;
    });
  }, []);
  const pendingOpen = useRef<{ id: number; url?: string } | null>(null);

  const load = useCallback(async (r: string = repo) => {
    if (!r) {
      setError('Ayarlar ekranından GitHub reposunu gir (ör. kullanici/tuik-cep).');
      return [] as Item[];
    }
    setLoading(true);
    setError(null);
    try {
      const f = await fetchFeed(r);
      setFeed(f);
      AsyncStorage.setItem(K_FEED, JSON.stringify(f)).catch(() => {});
      fetchData<CalEntry[]>(r, 'calendar.json')
        .then((cal) => { setCalendar(cal); AsyncStorage.setItem(K_CAL, JSON.stringify(cal)).catch(() => {}); })
        .catch(() => {});
      return f;
    } catch (e: any) {
      setError(e?.message ?? String(e));
      return [] as Item[];
    } finally {
      setLoading(false);
    }
  }, [repo]);

  const openById = useCallback(async (id: number, url?: string) => {
    let item = feed.find((x) => x.id === id);
    if (!item) item = (await load()).find((x) => x.id === id);
    if (!item) {
      item = { id, title: 'Yeni bülten', period: '', date: null, url: url ?? `https://veriportali.tuik.gov.tr/tr/press/${id}`,
        headline: 'Özet henüz senkronize olmadı; birkaç dakika sonra yenile.', next_release: null, ai: null, detected_at: '' };
    }
    setSelected(item);
  }, [feed, load]);

  // Bildirim kutusu: sunucu kayıtları + TÜİK bültenleri
  const inboxItems = useMemo<InboxEntry[]>(() => {
    const bul: InboxEntry[] = feed.slice(0, 40).map((x) => ({
      no: `b${x.id}`, tur: 'bulten', id: x.id, baslik: x.ai?.kisa || x.ai?.baslik || x.headline || shortTitle(x.title),
      metin: [ucNotu(x), `${shortTitle(x.title)}${x.period ? `, ${x.period}` : ''}`].filter(Boolean).join('\n'), konu: x.title, zaman: x.detected_at || (x.date ? new Date(x.date).toISOString() : ''),
    }));
    return revizyonBirlestir([...serverInbox, ...bul]).filter((e) => e.zaman).sort((a, b) => b.zaman.localeCompare(a.zaman)).slice(0, 80);
  }, [feed, serverInbox]);
  const unread = inboxItems.some((e) => e.zaman > seen);
  const openInbox = useCallback(() => {
    setInboxOpen(true);
    loadInbox();
  }, [loadInbox]);
  const closeInbox = () => {
    setInboxOpen(false);
    const now = new Date().toISOString();
    setSeen(now);
    AsyncStorage.setItem(K_INBOX_SEEN, now).catch(() => {});
  };
  const openInboxEntry = (e: InboxEntry) => {
    closeInbox();
    if (e.tur === 'bulten' && e.id) openById(e.id);
    else if (e.tur === 'revizyon' && e.veri?.id) gostergeAc(String(e.veri.id));
    else if (e.tur === 'karar') { setTab('feed'); setFeedMode('kb'); setOpenKarar(e.veri?.id ?? null); }
    else if (e.tab === 'calendar' || e.tab === 'ind' || e.tab === 'feed' || e.tab === 'ask') setTab(e.tab);
  };

  // İlk açılış: önbellek, ayarlar, push kaydı, feed
  useEffect(() => {
    (async () => {
      try {
        const cached = await AsyncStorage.getItem(K_FEED);
        if (cached) setFeed(JSON.parse(cached));
        const fv = await AsyncStorage.getItem(K_FAV);
        if (fv) setFavs(JSON.parse(fv));
        const cal = await AsyncStorage.getItem(K_CAL);
        if (cal) setCalendar(JSON.parse(cal));
        const nm = await AsyncStorage.getItem(K_NAME);
        if (nm !== null) setName(nm);
        setSeen((await AsyncStorage.getItem(K_INBOX_SEEN)) ?? '');
        const ifv = await AsyncStorage.getItem(K_IND_FAV);
        if (ifv) setIndFavs(JSON.parse(ifv));
      } catch {}
      let r = DEFAULT_REPO;
      try {
        const saved = await AsyncStorage.getItem(K_REPO);
        if (saved) r = saved;
      } catch {}
      setRepo(r);
      await load(r);
      if (pendingOpen.current) {
        const p = pendingOpen.current;
        pendingOpen.current = null;
        openById(p.id, p.url);
      }
    })();
    baglan();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Bildirime dokunulunca ilgili bülteni aç
  const lastResponse = Notifications.useLastNotificationResponse();
  useEffect(() => {
    if (!lastResponse || lastResponse.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
    const data = lastResponse.notification.request.content.data as { id?: number; url?: string; tab?: Tab; karar?: string };
    if (data?.karar) { setSelected(null); setTab('feed'); setFeedMode('kb'); setOpenKarar(String(data.karar)); }
    else if (data?.id) openById(Number(data.id), data.url);
    else if ((data?.tab as string) === 'inbox') { setSelected(null); openInbox(); }
    else if (data?.tab) { setSelected(null); setTab(data.tab); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastResponse]);

  // Uygulama açıkken bildirim gelirse listeyi yenile
  useEffect(() => {
    const sub = Notifications.addNotificationReceivedListener(() => {
      setTimeout(() => { load(); loadInbox(); }, 4000);
    });
    return () => sub.remove();
  }, [load, loadInbox]);

  // Android geri tuşu: detaydan çık, sonra Asistan sekmesine dön
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (selected) { setSelected(null); return true; }
      if (tab !== 'ask') { setTab('ask'); return true; }
      return false;
    });
    return () => sub.remove();
  }, [selected, tab]);

  if (!fontsLoaded) {
    return (
      <View style={s.root} />
    );
  }

  // ------------------------------------------------------------ bülten detayı

  if (selected) {
    const it = selected;
    const ai = it.ai;
    const fav = favs.includes(it.id);
    const head = it.headline || ai?.baslik || '';
    return (
      <View style={s.root}>
        <Zemin c={c} />
        <StatusBar style={dark ? 'light' : 'dark'} />
        <PaylasimDinle onGirdi={paylasildi} />
        <View style={s.detailBar}>
          <Pressable style={s.circleBtn} onPress={() => setSelected(null)} hitSlop={8}>
            <IconChevronLeft size={22} color={c.text} />
          </Pressable>
          <Pressable style={s.circleBtn} onPress={() => toggleFav(it.id)} hitSlop={8}>
            <IconStar size={20} color={fav ? c.accent : c.text} filled={fav} />
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 40 + BOTTOM_INSET }}>
          <Text style={s.kicker}>{it.period}{it.date ? `  ·  ${fmtDate(it.date)}` : ''}</Text>
          <Text style={s.h1}>{it.title}</Text>

          {!!head && (
            <View style={s.heroCard}>
              <Text style={s.heroLabel}>{it.headline ? 'TÜİK manşeti' : 'Öne çıkan'}</Text>
              <Text style={s.heroText}>{head}</Text>
            </View>
          )}

          {(it.charts?.length ?? 0) > 0 && (
            <>
              <Text style={s.section}>Tarihsel Seyir</Text>
              {it.charts!.map((ch, i) => (
                <View key={i} style={[s.panel, i > 0 && { marginTop: 12 }]}>
                  <MiniChart chart={ch} c={c} />
                </View>
              ))}
            </>
          )}

          {ai ? (
            <>
              <Text style={s.section}>YZ Özeti</Text>
              <Text style={s.body}>{ai.ozet}</Text>
              {ai.one_cikanlar?.length > 0 && (
                <View style={{ marginTop: 14, gap: 10 }}>
                  {ai.one_cikanlar.map((b, i) => (
                    <View key={i} style={s.bulletRow}>
                      <View style={s.bulletDot} />
                      <Text style={[s.body, { flex: 1 }]}>{b}</Text>
                    </View>
                  ))}
                </View>
              )}
              {ai.rakamlar?.length > 0 && (
                <>
                  <Text style={s.section}>Temel Göstergeler</Text>
                  <View style={s.panel}>
                    {ai.rakamlar.map((f, i) => (
                      <View key={i} style={[s.figRow, i > 0 && s.figDivider]}>
                        <Text style={s.figLabel}>{f.etiket}</Text>
                        <View style={{ alignItems: 'flex-end', maxWidth: '55%' }}>
                          <Text style={s.figValue}>{f.deger}</Text>
                          {!!f.degisim && <Text style={s.figChange}>{f.degisim}</Text>}
                        </View>
                      </View>
                    ))}
                  </View>
                </>
              )}
              {!!ai.yorum && (
                <>
                  <Text style={s.section}>YZ Değerlendirmesi</Text>
                  <View style={[s.panel, { backgroundColor: c.navySoft }]}>
                    <Text style={s.body}>{ai.yorum}</Text>
                  </View>
                  <Text style={s.meta}>Yalnızca bültendeki verilere dayanır; tahmin veya kurum görüşü içermez.</Text>
                </>
              )}
              {(ai.dogrulanamayan?.length ?? 0) > 0 && (
                <Text style={s.warn}>Özetteki bazı rakamlar bülten metninde birebir bulunamadı; TÜİK metnine bakarak kontrol et.</Text>
              )}
              <Text style={s.meta}>Rakamlar TÜİK metniyle otomatik karşılaştırıldı · {ai.model ?? 'Gemini'}</Text>
            </>
          ) : (
            <Text style={[s.body, { marginTop: 18, color: c.muted }]}>Bu bülten için YZ özeti yok.</Text>
          )}

          {(((ai?.rakamlar?.length ?? 0) > 0) || !!it.beklenti) && (
            <>
              <Text style={s.section}>Veri kartı</Text>
              <SvgCard xml={forRN(cardSvg(it))} ratio={1} c={c} title={`${shortTitle(it.title)} — veri kartı`} />
            </>
          )}

          {!!it.next_release && (
            <View style={s.nextRow}>
              <IconCalendar size={18} color={c.muted} />
              <Text style={s.nextText}>Sonraki yayım: {it.next_release}</Text>
            </View>
          )}

          <Pressable
            style={({ pressed }) => [s.primaryBtn, (pdfBusy || pressed) && { opacity: 0.75 }]}
            disabled={pdfBusy}
            onPress={async () => {
              setPdfErr(null);
              setPdfBusy(true);
              try { await sharePdf(it); } catch (e: any) { setPdfErr(e?.message ?? String(e)); } finally { setPdfBusy(false); }
            }}
          >
            {pdfBusy ? <ActivityIndicator color={c.onAccent} /> : <Text style={s.primaryBtnText}>PDF olarak paylaş</Text>}
          </Pressable>
          {pdfErr && <Text style={[s.err, { marginTop: 8 }]}>{pdfErr}</Text>}
          <Pressable style={({ pressed }) => [s.secondaryBtn, pressed && { opacity: 0.75 }]} onPress={() => Linking.openURL(it.url)}>
            <Text style={s.secondaryBtnText}>TÜİK'te aç</Text>
          </Pressable>
        </ScrollView>
      </View>
    );
  }

  // ------------------------------------------------------------ sekmeler

  const q = trLower(query.trim());
  const base = onlyFav ? feed.filter((x) => favs.includes(x.id)) : feed;
  const shown = q ? base.filter((x) => trLower(`${x.title} ${x.period} ${x.headline} ${x.ai?.ozet ?? ''}`).includes(q)) : base;

  const pageHeader = (title: string, sub: string) => (
    <View style={s.pageHead}>
      <Text style={s.pageTitle}>{title}</Text>
      <Text style={s.pageSub}>{sub}</Text>
    </View>
  );

  const feedModeSeg = (
    <View style={s.modeSeg}>
      {([['tuik', 'TÜİK'], ['kb', 'Merkez bankaları']] as const).map(([k, l]) => (
        <Pressable key={k} onPress={() => setFeedMode(k)} style={[s.modeItem, feedMode === k && s.modeItemOn]}>
          <Text style={[s.modeText, feedMode === k && s.modeTextOn]}>{l}</Text>
        </Pressable>
      ))}
    </View>
  );

  let body: ReactNode = null;

  const yeniBulten = yokken.v ? feed.filter((x) => (x.detected_at || '') > yokken.v!.baslangic) : [];
  const bugunTR = new Date(Date.now() + 3 * 36e5).toISOString().slice(0, 10);
  const ppkBugun = CB_MEETINGS.find((m) => m.banka === 'TCMB' && m.zaman.slice(0, 10) === bugunTR);
  const anaUst = (
    <>
      {erisim && erisim.durum !== 'onayli' && (
        <View style={[s.panel, { backgroundColor: c.accentSoft, marginBottom: 12 }]}>
          <Text style={[s.label, { color: c.accent }]}>{erisim.durum === 'bekliyor' ? `Onay kodun: ${erisim.kod}` : 'Bu cihazın erişimi kapalı'}</Text>
          <Text style={[s.help, { marginBottom: 0, color: c.text }]}>{erisim.durum === 'bekliyor' ? 'Erişim isteğin yöneticiye iletildi. Onaylanınca bu ekran kendiliğinden açılır. Bültenler ve takvimi şimdiden kullanabilirsin.' : 'Açılması için uygulamayı seninle paylaşan kişiye yaz.'}</Text>
        </View>
      )}
      {ppkBugun && token && (
        <Pressable onPress={() => setArac('ppk')} style={({ pressed }) => [s.panel, { backgroundColor: ACCENT, marginBottom: 12, flexDirection: 'row', alignItems: 'center' }, pressed && { opacity: 0.85 }]}>
          <View style={{ flex: 1 }}>
            <Text style={[s.label, { color: '#FFFFFF' }]}>Bugün PPK günü</Text>
            <Text style={[s.help, { color: '#FFFFFF', marginBottom: 0 }]}>{Date.parse(ppkBugun.zaman) > Date.now() ? `Karara ${geriSayim(ppkBugun.zaman, Date.now())} var. Beklenti ve olası kararlar` : 'Karar, değişen ifadeler ve piyasa tepkisi'}</Text>
          </View>
          <Text style={{ color: '#FFFFFF', fontFamily: F.b, fontSize: 24 }}>›</Text>
        </Pressable>
      )}
      {yokken.v && <YokkenKart c={c} v={yokken.v} bulten={yeniBulten.length} onAc={() => setArac('yokken')} onKapat={yokken.kapat} />}
    </>
  );

  if (tab === 'ask') {
    body = <AskScreen c={c} token={token} tokenErr={tokenErr} name={name} pendingQ={pendingQ} onPendingDone={() => setPendingQ(null)} onArac={setArac} ust={anaUst} ppkBugun={!!ppkBugun} />;
  } else if (tab === 'ind') {
    body = <IndicatorsScreen c={c} token={token} onAsk={askAbout} favs={indFavs} onToggleFav={toggleIndFav} onNames={setIndNames} openId={acikGosterge} onOpened={() => setAcikGosterge(null)} />;
  } else if (tab === 'feed' && feedMode === 'kb') {
    body = (
      <KararList
        c={c}
        token={token}
        openId={openKarar}
        onOpened={() => setOpenKarar(null)}
        header={<>{pageHeader('Bültenler', 'TCMB, Fed ve ECB faiz kararı metinleri')}{feedModeSeg}</>}
      />
    );
  } else if (tab === 'feed') {
    body = (
      <FlatList
        data={shown}
        keyExtractor={(x) => String(x.id)}
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 24 }}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={loading} onRefresh={() => load()} colors={[c.accent]} tintColor={c.accent} />}
        ListHeaderComponent={
          <>
            {pageHeader('Bültenler', 'TÜİK haber bültenleri ve YZ özetleri')}
            {feedModeSeg}
            <View style={s.searchPill}>
              <IconSearch size={20} color={c.faint} />
              <TextInput
                style={s.searchInput}
                value={query}
                onChangeText={setQuery}
                placeholder="Ara: TÜFE, işsizlik, konut…"
                placeholderTextColor={c.faint}
                autoCorrect={false}
              />
            </View>
            <View style={s.chips}>
              {[
                { k: false, l: 'Tümü' },
                { k: true, l: `Favoriler${favs.length ? ` · ${favs.length}` : ''}` },
              ].map((o) => (
                <Pressable key={String(o.k)} onPress={() => setOnlyFav(o.k)} style={[s.chip, onlyFav === o.k && s.chipActive]}>
                  <Text style={[s.chipText, onlyFav === o.k && s.chipTextActive]}>{o.l}</Text>
                </Pressable>
              ))}
            </View>
            {error && <Text style={[s.err, { marginBottom: 12 }]}>{error}</Text>}
          </>
        }
        ListEmptyComponent={loading ? <ActivityIndicator style={{ marginTop: 40 }} color={c.accent} /> : (
          <Text style={s.emptyText}>
            {q ? 'Eşleşen bülten yok.' : onlyFav ? 'Henüz favori yok. Bülten kartındaki yıldıza dokun.' : 'Henüz bülten yok. Aşağı çekip yenile.'}
          </Text>
        )}
        renderItem={({ item }) => {
          const fav = favs.includes(item.id);
          return (
            <Pressable style={({ pressed }) => [s.feedCard, pressed && { opacity: 0.8 }]} onPress={() => setSelected(item)}>
              <View style={s.rowBetween}>
                <Text style={s.kicker} numberOfLines={1}>{item.period}</Text>
                <Pressable onPress={() => toggleFav(item.id)} hitSlop={12}>
                  <IconStar size={20} color={fav ? c.accent : c.faint} filled={fav} />
                </Pressable>
              </View>
              <Text style={s.cardTitle}>{shortTitle(item.title)}</Text>
              <Text style={s.cardBody} numberOfLines={3}>{item.ai?.baslik || item.headline}</Text>
              <View style={[s.rowBetween, { marginTop: 14, alignItems: 'center' }]}>
                <Text style={s.cardDate}>{fmtDate(item.date)}</Text>
                {item.ai && (
                  <View style={s.badge}>
                    <IconSpark size={12} color={c.accent} stroke={2} />
                    <Text style={s.badgeText}>YZ özeti</Text>
                  </View>
                )}
              </View>
            </Pressable>
          );
        }}
      />
    );
  } else if (tab === 'calendar') {
    body = (
      <CalendarScreen
        c={c}
        calendar={calendar}
        feed={feed}
        loading={loading}
        onRefresh={() => load()}
        onOpenItem={(id) => { const it = feed.find((x) => x.id === id); if (it) setSelected(it); }}
      />
    );
  }

  const settingsBody = (
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 32 + BOTTOM_INSET }} keyboardShouldPersistTaps="handled">
        {pageHeader('Ayarlar', `Veri Merkezi ${APP_VERSION}`)}

        <View style={s.panel}>
          <Text style={s.label}>Widget ve favori göstergeler</Text>
          <Text style={s.help}>Göstergeler’de ☆ ile işaretlediklerin en üstte görünür; ana ekran widget’ı ilk beşini, yer kalırsa sonrakileri de gösterir. Sırayı oklarla değiştirebilirsin.</Text>
          {indFavs.length === 0 ? (
            <Text style={[s.help, { marginTop: 4 }]}>Henüz favori yok. Widget şimdilik Dolar/TL, Euro/TL, yıllık TÜFE, aylık TÜFE ve aylık Yİ-ÜFE’yi gösteriyor. Widget’ı büyütmek için ana ekranda basılı tutup boyutlandır.</Text>
          ) : indFavs.map((id, i) => (
            <View key={id} style={s.favRow}>
              <Text style={[s.favNo, i < WIDGET_MAX && { backgroundColor: c.navyFill, color: c.onAccent }]}>{i + 1}</Text>
              <Text style={s.favName} numberOfLines={1}>{indNames[id] ?? id}</Text>
              <Pressable onPress={() => moveIndFav(id, -1)} hitSlop={8} disabled={i === 0} style={{ opacity: i === 0 ? 0.3 : 1 }}><IconArrowUp size={18} color={c.text} /></Pressable>
              <Pressable onPress={() => moveIndFav(id, 1)} hitSlop={8} disabled={i === indFavs.length - 1} style={{ opacity: i === indFavs.length - 1 ? 0.3 : 1 }}><IconArrowDown size={18} color={c.text} /></Pressable>
              <Pressable onPress={() => toggleIndFav(id)} hitSlop={8}><IconClose size={18} color={c.muted} /></Pressable>
            </View>
          ))}
          {indFavs.length > 0 && <Text style={[s.help, { marginTop: 8 }]}>Widget: {widgetIdsFrom(indFavs).map((id) => indNames[id] ?? id).join(', ')}{indFavs.length < WIDGET_MAX ? ' (boş kalan yerler varsayılanlarla dolar)' : ''}</Text>}
        </View>

        <View style={[s.panel, { marginTop: 14 }]}>
          <Text style={s.label}>Adın</Text>
          <Text style={s.help}>Asistan ekranındaki karşılama için.</Text>
          <TextInput
            style={s.input}
            value={name}
            onChangeText={(t) => { setName(t); AsyncStorage.setItem(K_NAME, t.trim()).catch(() => {}); }}
            placeholder="Adın"
            placeholderTextColor={c.faint}
          />
        </View>

        <BrifingAyar c={c} token={token} favs={indFavs} />

        <View style={[s.panel, { marginTop: 14 }]}>
          <Text style={s.label}>Erişim ve bildirimler</Text>
          <Text style={s.help}>{erisim?.durum === 'onayli' ? 'Bu cihaz onaylı.' : erisim?.durum === 'bekliyor' ? `Yönetici onayı bekleniyor. Kod: ${erisim.kod}` : erisim ? 'Bu cihazın erişimi kapalı. Açılması için yöneticiye yaz.' : tokenErr ?? 'Durum kontrol ediliyor…'}{pushErr ? `\n${pushErr}` : erisim ? '\nBildirimler açık.' : ''}</Text>
          {(!!pushErr || erisim?.durum !== 'onayli') && (
            <Pressable style={[s.secondaryBtn, { backgroundColor: c.raised, marginTop: 0 }]} onPress={baglan}>
              <Text style={s.secondaryBtnText}>Yeniden kontrol et</Text>
            </Pressable>
          )}
        </View>

        <View style={[s.panel, { marginTop: 14 }]}>
          <Text style={s.label}>GitHub reposu</Text>
          <Text style={s.help}>Bültenlerin okunduğu repo (kullanici/repo).</Text>
          <TextInput
            style={s.input}
            value={repo}
            onChangeText={setRepo}
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="kullanici/tuik-cep"
            placeholderTextColor={c.faint}
          />
          <Pressable style={[s.secondaryBtn, { backgroundColor: c.raised }]} onPress={async () => {
            await AsyncStorage.setItem(K_REPO, repo.trim()); await load(repo.trim());
            setSavedNote(true); setTimeout(() => setSavedNote(false), 2000);
          }}>
            <Text style={s.secondaryBtnText}>{savedNote ? 'Kaydedildi ✓' : 'Kaydet ve yenile'}</Text>
          </Pressable>
        </View>
      </ScrollView>
  );


  const TABS: { key: Tab; label: string; Icon: typeof IconSpark }[] = [
    { key: 'ask', label: 'Asistan', Icon: IconSpark },
    { key: 'ind', label: 'Göstergeler', Icon: IconPulse },
    { key: 'feed', label: 'Bültenler', Icon: IconDoc },
    { key: 'calendar', label: 'Takvim', Icon: IconCalendar },
  ];

  return (
    <View style={s.root}>
      <Zemin c={c} />
      <StatusBar style={dark ? 'light' : 'dark'} />
      <PaylasimDinle onGirdi={paylasildi} />
      <View style={s.topBar}>
        <View style={s.brand}>
          <Logo h={18} renk={c.accent} />
        </View>
        <View style={{ flexDirection: 'row', gap: 6 }}>
          <Pressable style={s.topBtn} onPress={openInbox} hitSlop={6} accessibilityLabel="Bildirimler">
            <IconBell size={22} color={c.text} />
            {unread && <View style={s.topDot} />}
          </Pressable>
          <Pressable style={s.topBtn} onPress={() => setSettingsOpen(true)} hitSlop={6} accessibilityLabel="Ayarlar">
            <IconGear size={22} color={c.text} />
          </Pressable>
        </View>
      </View>
      <View style={{ flex: 1 }}>{body}</View>
      <Modal visible={settingsOpen} animationType="slide" onRequestClose={() => setSettingsOpen(false)}>
        <View style={[s.root, { paddingTop: Constants.statusBarHeight }]}>
          <Zemin c={c} />
          <View style={s.detailBar}>
            <Pressable style={s.circleBtn} onPress={() => setSettingsOpen(false)} hitSlop={8}>
              <IconChevronLeft size={22} color={c.text} />
            </Pressable>
          </View>
          {settingsBody}
        </View>
      </Modal>
      <ZamanMakinesi c={c} visible={arac === 'zaman'} onClose={() => { setArac(null); setZamanBas(null); }} token={token} onAsk={askAbout} baslangic={zamanBas} />
      <BenzerDonemler c={c} visible={arac === 'benzer'} onClose={() => setArac(null)} token={token} onZaman={(iso) => { setZamanBas(iso); setArac(null); setTimeout(() => setArac('zaman'), 350); }} />
      <IddiaKontrol c={c} visible={arac === 'iddia'} onClose={() => { setArac(null); setIddiaGirdi(null); }} token={token} girdi={iddiaGirdi} onGosterge={gostergeAc} onBulten={(id) => openById(id)} />
      <Senaryolar c={c} visible={arac === 'senaryo'} onClose={() => setArac(null)} token={token} />
      <PpkGunu c={c} visible={arac === 'ppk'} onClose={() => setArac(null)} token={token} onAsk={askAbout} onKarar={(id) => { setTab('feed'); setFeedMode('kb'); setOpenKarar(id); }} />
      <YokkenEkran c={c} v={yokken.v} visible={arac === 'yokken'} onClose={() => setArac(null)} onBulten={(id) => openById(id)} onKarar={(id) => { setTab('feed'); setFeedMode('kb'); setOpenKarar(id); }}
        bultenler={yeniBulten.map((x) => ({ id: x.id, baslik: `${shortTitle(x.title)}${x.period ? ` · ${x.period}` : ''}`, metin: x.ai?.baslik || x.headline }))} />
      <InboxModal visible={inboxOpen} onClose={closeInbox} c={c} items={inboxItems} seen={seen} loading={inboxLoading}
        onRefresh={() => { loadInbox(); load(); }} onOpen={openInboxEntry} />
      <View style={[s.tabBar, { paddingBottom: 8 + BOTTOM_INSET }]}>
        {TABS.map(({ key, label, Icon }) => {
          const active = tab === key;
          return (
            <Pressable key={key} style={s.tabItem} onPress={() => setTab(key)} hitSlop={4}>
              <View style={[s.tabHap, active && { backgroundColor: c.navyFill }]}><Icon size={21} color={active ? c.onAccent : c.faint} stroke={active ? 2.1 : 1.8} /></View>
              <Text style={[s.tabLabel, { color: active ? c.text : c.faint }, active && { fontFamily: F.b }]}>{label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

// ---------------------------------------------------------------- stil

const makeStyles = (c: Colors) => StyleSheet.create({
  root: { flex: 1, backgroundColor: c.bg, paddingTop: Constants.statusBarHeight },
  pageHead: { paddingTop: 22, paddingBottom: 18 },
  pageTitle: { color: c.text, fontFamily: F.xb, fontSize: 32, letterSpacing: -0.8 },
  pageSub: { color: c.muted, fontFamily: F.m, fontSize: 14, marginTop: 4 },

  tabBar: { flexDirection: 'row', backgroundColor: c.tab, borderTopLeftRadius: 26, borderTopRightRadius: 26, boxShadow: '0px -6px 22px rgba(28,49,68,0.07)', paddingTop: 10 },
  tabItem: { flex: 1, alignItems: 'center', gap: 4 },
  tabHap: { width: 54, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  tabLabel: { fontFamily: F.sb, fontSize: 11 },

  modeSeg: { flexDirection: 'row', backgroundColor: c.surface, boxShadow: c.golge, borderRadius: 14, padding: 4, marginBottom: 14 },
  modeItem: { flex: 1, paddingVertical: 9, borderRadius: 11, alignItems: 'center' },
  modeItemOn: { backgroundColor: c.navyFill },
  modeText: { color: c.muted, fontFamily: F.sb, fontSize: 14 },
  modeTextOn: { color: c.onAccent, fontFamily: F.b },
  searchPill: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: c.surface, boxShadow: c.golge, borderRadius: 18, paddingHorizontal: 16 },
  searchInput: { flex: 1, color: c.text, fontFamily: F.m, fontSize: 15, paddingVertical: 13 },
  chips: { flexDirection: 'row', gap: 8, marginTop: 14, marginBottom: 16 },
  chip: { paddingVertical: 8, paddingHorizontal: 16, borderRadius: 999, backgroundColor: c.surface, boxShadow: c.golge },
  chipActive: { backgroundColor: c.navyFill },
  chipText: { color: c.text, fontFamily: F.sb, fontSize: 14 },
  chipTextActive: { color: c.onAccent },

  feedCard: { backgroundColor: c.surface, boxShadow: c.golge, borderRadius: 24, padding: 18, marginBottom: 12 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between' },
  kicker: { color: c.navy, fontFamily: F.b, fontSize: 12, letterSpacing: 0.4, textTransform: 'uppercase', flexShrink: 1, marginRight: 12 },
  cardTitle: { color: c.text, fontFamily: F.xb, fontSize: 19, marginTop: 8, letterSpacing: -0.3 },
  cardBody: { color: c.muted, fontFamily: F.m, fontSize: 15, lineHeight: 21, marginTop: 6 },
  cardDate: { color: c.faint, fontFamily: F.m, fontSize: 12 },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: c.accentSoft, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
  badgeText: { color: c.accent, fontFamily: F.b, fontSize: 11 },
  emptyText: { color: c.muted, fontFamily: F.m, fontSize: 15, textAlign: 'center', marginTop: 40 },

  calDay: { color: c.text, fontFamily: F.b, fontSize: 16 },
  relPill: { backgroundColor: c.surface, boxShadow: c.golge, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 5 },
  relText: { color: c.muted, fontFamily: F.b, fontSize: 12 },
  calCard: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: c.surface, boxShadow: c.golge, borderRadius: 20, paddingVertical: 16, paddingHorizontal: 18, marginBottom: 8 },
  calDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: c.accent },
  calTitle: { color: c.text, fontFamily: F.sb, fontSize: 16, flex: 1 },

  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingTop: 8, paddingBottom: 6 },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  topBtn: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  topDot: { position: 'absolute', top: 8, right: 9, width: 9, height: 9, borderRadius: 5, backgroundColor: c.accent, borderWidth: 1.5, borderColor: c.bg },
  favRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.line },
  favNo: { width: 24, height: 24, borderRadius: 12, textAlign: 'center', lineHeight: 24, backgroundColor: c.raised, color: c.text, fontFamily: F.b, fontSize: 12, overflow: 'hidden' },
  favName: { flex: 1, color: c.text, fontFamily: F.sb, fontSize: 15 },
  detailBar: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 16, paddingTop: 8, paddingBottom: 8 },
  circleBtn: { width: 42, height: 42, borderRadius: 21, backgroundColor: c.surface, boxShadow: c.golge, alignItems: 'center', justifyContent: 'center' },
  h1: { color: c.text, fontFamily: F.xb, fontSize: 28, lineHeight: 34, marginTop: 8, letterSpacing: -0.6 },
  heroCard: { marginTop: 18, backgroundColor: c.surface, boxShadow: c.golge, borderRadius: 24, padding: 18 },
  heroLabel: { color: c.navy, fontFamily: F.b, fontSize: 12, letterSpacing: 0.3, marginBottom: 6 },
  heroText: { color: c.text, fontFamily: F.b, fontSize: 18, lineHeight: 25 },
  section: { color: c.faint, fontFamily: F.b, fontSize: 12, textTransform: 'uppercase', letterSpacing: 0.6, marginTop: 28, marginBottom: 10 },
  panel: { backgroundColor: c.surface, boxShadow: c.golge, borderRadius: 22, padding: 16 },
  body: { color: c.text, fontFamily: F.m, fontSize: 16, lineHeight: 25 },
  bulletRow: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  bulletDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: c.navy, marginTop: 9 },
  figRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 12, gap: 12 },
  figDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.line },
  figLabel: { color: c.text, fontFamily: F.m, fontSize: 14, flex: 1 },
  figValue: { color: c.text, fontFamily: F.xb, fontSize: 18, textAlign: 'right', fontVariant: ['tabular-nums'] },
  figChange: { color: c.muted, fontFamily: F.m, fontSize: 12, textAlign: 'right', marginTop: 2, fontVariant: ['tabular-nums'] },
  warn: { color: c.warn, fontFamily: F.m, fontSize: 13, marginTop: 14, lineHeight: 19 },
  meta: { color: c.faint, fontFamily: F.m, fontSize: 12, marginTop: 12, lineHeight: 17 },
  nextRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 24 },
  nextText: { color: c.text, fontFamily: F.sb, fontSize: 14 },

  label: { color: c.text, fontFamily: F.b, fontSize: 15 },
  help: { color: c.muted, fontFamily: F.m, fontSize: 13, marginTop: 4, marginBottom: 12, lineHeight: 18 },
  err: { color: c.accent, fontFamily: F.m, fontSize: 14 },
  input: { backgroundColor: c.raised, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12, color: c.text, fontFamily: F.m, fontSize: 15 },
  primaryBtn: { backgroundColor: c.navyFill, borderRadius: 999, paddingVertical: 16, alignItems: 'center', marginTop: 28 },
  primaryBtnText: { color: c.onAccent, fontFamily: F.b, fontSize: 16 },
  secondaryBtn: { borderRadius: 999, paddingVertical: 14, alignItems: 'center', marginTop: 12, backgroundColor: c.surface, boxShadow: c.golge },
  secondaryBtnText: { color: c.text, fontFamily: F.b, fontSize: 15 },
});
