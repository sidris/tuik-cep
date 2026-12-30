#!/usr/bin/env python3
"""TÜİK Cep — TÜİK haber bültenlerini izler, Gemini ile özetler, telefona push gönderir.

Kullanım:
  python watcher/tuik_watcher.py once                      # tek kontrol
  python watcher/tuik_watcher.py burst --until-utc 07:30   # belirtilen saate kadar sık kontrol
  python watcher/tuik_watcher.py test-push                 # feed'deki son bülteni tekrar bildirim olarak gönder
  python watcher/tuik_watcher.py summarize --id 58177      # tek bülteni özetle, ekrana yaz (push yok)

Ortam değişkenleri:
  GEMINI_API_KEY            Gemini anahtarı (yoksa AI özeti atlanır, TÜİK manşeti gönderilir)
  GEMINI_MODEL              varsayılan: gemini-3.8-flash
  GEMINI_FALLBACK_MODEL     varsayılan: gemini-3.5-flash-lite
  EXPO_PUSH_TOKENS          virgülle ayrılmış ExponentPushToken[...] listesi
  GIT_COMMIT=1              data/ değişince commit + push yap (GitHub Actions'ta)
  DRY_RUN=1                 push gönderme, dosya yazma
"""
from __future__ import annotations

import argparse
import datetime as dt
import html
import hashlib
import json
import os
import re
import subprocess
import sys
import time
from pathlib import Path
from typing import Any

import requests
from bs4 import BeautifulSoup, NavigableString

import extras

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
STATE_PATH = DATA / "state.json"
FEED_PATH = DATA / "feed.json"
CALENDAR_PATH = DATA / "calendar.json"
WATCHLIST_PATH = ROOT / "watcher" / "watchlist.json"

BASE = "https://veriportali.tuik.gov.tr"
LATEST_URL = f"{BASE}/api/tr/press/latest"
PRESS_URL = f"{BASE}/api/tr/press/{{id}}"
PUBLIC_URL = f"{BASE}/tr/press/{{id}}"

EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send"
BOT_URL = os.environ.get("BOT_URL", "https://tuik-cep-bot.s-idrisoglu.workers.dev").rstrip("/")
GEMINI_URL = "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"

FEED_MAX = 150
SEEN_MAX = 1000
MAX_PENDING_ATTEMPTS = 6
TR_TZ = dt.timezone(dt.timedelta(hours=3))

SESSION = requests.Session()
SESSION.headers.update({
    "User-Agent": "Mozilla/5.0 (TUIK-Cep kisisel bildirim; +https://github.com)",
    "Accept": "application/json, text/plain, */*",
    "X-Requested-With": "XMLHttpRequest",
    "Referer": f"{BASE}/tr",
})


def log(*a: Any) -> None:
    print(dt.datetime.now(TR_TZ).strftime("%H:%M:%S"), *a, flush=True)


def env_flag(name: str) -> bool:
    return os.environ.get(name, "").strip().lower() in {"1", "true", "yes", "evet"}


# ---------------------------------------------------------------- TÜİK API

def get_json(url: str, attempts: int = 4) -> dict:
    """TÜİK API bazen ilk istekte 404 'Sayfa bulunamadı' döndürüyor; birkaç kez dene."""
    last: Exception | None = None
    for i in range(attempts):
        try:
            r = SESSION.get(url, timeout=20)
            if r.status_code == 200:
                j = r.json()
                if j.get("isError"):
                    raise RuntimeError(f"TÜİK hata: {j.get('message')}")
                return j
            last = RuntimeError(f"HTTP {r.status_code}: {r.text[:120]}")
        except Exception as e:  # noqa: BLE001
            last = e
        time.sleep(1.0 + i * 1.5)
    raise RuntimeError(f"{url} alınamadı: {last}")


def press_id_from_url(url: str) -> int | None:
    m = re.fullmatch(r"/tr/press/(\d+)", url or "")
    return int(m.group(1)) if m else None


def fetch_latest() -> list[dict]:
    items = get_json(LATEST_URL)["data"]
    out = []
    for it in items:
        pid = press_id_from_url(it.get("url", ""))
        if it.get("typeId") == 1 and pid:
            out.append({
                "id": pid,
                "title": it.get("name", "").strip(),
                "period": it.get("period", "").strip(),
                "date": it.get("date"),
            })
    return out


def fetch_press(pid: int) -> dict:
    return get_json(PRESS_URL.format(id=pid))["data"]


# ---------------------------------------------------------------- metin işleme

def tr_lower(s: str) -> str:
    return s.replace("I", "ı").replace("İ", "i").lower()


def html_to_text(content: str) -> str:
    soup = BeautifulSoup(content or "", "lxml")
    for g in soup.select(".grafik"):
        g.decompose()
    for table in soup.find_all("table"):
        lines = []
        for tr in table.find_all("tr"):
            cells = [" ".join(c.get_text(" ", strip=True).split()) for c in tr.find_all(["th", "td"])]
            if any(cells):
                lines.append(" | ".join(cells))
        table.replace_with(NavigableString("\n[TABLO]\n" + "\n".join(lines) + "\n[/TABLO]\n"))
    for br in soup.find_all("br"):
        br.replace_with(NavigableString("\n"))
    text = html.unescape(soup.get_text())
    lines = [" ".join(l.split()) for l in text.splitlines()]
    lines = [l for l in lines if not re.fullmatch(r"_{5,}", l)]
    text = "\n".join(lines)
    return re.sub(r"\n{3,}", "\n\n", text).strip()


NOT_HEADLINE_RE = re.compile(r"sonraki haber bülten|yayımlanma tarihi|yayımlanacaktır|bilgi için|iletişim|kaynak:")


def extract_headline(content: str, title: str, period: str) -> str:
    """TÜİK bültenlerinde 2. kalın satır genelde ana bulgu cümlesidir."""
    soup = BeautifulSoup(content or "", "lxml")
    t_low, p_low = tr_lower(title), tr_lower(period)
    for s in soup.find_all(["strong", "b"]):
        txt = " ".join(s.get_text(" ", strip=True).split())
        low = tr_lower(txt)
        if len(txt) < 12:
            continue
        if p_low and p_low in low and low.startswith(t_low[:15]) and len(txt) <= len(title) + len(period) + 6:
            continue  # "Başlık, Dönem" satırı
        if s.find_parent("table"):
            continue
        if NOT_HEADLINE_RE.search(low):
            continue  # "bir sonraki bülten ... tarihi" gibi künye satırları
        return txt
    return ""


def extract_next_release(text: str) -> str | None:
    m = re.search(r"bir sonraki haber bülteninin yayımlanma tarihi\s*:?\s*([^\n]+)", text, re.I)
    if not m:
        return None
    val = re.sub(r"\s*['’]?\s*d[ıi]r\s*\.?\s*$", "", m.group(1).strip()).rstrip(". ")
    return val or None


NUM_RE = re.compile(r"[-−–+]?\d+(?:[.,]\d+)*")


def canon_num(tok: str) -> str:
    return re.sub(r"\D", "", tok).lstrip("0") or "0"


def numbers_in(text: str) -> set[str]:
    return {canon_num(t) for t in NUM_RE.findall(text or "")}


# ---------------------------------------------------------------- Gemini

PROMPT = """Sen Türkiye ekonomisini izleyen bir analist için TÜİK haber bültenlerini özetleyen bir asistansın.
Aşağıdaki TÜİK bülteni metnine DAYANARAK kısa bir Türkçe özet hazırla.

Kurallar:
- YALNIZCA verilen metindeki bilgileri kullan. Metinde olmayan rakam, tahmin veya neden ekleme ("yorum" alanı için aşağıdaki kurala uy).
- Rakamları metinde yazdığı gibi, virgüllü Türkçe biçimde aynen aktar (ör. %31,51). Yuvarlama yapma.
- "Önceki bülten" bölümü verilmişse, yalnızca oradaki rakamlarla kıyas yap; yoksa kıyası metnin kendisinden yap.
- Kısa, net, haber ajansı dili kullan.
- "baslik" alanı bültenin ana bulgusunu söylesin (ör. "GSYH III. çeyrekte yıllık %3,0 büyüdü"); yayım tarihi vb. künye bilgisi yazma.
- "rakamlar" içinde "degisim" alanına neyin değişimi olduğunu da yaz (ör. "önceki çeyrek: %2,3", "cari fiyatlarla yıllık: %32,8"); yalnızca çıplak sayı yazma.
- "yorum": en fazla 2 cümlelik kısa değerlendirme. YALNIZCA bültendeki verilere dayanarak hangi kalemlerin sonucu sürüklediğini/frenlediğini ve eğilimin önceki döneme göre nasıl değiştiğini söyle.
  Tahmin, beklenti, gelecek dönem, para politikası, faiz veya piyasa yorumu YAPMA. Metinde olmayan rakam kullanma. Söylenecek anlamlı bir şey yoksa boş bırak.

Şu JSON nesnesini döndür:
{{
  "kisa": "telefon bildiriminin başlığı: sonucu söyleyen tek cümle, en fazla 55 karakter, dönem ve kurum adı yok (ör. \"İşsizlik %9,3'e yükseldi\")",
  "baslik": "bildirim satırı, en fazla 110 karakter, en önemli rakamı içersin",
  "ozet": "2-4 cümlelik özet",
  "one_cikanlar": ["en fazla 4 kısa madde"],
  "rakamlar": [{{"etiket": "kısa ad", "deger": "metindeki değer", "degisim": "varsa neyin değişimi olduğuyla birlikte, yoksa boş"}}],
  "yorum": "en fazla 2 cümle veya boş"
}}
"rakamlar" en fazla 6 öğe olsun.

=== BÜLTEN: {title} — {period} ===
{text}
{prev}"""


def gemini_summarize(title: str, period: str, text: str, prev_text: str | None) -> dict | None:
    key = os.environ.get("GEMINI_API_KEY", "").strip()
    if not key:
        log("GEMINI_API_KEY yok, AI özeti atlanıyor")
        return None
    prev = f"\n=== ÖNCEKİ BÜLTEN (kıyas için, kısaltılmış) ===\n{prev_text[:2500]}" if prev_text else ""
    prompt = PROMPT.format(title=title, period=period, text=text[:28000], prev=prev)
    models = [os.environ.get("GEMINI_MODEL") or "gemini-3.8-flash",
              os.environ.get("GEMINI_FALLBACK_MODEL") or "gemini-3.5-flash-lite"]
    body = {
        "contents": [{"role": "user", "parts": [{"text": prompt}]}],
        "generationConfig": {"temperature": 0.2, "responseMimeType": "application/json"},
    }
    for model in models:
        for attempt in range(2):
            try:
                r = requests.post(GEMINI_URL.format(model=model), json=body, timeout=45,
                                  headers={"x-goog-api-key": key})
                if r.status_code != 200:
                    raise RuntimeError(f"HTTP {r.status_code}: {r.text[:300]}")
                parts = r.json()["candidates"][0]["content"]["parts"]
                raw = "".join(p.get("text", "") for p in parts)
                raw = re.sub(r"^```(?:json)?|```$", "", raw.strip()).strip()
                data = json.loads(raw)
                data["model"] = model
                return data
            except Exception as e:  # noqa: BLE001
                log(f"Gemini ({model}) hata: {e}")
                time.sleep(2)
    return None


def verify_ai(ai: dict, source_text: str) -> dict:
    """AI'ın yazdığı rakamları kaynak metinle karşılaştır; metinde geçmeyenleri ele / işaretle."""
    src = numbers_in(source_text)
    clean_figs = []
    for f in ai.get("rakamlar") or []:
        if not isinstance(f, dict):
            continue
        toks = numbers_in(f"{f.get('deger', '')} {f.get('degisim', '')}")
        if toks and toks <= src:
            clean_figs.append({k: str(f.get(k, "") or "") for k in ("etiket", "deger", "degisim")})
    ai["rakamlar"] = clean_figs[:6]
    ai["one_cikanlar"] = [str(x) for x in (ai.get("one_cikanlar") or [])][:4]
    for k in ("baslik", "ozet"):
        ai[k] = str(ai.get(k) or "").strip()
    # Kısa başlık telefonda tek başına görünür: rakamı metinde yoksa ya da uzunsa hiç kullanılmaz
    kisa = " ".join(str(ai.get("kisa") or "").split()).rstrip(".")
    ai["kisa"] = kisa if kisa and len(kisa) <= 70 and numbers_in(kisa) <= src else ""
    free_text = " ".join([ai["baslik"], ai["ozet"], *ai["one_cikanlar"]])
    unverified = sorted(numbers_in(free_text) - src)
    ai["dogrulanamayan"] = unverified
    # Kısa değerlendirme: bültende olmayan rakam ya da tahmin/politika dili varsa tamamen düşür.
    yorum = " ".join(str(ai.get("yorum") or "").split())
    if yorum and (numbers_in(yorum) - src or YORUM_BLOCK_RE.search(tr_lower(yorum)) or len(yorum) > 400):
        log("AI yorumu kurallara uymadığı için atlandı:", yorum[:120])
        yorum = ""
    ai["yorum"] = yorum
    for f in ai["rakamlar"]:
        f["deger"] = compact_amount(f["deger"])
    return ai


YORUM_BLOCK_RE = re.compile(
    r"faiz|para politika|merkez bankas|tcmb|ppk|beklen|tahmin|öngör|muhtemel|olası|gelecek dönem|önümüzdeki|"
    r"piyasa|kur |dezenflasyon|sıkılaş|gevşe|yatırımcı|tavsiye")

_UNITS = {"trilyon": 1e12, "milyar": 1e9, "milyon": 1e6, "bin": 1e3}
_AMOUNT_RE = re.compile(r"(\d+(?:,\d+)?)\s+(trilyon|milyar|milyon|bin)((?:\s+\d+(?:,\d+)?\s+(?:trilyon|milyar|milyon|bin))+)")


def compact_amount(s: str) -> str:
    """'23 trilyon 285 milyar 985 milyon TL' -> '23,29 trilyon TL' (yalnızca çok parçalı tutarlarda)."""
    def sub(m: re.Match) -> str:
        parts = re.findall(r"(\d+(?:,\d+)?)\s+(trilyon|milyar|milyon|bin)", m.group(0))
        total = sum(float(n.replace(",", ".")) * _UNITS[u] for n, u in parts)
        unit = parts[0][1]
        val = total / _UNITS[unit]
        dec = 2 if val < 100 else 1
        return f"{val:.{dec}f}".replace(".", ",") + f" {unit}"
    return _AMOUNT_RE.sub(sub, s or "")


# ---------------------------------------------------------------- push

def _yayinla(title: str, body: str, data: dict) -> bool | None:
    """Bildirimi bot sunucusu üzerinden tüm onaylı cihazlara gönderir. None: sunucuya ulaşılamadı."""
    tg = "".join(os.environ.get("TELEGRAM_BOT_TOKEN", "").split())
    if not tg or not BOT_URL:
        return None
    anahtar = hashlib.sha256(f"tuik-cep-webhook:{tg}".encode()).hexdigest()[:48]
    try:
        r = requests.post(f"{BOT_URL}/push-yayin", json={"title": title, "body": body[:230], "data": data, "sessiz": bool(data.get("sessiz"))}, timeout=30, headers={"x-kart": anahtar})
        if r.status_code != 200:
            log("push yayını:", r.status_code)
            return None
        j = r.json()
        log(f"push yayını: {j.get('kabul')}/{j.get('alici')} cihaz")
        return j.get("alici", 0) == 0 or j.get("kabul", 0) > 0
    except Exception as e:  # noqa: BLE001
        log("push yayını hatası:", type(e).__name__)
        return None


def send_push(title: str, body: str, data: dict) -> bool:
    """Bildirimi gönderir. False dönerse bildirim iletilmemiştir ve yeniden denenmelidir."""
    if env_flag("DRY_RUN"):
        log(f"[DRY_RUN] push: {title} — {body}")
        return True
    s = _yayinla(title, body, data)
    if s is not None:
        return s
    # Yedek yol: sunucu yanıt vermezse GitHub'daki kayıtlı adreslere doğrudan gönder
    tokens = [t.strip() for t in os.environ.get("EXPO_PUSH_TOKENS", "").split(",") if t.strip()]
    if not tokens:
        log("EXPO_PUSH_TOKENS yok, push atlanıyor")
        return True
    msgs = [{
        "to": t, "title": title, "body": body[:230], "data": data,
        **({"priority": "normal", "channelId": "sessiz"} if data.get("sessiz") else {"sound": "default", "priority": "high", "channelId": "tuik"}),
    } for t in tokens]
    try:
        r = requests.post(EXPO_PUSH_URL, json=msgs, timeout=20,
                          headers={"Accept": "application/json", "Content-Type": "application/json"})
        if r.status_code != 200:
            log("push reddedildi:", r.status_code)
            return False
        bilet = r.json().get("data") or []
        ok = sum(1 for b in bilet if isinstance(b, dict) and b.get("status") == "ok")
        log(f"push: {ok}/{len(msgs)} kabul edildi")
        # Kaydı silinmiş cihaz yeniden denenmez
        return ok > 0 or (len(bilet) == len(msgs) and all((b.get("details") or {}).get("error") == "DeviceNotRegistered" for b in bilet))
    except Exception as e:  # noqa: BLE001
        log("push hatası:", type(e).__name__)
        return False


def flush_push_queue(state: dict) -> bool:
    """Önceki kontrollerde iletilemeyen bildirimleri yeniden dener (en fazla 12 saat). Durum değiştiyse True."""
    q = state.get("push_kuyruk") or []
    if not q:
        return False
    now = dt.datetime.now(dt.timezone.utc)
    kalan = []
    for m in q:
        if now - dt.datetime.fromisoformat(m["zaman"]) > dt.timedelta(hours=12):
            log("push süresi doldu:", m["title"])
        elif not send_push(m["title"], m["body"], m["data"]):
            kalan.append(m)
    degisti = len(kalan) != len(q)
    state["push_kuyruk"] = kalan
    return degisti


# ---------------------------------------------------------------- durum / feed

def load_json(path: Path, default: Any) -> Any:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return default


def save_json(path: Path, obj: Any) -> None:
    if env_flag("DRY_RUN"):
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(obj, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")


def load_watchlist() -> dict:
    return load_json(WATCHLIST_PATH, {"hepsi": True, "anahtar_kelimeler": [], "haric": []})


def is_watched(title: str, wl: dict) -> bool:
    low = tr_lower(title)
    if any(tr_lower(x) in low for x in wl.get("haric", [])):
        return False
    if wl.get("hepsi"):
        return True
    return any(tr_lower(k) in low for k in wl.get("anahtar_kelimeler", []))


def git_commit(message: str) -> None:
    if not env_flag("GIT_COMMIT") or env_flag("DRY_RUN"):
        return
    def run(*cmd: str) -> subprocess.CompletedProcess:
        return subprocess.run(cmd, cwd=ROOT, capture_output=True, text=True)
    run("git", "add", "data")
    if run("git", "diff", "--cached", "--quiet").returncode == 0:
        return
    run("git", "commit", "-m", message)
    for _ in range(3):
        run("git", "pull", "--rebase", "-X", "theirs")
        p = run("git", "push")
        if p.returncode == 0:
            log("git push tamam")
            return
        time.sleep(3)
    log("git push başarısız:", p.stderr[-300:])


# ---------------------------------------------------------------- ana akış

def build_item(meta: dict, with_ai: bool = True) -> dict:
    pid = meta["id"]
    press = fetch_press(pid)
    title = press.get("title") or meta.get("title", "")
    period = press.get("period") or meta.get("period", "")
    content = press.get("content", "")
    text = html_to_text(content)
    headline = extract_headline(content, title, period)

    prev_text = None
    prev = (press.get("previousPresses") or [])
    if with_ai and prev:
        ppid = press_id_from_url(prev[0].get("url", ""))
        if ppid:
            try:
                prev_text = html_to_text(fetch_press(ppid).get("content", ""))
            except Exception as e:  # noqa: BLE001
                log("önceki bülten alınamadı:", e)

    ai = gemini_summarize(title, period, text, prev_text) if with_ai else None
    if ai:
        ai = verify_ai(ai, text + "\n" + (prev_text or ""))

    beklenti = None
    if with_ai and tr_lower(title).startswith("tüketici fiyat endeksi"):
        try:
            beklenti = tufe_expectation(press.get("date") or meta.get("date"), headline or (ai or {}).get("ozet", ""))
        except Exception as e:  # noqa: BLE001
            log("beklenti alınamadı:", e)

    return {
        "id": pid,
        "title": title,
        "period": period,
        "date": press.get("date") or meta.get("date"),
        "url": PUBLIC_URL.format(id=pid),
        "headline": headline,
        "next_release": extract_next_release(text),
        "charts": _safe_charts(content),
        "ai": ai,
        "beklenti": beklenti,
        "detected_at": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
    }


def _safe_charts(content: str) -> list[dict]:
    try:
        return extras.extract_charts(content)
    except Exception as e:  # noqa: BLE001
        log("grafik çıkarılamadı:", e)
        return []


def save_calendar_for(items: list[dict]) -> None:
    cal = load_json(CALENDAR_PATH, [])
    for it in items:
        cal = extras.update_calendar(cal, it["title"], it.get("next_release"), it.get("id"))
    save_json(CALENDAR_PATH, cal)


def refresh_extras(days: int = 45) -> None:
    """Feed'deki bültenlere grafik ekle; izlenen son bültenlerden yayın takvimini kur (bildirim yok)."""
    feed = load_json(FEED_PATH, [])
    wl = load_watchlist()
    for it in feed:
        if it.get("charts"):
            continue
        try:
            it["charts"] = _safe_charts(fetch_press(it["id"]).get("content", ""))
            log("grafik:", it["title"], len(it["charts"]))
        except Exception as e:  # noqa: BLE001
            log("grafik alınamadı:", it["id"], e)
    cutoff = (dt.datetime.now(TR_TZ) - dt.timedelta(days=days)).strftime("%Y-%m-%d")
    latest = [m for m in fetch_latest() if is_watched(m["title"], wl) and (m.get("date") or "") >= cutoff]
    seen_titles: set[str] = set()
    cal_items = [x for x in reversed(feed) if x.get("next_release")]  # önce feed, sonra daha yeni bültenler üzerine yazar
    for m in latest:  # en yeniden eskiye; her başlığın en son bülteni yeterli
        if m["title"] in seen_titles:
            continue
        seen_titles.add(m["title"])
        try:
            press = fetch_press(m["id"])
            nr = extract_next_release(html_to_text(press.get("content", "")))
            cal_items.append({"id": m["id"], "title": press.get("title") or m["title"], "next_release": nr})
        except Exception as e:  # noqa: BLE001
            log("takvim için alınamadı:", m["id"], e)
    save_json(FEED_PATH, feed)
    save_calendar_for(cal_items)
    git_commit("TÜİK Cep: grafikler ve yayın takvimi")


# ---------------------------------------------------------------- EVDS: TÜFE beklentisi

EVDS_BASES = ["https://evds3.tcmb.gov.tr/igmevdsms-dis/", "https://evds2.tcmb.gov.tr/service/evds/"]
AY_ADLARI = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"]


def evds_series(code: str, start: dt.date, end: dt.date) -> list[tuple[str, float]]:
    key = os.environ.get("EVDS_API_KEY", "").strip()
    if not key:
        return []
    q = f"series={code}&startDate={start:%d-%m-%Y}&endDate={end:%d-%m-%Y}&type=json"
    for base in EVDS_BASES:
        try:
            r = requests.get(base + q, headers={"key": key, "Accept": "application/json"}, timeout=20)
            if r.status_code != 200 or r.text.lstrip().startswith("<"):
                continue
            out = []
            for it in r.json().get("items") or []:
                col = next((k for k in it if k not in ("Tarih", "UNIXTIME", "YEARWEEK")), None)
                v = it.get(col) if col else None
                if v not in (None, ""):
                    out.append((str(it.get("Tarih")), float(v)))
            return out
        except Exception as e:  # noqa: BLE001
            log("EVDS hatası:", base, e)
    return []


def _fmt_pct(x: float) -> str:
    return "%" + f"{x:.2f}".replace(".", ",")


def tufe_expectation(release_date: str | None, text: str) -> dict | None:
    """TÜFE bülteni için Piyasa Katılımcıları Anketi'ndeki aylık TÜFE beklentisini getir ve gerçekleşenle karşılaştır."""
    d = dt.date.fromisoformat(str(release_date)[:10]) if release_date else dt.date.today()
    data_month = (d.replace(day=1) - dt.timedelta(days=1)).replace(day=1)  # açıklanan ay
    rows = evds_series("TP.PKAUO.S01.A.U", data_month, d)
    exp = None
    for t, v in rows:
        m = re.match(r"(\d{4})-(\d{1,2})", t)
        if m and (int(m[1]), int(m[2])) == (data_month.year, data_month.month):
            exp = v
    if exp is None:
        return None
    out = {
        "etiket": "Aylık TÜFE",
        "beklenen": _fmt_pct(exp),
        "kaynak": f"TCMB Piyasa Katılımcıları Anketi ({AY_ADLARI[data_month.month - 1]} {data_month.year})",
    }
    m = re.search(r"aylık\s*%\s*(-?\d+(?:,\d+)?)", text or "", re.I)
    if m:
        act = float(m[1].replace(",", "."))
        diff = act - exp
        out["gerceklesen"] = _fmt_pct(act)
        out["fark"] = f"{'+' if diff >= 0 else '−'}{abs(diff):.2f}".replace(".", ",") + " puan"
    return out


# Sesli bildirim gelen bültenler; diğerleri telefona sessiz düşer
ONEMLI = ("Tüketici Fiyat Endeksi", "Dönemsel Gayrisafi Yurt İçi Hasıla", "İşgücü İstatistikleri", "Yurt İçi Üretici Fiyat Endeksi", "Sanayi Üretim Endeksi")


def uc_notu(item: dict) -> str:
    """Bültenin ilk grafiğindeki son değer dönemin ucundaysa kısa not: 'İşsizlik oranı: son 2 yılın en yükseği'."""
    ch = (item.get("charts") or [None])[0]
    if not ch or not ch.get("series"):
        return ""
    v = [x for x in ch["series"][0].get("data") or [] if isinstance(x, (int, float))]
    aylik = all(re.fullmatch(r"\d{4}-\d{2}", str(x)) for x in ch.get("labels") or ["-"])
    if len(v) < 18 or not aylik:
        return ""
    ad = re.sub(r"\s*\(%\)", "", str(ch.get("title") or "")).split(",")[0].strip()
    sure = f"{len(v) // 12} yılın" if len(v) % 12 == 0 else f"{len(v)} ayın"
    if v[-1] > max(v[:-1]):
        return f"{ad}: son {sure} en yükseği"
    if v[-1] < min(v[:-1]):
        return f"{ad}: son {sure} en düşüğü"
    return ""


def bildirim(item: dict) -> tuple[str, str, dict]:
    """Telefon bildirimi: başlıkta sonuç, altında bağlam ve kaynak."""
    ai = item.get("ai") or {}
    title = ai.get("kisa") or ai.get("baslik") or item.get("headline") or f"{item['title']} yayımlandı"
    bk = item.get("beklenti") or {}
    satir = [uc_notu(item), f"Beklenti: aylık {bk['beklenen']}" if bk.get("beklenen") else "",
             f"TÜİK · {item['title']}, {item['period']}"]
    data = {"id": item["id"], "url": item["url"]}
    if not item["title"].startswith(ONEMLI):
        data["sessiz"] = True
    return title, "\n".join(x for x in satir if x), data


def notify(item: dict, state: dict) -> None:
    title, body, data = bildirim(item)
    if not send_push(title, body, data):
        state.setdefault("push_kuyruk", []).append({
            "title": title, "body": body, "data": data, "zaman": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")})
    if not env_flag("DRY_RUN"):
        try:
            import telegram_pdf
            telegram_pdf.send_item(item, state)
        except Exception as e:  # noqa: BLE001
            log("telegram hatası:", e)


def upsert_feed(feed: list[dict], item: dict) -> list[dict]:
    feed = [x for x in feed if x["id"] != item["id"]]
    feed.insert(0, item)
    feed.sort(key=lambda x: (x.get("date") or "", x["id"]), reverse=True)
    return feed[:FEED_MAX]


def check_once(backfill: int = 5) -> int:
    """Bir kez kontrol et. Yeni (izlenen) bülten sayısını döndürür."""
    state = load_json(STATE_PATH, {"seen": [], "pending": {}})
    feed = load_json(FEED_PATH, [])
    degisti = flush_push_queue(state)
    if state.get("telegram_kuyruk") and not env_flag("DRY_RUN"):
        import telegram_pdf
        degisti = telegram_pdf.flush_queue(state, feed) or degisti
    if degisti:
        save_json(STATE_PATH, state)
        git_commit("TÜİK Cep: bekleyen bildirimler gönderildi")
    wl = load_watchlist()
    latest = fetch_latest()
    seen = set(state.get("seen", []))
    pending: dict[str, int] = state.get("pending", {})

    # İlk çalıştırma: geçmişi bildirim olarak yağdırma; yalnızca son birkaçını sessizce feed'e koy.
    if not seen:
        log(f"ilk çalıştırma: {len(latest)} bülten görüldü olarak işaretleniyor")
        state["seen"] = [x["id"] for x in latest]
        state["initialized_at"] = dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")
        for meta in [m for m in latest if is_watched(m["title"], wl)][:backfill]:
            try:
                feed = upsert_feed(feed, build_item(meta))
                log("feed'e eklendi:", meta["title"])
            except Exception as e:  # noqa: BLE001
                log("backfill hatası:", meta["id"], e)
        save_json(STATE_PATH, state)
        save_json(FEED_PATH, feed)
        git_commit("TÜİK Cep: ilk kurulum")
        return 0

    new = [m for m in latest if m["id"] not in seen]
    count = 0
    for meta in new:
        if not is_watched(meta["title"], wl):
            seen.add(meta["id"])
            log("izlenmiyor, atlandı:", meta["title"])
            continue
        log("YENİ:", meta["title"], meta["period"])
        try:
            item = build_item(meta)
        except Exception as e:  # noqa: BLE001
            n = pending.get(str(meta["id"]), 0) + 1
            pending[str(meta["id"])] = n
            log(f"bülten alınamadı ({n}/{MAX_PENDING_ATTEMPTS}):", e)
            if n < MAX_PENDING_ATTEMPTS:
                continue
            item = {"id": meta["id"], "title": meta["title"], "period": meta["period"], "date": meta["date"],
                    "url": PUBLIC_URL.format(id=meta["id"]), "headline": "", "next_release": None, "ai": None,
                    "detected_at": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")}
        notify(item, state)
        feed = upsert_feed(feed, item)
        seen.add(meta["id"])
        pending.pop(str(meta["id"]), None)
        count += 1

    if new:
        state["seen"] = sorted(seen, reverse=True)[:SEEN_MAX]
        state["pending"] = pending
        save_json(STATE_PATH, state)
        save_json(FEED_PATH, feed)
        save_calendar_for([x for x in feed if x["id"] in {m["id"] for m in new}])
        titles = ", ".join(m["title"] for m in new)[:150]
        git_commit(f"TÜİK Cep: {titles}")
    return count


def burst(until_utc: str, interval: int) -> None:
    hh, mm = map(int, until_utc.split(":"))
    now = dt.datetime.now(dt.timezone.utc)
    end = now.replace(hour=hh, minute=mm, second=0, microsecond=0)
    if end <= now:
        log("bitiş saati geçmiş; tek kontrol yapılıyor")
        end = now
    log(f"yoğun izleme {end:%H:%M} UTC'ye kadar, {interval} sn aralıkla")
    while True:
        try:
            check_once()
        except Exception as e:  # noqa: BLE001
            log("kontrol hatası:", e)
        if dt.datetime.now(dt.timezone.utc) + dt.timedelta(seconds=interval) > end:
            break
        time.sleep(interval)


def main() -> None:
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("once")
    b = sub.add_parser("burst")
    b.add_argument("--until-utc", required=True)
    b.add_argument("--interval", type=int, default=15)
    tp = sub.add_parser("test-push")
    tp.add_argument("--id", type=int)
    sub.add_parser("refresh-extras")
    tt = sub.add_parser("telegram")
    tt.add_argument("--id", type=int, required=True)
    s = sub.add_parser("summarize")
    s.add_argument("--id", type=int, required=True)
    rs = sub.add_parser("resummarize")
    rs.add_argument("--id", type=int, required=True)
    args = ap.parse_args()

    if args.cmd == "once":
        try:
            check_once()
        except Exception as e:  # noqa: BLE001
            # TÜİK anlık yanıt vermezse işi başarısız sayma; 5 dk sonra tekrar denenecek.
            print(f"::warning::TÜİK kontrolü atlandı: {e}", flush=True)
    elif args.cmd == "burst":
        burst(args.until_utc, args.interval)
    elif args.cmd == "refresh-extras":
        refresh_extras()
    elif args.cmd == "resummarize":
        # Bildirim GÖNDERMEDEN özeti yeniden üret ve feed'i güncelle (uygulamada düzelmiş hali görünür).
        feed = load_json(FEED_PATH, [])
        old = next((x for x in feed if x["id"] == args.id), None)
        item = build_item({"id": args.id})
        if old:
            item["detected_at"] = old.get("detected_at", item["detected_at"])
        idx = next((i for i, x in enumerate(feed) if x["id"] == args.id), None)
        if idx is None:
            feed = upsert_feed(feed, item)
        else:
            feed[idx] = item
        save_json(FEED_PATH, feed)
        git_commit(f"TÜİK Cep: özet yenilendi {item['title']}")
        print(json.dumps(item, ensure_ascii=False, indent=2))
    elif args.cmd == "summarize":
        print(json.dumps(build_item({"id": args.id}), ensure_ascii=False, indent=2))
    elif args.cmd == "telegram":
        # Feed'deki bir bülteni yalnızca Telegram kanalına gönderir (uygulama bildirimi yok)
        import telegram_pdf
        item = next((x for x in load_json(FEED_PATH, []) if x["id"] == args.id), None)
        if not item:
            sys.exit("bu numara feed'de yok")
        if telegram_pdf.send_parts(item, load_json(STATE_PATH, {})):
            sys.exit("Telegram gönderimi eksik kaldı")
    elif args.cmd == "test-push":
        feed = load_json(FEED_PATH, [])
        if args.id:
            item = build_item({"id": args.id})
            feed = upsert_feed(feed, item)
            save_json(FEED_PATH, feed)
            git_commit(f"TÜİK Cep: test {item['title']}")
        elif feed:
            item = feed[0]
        else:
            sys.exit("feed boş; --id ile bir bülten numarası ver")
        state = load_json(STATE_PATH, {"seen": [], "pending": {}})
        had = state.get("telegram_chat_id")
        notify(item, state)
        if state.get("telegram_chat_id") != had:
            save_json(STATE_PATH, state)
            git_commit("TÜİK Cep: Telegram kanalı kaydedildi")


if __name__ == "__main__":
    main()
