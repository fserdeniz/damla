"""metin.py SCREENSHOTS MASAÜSTÜ : içinde yazı olan sahte ekran görüntüleri (yeniden eskiye 7 tane)."""
import os, subprocess, sys, time
from PIL import Image, ImageDraw, ImageFont

def font(name, px):
    return ImageFont.truetype(subprocess.check_output(["fc-match", "-f", "%{file}", name], text=True), px)

shots, desk = sys.argv[1:]
PAGES = [
    (shots, "1", (30, 30, 33), ["Toplantı notları", "Bütçe görüşmesi yarın öğleden sonra", "Katılımcılar: on iki kişi"]),
    (shots, "2", (255, 255, 255), ["Fatura numarası 4471", "Ödeme tarihi 15 Ocak", "Toplam tutar 1.250 TL"]),
    (shots, "3", (40, 20, 50), ["Error: connection refused on port 8080", "Retrying in five seconds"]),
    (shots, "4", (250, 250, 245), ["Şifrenizi değiştirmek için tıklayın", "Güvenlik ayarları"]),
    (shots, "5", (20, 60, 40), ["Alışveriş listesi", "Ekmek, süt, yumurta, çilek"]),
    (shots, "6", (70, 70, 75), ["Uçuş bilgisi: İstanbul Ankara", "Kapı numarası 12"]),
    (desk, "masaustu", (10, 30, 70), ["Sipariş durumu: kargoya verildi", "Takip numarası 99120"]),
]
if os.environ.get("DAMLA_DIL") == "en":
    TEXTS = [["Meeting notes", "Budget review tomorrow afternoon", "Attendees: twelve people"], ["Invoice number 4471", "Due January 15", "Total 1,250.00"], PAGES[2][3],
             ["Click to change your password", "Security settings"], ["Shopping list", "Bread, milk, eggs, strawberries"], ["Flight: Istanbul to Ankara", "Gate 12"],
             ["Order status: shipped", "Tracking number 99120"]]
    PAGES = [(*page[:3], text) for page, text in zip(PAGES, TEXTS)]
for i, (folder, name, bg, lines) in enumerate(PAGES):
    image = Image.new("RGB", (1280, 720), bg)
    draw = ImageDraw.Draw(image)
    ink = (225, 225, 230) if sum(bg) < 380 else (35, 35, 35)
    for k, line in enumerate(lines):
        draw.text((120, 140 + k * 60), line, font=font("Ubuntu", 30 if k == 0 else 16), fill=ink)
    path = os.path.join(folder, f"Screenshot from {name}.png")
    image.save(path)
    when = time.time() - 600 * (i + 1)
    os.utime(path, (when, when))
