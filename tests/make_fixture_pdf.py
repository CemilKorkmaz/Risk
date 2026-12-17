#!/usr/bin/env python3
"""Metin katmanli, TBB Risk Merkezi Raporu düzeninde örnek PDF üretir.

pdf.js + parser zincirini gerçek bir PDF üzerinden sınamak için kullanilir.
"""
import os
import sys

from reportlab.lib.pagesizes import A4
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont

FONT_DIR = "/usr/share/fonts/truetype/dejavu"
OUT = os.path.join(os.path.dirname(__file__), "fixtures", "rapor_ornek.pdf")

pdfmetrics.registerFont(TTFont("DJ", os.path.join(FONT_DIR, "DejaVuSans.ttf")))
pdfmetrics.registerFont(TTFont("DJB", os.path.join(FONT_DIR, "DejaVuSans-Bold.ttf")))


def main():
    from reportlab.pdfgen import canvas

    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    c = canvas.Canvas(OUT, pagesize=A4)
    W, H = A4

    def title(x, y, text, size=15):
        c.setFont("DJB", size)
        c.setFillColorRGB(0.16, 0.27, 0.51)
        c.drawString(x, y, text)
        c.setFillColorRGB(0, 0, 0)

    def body(x, y, text, size=9, font="DJ"):
        c.setFont(font, size)
        c.drawString(x, y, text)

    def pair(x, y, label, value, col=125, val=140, size=9):
        body(x, y, label, size)
        body(col, y, ":", size)
        if value:
            body(val, y, value, size)

    def pair2(x, y, l1, v1, l2, v2, size=9):
        if l1:
            body(x, y, l1, size)
            body(170, y, ":", size)
            if v1:
                body(185, y, v1, size)
        if l2:
            body(310, y, l2, size)
            body(430, y, ":", size)
            if v2:
                body(445, y, v2, size)

    def row_r(y, cells, right_xs, size=9):
        """cells[0] soldan, diğerleri sağdan hizalı."""
        body(45, y, cells[0], size)
        for i in range(1, len(cells)):
            c.setFont("DJ", size)
            c.drawRightString(right_xs[i - 1], y, cells[i])

    # ---- Başlık ----
    body(45, 800, "TÜRKİYE BANKALAR BİRLİĞİ", 20, "DJB")
    body(45, 774, "RİSK MERKEZİ RAPORU", 18, "DJB")

    # ---- Künye ----
    pair(45, 745, "Adı Soyadı", "CEMİL KORKMAZ", col=130, val=145)
    pair(330, 745, "Rapor Tarihi", "17/12/2026", col=415, val=430)
    pair(45, 727, "Müşteri TCKN", "00000000000", col=130, val=145)
    pair(330, 727, "Başvuru Numarası", "12345678", col=415, val=430)

    # ---- Bölüm ----
    title(45, 695, "KREDİ LİMİT VE BORÇ BİLGİLERİ", 16)
    title(60, 668, "KREDİLERİM ÖZET", 14)

    y = 648
    body(45, y, "KREDİ TÜRÜ", 9, "DJB")
    c.setFont("DJB", 9)
    c.drawRightString(265, y, "KREDİ ADEDİ")
    c.drawRightString(415, y, "KREDİ LİMİTİ (TL)")
    c.drawRightString(545, y, "BORÇ TOPLAMI (TL)")

    rows = [
        ("Kredi Kartı", "3", "175.000,00", "132.866,00"),
        ("Kredili Mevduat Hesabı", "1", "97.900,00", "105.730,00"),
        ("BİREYSEL TOPLAM*", "4", "272.900,00", "238.596,00"),
        ("YASAL TAKİP TOPLAM*", "0", "-", "0,00"),
        ("VARLIK YÖNETİM ŞİRKETİ TOPLAM*", "0", "-", "0,00"),
        ("GENEL TOPLAM", "4", "272.900,00", "238.596,00"),
    ]
    for r in rows:
        y -= 16
        row_r(y, list(r), [265, 415, 545])

    y -= 20
    body(45, y, "* Bireysel kredilere ait bilgiler, 15/12/2026 tarihindeki durumunuzu göstermektedir.", 7)

    # ---- Detay ----
    y -= 34
    title(60, y, "KREDİLERİM DETAY", 14)

    def block(bank, rows_):
        nonlocal y
        y -= 26
        body(55, y, bank, 13, "DJB")
        for r in rows_:
            y -= 16
            pair2(55, y, *r)

    block("FIBABANKA A.Ş.", [
        ("Son Güncelleme Tarihi", "15/12/2026", "Limit", "50.000,00 TL"),
        ("Kredi Türü", "Kredi Kartı", "Kalan Toplam Taksit Tutarı", "539,00 TL"),
        ("", "", "Gecikmeli Borç", "0,00 TL"),
        ("", "", "Toplam Borç", "49.418,00 TL"),
    ])
    block("T.C. ZİRAAT BANKASI A Ş", [
        ("Son Güncelleme Tarihi", "15/12/2026", "Limit", "50.000,00 TL"),
        ("Kredi Türü", "Kredi Kartı", "Kalan Toplam Taksit Tutarı", "319,00 TL"),
        ("", "", "Gecikmeli Borç", "9.923,00 TL"),
        ("", "", "Toplam Borç", "47.843,00 TL"),
    ])
    block("YAPI VE KREDİ BANKASI A.Ş.", [
        ("Son Güncelleme Tarihi", "10/12/2026", "Limit", "75.000,00 TL"),
        ("Kredi Türü", "Kredi Kartı", "Kalan Toplam Taksit Tutarı", "33.830,00 TL"),
        ("", "", "Gecikmeli Borç", "0,00 TL"),
        ("", "", "Toplam Borç", "35.605,00 TL"),
    ])
    block("QNB BANK A.Ş.", [
        ("Son Güncelleme Tarihi", "15/12/2026", "Limit", "97.900,00 TL"),
        ("Kredi Türü", "Kredili Mevduat Hesabı", "Gecikmeli Borç", "12.918,00 TL"),
        ("Açılış Tarihi", "02/04/2025", "Toplam Borç", "105.730,00 TL"),
    ])

    # ---- Sayfa 2 ----
    c.showPage()
    y = 800

    # ---- Başvurular ----
    y -= 34
    title(45, y, "BİREYSEL KREDİ BAŞVURU BİLGİLERİ", 16)
    y -= 22
    body(45, y, "BAŞVURU TARİHİ", 9, "DJB")
    body(145, y, "ÜYE ADI", 9, "DJB")
    body(285, y, "BAŞVURU KANALI", 9, "DJB")
    body(395, y, "KREDİ TÜRÜ", 9, "DJB")
    body(500, y, "KREDİ TUTARI", 9, "DJB")

    apps = [
        ("12/09/2026", "QNB BANK A.Ş.", "Bilinmiyor", "İhtiyaç Kredisi", "-"),
        ("21/10/2026", "QNB BANK A.Ş.", "Bilinmiyor", "Kredi Kartı", "-"),
        ("03/09/2026", "T.C. ZİRAAT BANKASI A Ş", "Bilinmiyor", "İhtiyaç Kredisi", "-"),
        ("09/09/2026", "TÜRKİYE İŞ BANKASI A.Ş.", "Bilinmiyor", "İhtiyaç Kredisi", "-"),
    ]
    xs = [45, 145, 285, 395, 500]
    for a in apps:
        y -= 16
        for i, cell in enumerate(a):
            body(xs[i], y, cell, 9)

    y -= 20
    body(45, y, "* Rapor tarihi itibarıyla, son 6 aya ait başvurular içerisinde yer alan, başvuru tarihine en yakın 10 kayıt görüntülenmektedir.", 7)

    # ---- Durum bölümleri ----
    import textwrap

    def status(t, s):
        nonlocal y
        y -= 30
        title(45, y, t, 15)
        for ln in textwrap.wrap(s, width=92):
            y -= 15
            body(55, y, ln, 9)

    status("TELEFON VE İNTERNET GECİKMELİ FATURA BİLGİLERİ",
           "Operatörlerce bildirilen herhangi bir ödenmemiş/gecikmeli fatura bilginiz bulunmamaktadır.")
    status("İHALE YASAKLISI BİLGİLERİ", "Herhangi bir ihale yasağınız bulunmamaktadır.")
    status("SENET BİLGİLERİ",
           "Bankalarca ödenen, protestolu, ödemesi protestosu kaldırılan, ileri vadeli türlerinde herhangi bir senet bilginiz bildirilmemiştir.")
    status("ÇEK BİLGİLERİ",
           "Bankalarca ibrazında ödenen, karşılıksız işlemi yapılmış ve halen ödenmemiş, karşılıksız işlemi yapılmış ve sonradan ödenen, ileri keşide tarihli türlerinde herhangi bir çek bilgisi bildirilmemiştir.")
    status("ÇEK YASAKLAMA VE KALDIRI KARAR BİLGİLERİ",
           "UYAP tarafından bildirilen herhangi bir çek düzenleme ve çek hesabı açma yasağınız ile yasağın ortadan kaldırılma kararı bulunmamaktadır.")
    status("KURUL KARARINI ( 10746 SAYILI ) AŞAN KREDİ BİLGİLERİ",
           "Kurul kararını aşan kredi bilgisi bulunamamıştır.")
    status("RİSK MERKEZİ RAPORU BAŞVURU VE TESLİM BİLGİLERİ", "Rapor bulunmamaktadır.")

    y -= 40
    body(45, y, 'Bu rapor "E-imza" ile imzalanmıştır.', 7)
    body(570, y, "2", 10)

    c.showPage()
    c.save()
    print("yazildi:", OUT)


if __name__ == "__main__":
    sys.exit(main())
