#!/usr/bin/env python3
"""Şifreli test PDF'i üretir (tests/fixtures/rapor_sifreli.pdf).

Kullanıcı şifresi 'sifre123' — açılışta pdf.js şifre ister.
Yalnızca rapor benzeri metin içerir; gerçek kullanıcı verisi yoktur.
"""
import pathlib
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas

OUT = pathlib.Path(__file__).resolve().parent.parent / "tests" / "fixtures" / "rapor_sifreli.pdf"
PASSWORD = "sifre123"

LINE = [
    "TBB RİSK MERKEZİ RAPORU",
    "CEMİL KORKMAZ",
    "Rapor Tarihi: 17/12/2026",
    "ÖZET - GENEL DURUM",
    "BİREYSEL 1 10.000,00 5.000,00",
    "DETAY",
    "TEST BANKASI A.Ş.",
    "Kredi Kartı",
    "Son Güncelleme Tarihi: 15/12/2026",
    "Limit: 10.000,00 | Toplam Borç: 5.000,00 | Gecikmiş: 0,00",
]


def main() -> None:
    c = canvas.Canvas(str(OUT), pagesize=A4)
    c.setEncrypt(PASSWORD)  # kullanıcı şifresi
    c.setFont("Helvetica", 11)
    y = A4[1] - 72
    for line in LINE:
        c.drawString(48, y, line)
        y -= 18
    c.showPage()
    c.save()
    print(f"üretildi: {OUT} ({OUT.stat().st_size} bayt, şifre={PASSWORD})")


if __name__ == "__main__":
    main()
