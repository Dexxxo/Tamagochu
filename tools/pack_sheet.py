#!/usr/bin/env python3
"""Сборка и нарезка листов.
  Собрать лист из клеток:   python3 tools/pack_sheet.py pack out.webp 3 cell1.png cell2.png ...   (3 = столбцов)
  Нарезать лист на клетки:   python3 tools/pack_sheet.py slice sheet.webp 3 360 360 out_dir          (столбцов, ширина, высота клетки)
  Вписать картинку в клетку: python3 tools/pack_sheet.py fit in.png out.png 600 440 410 300             (клетка WxH, линия пола y, центр x)
"""
import sys, os
from PIL import Image
m = sys.argv[1]
if m == 'pack':
    out, cols, files = sys.argv[2], int(sys.argv[3]), sys.argv[4:]
    ims = [Image.open(f).convert('RGBA') for f in files]; cw, ch = ims[0].size
    assert all(i.size == (cw, ch) for i in ims), 'все клетки должны быть одного размера'
    rows = (len(ims) + cols - 1) // cols; sh = Image.new('RGBA', (cols * cw, rows * ch), (0, 0, 0, 0))
    for i, im in enumerate(ims): sh.paste(im, ((i % cols) * cw, (i // cols) * ch))
    sh.save(out, lossless=True) if out.endswith('.webp') else sh.save(out); print(out, sh.size)
elif m == 'slice':
    src, cols, cw, ch, od = sys.argv[2], int(sys.argv[3]), int(sys.argv[4]), int(sys.argv[5]), sys.argv[6]
    im = Image.open(src).convert('RGBA'); os.makedirs(od, exist_ok=True); n = 0
    for r in range(im.height // ch):
        for c in range(cols):
            im.crop((c * cw, r * ch, (c + 1) * cw, (r + 1) * ch)).save(os.path.join(od, f'{n + 1:02d}.png')); n += 1
    print(n, 'клеток в', od)
elif m == 'fit':
    src, out, cw, ch, fl, cx = sys.argv[2], sys.argv[3], *map(int, sys.argv[4:8])
    im = Image.open(src).convert('RGBA'); bb = im.getchannel('A').point(lambda v: 255 if v > 24 else 0).getbbox(); im = im.crop(bb)
    cell = Image.new('RGBA', (cw, ch), (0, 0, 0, 0)); cell.alpha_composite(im, (cx - im.width // 2, fl - im.height)); cell.save(out); print(out, 'низ на', fl, 'центр', cx)
