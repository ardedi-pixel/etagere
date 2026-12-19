"""Génère des captures d'écran synthétiques pour tester l'import (OCR + heuristiques)."""
import os, random
from PIL import Image, ImageDraw, ImageFont, ImageFilter

OUT = os.path.join(os.path.dirname(__file__), 'fixtures')
os.makedirs(OUT, exist_ok=True)
W, H = 1179, 2556
FONT_DIR = '/usr/share/fonts'


def font(name, size):
    for root, _, files in os.walk(FONT_DIR):
        for f in files:
            if f == name:
                return ImageFont.truetype(os.path.join(root, f), size)
    return ImageFont.truetype('DejaVuSans.ttf', size)


def bold(size): return font('DejaVuSans-Bold.ttf', size)
def reg(size): return font('DejaVuSans.ttf', size)
def serif(size): return font('DejaVuSerif-Bold.ttf', size)


def status_bar(d, dark=True):
    c = (255, 255, 255) if dark else (0, 0, 0)
    d.text((90, 50), '9:41', font=bold(46), fill=c)
    d.text((W - 260, 50), '5G 87%', font=bold(40), fill=c)


def center(d, y, text, f, fill):
    w = d.textlength(text, font=f)
    d.text(((W - w) / 2, y), text, font=f, fill=fill)


def film():
    im = Image.new('RGB', (W, H), (12, 12, 16)); d = ImageDraw.Draw(im)
    status_bar(d)
    # Affiche : dégradé
    for y in range(160, 1600):
        t = (y - 160) / 1440
        d.line([(0, y), (W, y)], fill=(int(20 + 40 * t), int(30 + 20 * t), int(60 + 60 * (1 - t))))
    for _ in range(300):
        x, y = random.randint(0, W), random.randint(160, 1200)
        d.ellipse([x, y, x + 3, y + 3], fill=(230, 230, 255))
    center(d, 1150, 'INTERSTELLAR', bold(150), (240, 240, 240))
    center(d, 1340, 'UN FILM DE CHRISTOPHER NOLAN', reg(44), (210, 210, 210))
    d.text((70, 1680), '2014 · 2h 49min · Science-fiction', font=reg(44), fill=(170, 170, 170))
    d.rounded_rectangle([70, 1780, W - 70, 1900], 20, fill=(255, 255, 255))
    center(d, 1810, 'Lecture', bold(50), (0, 0, 0))
    d.text((70, 1960), 'Bande-annonce', font=reg(44), fill=(220, 220, 220))
    d.text((70, 2060), 'Alors que la Terre se meurt, une équipe', font=reg(40), fill=(160, 160, 160))
    d.text((70, 2115), "d'explorateurs franchit un trou de ver.", font=reg(40), fill=(160, 160, 160))
    im.save(os.path.join(OUT, 'film.png'))


def series():
    im = Image.new('RGB', (W, H), (0, 0, 0)); d = ImageDraw.Draw(im)
    status_bar(d)
    d.rectangle([0, 160, W, 1300], fill=(90, 10, 20))
    center(d, 900, 'STRANGER THINGS', bold(120), (230, 30, 40))
    d.text((70, 1400), 'Série · Saison 4 · 9 épisodes', font=reg(46), fill=(200, 200, 200))
    d.text((70, 1480), 'Créée par les frères Duffer', font=reg(42), fill=(160, 160, 160))
    d.rounded_rectangle([70, 1600, W - 70, 1720], 20, fill=(255, 255, 255))
    center(d, 1630, 'Reprendre', bold(50), (0, 0, 0))
    im.save(os.path.join(OUT, 'series.png'))


def book():
    im = Image.new('RGB', (W, H), (245, 240, 228)); d = ImageDraw.Draw(im)
    status_bar(d, dark=False)
    d.rectangle([180, 300, W - 180, 1900], fill=(235, 225, 200), outline=(120, 100, 80), width=6)
    center(d, 420, 'FRIEDRICH NIETZSCHE', reg(60), (60, 40, 30))
    center(d, 760, 'AINSI PARLAIT', serif(110), (30, 30, 30))
    center(d, 900, 'ZARATHOUSTRA', serif(110), (30, 30, 30))
    center(d, 1100, 'Un livre pour tous et pour personne', reg(42), (80, 70, 60))
    center(d, 1750, 'folio essais', bold(56), (150, 30, 30))
    im.save(os.path.join(OUT, 'book.png'))


def manga():
    im = Image.new('RGB', (W, H), (255, 255, 255)); d = ImageDraw.Draw(im)
    status_bar(d, dark=False)
    d.rectangle([150, 250, W - 150, 1850], fill=(250, 210, 60))
    center(d, 380, 'ONE PIECE', bold(170), (200, 20, 20))
    center(d, 1550, 'Tome 105', bold(80), (20, 20, 20))
    center(d, 1700, 'Glénat Manga', reg(56), (20, 20, 20))
    d.text((80, 1950), 'Eiichiro Oda', font=reg(44), fill=(60, 60, 60))
    d.text((80, 2030), 'Broché · 6,99 €', font=reg(44), fill=(60, 60, 60))
    im.save(os.path.join(OUT, 'manga.png'))


def product():
    im = Image.new('RGB', (W, H), (255, 255, 255)); d = ImageDraw.Draw(im)
    status_bar(d, dark=False)
    d.rounded_rectangle([40, 150, W - 40, 250], 30, fill=(235, 235, 235))
    center(d, 170, 'amazon.fr', reg(44), (40, 40, 40))
    d.text((60, 300), 'Visiter la boutique Sony', font=reg(38), fill=(0, 110, 140))
    # Produit (image)
    d.rectangle([150, 420, W - 150, 1300], fill=(240, 240, 240))
    d.ellipse([350, 560, 830, 1180], outline=(30, 30, 30), width=60)
    d.text((60, 1370), 'Sony WH-1000XM5 Casque Bluetooth', font=reg(48), fill=(20, 20, 20))
    d.text((60, 1435), 'à réduction de bruit sans fil, Noir', font=reg(48), fill=(20, 20, 20))
    d.text((60, 1530), '349,99 €', font=bold(80), fill=(20, 20, 20))
    d.text((60, 1650), 'Livraison GRATUITE demain', font=reg(42), fill=(20, 20, 20))
    d.text((60, 1720), 'En stock', font=bold(46), fill=(0, 120, 0))
    d.rounded_rectangle([60, 1830, W - 60, 1950], 60, fill=(255, 216, 20))
    center(d, 1860, 'Ajouter au panier', reg(48), (0, 0, 0))
    im.save(os.path.join(OUT, 'product.png'))


def blank():
    im = Image.new('RGB', (900, 1200)); px = im.load()
    for y in range(1200):
        for x in range(0, 900):
            px[x, y] = (int(100 + 80 * (x / 900)), int(120 + 60 * (y / 1200)), 150)
    im = im.filter(ImageFilter.GaussianBlur(4))
    im.save(os.path.join(OUT, 'blank.jpg'), quality=85)


random.seed(1)
film(); series(); book(); manga(); product(); blank()
print('ok', os.listdir(OUT))
