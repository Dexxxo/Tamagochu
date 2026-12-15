#!/usr/bin/env python3
"""Собирает GIF из листа цельной анимации ровно с тем таймингом, как играет игра.
  python3 tools/act_gif.py <возраст> <имя> [длительность_мс=2500] [--bg цвет]
Результат: art/_previews/act-<имя>.gif (+ контактный лист act-<имя>-strip.png из кадров по порядку игры).
Тайминг берётся из pose.js (ACT_TIMING) и manifest (sequence/loop/hold перекрывают)."""
import json, os, subprocess, sys
from PIL import Image
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

def main():
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    if len(args) < 2:
        sys.exit(__doc__)
    age, name = args[0], args[1]
    dur = int(args[2]) if len(args) > 2 else 2500
    bg = (255, 248, 232)
    man = json.load(open(os.path.join(ROOT, 'art/manifest.json'), encoding='utf-8'))
    a = man['teo'][age]['acts'][name]
    # номера кадров по времени: считает та же функция, что в игре
    js = ("const P=require('./pose.js');const a=%s;const out=[];"
          "for(let t=0;t<%d;t+=40)out.push(P.actFrame(a,%s,t,%d,t));console.log(JSON.stringify(out))") % (json.dumps(a), dur, json.dumps(name), dur)
    seq = json.loads(subprocess.check_output(['node', '-e', js], cwd=ROOT))
    sheet = Image.open(os.path.join(ROOT, 'art', a['file'])).convert('RGBA')
    cw, ch = a['cell']; cols = a['grid'][0]
    def cell(i):
        c = sheet.crop(((i % cols) * cw, (i // cols) * ch, (i % cols) * cw + cw, (i // cols) * ch + ch))
        base = Image.new('RGBA', c.size, bg + (255,)); base.alpha_composite(c)
        return base.convert('RGB').resize((cw // 2, ch // 2), Image.LANCZOS)
    cache = {}
    frames = [cache.setdefault(i, cell(i)) for i in seq]
    out = os.path.join(ROOT, 'art/_previews'); os.makedirs(out, exist_ok=True)
    gif = os.path.join(out, f'act-{name}.gif')
    frames[0].save(gif, save_all=True, append_images=frames[1:], duration=40, loop=0, optimize=False)
    # полоса уникальных кадров по порядку игры
    order = [seq[0]] + [s for p, s in zip(seq, seq[1:]) if s != p]
    thumbs = [cache[i].resize((cw // 4, ch // 4)) for i in order[:12]]
    strip = Image.new('RGB', (len(thumbs) * (cw // 4), ch // 4), bg)
    for k, t in enumerate(thumbs): strip.paste(t, (k * (cw // 4), 0))
    strip.save(os.path.join(out, f'act-{name}-strip.png'))
    print(f'{gif}: {len(frames)} кадров по 40 мс, порядок кадров листа: {order}')
main()
