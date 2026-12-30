import json
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import tuik_watcher as w  # noqa: E402

FIX = Path(__file__).parent / "fixtures"


def fx(name):
    return json.loads((FIX / name).read_text(encoding="utf-8"))


@pytest.fixture
def env(tmp_path, monkeypatch):
    monkeypatch.setattr(w, "STATE_PATH", tmp_path / "state.json")
    monkeypatch.setattr(w, "FEED_PATH", tmp_path / "feed.json")
    monkeypatch.setattr(w, "CALENDAR_PATH", tmp_path / "calendar.json")
    monkeypatch.setattr(w, "BOT_URL", "")
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    pushes = []
    monkeypatch.setattr(w, "send_push", lambda t, b, d: pushes.append((t, b, d)) or True)
    latest = fx("latest.json")
    press = fx("press_58177.json")

    def fake_get(url, attempts=4):
        if url.endswith("/latest"):
            return latest
        return press
    monkeypatch.setattr(w, "get_json", fake_get)
    return latest, pushes


def test_text_and_headline():
    d = fx("press_58177.json")["data"]
    text = w.html_to_text(d["content"])
    assert "Yükleniyor" not in text
    assert "Tüketici güven endeksi | 90,8 | 91,9 | 1,0 | 1,3" in text
    assert w.extract_headline(d["content"], d["title"], d["period"]) == "Tüketici güven endeksi 91,9 oldu"
    assert w.extract_next_release(text) == "22 Ekim 2026"


def test_verify_ai_drops_invented_numbers():
    text = w.html_to_text(fx("press_58177.json")["data"]["content"])
    ai = {"baslik": "Tüketici güveni %1,3 artışla 91,9", "ozet": "Endeks 95,5 oldu.",
          "one_cikanlar": ["x"],
          "rakamlar": [{"etiket": "Endeks", "deger": "91,9", "degisim": "%1,3"},
                       {"etiket": "Uydurma", "deger": "77,7", "degisim": ""}]}
    out = w.verify_ai(ai, text)
    assert [f["etiket"] for f in out["rakamlar"]] == ["Endeks"]
    assert out["dogrulanamayan"] == ["955"]


def test_watchlist():
    wl = w.load_watchlist()
    assert w.is_watched("Tüketici Güven Endeksi", wl)
    assert w.is_watched("Tüketici Fiyat Endeksi", wl)
    assert w.is_watched("İşgücü İstatistikleri", wl)
    assert not w.is_watched("Hayvancılık İstatistikleri", wl)


def test_first_run_seeds_without_push_then_detects_new(env):
    latest, pushes = env
    assert w.check_once(backfill=2) == 0
    assert pushes == []
    feed = json.loads(w.FEED_PATH.read_text(encoding="utf-8"))
    assert len(feed) == 2
    # yeni bülten gelsin
    latest["data"].insert(0, {"name": "Tüketici Güven Endeksi", "period": "Ekim 2026",
                              "url": "/tr/press/59999", "date": "2026-10-22T10:00:00",
                              "type": "Haber Bülteni", "typeId": 1})
    latest["data"].insert(0, {"name": "Hayvancılık İstatistikleri", "period": "x",
                              "url": "/tr/press/59998", "date": "2026-10-22T10:00:00",
                              "type": "Haber Bülteni", "typeId": 1})
    assert w.check_once() == 1
    assert len(pushes) == 1
    title, body, data = pushes[0]
    assert title == "Tüketici güven endeksi 91,9 oldu"  # AI yokken TÜİK manşeti
    assert body.endswith("TÜİK · Tüketici Güven Endeksi, Eylül 2026")
    assert data["sessiz"] is True
    assert data["id"] == 59999
    # tekrar çalışınca yeniden bildirim yok
    assert w.check_once() == 0
    assert len(pushes) == 1

# ---------------------------------------------------------------- Telegram / PDF

import telegram_pdf as tg  # noqa: E402

SAMPLE = {
    "id": 58177, "title": "Tüketici Güven Endeksi", "period": "Eylül 2026", "date": "2026-09-22T10:00:00",
    "url": "https://veriportali.tuik.gov.tr/tr/press/58177", "headline": "Tüketici güven endeksi 91,9 oldu",
    "next_release": "22 Ekim 2026",
    "ai": {"baslik": "x", "ozet": "Endeks <91,9> & arttı.", "one_cikanlar": ["a", "b"],
           "rakamlar": [{"etiket": "Endeks", "deger": "91,9", "degisim": "%1,3"}], "dogrulanamayan": [],
           "model": "gemini-3.8-flash"},
}


def test_telegram_message_escapes_html():
    m = tg.format_message(SAMPLE)
    assert m.startswith("<b>TÜİK • Tüketici Güven Endeksi — Eylül 2026</b>")
    assert "&lt;91,9&gt; &amp; arttı." in m
    assert "Endeks: <b>91,9</b> (%1,3)" in m
    assert len(m) <= 4000


def test_pdf_builds_and_filename():
    pdf = tg.build_pdf(SAMPLE)
    assert pdf.startswith(b"%PDF") and len(pdf) > 5000
    assert tg.pdf_filename(SAMPLE) == "TUIK_Tuketici_Guven_Endeksi_Eylul_2026.pdf"


def test_chat_id_discovery(monkeypatch):
    monkeypatch.setenv("TELEGRAM_BOT_TOKEN", "x")
    monkeypatch.delenv("TELEGRAM_CHAT_ID", raising=False)
    monkeypatch.setattr(tg, "_call", lambda method, **kw: [
        {"message": {"chat": {"id": 5, "type": "private"}}},
        {"my_chat_member": {"chat": {"id": -1001, "type": "channel", "title": "TÜİK Cep"}}},
    ])
    state = {}
    assert tg.resolve_chat_id(state) == "-1001"
    assert state["telegram_chat_id"] == "-1001"

# ---------------------------------------------------------------- grafik / takvim

import datetime as _dt  # noqa: E402

import extras  # noqa: E402

GRAFIK = """<div class="grafik" id="GRAFIK1-TR" data-name="GRAFIK1" data-options="{
  'id': 'GRAFIK1',
  'name': 'Mevsim etkilerinden arındırılmış güven endeksleri, Eylül 2026',
  'type': 'line',
  'dataLines': null,
  'islegend': true,
  'labels': ['2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09'],
  'data': [
    {'label': 'Hizmet sektörü', 'color': '#AB1419', 'dataViews': [{'index': 5, 'value': 111.94}],
     'data': [110.49, 110.89, 109.96, 111.2, 111.899710484441, 111.940945129261]},
    {'label': 'İnşaat sektörü', 'color': '#000', 'data': [84.1, 83.9, 83.5, 83.3, 83.1, 83.0]}
  ]
}">Yükleniyor...</div>
<div class="grafik" data-options="{'type': 'pie', 'labels': ['a','b','c','d'], 'data': []}"></div>"""


def test_extract_charts():
    charts = extras.extract_charts(GRAFIK)
    assert len(charts) == 1
    c = charts[0]
    assert c["type"] == "line" and c["labels"][-1] == "2026-09"
    assert [s["label"] for s in c["series"]] == ["Hizmet sektörü", "İnşaat sektörü"]
    assert c["series"][0]["data"][-1] == 111.94


def test_calendar():
    assert extras.parse_tr_date("05 Ekim 2026") == "2026-10-05"
    assert extras.parse_tr_date("3 Aralık 2026 Perşembe") == "2026-12-03"
    today = _dt.date(2026, 9, 29)
    cal = extras.update_calendar([{"title": "Eski", "date": "2026-09-01"}], "TÜFE", "05 Ekim 2026", 1, today)
    cal = extras.update_calendar(cal, "Güven", "26 Ekim 2026", 2, today)
    cal = extras.update_calendar(cal, "TÜFE", "03 Kasım 2026", 3, today)
    assert [(c["title"], c["date"]) for c in cal] == [("Güven", "2026-10-26"), ("TÜFE", "2026-11-03")]


def test_headline_skips_next_release_line():
    content = ("<p><strong>Dönemsel Gayrisafi Yurt İçi Hasıla, III. Çeyrek: Temmuz-Eylül, 2026</strong></p>"
               "<p><strong>Bu konu ile ilgili bir sonraki haber bülteninin yayımlanma tarihi 1 Mart 2027’dır.</strong></p>"
               "<p><strong>GSYH üçüncü çeyrekte %3,0 arttı</strong></p>")
    assert w.extract_headline(content, "Dönemsel Gayrisafi Yurt İçi Hasıla", "III. Çeyrek: Temmuz-Eylül, 2026") == "GSYH üçüncü çeyrekte %3,0 arttı"
    assert w.extract_next_release("Bu konu ile ilgili bir sonraki haber bülteninin yayımlanma tarihi 1 Mart 2027’dır.") == "1 Mart 2027"


def test_compact_amount_and_yorum_filter():
    assert w.compact_amount("23 trilyon 285 milyar 985 milyon TL") == "23,29 trilyon TL"
    assert w.compact_amount("491 milyar 803 milyon") == "491,8 milyar"
    assert w.compact_amount("%3,0") == "%3,0"
    src = "GSYH %3,0 arttı. Tarım %19,0 arttı. İnşaat %2,0 azaldı."
    ok = w.verify_ai({"baslik": "", "ozet": "", "rakamlar": [], "yorum": "Büyümeyi tarım (%19,0) sürükledi; inşaat zayıf kaldı."}, src)
    assert ok["yorum"].startswith("Büyümeyi tarım")
    bad = w.verify_ai({"baslik": "", "ozet": "", "rakamlar": [], "yorum": "Bu tablo faiz indirimlerini destekler."}, src)
    assert bad["yorum"] == ""
    bad2 = w.verify_ai({"baslik": "", "ozet": "", "rakamlar": [], "yorum": "Tarım %25,0 büyüdü."}, src)
    assert bad2["yorum"] == ""


def test_pdf_and_message_with_yorum_no_headline():
    import telegram_pdf as tp
    item = {"id": 1, "title": "Dönemsel Gayrisafi Yurt İçi Hasıla", "period": "III. Çeyrek", "date": "2026-12-01T10:00:00",
            "url": "https://x", "headline": "", "next_release": "1 Mart 2027",
            "ai": {"baslik": "GSYH yıllık %3,0 büyüdü", "ozet": "o", "one_cikanlar": ["a"], "yorum": "Tarım sürükledi.",
                   "rakamlar": [{"etiket": "Cari GSYH", "deger": "23,29 trilyon TL", "degisim": "cari fiyatlarla yıllık: %32,8"}],
                   "dogrulanamayan": [], "model": "m"}}
    msg = tp.format_message(item)
    assert "GSYH yıllık %3,0 büyüdü" in msg and "Kısa değerlendirme (AI)" in msg
    assert tp.build_pdf(item)[:4] == b"%PDF"


def test_tufe_expectation(monkeypatch):
    monkeypatch.setattr(w, "evds_series", lambda code, a, b: [("2026-10", 1.6), ("2026-11", 1.52)])
    out = w.tufe_expectation("2026-12-03T10:00:00", "TÜFE yıllık %30,08 arttı, aylık %1,84 arttı")
    assert out["beklenen"] == "%1,52" and out["gerceklesen"] == "%1,84" and out["fark"] == "+0,32 puan"
    assert "Kasım 2026" in out["kaynak"]
    monkeypatch.setattr(w, "evds_series", lambda code, a, b: [])
    assert w.tufe_expectation("2026-12-03T10:00:00", "") is None


def test_message_and_pdf_with_expectation():
    import telegram_pdf as tp
    item = {"id": 1, "title": "Tüketici Fiyat Endeksi", "period": "Kasım 2026", "date": "2026-12-03T10:00:00", "url": "https://x",
            "headline": "TÜFE yıllık %30,08", "next_release": None,
            "beklenti": {"etiket": "Aylık TÜFE", "beklenen": "%1,52", "gerceklesen": "%1,84", "fark": "+0,32 puan", "kaynak": "TCMB PKA (Kasım 2026)"},
            "ai": {"baslik": "b", "ozet": "o", "one_cikanlar": [], "rakamlar": [], "dogrulanamayan": [], "model": "m"}}
    assert "Beklenti:" in tp.format_message(item)
    assert tp.build_pdf(item)[:4] == b"%PDF"


class _Yanit:
    def __init__(self, status, body=None):
        self.status_code, self._b, self.text = status, body, ""

    def json(self):
        return self._b


def test_push_failure_is_queued_and_retried(env, monkeypatch):
    latest, pushes = env
    w.check_once()
    st = w.load_json(w.STATE_PATH, {})
    st["seen"] = [x for x in st["seen"] if x != 58177]
    w.save_json(w.STATE_PATH, st)
    monkeypatch.setattr(w, "send_push", lambda t, b, d: False)
    w.check_once()
    st = w.load_json(w.STATE_PATH, {})
    assert 58177 in st["seen"] and len(st["push_kuyruk"]) == 1
    monkeypatch.setattr(w, "send_push", lambda t, b, d: pushes.append((t, b, d)) or True)
    w.check_once()
    assert len(pushes) == 1 and w.load_json(w.STATE_PATH, {})["push_kuyruk"] == []


def test_send_push_checks_tickets(monkeypatch):
    monkeypatch.setenv("EXPO_PUSH_TOKENS", "ExponentPushToken[a]")
    monkeypatch.setenv("TELEGRAM_BOT_TOKEN", "")
    cevap = {}
    monkeypatch.setattr(w.requests, "post", lambda *a, **k: cevap["r"])
    cevap["r"] = _Yanit(500)
    assert w.send_push("t", "b", {}) is False
    cevap["r"] = _Yanit(200, {"data": [{"status": "error", "details": {"error": "MessageRateExceeded"}}]})
    assert w.send_push("t", "b", {}) is False
    cevap["r"] = _Yanit(200, {"data": [{"status": "ok"}]})
    assert w.send_push("t", "b", {}) is True


def test_send_push_uses_server_first(monkeypatch):
    monkeypatch.setenv("TELEGRAM_BOT_TOKEN", "t")
    monkeypatch.setattr(w, "BOT_URL", "https://bot")
    istek = []
    monkeypatch.setattr(w.requests, "post", lambda u, **k: istek.append(u) or _Yanit(200, {"alici": 2, "kabul": 2}))
    assert w.send_push("t", "b", {}) is True
    assert istek == ["https://bot/push-yayin"]


def test_telegram_retries_and_queues(env, monkeypatch):
    import requests
    import telegram_pdf as tp
    monkeypatch.setenv("TELEGRAM_BOT_TOKEN", "gizli")
    monkeypatch.setattr(tp.time, "sleep", lambda s: None)
    monkeypatch.setattr(tp, "build_pdf", lambda i: b"%PDF")
    monkeypatch.setattr(tp, "render_card", lambda i: None)
    kayit, plan = [], []

    def post(url, **kw):
        m = url.rsplit("/", 1)[1]
        h = plan.pop(0) if plan else None
        if h == "kopma":
            raise requests.ConnectionError("Connection reset by peer")
        if h == "red":
            return _Yanit(400, {"ok": False, "description": "can't parse entities"})
        kayit.append(m)
        return _Yanit(200, {"ok": True, "result": {}})

    monkeypatch.setattr(tp.requests, "post", post)
    item = {**SAMPLE, "id": 58177}
    st = {"telegram_chat_id": "-1"}
    plan[:] = ["kopma"]  # bugünkü hata: tek kopma artık aynı çağrıda atlatılır
    assert tp.send_item(item, st) and kayit == ["sendMessage", "sendDocument"] and not st.get("telegram_kuyruk")
    kayit.clear()
    plan[:] = [None] + ["kopma"] * 4  # mesaj gitti, PDF hiç gidemedi
    assert not tp.send_item(item, st)
    assert st["telegram_kuyruk"][0]["kalan"] == ["pdf", "kart"]
    kayit.clear()
    assert tp.flush_queue(st, [item]) and kayit == ["sendDocument"] and st["telegram_kuyruk"] == []
    kayit.clear()
    plan[:] = ["red"]  # kalıcı hata kuyruğa girmez, diğer parçalar yine gider
    assert tp.send_item(item, st) and kayit == ["sendDocument"] and st["telegram_kuyruk"] == []


def test_notification_text():
    item = {"id": 1, "url": "u", "title": "İşgücü İstatistikleri", "period": "Kasım 2026", "ai": {"kisa": "İşsizlik %9,3'e yükseldi", "baslik": "x"},
            "charts": [{"title": "İşsizlik oranı, Kasım 2026", "labels": [f"2025-{i % 12 + 1:02d}" for i in range(24)], "series": [{"data": [8.0] * 23 + [9.3]}]}]}
    title, body, data = w.bildirim(item)
    assert title == "İşsizlik %9,3'e yükseldi" and "sessiz" not in data
    assert body == "İşsizlik oranı: son 2 yılın en yükseği\nTÜİK · İşgücü İstatistikleri, Kasım 2026"
    item["charts"][0]["series"][0]["data"][-1] = 8.0
    assert w.uc_notu(item) == ""


def test_short_title_is_verified():
    kaynak = "İşsizlik oranı %9,3 oldu."
    ai = {"baslik": "İşsizlik %9,3 oldu", "ozet": "", "kisa": "İşsizlik %9,4 oldu."}
    assert w.verify_ai(dict(ai), kaynak)["kisa"] == ""
    assert w.verify_ai({**ai, "kisa": "İşsizlik %9,3 oldu."}, kaynak)["kisa"] == "İşsizlik %9,3 oldu"
