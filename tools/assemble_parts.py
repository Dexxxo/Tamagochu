#!/usr/bin/env python3
"""Собирает новый body.webp + body.json из перерисованных деталей. Это главный инструмент задачи T01.
  1) python3 tools/extract_parts.py newborn          (старые детали в art/_work/newborn/old/)
  2) нарисуй новые детали: art/_work/newborn/new/<имя>.png (те же имена; размер любой, лучше ровно вдвое больше старого)
  3) python3 tools/assemble_parts.py newborn          (--ratio 2 по умолчанию)
Что делает: каждую новую деталь вписывает в рамку старой × ratio (по нижней-середине, пропорции сохраняет), деталям без новой версии
оставляет старую (увеличенную), упаковывает лист, пишет новые rect, умножает pivot и attach на ratio, ставит pixelRatio в manifest.json.
Старые body.webp/body.json копируются в art/_work/<возраст>/backup/."""
import sys, os, json, shutil
from PIL import Image
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
a = [x for x in sys.argv[1:] if not x.startswith('--')]; age = a[0] if a else 'newborn'
ratio = int(sys.argv[sys.argv.index('--ratio') + 1]) if '--ratio' in sys.argv else 2
d = os.path.join(ROOT, 'art', 'teo', age); work = os.path.join(ROOT, 'art', '_work', age)
meta = json.load(open(os.path.join(d, 'body.json'), encoding='utf-8')); old = Image.open(os.path.join(d, 'body.webp')).convert('RGBA')
bk = os.path.join(work, 'backup'); os.makedirs(bk, exist_ok=True)
for f in ('body.webp', 'body.json'):
    if not os.path.exists(os.path.join(bk, f)): shutil.copy(os.path.join(d, f), os.path.join(bk, f))
oldpr = 1; man_p = os.path.join(ROOT, 'art', 'manifest.json'); man = json.load(open(man_p, encoding='utf-8'))
oldpr = man['teo'][age]['body'].get('pixelRatio', 1)
parts, used_new, used_old = {}, 0, 0
for name, p in meta['parts'].items():
    x, y, w, h = p['rect']; W, H = w * ratio // oldpr, h * ratio // oldpr
    npath = os.path.join(work, 'new', name + '.png')
    if os.path.exists(npath):
        im = Image.open(npath).convert('RGBA'); bb = im.getchannel('A').point(lambda v: 255 if v > 8 else 0).getbbox()
        if bb: im = im.crop(bb)
        s = min(W / im.width, H / im.height); im = im.resize((max(1, round(im.width * s)), max(1, round(im.height * s))), Image.LANCZOS)
        cell = Image.new('RGBA', (W, H), (0, 0, 0, 0)); cell.alpha_composite(im, ((W - im.width) // 2, H - im.height)); used_new += 1
    else:
        cell = old.crop((x, y, x + w, y + h)).resize((W, H), Image.LANCZOS); used_old += 1
    parts[name] = cell
# упаковка полками шириной 2048
shelf_w, xx, yy, rowh, rects = 2048, 0, 0, 0, {}
for name, im in sorted(parts.items(), key=lambda kv: -kv[1].height):
    if xx + im.width + 2 > shelf_w: xx, yy, rowh = 0, yy + rowh + 2, 0
    rects[name] = [xx, yy, im.width, im.height]; xx += im.width + 2; rowh = max(rowh, im.height)
sheet = Image.new('RGBA', (shelf_w, yy + rowh + 2), (0, 0, 0, 0))
for n, r in rects.items(): sheet.alpha_composite(parts[n], (r[0], r[1]))
k = ratio / oldpr
for n, p in meta['parts'].items():
    p['rect'] = rects[n]; p['pivot'] = [round(v * k) for v in p['pivot']]
    if p.get('attach'): p['attach'] = {kk: [round(v * k) for v in vv] for kk, vv in p['attach'].items()}
meta['pixelRatio'] = ratio
man['teo'][age]['body'] = {**man['teo'][age]['body'], **meta}  # манифест хранит копию body.json
json.dump(man, open(man_p, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
sheet.save(os.path.join(d, 'body.webp'), lossless=True, quality=100, method=6); json.dump(meta, open(os.path.join(d, 'body.json'), 'w', encoding='utf-8'), ensure_ascii=False)
print(f'новых деталей: {used_new}, старых (увеличены): {used_old}, лист {sheet.size}, pixelRatio {ratio}')
print('Тело теперь @%d (pixelRatio лежит в body.json и manifest.teo.%s.body). Головы: если перерисованы крупнее, уменьши scale в манифесте во столько же раз. Позы acts: если @2x, поставь у позы pixelRatio 2, cell, floor и cx в пикселях файла.' % (ratio, age))
