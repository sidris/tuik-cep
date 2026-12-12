import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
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
import * as Clipboard from 'expo-clipboard';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { initialWindowMetrics } from 'react-native-safe-area-context';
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
import { AskScreen } from './src/Ask';
import { ACCENT, F, darkColors, lightColors, type Colors } from './src/theme';
import { IconCalendar, IconChevronLeft, IconDoc, IconSearch, IconSliders, IconSpark, IconStar } from './src/Icons';

// ---------------------------------------------------------------- tipler

type Figure = { etiket: string; deger: string; degisim: string };
type AI = {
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
  ai: AI | null;
  detected_at: string;
  charts?: ChartData[];
};
type CalEntry = { title: string; date: string; source_id?: number | null };
type Tab = 'ask' | 'feed' | 'calendar' | 'settings';

const DEFAULT_REPO: string = Constants.expoConfig?.extra?.githubRepo ?? '';
const APP_VERSION: string = Constants.expoConfig?.version ?? '';
const K_FEED = 'feed-cache-v1';
const K_REPO = 'github-repo-v1';
const K_FAV = 'favorites-v1';
const K_CAL = 'calendar-cache-v1';
const K_NAME = 'user-name-v1';
const BOTTOM_INSET = initialWindowMetrics?.insets.bottom ?? 0;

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
      name: 'TÜİK bültenleri',
      importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: [0, 200, 120, 200],
      lightColor: ACCENT,
    });
  }
  if (!Device.isDevice) throw new Error('Push bildirimleri yalnızca gerçek cihazda çalışır.');
  let { status } = await Notifications.getPermissionsAsync();
  if (status !== 'granted') status = (await Notifications.requestPermissionsAsync()).status;
  if (status !== 'granted') throw new Error('Bildirim izni verilmedi. Ayarlar > Uygulamalar > TÜİK Cep > Bildirimler.');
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
  const c = dark ? darkColors : lightColors;
  const s = useMemo(() => makeStyles(c), [c]);

  const [repo, setRepo] = useState<string>(DEFAULT_REPO);
  const [feed, setFeed] = useState<Item[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Item | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [tokenErr, setTokenErr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfErr, setPdfErr] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('ask');
  const [onlyFav, setOnlyFav] = useState(false);
  const [query, setQuery] = useState('');
  const [favs, setFavs] = useState<number[]>([]);
  const [calendar, setCalendar] = useState<CalEntry[]>([]);
  const [name, setName] = useState('Sefa');
  const [savedNote, setSavedNote] = useState(false);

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
    registerForPush().then(setToken).catch((e) => setTokenErr(e?.message ?? String(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Bildirime dokunulunca ilgili bülteni aç
  const lastResponse = Notifications.useLastNotificationResponse();
  useEffect(() => {
    if (!lastResponse || lastResponse.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
    const data = lastResponse.notification.request.content.data as { id?: number; url?: string };
    if (data?.id) openById(Number(data.id), data.url);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastResponse]);

  // Uygulama açıkken bildirim gelirse listeyi yenile
  useEffect(() => {
    const sub = Notifications.addNotificationReceivedListener(() => {
      setTimeout(() => load(), 4000);
    });
    return () => sub.remove();
  }, [load]);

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
      <View style={[s.root, { alignItems: 'center', justifyContent: 'center' }]}>
        <ActivityIndicator color={c.accent} />
      </View>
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
        <StatusBar style={dark ? 'light' : 'dark'} />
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
              <Text style={s.section}>Seri</Text>
              {it.charts!.map((ch, i) => (
                <View key={i} style={[s.panel, i > 0 && { marginTop: 12 }]}>
                  <MiniChart chart={ch} c={c} />
                </View>
              ))}
            </>
          )}

          {ai ? (
            <>
              <Text style={s.section}>AI özeti</Text>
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
                  <Text style={s.section}>Temel rakamlar</Text>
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
                  <Text style={s.section}>Kısa değerlendirme (AI)</Text>
                  <View style={[s.panel, { backgroundColor: c.accentSoft }]}>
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
            <Text style={[s.body, { marginTop: 18, color: c.muted }]}>Bu bülten için AI özeti yok.</Text>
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

  let body: ReactNode = null;

  if (tab === 'ask') {
    body = <AskScreen c={c} token={token} tokenErr={tokenErr} name={name} />;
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
            {pageHeader('Bültenler', 'TÜİK haber bültenleri ve AI özetleri')}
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
                    <Text style={s.badgeText}>AI özeti</Text>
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
      <FlatList
        data={calendar}
        keyExtractor={(x) => `${x.date}-${x.title}`}
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 24 }}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={() => load()} colors={[c.accent]} tintColor={c.accent} />}
        ListHeaderComponent={pageHeader('Takvim', 'Takip ettiğin göstergelerin sonraki yayım tarihleri · genellikle 10:00')}
        ListEmptyComponent={<Text style={s.emptyText}>Takvim henüz oluşmadı. Aşağı çekip yenile.</Text>}
        renderItem={({ item, index }) => {
          const d = dayInfo(item.date);
          const newDay = index === 0 || calendar[index - 1].date !== item.date;
          const soon = d.diff <= 1;
          return (
            <View>
              {newDay && (
                <View style={[s.rowBetween, { marginTop: index === 0 ? 0 : 22, marginBottom: 10, alignItems: 'center' }]}>
                  <Text style={s.calDay}>{d.label}</Text>
                  <View style={[s.relPill, soon && { backgroundColor: c.accent }]}>
                    <Text style={[s.relText, soon && { color: c.onAccent }]}>{d.rel}</Text>
                  </View>
                </View>
              )}
              <View style={s.calCard}>
                <View style={s.calDot} />
                <Text style={s.calTitle}>{shortTitle(item.title)}</Text>
              </View>
            </View>
          );
        }}
      />
    );
  } else {
    body = (
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 32 }} keyboardShouldPersistTaps="handled">
        {pageHeader('Ayarlar', `TÜİK Cep ${APP_VERSION}`)}

        <View style={s.panel}>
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

        <View style={[s.panel, { marginTop: 14 }]}>
          <Text style={s.label}>Bildirim kimliği (push token)</Text>
          <Text style={s.help}>GitHub’da repo → Settings → Secrets → Actions → EXPO_PUSH_TOKENS. Hem bildirimler hem Asistan bu kimlikle çalışır.</Text>
          <View style={s.tokenBox}>
            {token ? <Text selectable style={s.mono}>{token}</Text> : <Text style={s.err}>{tokenErr ?? 'Alınıyor…'}</Text>}
          </View>
          {token ? (
            <Pressable style={({ pressed }) => [s.primaryBtn, { marginTop: 12 }, pressed && { opacity: 0.8 }]}
              onPress={async () => { await Clipboard.setStringAsync(token); setCopied(true); setTimeout(() => setCopied(false), 2000); }}>
              <Text style={s.primaryBtnText}>{copied ? 'Kopyalandı ✓' : 'Token’ı kopyala'}</Text>
            </Pressable>
          ) : (
            <Pressable style={[s.secondaryBtn, { backgroundColor: c.raised }]} onPress={() => { setTokenErr(null); registerForPush().then(setToken).catch((e) => setTokenErr(e?.message ?? String(e))); }}>
              <Text style={s.secondaryBtnText}>Tekrar dene</Text>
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
  }

  const TABS: { key: Tab; label: string; Icon: typeof IconSpark }[] = [
    { key: 'ask', label: 'Asistan', Icon: IconSpark },
    { key: 'feed', label: 'Bültenler', Icon: IconDoc },
    { key: 'calendar', label: 'Takvim', Icon: IconCalendar },
    { key: 'settings', label: 'Ayarlar', Icon: IconSliders },
  ];

  return (
    <View style={s.root}>
      <StatusBar style={dark ? 'light' : 'dark'} />
      <View style={{ flex: 1 }}>{body}</View>
      <View style={[s.tabBar, { paddingBottom: 8 + BOTTOM_INSET }]}>
        {TABS.map(({ key, label, Icon }) => {
          const active = tab === key;
          return (
            <Pressable key={key} style={s.tabItem} onPress={() => setTab(key)} hitSlop={4}>
              <Icon size={24} color={active ? c.accent : c.faint} stroke={active ? 2.1 : 1.8} />
              <Text style={[s.tabLabel, { color: active ? c.accent : c.faint }, active && { fontFamily: F.b }]}>{label}</Text>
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

  tabBar: { flexDirection: 'row', backgroundColor: c.bg, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.line, paddingTop: 10 },
  tabItem: { flex: 1, alignItems: 'center', gap: 4 },
  tabLabel: { fontFamily: F.sb, fontSize: 12 },

  searchPill: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: c.surface, borderRadius: 18, paddingHorizontal: 16 },
  searchInput: { flex: 1, color: c.text, fontFamily: F.m, fontSize: 15, paddingVertical: 13 },
  chips: { flexDirection: 'row', gap: 8, marginTop: 14, marginBottom: 16 },
  chip: { paddingVertical: 8, paddingHorizontal: 16, borderRadius: 999, backgroundColor: c.surface },
  chipActive: { backgroundColor: c.text },
  chipText: { color: c.text, fontFamily: F.sb, fontSize: 14 },
  chipTextActive: { color: c.bg },

  feedCard: { backgroundColor: c.surface, borderRadius: 24, padding: 18, marginBottom: 12 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between' },
  kicker: { color: c.accent, fontFamily: F.b, fontSize: 12, letterSpacing: 0.4, textTransform: 'uppercase', flexShrink: 1, marginRight: 12 },
  cardTitle: { color: c.text, fontFamily: F.xb, fontSize: 19, marginTop: 8, letterSpacing: -0.3 },
  cardBody: { color: c.muted, fontFamily: F.m, fontSize: 15, lineHeight: 21, marginTop: 6 },
  cardDate: { color: c.faint, fontFamily: F.m, fontSize: 12 },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: c.accentSoft, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
  badgeText: { color: c.accent, fontFamily: F.b, fontSize: 11 },
  emptyText: { color: c.muted, fontFamily: F.m, fontSize: 15, textAlign: 'center', marginTop: 40 },

  calDay: { color: c.text, fontFamily: F.b, fontSize: 16 },
  relPill: { backgroundColor: c.surface, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 5 },
  relText: { color: c.muted, fontFamily: F.b, fontSize: 12 },
  calCard: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: c.surface, borderRadius: 20, paddingVertical: 16, paddingHorizontal: 18, marginBottom: 8 },
  calDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: c.accent },
  calTitle: { color: c.text, fontFamily: F.sb, fontSize: 16, flex: 1 },

  detailBar: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 16, paddingTop: 8, paddingBottom: 8 },
  circleBtn: { width: 42, height: 42, borderRadius: 21, backgroundColor: c.surface, alignItems: 'center', justifyContent: 'center' },
  h1: { color: c.text, fontFamily: F.xb, fontSize: 28, lineHeight: 34, marginTop: 8, letterSpacing: -0.6 },
  heroCard: { marginTop: 18, backgroundColor: c.surface, borderRadius: 24, padding: 18 },
  heroLabel: { color: c.accent, fontFamily: F.b, fontSize: 12, letterSpacing: 0.3, marginBottom: 6 },
  heroText: { color: c.text, fontFamily: F.b, fontSize: 18, lineHeight: 25 },
  section: { color: c.faint, fontFamily: F.b, fontSize: 12, textTransform: 'uppercase', letterSpacing: 0.6, marginTop: 28, marginBottom: 10 },
  panel: { backgroundColor: c.surface, borderRadius: 22, padding: 16 },
  body: { color: c.text, fontFamily: F.m, fontSize: 16, lineHeight: 25 },
  bulletRow: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  bulletDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: c.accent, marginTop: 9 },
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
  tokenBox: { backgroundColor: c.raised, borderRadius: 14, padding: 12 },
  mono: { color: c.text, fontFamily: Platform.OS === 'android' ? 'monospace' : 'Menlo', fontSize: 12 },
  err: { color: c.accent, fontFamily: F.m, fontSize: 14 },
  input: { backgroundColor: c.raised, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12, color: c.text, fontFamily: F.m, fontSize: 15 },
  primaryBtn: { backgroundColor: c.accent, borderRadius: 999, paddingVertical: 16, alignItems: 'center', marginTop: 28 },
  primaryBtnText: { color: c.onAccent, fontFamily: F.b, fontSize: 16 },
  secondaryBtn: { borderRadius: 999, paddingVertical: 14, alignItems: 'center', marginTop: 12, backgroundColor: c.surface },
  secondaryBtnText: { color: c.text, fontFamily: F.b, fontSize: 15 },
});
