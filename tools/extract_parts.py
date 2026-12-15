#!/usr/bin/env python3
"""Достаёт старые детали Тео по одной (референсы для перерисовки).
  python3 tools/extract_parts.py newborn
Создаёт art/_work/<возраст>/old/<имя>.png (каждая деталь с прозрачностью, @1x как в body.webp)
и art/_work/<возраст>/old-contact.png (контактный лист с подписями)."""
import sys, os, json
from PIL import Image, ImageDraw
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
age = sys.argv[1] if len(sys.argv) > 1 else 'newborn'
d = os.path.join(ROOT, 'art', 'teo', age)
meta = json.load(open(os.path.join(d, 'body.json'), encoding='utf-8'))
sheet = Image.open(os.path.join(d, 'body.webp')).convert('RGBA')
out = os.path.join(ROOT, 'art', '_work', age, 'old'); os.makedirs(out, exist_ok=True)
tiles = []
for name, p in meta['parts'].items():
    x, y, w, h = p['rect']; im = sheet.crop((x, y, x + w, y + h)); im.save(os.path.join(out, name + '.png')); tiles.append((name, im))
S = 3; cols = 6; cw = 260; ch = 260
cs = Image.new('RGB', (cols * cw, ((len(tiles) + cols - 1) // cols) * ch), (80, 80, 90)); dr = ImageDraw.Draw(cs)
for i, (n, im) in enumerate(tiles):
    big = im.resize((min(im.width * S, cw - 10), min(im.height * S, ch - 30)), Image.NEAREST) if im.width * S > cw - 10 or im.height * S > ch - 30 else im.resize((im.width * S, im.height * S), Image.NEAREST)
    bg = Image.new('RGBA', big.size, (210, 210, 210, 255)); bg.alpha_composite(big)
    cs.paste(bg.convert('RGB'), ((i % cols) * cw + 5, (i // cols) * ch + 22)); dr.text(((i % cols) * cw + 5, (i // cols) * ch + 4), n, fill=(255, 255, 255))
cs.save(os.path.join(ROOT, 'art', '_work', age, 'old-contact.png')); print(len(tiles), 'деталей →', os.path.relpath(out, ROOT))
