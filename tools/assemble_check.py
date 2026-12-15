#!/usr/bin/env python3
"""Сборка Тео из деталей по art/manifest.json для проверки точек крепления.
Запуск: python3 tools/assemble_check.py <возраст> <выходной.png>
Рисует контактный лист: каждая поза на клетке 600x440, линия пола y=410, красная линия пола и красные точки креплений.
"""
import json, sys, os
from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ART = os.path.join(ROOT, 'art')
age = sys.argv[1] if len(sys.argv) > 1 else 'newborn'
out = sys.argv[2] if len(sys.argv) > 2 else '/tmp/assemble.png'
man = json.load(open(os.path.join(ART, 'manifest.json')))['teo'][age]
body_img = Image.open(os.path.join(ART, man['body']['file'])).convert('RGBA')
parts = man['body']['parts']
BR = man['body'].get('pixelRatio', 1)  # тело нарисовано в BR раз крупнее; масштаб головы задан относительно 1x
cache = {}
def part(name):
    if name not in cache:
        x, y, w, h = parts[name]['rect']
        cache[name] = body_img.crop((x, y, x + w, y + h))
    return cache[name], parts[name]['pivot']
def head(sheet, cell, blink=False):
    key = 'headsBlink' if blink else ('headsCore' if sheet == 'core' else 'headsExtra')
    m = man[key]
    idx = m['order'].index(cell)
    img = Image.open(os.path.join(ART, m['file'])).convert('RGBA')
    cw, ch = m['cell']; cols = m['grid'][0]
    im = img.crop(((idx % cols) * cw, (idx // cols) * ch, (idx % cols + 1) * cw, (idx // cols + 1) * ch))
    s = m['scale'] * BR
    im = im.resize((round(cw * s), round(ch * s)), Image.LANCZOS)
    nx, ny = m['neck'][idx]
    return im, (nx * s, ny * s)
HEADS_EXTRA = set(man['headsExtra']['order'])

def paste_at(canvas, im, pivot, pos):
    canvas.alpha_composite(im, (round(pos[0] - pivot[0]), round(pos[1] - pivot[1])))

def assemble(torso, f_near, f_far, b_near, b_far, tail, emo, ribbon=True, show=False):
    T, tp = part(torso)
    at = parts[torso]['attach']
    C = Image.new('RGBA', (1200, 1000), (0, 0, 0, 0))
    O = (500, 400)  # где лежит левый верхний угол торса
    P = lambda k: (O[0] + at[k][0], O[1] + at[k][1])
    dots = []
    def leg(name, key):
        if not name: return
        im, pv = part(name); paste_at(C, im, pv, P(key)); dots.append(P(key))
    leg(f_far, 'legFF'); leg(b_far, 'legBF')
    C.alpha_composite(T, O)
    if tail:
        im, pv = part(tail); paste_at(C, im, pv, P('tail')); dots.append(P('tail'))
    leg(b_near, 'legBN'); leg(f_near, 'legFN')
    if ribbon and 'ribbon' in at:
        im, pv = part('ribbon'); paste_at(C, im, pv, P('ribbon'))
    sheet = 'extra' if emo in HEADS_EXTRA else 'core'
    h, neck = head(sheet, emo)
    paste_at(C, h, neck, P('head')); dots.append(P('head'))
    bb = C.getbbox()
    # опустить так, чтобы низ ног стоял на 410
    legs_bottom = bb[3]
    cell = Image.new('RGBA', (600, 440), (246, 236, 214, 255))
    dx = 300 - (bb[0] + bb[2]) / 2
    dy = 410 - legs_bottom
    cell.alpha_composite(C, (round(dx), round(dy)))
    if show:
        d = ImageDraw.Draw(cell)
        d.line([(0, 410), (600, 410)], fill=(255, 0, 0, 255), width=1)
        for (x, y) in dots:
            d.ellipse([x + dx - 3, y + dy - 3, x + dx + 3, y + dy + 3], outline=(255, 0, 0, 255))
    return cell

POSES = [
  ('stand joy',        dict(torso='torso-stand', f_near='legF-stand', f_far='legF-stand-far', b_near='legB-stand', b_far='legB-stand-far', tail='tail-stub', emo='joy')),
  ('walk A',           dict(torso='torso-stand', f_near='legF-step-forward', f_far='legF-step-back-far', b_near='legB-step-back', b_far='legB-step-forward-far', tail='tail-stub', emo='curiosity')),
  ('walk B',           dict(torso='torso-stand', f_near='legF-step-back', f_far='legF-step-forward-far', b_near='legB-step-forward', b_far='legB-step-back-far', tail='tail-stub', emo='joy')),
  ('sit',              dict(torso='torso-sit', f_near='legF-stand', f_far='legF-stand-far', b_near='legB-sit', b_far='legB-sit-far', tail='tail-down', emo='joy')),
  ('beg (raised)',     dict(torso='torso-sit', f_near='legF-raised', f_far='legF-raised-far', b_near='legB-sit', b_far='legB-sit-far', tail='tail-down', emo='beg')),
  ('lie',              dict(torso='torso-lie', f_near='legF-fold', f_far='legF-fold-far', b_near='legB-sit', b_far='legB-sit-far', tail='tail-down', emo='drowsy')),
  ('belly up',         dict(torso='torso-belly-up', f_near='legF-raised', f_far='legF-raised-far', b_near='legB-up', b_far='legB-up-far', tail='tail-down', emo='laugh')),
  ('bow',              dict(torso='torso-stand', f_near='legF-bow', f_far='legF-bow-far', b_near='legB-stand', b_far='legB-stand-far', tail='tail-up', emo='joy')),
  ('scratch',          dict(torso='torso-sit', f_near='legF-stand', f_far='legF-stand-far', b_near='legB-scratch', b_far='legB-scratch-far', tail='tail-down', emo='pet')),
  ('jump',             dict(torso='torso-stand', f_near='legF-raised', f_far='legF-raised-far', b_near='legB-up', b_far='legB-up-far', tail='tail-wag-a', emo='bark')),
  ('stand sad tucked', dict(torso='torso-stand', f_near='legF-stand', f_far='legF-stand-far', b_near='legB-stand', b_far='legB-stand-far', tail='tail-tucked', emo='sadness')),
  ('stand eat',        dict(torso='torso-stand', f_near='legF-stand', f_far='legF-stand-far', b_near='legB-stand', b_far='legB-stand-far', tail='tail-stub', emo='eat-a')),
]
cols = 4
rows = (len(POSES) + cols - 1) // cols
sheet = Image.new('RGBA', (cols * 600, rows * 440), (255, 255, 255, 255))
d = ImageDraw.Draw(sheet)
for i, (name, kw) in enumerate(POSES):
    c = assemble(show=True, **kw)
    sheet.alpha_composite(c, ((i % cols) * 600, (i // cols) * 440))
    d.text(((i % cols) * 600 + 8, (i // cols) * 440 + 6), name, fill=(60, 40, 20, 255))
sheet.convert('RGB').save(out)
print('saved', out, sheet.size)
