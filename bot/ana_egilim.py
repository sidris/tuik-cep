#!/usr/bin/env python3
"""TCMB Aylık Fiyat Gelişmeleri raporlarından Tablo 2 (Ana Eğilim Göstergeleri) "Ortalama" satırını okur.

Kullanım: python3 ana_egilim.py [--son N] [--json cikti.json]
  --son N : rapor sayfasındaki en yeni N raporu okur (varsayılan 2; geçmişi doldurmak için 36)
Çıktı: [{"t": "2026-11-01", "aylik": 1.70, "ort3": 1.74, "rapor": "2026-11"}, ...]
Her rapor iki ay verir (raporun ayı ve bir önceki ay); aynı ay için daha yeni raporun değeri geçerlidir.
"""
import argparse, html, json, re, subprocess, sys, tempfile, urllib.request

SAYFA = "https://www.tcmb.gov.tr/wps/wcm/connect/tr/tcmb+tr/main+menu/yayinlar/raporlar/aylik+fiyat+gelismeleri"
KOK = "https://www.tcmb.gov.tr"
AYLAR = ["ocak", "şubat", "mart", "nisan", "mayıs", "haziran", "temmuz", "ağustos", "eylül", "ekim", "kasım", "aralık"]
UA = {"User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36"}
SAYI = r"(-?\d{1,2},\d{1,2})"


def getir(url):
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read()


def kucuk(s):
    return s.replace("I", "ı").replace("İ", "i").lower()


def raporlar(sayfa_html):
    """Sayfadaki "YYYY <Ay> Ayı Fiyat Gelişmeleri" bağlantıları: [(yil, ay, pdf_url)] yeniden eskiye."""
    out, gorulen = [], set()
    for href, metin in re.findall(r'<a[^>]+href="([^"]+)"[^>]*>(.*?)</a>', sayfa_html, re.S | re.I):
        metin = kucuk(html.unescape(re.sub(r"<[^>]+>", " ", metin)))
        m = re.search(r"(20\d\d)\s+(\w+)\s+ayı\s+fiyat\s+gelişmeleri", metin)
        if not m or m.group(2) not in AYLAR:
            continue
        yil, ay = int(m.group(1)), AYLAR.index(m.group(2)) + 1
        url = html.unescape(href)
        if url.startswith("/"):
            url = KOK + url
        if (yil, ay) in gorulen:
            continue
        gorulen.add((yil, ay))
        out.append((yil, ay, url))
    return sorted(out, reverse=True)


def pdf_metni(url):
    """Rapor PDF'i ya doğrudan, ya da rapor sayfasındaki ilk .pdf bağlantısı üzerinden indirilir."""
    veri = getir(url)
    if not veri.startswith(b"%PDF"):
        m = re.search(rb'href="([^"]+\.pdf[^"]*)"', veri, re.I)
        if not m:
            raise RuntimeError("PDF bağlantısı bulunamadı")
        u = html.unescape(m.group(1).decode())
        veri = getir(KOK + u if u.startswith("/") else u)
    with tempfile.NamedTemporaryFile(suffix=".pdf") as f:
        f.write(veri)
        f.flush()
        return subprocess.run(["pdftotext", "-layout", f.name, "-"], capture_output=True, text=True, check=True).stdout


def tablo2(metin):
    """Tablo 2'deki Ortalama satırı: (aylık_bu_ay, aylık_önceki, 3a_bu_ay, 3a_önceki)."""
    i = metin.find("Tablo 2")
    bolum = metin[i:] if i >= 0 else metin
    for satir in bolum.splitlines():
        m = re.search(r"(?:^|\s)Ortalama\s+" + r"\s+".join([SAYI] * 4) + r"(?:\s|$)", satir)
        if m:
            return [float(x.replace(",", ".")) for x in m.groups()]
    return None


def onceki(yil, ay):
    return (yil - 1, 12) if ay == 1 else (yil, ay - 1)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--son", type=int, default=2)
    ap.add_argument("--json", default="ana-egilim.json")
    a = ap.parse_args()
    liste = raporlar(getir(SAYFA).decode("utf-8", "replace"))
    print(f"Sayfada {len(liste)} rapor bulundu", file=sys.stderr)
    satirlar = []
    for yil, ay, url in liste[: a.son]:
        etiket = f"{yil}-{ay:02d}"
        try:
            d = tablo2(pdf_metni(url))
        except Exception as e:  # tek raporun hatası diğerlerini durdurmasın
            print(f"{etiket}: HATA {e}", file=sys.stderr)
            continue
        if not d:
            print(f"{etiket}: Tablo 2 'Ortalama' satırı yok (eski biçim olabilir)", file=sys.stderr)
            continue
        py, pa = onceki(yil, ay)
        satirlar.append({"t": f"{yil}-{ay:02d}-01", "aylik": d[0], "ort3": d[2], "rapor": etiket})
        satirlar.append({"t": f"{py}-{pa:02d}-01", "aylik": d[1], "ort3": d[3], "rapor": etiket})
        print(f"{etiket}: aylık {d[0]} / {d[1]} · 3 aylık ort. {d[2]} / {d[3]}", file=sys.stderr)
    json.dump(satirlar, open(a.json, "w"), ensure_ascii=False, indent=1)
    print(json.dumps({"rapor": len({s['rapor'] for s in satirlar}), "satir": len(satirlar)}))
    if not satirlar:
        sys.exit(1)


if __name__ == "__main__":
    main()
