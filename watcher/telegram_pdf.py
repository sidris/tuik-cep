"""TÜİK Cep — Telegram kanalına özet mesajı + tek sayfalık PDF gönderir.

Ortam değişkenleri:
  TELEGRAM_BOT_TOKEN   @BotFather'dan alınan bot anahtarı (GitHub secret)
  TELEGRAM_CHAT_ID     (isteğe bağlı) kanal/grup kimliği. Boşsa bot'un eklendiği kanal
                       getUpdates ile otomatik bulunur ve data/state.json'a kaydedilir.
"""
from __future__ import annotations

import datetime as dt
import html
import io
import json
import os
import re
import time
from pathlib import Path
from typing import Any

import requests

API = "https://api.telegram.org/bot{token}/{method}"
TR_TZ = dt.timezone(dt.timedelta(hours=3))

FONT_DIRS = [
    "/usr/share/fonts/truetype/dejavu",
    "/usr/share/fonts/dejavu",
    str(Path(__file__).parent / "fonts"),
]


def _log(*a: Any) -> None:
    print(dt.datetime.now(TR_TZ).strftime("%H:%M:%S"), "[telegram]", *a, flush=True)


def _token() -> str:
    return os.environ.get("TELEGRAM_BOT_TOKEN", "").strip()


class KaliciHata(RuntimeError):
    """Telegram isteği reddetti (ör. geçersiz biçim); aynı istek yeniden denenmez."""


def _call(method: str, deneme: int = 4, **kw) -> dict:
    """Bağlantı kopması, 429 ve 5xx'te kısa aralıklarla yeniden dener. Hata metninde bot anahtarı geçmez."""
    son = ""
    for n in range(deneme):
        bekle = 2 ** n
        try:
            r = requests.post(API.format(token=_token(), method=method), timeout=30, **kw)
            j = r.json()
            if j.get("ok"):
                return j["result"]
            son = f"{method}: {j.get('description')}"
            if r.status_code != 429 and r.status_code < 500:
                raise KaliciHata(son)
            bekle = min(int((j.get("parameters") or {}).get("retry_after") or bekle), 30)
        except (requests.RequestException, ValueError) as ex:
            son = f"{method}: {type(ex).__name__}"
        if n < deneme - 1:
            time.sleep(bekle)
    raise RuntimeError(son)


# ---------------------------------------------------------------- sohbet kimliği

def resolve_chat_id(state: dict) -> str | None:
    """Önce ortam değişkeni, sonra state, en son getUpdates ile keşif."""
    cid = os.environ.get("TELEGRAM_CHAT_ID", "").strip() or str(state.get("telegram_chat_id") or "")
    if cid:
        return cid
    try:
        updates = _call("getUpdates", json={"allowed_updates": ["my_chat_member", "channel_post", "message"]})
    except Exception as e:  # noqa: BLE001
        _log("getUpdates hatası:", e)
        return None
    chats: list[dict] = []
    for u in updates:
        for key in ("my_chat_member", "channel_post", "message"):
            ch = (u.get(key) or {}).get("chat")
            if ch:
                chats.append(ch)
    # Kanal > grup > özel sohbet önceliği; en son görüleni al
    for kind in ("channel", "supergroup", "group", "private"):
        found = [c for c in chats if c.get("type") == kind]
        if found:
            c = found[-1]
            state["telegram_chat_id"] = str(c["id"])
            _log(f"sohbet bulundu: {c.get('title') or c.get('username') or c['id']} ({kind})")
            return str(c["id"])
    _log("bot henüz bir kanala/gruba eklenmemiş (getUpdates boş)")
    return None


# ---------------------------------------------------------------- mesaj

def _e(s: Any) -> str:
    return html.escape(str(s or ""), quote=False)


def format_message(item: dict) -> str:
    ai = item.get("ai") or {}
    lines = [f"<b>TÜİK • {_e(item['title'])} — {_e(item['period'])}</b>"]
    head = item.get("headline") or ai.get("baslik")
    if head:
        lines.append(f"<i>{_e(head)}</i>")
    if ai.get("ozet"):
        lines += ["", _e(ai["ozet"])]
    if ai.get("one_cikanlar"):
        lines.append("")
        lines += [f"• {_e(b)}" for b in ai["one_cikanlar"]]
    if ai.get("rakamlar"):
        lines += ["", "<b>Temel rakamlar</b>"]
        for f in ai["rakamlar"]:
            ch = f" ({_e(f['degisim'])})" if f.get("degisim") else ""
            lines.append(f"{_e(f['etiket'])}: <b>{_e(f['deger'])}</b>{ch}")
    bk = item.get("beklenti") or {}
    if bk.get("beklenen"):
        g = f" · Gerçekleşen: <b>{_e(bk['gerceklesen'])}</b> ({_e(bk.get('fark', ''))})" if bk.get("gerceklesen") else ""
        lines += ["", f"<b>Beklenti:</b> {_e(bk['etiket'])} {_e(bk['beklenen'])}{g}", f"<i>{_e(bk['kaynak'])}</i>"]
    if ai.get("yorum"):
        lines += ["", f"<b>Kısa değerlendirme (AI):</b> <i>{_e(ai['yorum'])}</i>"]
    if ai.get("dogrulanamayan"):
        lines += ["", "⚠ Özetteki bazı rakamlar bülten metninde birebir bulunamadı."]
    tail = [f'<a href="{_e(item["url"])}">TÜİK bülteni</a>']
    if item.get("next_release"):
        tail.append(f"Sonraki yayım: {_e(item['next_release'])}")
    lines += ["", " · ".join(tail)]
    if ai:
        lines.append(f"<i>Özet yapay zekâ ({_e(ai.get('model') or 'Gemini')}) ile hazırlanmıştır.</i>")
    text = "\n".join(lines)
    return text[:4000]


# ---------------------------------------------------------------- PDF

def _fonts() -> tuple[str, str]:
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.ttfonts import TTFont
    for d in FONT_DIRS:
        reg, bold = Path(d) / "DejaVuSans.ttf", Path(d) / "DejaVuSans-Bold.ttf"
        if reg.exists() and bold.exists():
            if "TC" not in pdfmetrics.getRegisteredFontNames():
                pdfmetrics.registerFont(TTFont("TC", str(reg)))
                pdfmetrics.registerFont(TTFont("TC-B", str(bold)))
            return "TC", "TC-B"
    _log("DejaVu fontu bulunamadı; Türkçe karakterler bozuk görünebilir")
    return "Helvetica", "Helvetica-Bold"


def _fmt_date(iso: str | None) -> str:
    m = re.match(r"(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})", iso or "")
    return f"{m[3]}.{m[2]}.{m[1]} {m[4]}:{m[5]}" if m else (iso or "")


def build_pdf(item: dict) -> bytes:
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import ParagraphStyle
    from reportlab.lib.units import mm
    from reportlab.platypus import (ListFlowable, ListItem, Paragraph, SimpleDocTemplate, Spacer, Table,
                                    TableStyle)

    reg, bold = _fonts()
    RED, INK, MUTED, LINE = colors.HexColor("#D50032"), colors.HexColor("#16181D"), colors.HexColor("#6B6F78"), colors.HexColor("#E4E2DD")
    st = lambda name, **kw: ParagraphStyle(name, fontName=kw.pop("font", reg), textColor=kw.pop("color", INK), **kw)  # noqa: E731
    s_brand = st("brand", font=bold, fontSize=9, color=RED, leading=12)
    s_kick = st("kick", font=bold, fontSize=8.5, color=RED, leading=11, spaceBefore=4)
    s_h1 = st("h1", font=bold, fontSize=18, leading=23, spaceBefore=2, spaceAfter=10)
    s_head = st("head", font=bold, fontSize=11.5, leading=16)
    s_h2 = st("h2", font=bold, fontSize=8.5, color=MUTED, leading=11, spaceBefore=14, spaceAfter=4)
    s_body = st("body", fontSize=10.5, leading=15.5)
    s_small = st("small", fontSize=8, color=MUTED, leading=11)
    s_cell = st("cell", fontSize=10, leading=13)
    s_num = st("num", font=bold, fontSize=10, leading=13, alignment=2)
    s_chg = st("chg", fontSize=9.5, color=MUTED, leading=13, alignment=2)
    e = _e
    ai = item.get("ai") or {}

    story: list = []
    now = dt.datetime.now(TR_TZ).strftime("%d.%m.%Y %H:%M")
    brand = Table([[Paragraph("TÜİK BÜLTEN ÖZETİ", s_brand), Paragraph(now, st("r", fontSize=8, color=MUTED, alignment=2))]],
                  colWidths=["70%", "30%"])
    brand.setStyle(TableStyle([("LINEBELOW", (0, 0), (-1, 0), 1.5, RED), ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
                               ("LEFTPADDING", (0, 0), (-1, -1), 0), ("RIGHTPADDING", (0, 0), (-1, -1), 0)]))
    story += [brand, Spacer(1, 10)]
    kicker = e(item.get("period", "")).upper() + (f" · {_fmt_date(item.get('date'))}" if item.get("date") else "")
    story += [Paragraph(kicker, s_kick), Paragraph(e(item["title"]), s_h1)]

    head_label, head = ("TÜİK manşeti", item.get("headline")) if item.get("headline") else ("Öne çıkan", ai.get("baslik"))
    if head:
        hb = Table([[Paragraph(head_label, s_small)], [Paragraph(e(head), s_head)]], colWidths=["100%"])
        hb.setStyle(TableStyle([("LINEBEFORE", (0, 0), (0, -1), 2.5, RED), ("LEFTPADDING", (0, 0), (-1, -1), 10),
                                ("TOPPADDING", (0, 0), (-1, -1), 1), ("BOTTOMPADDING", (0, 0), (-1, -1), 2)]))
        story += [hb, Spacer(1, 4)]

    if ai:
        story += [Paragraph("ÖZET", s_h2), Paragraph(e(ai.get("ozet")), s_body)]
        if ai.get("one_cikanlar"):
            story.append(Paragraph("ÖNE ÇIKANLAR", s_h2))
            story.append(ListFlowable([ListItem(Paragraph(e(b), s_body), leftIndent=12, value="•") for b in ai["one_cikanlar"]],
                                      bulletType="bullet", start="•", leftIndent=12, bulletColor=RED))
        if ai.get("rakamlar"):
            story.append(Paragraph("TEMEL RAKAMLAR", s_h2))
            rows = [[Paragraph(e(f["etiket"]), s_cell), Paragraph(e(f["deger"]), s_num), Paragraph(e(f.get("degisim")), s_chg)]
                    for f in ai["rakamlar"]]
            t = Table(rows, colWidths=["42%", "24%", "34%"])
            t.setStyle(TableStyle([("LINEBELOW", (0, 0), (-1, -1), 0.5, LINE), ("VALIGN", (0, 0), (-1, -1), "TOP"),
                                   ("TOPPADDING", (0, 0), (-1, -1), 5), ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
                                   ("LEFTPADDING", (0, 0), (-1, -1), 2), ("RIGHTPADDING", (0, 0), (-1, -1), 2)]))
            story.append(t)
        bk = item.get("beklenti") or {}
        if bk.get("beklenen"):
            story.append(Paragraph("BEKLENTİ VE GERÇEKLEŞME", s_h2))
            row = [[Paragraph(f"{e(bk['etiket'])} beklentisi", s_cell), Paragraph(e(bk["beklenen"]), s_num),
                    Paragraph(f"Gerçekleşen {e(bk.get('gerceklesen', '—'))} · {e(bk.get('fark', ''))}", s_chg)]]
            bt = Table(row, colWidths=["42%", "24%", "34%"])
            bt.setStyle(TableStyle([("LINEBELOW", (0, 0), (-1, -1), 0.5, LINE), ("TOPPADDING", (0, 0), (-1, -1), 5),
                                    ("BOTTOMPADDING", (0, 0), (-1, -1), 5), ("LEFTPADDING", (0, 0), (-1, -1), 2)]))
            story += [bt, Paragraph(e(bk["kaynak"]), st("bk", fontSize=8, color=MUTED, leading=11, spaceBefore=3))]
        if ai.get("yorum"):
            story.append(Paragraph("KISA DEĞERLENDİRME (AI)", s_h2))
            yb = Table([[Paragraph(e(ai["yorum"]), st("yorum", fontSize=10.5, leading=15.5))]], colWidths=["100%"])
            yb.setStyle(TableStyle([("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#F6F5F2")),
                                    ("LEFTPADDING", (0, 0), (-1, -1), 10), ("RIGHTPADDING", (0, 0), (-1, -1), 10),
                                    ("TOPPADDING", (0, 0), (-1, -1), 7), ("BOTTOMPADDING", (0, 0), (-1, -1), 8)]))
            story.append(yb)
            story.append(Paragraph("Bu değerlendirme yalnızca bültendeki verilere dayanır; tahmin veya kurum görüşü içermez.",
                                   st("yn", fontSize=8, color=MUTED, leading=11, spaceBefore=3)))
        if ai.get("dogrulanamayan"):
            story.append(Paragraph("Not: Özetteki bazı rakamlar bülten metninde birebir bulunamadı; kesin değerler için TÜİK bültenine bakınız.",
                                   st("w", fontSize=9, color=colors.HexColor("#9A5B00"), leading=12, spaceBefore=8)))
    else:
        story.append(Paragraph("Bu bülten için özet bulunmuyor.", s_body))

    story.append(Spacer(1, 14))
    if item.get("next_release"):
        story.append(Paragraph(f"<font name='{bold}'>Sonraki yayım:</font> {e(item['next_release'])}", s_body))
    story.append(Paragraph(f"<font name='{bold}'>Kaynak:</font> <link href='{e(item['url'])}' color='#C8102E'>{e(item['url'])}</link>", s_body))
    story.append(Spacer(1, 16))
    foot = Table([[Paragraph(
        f"Bu özet, TÜİK haber bülteni metninden yapay zekâ ({e(ai.get('model') or 'Gemini')}) ile otomatik olarak hazırlanmıştır. "
        "Rakamlar bülten metniyle otomatik karşılaştırılmıştır; resmî ve kesin veriler için yukarıdaki TÜİK bültenine başvurunuz.", s_small)]],
        colWidths=["100%"])
    foot.setStyle(TableStyle([("LINEABOVE", (0, 0), (-1, 0), 0.5, LINE), ("TOPPADDING", (0, 0), (-1, -1), 6),
                              ("LEFTPADDING", (0, 0), (-1, -1), 0)]))
    story.append(foot)

    buf = io.BytesIO()
    SimpleDocTemplate(buf, pagesize=A4, leftMargin=16 * mm, rightMargin=16 * mm, topMargin=16 * mm, bottomMargin=16 * mm,
                      title=f"{item['title']} — {item['period']}", author="TÜİK Cep").build(story)
    return buf.getvalue()


def pdf_filename(item: dict) -> str:
    tr = str.maketrans("çğıİöşüÇĞÖŞÜ", "cgiIosuCGOSU")
    base = f"TUIK_{item['title']}_{item['period']}".translate(tr)
    return re.sub(r"[^A-Za-z0-9]+", "_", base).strip("_")[:90] + ".pdf"


# ---------------------------------------------------------------- veri kartı (bot/cli.mjs ile PNG)

def render_card(item: dict) -> bytes | None:
    """Bülten için paylaşılabilir veri kartı. Node/çizici yoksa sessizce atlanır."""
    if not (item.get("ai") or {}).get("rakamlar") and not item.get("beklenti"):
        return None
    root = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "bot")
    if not os.path.isdir(os.path.join(root, "node_modules", "@resvg")):
        return None
    try:
        import subprocess
        out = subprocess.run(["node", os.path.join(root, "cli.mjs"), "kart"], input=json.dumps(item, ensure_ascii=False).encode(),
                             capture_output=True, timeout=60, check=True).stdout
        return out if out[:4] == b"\x89PNG" else None
    except Exception as ex:  # noqa: BLE001
        _log("veri kartı çizilemedi:", ex)
        return None


# ---------------------------------------------------------------- gönder

PARCALAR = ("mesaj", "pdf", "kart")


def _parca_gonder(parca: str, chat: str, item: dict) -> None:
    if parca == "mesaj":
        _call("sendMessage", json={"chat_id": chat, "text": format_message(item), "parse_mode": "HTML",
                                   "link_preview_options": {"is_disabled": True}})
    elif parca == "pdf":
        _call("sendDocument", data={"chat_id": chat, "caption": f"{item['title']} — {item['period']} (PDF)"},
              files={"document": (pdf_filename(item), build_pdf(item), "application/pdf")})
    else:
        card = render_card(item)
        if card:
            _call("sendPhoto", data={"chat_id": chat, "caption": f"{item['title']} — veri kartı"},
                  files={"photo": ("veri-karti.png", card, "image/png")})


def send_parts(item: dict, state: dict, parcalar=PARCALAR) -> list[str]:
    """Mesaj, PDF ve veri kartını sırayla gönderir. Geçici hatayla gidemeyen parçaları döndürür."""
    if not _token():
        _log("TELEGRAM_BOT_TOKEN yok, atlanıyor")
        return []
    chat = resolve_chat_id(state)
    if not chat:
        return []
    kalan: list[str] = []
    for p in parcalar:
        try:
            if kalan:  # sıra bozulmasın: önceki parça gitmediyse sonrakiler de bekler
                kalan.append(p)
                continue
            _parca_gonder(p, chat, item)
        except RuntimeError as ex:
            _log(f"{p} gönderilemedi:", ex)
            if not isinstance(ex, KaliciHata):
                kalan.append(p)
        except Exception as ex:  # noqa: BLE001
            _log(f"{p} hazırlanamadı:", type(ex).__name__, ex)
    _log("eksik kaldı, yeniden denenecek:" if kalan else "gönderildi:", item["title"], *kalan)
    return kalan


def send_item(item: dict, state: dict) -> bool:
    """Gönderir; gidemeyen parçaları state'teki kuyruğa yazar."""
    kalan = send_parts(item, state)
    if kalan:
        state.setdefault("telegram_kuyruk", []).append({
            "id": item["id"], "kalan": kalan, "zaman": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")})
    return not kalan


def flush_queue(state: dict, feed: list[dict]) -> bool:
    """Bekleyen parçaları yeniden dener (en fazla 12 saat). Durum değiştiyse True."""
    q = state.get("telegram_kuyruk") or []
    if not q:
        return False
    now = dt.datetime.now(dt.timezone.utc)
    items = {x["id"]: x for x in feed}
    yeni = []
    for m in q:
        item = items.get(m["id"])
        if not item or now - dt.datetime.fromisoformat(m["zaman"]) > dt.timedelta(hours=12):
            _log("kuyruktan çıkarıldı:", m["id"])
            continue
        kalan = send_parts(item, state, m["kalan"])
        if kalan:
            yeni.append({**m, "kalan": kalan})
    state["telegram_kuyruk"] = yeni
    return yeni != q
