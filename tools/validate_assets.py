#!/usr/bin/env python3
"""Проверка сданной графики. Запуск: python3 tools/validate_assets.py <ID задачи из QUEUE.md> [--age newborn] [--files "glob" ...]

Что делает:
  1. Читает tools/specs.json, находит файлы задачи, проверяет существование, формат webp/png, размер, альфу (RGBA/RGB), сетку листа.
  2. Для Тео (--age) проверяет риг: rect внутри листа, pivot и attach на плотных пикселях, neck голов, линия пола в acts.
  3. Рисует контактный лист art/_previews/<ID>.png: все картинки задачи на шахматке, чтобы посмотреть глазами.
Выход 0 = всё хорошо, 1 = есть ошибки (печатаются списком). Исправь и запусти снова.
"""
import sys, json, glob, os
from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
errs, warns = [], []

def E(m): errs.append(m)
def W(m): warns.append(m)

def load(p):
    try:
        return Image.open(p)
    except Exception as e:
        E(f'не открывается {p}: {e}')
        return None

def alpha_at(im, x, y):
    x, y = int(round(x)), int(round(y))
    if not (0 <= x < im.width and 0 <= y < im.height): return -1
    return im.getpixel((x, y))[3] if im.mode == 'RGBA' else 255

def check_file(spec, base):
    pat = os.path.join(ROOT, spec['path'])
    files = sorted(glob.glob(pat))
    if not files:
        E(f"нет файла: {spec['path']}")
        return []
    out = []
    for f in files:
        im = load(f)
        if im is None: continue
        rel = os.path.relpath(f, ROOT)
        if spec.get('size') and list(im.size) != spec['size']:
            sz = spec['size']
            if spec.get('scale2x') and list(im.size) == [sz[0] * 2, sz[1] * 2]:
                pass
            else:
                E(f'{rel}: размер {im.size}, нужно {tuple(sz)}' + (' или @2x' if spec.get('scale2x') else ''))
        mode = spec.get('mode')
        if mode == 'RGBA':
            if im.mode != 'RGBA': E(f'{rel}: нужен канал прозрачности (RGBA), сейчас {im.mode}')
            else:
                a = im.getchannel('A')
                lo, hi = a.getextrema()
                if hi == 0: E(f'{rel}: полностью прозрачный')
                if lo == 255 and not spec.get('opaque_ok'): E(f'{rel}: нет прозрачных пикселей, фон не вырезан')
                # края: по краю листа не должно быть непрозрачных пикселей у предметов
                if spec.get('clear_border'):
                    w, h = im.size
                    border = [a.getpixel((x, 0)) for x in range(0, w, max(1, w // 64))] + [a.getpixel((x, h - 1)) for x in range(0, w, max(1, w // 64))]
                    if max(border) > 8: E(f'{rel}: объект упирается в край картинки (обрезан), добавь поля')
        if mode == 'RGB' and im.mode == 'RGBA' and im.getchannel('A').getextrema()[0] < 255:
            E(f'{rel}: фон должен быть непрозрачным')
        if spec.get('grid'):
            cols, rows = spec['grid']; cell = spec['cell']
            sc = im.width // (cols * cell[0]) if im.width % (cols * cell[0]) == 0 else None
            if sc not in (1, 2): E(f'{rel}: размер {im.size} не делится на сетку {cols}x{rows} клеток {cell} (допустим @2x)')
        out.append((rel, im))
    return out

def check_rig(age):
    d = os.path.join(ROOT, 'art', 'teo', age)
    bj, bw = os.path.join(d, 'body.json'), os.path.join(d, 'body.webp')
    if not (os.path.exists(bj) and os.path.exists(bw)):
        E(f'нет {bj} или {bw}'); return
    meta = json.load(open(bj, encoding='utf-8')); im = Image.open(bw).convert('RGBA')
    for name, p in meta['parts'].items():
        x, y, w, h = p['rect']
        if x < 0 or y < 0 or x + w > im.width or y + h > im.height:
            E(f'{age}/{name}: rect выходит за лист {im.size}'); continue
        px, py = p['pivot']
        a = im.getpixel((x + min(max(px, 0), w - 1), y + min(max(py, 0), h - 1)))[3]
        if a < 120: E(f'{age}/{name}: pivot {p["pivot"]} на прозрачном пикселе (альфа {a})')
        for k, (ax, ay) in (p.get('attach') or {}).items():
            # точка крепления должна лежать на теле или рядом с ним (альфа в радиусе 3 px)
            ok = any(im.getpixel((min(max(x + ax + dx, 0), im.width - 1), min(max(y + ay + dy, 0), im.height - 1)))[3] > 120 for dx in range(-3, 4) for dy in range(-3, 4))
            if not ok: E(f'{age}/{name}: attach {k} {[ax, ay]} в пустоте')
    man = json.load(open(os.path.join(ROOT, 'art', 'manifest.json'), encoding='utf-8'))
    kit = man.get('teo', {}).get(age)
    if not kit: E(f'в manifest.json нет teo.{age}'); return
    for key in ('headsCore', 'headsExtra', 'headsBlink', 'headsFront', 'headsLook'):
        h = kit.get(key)
        if not h or h.get('unused'): continue
        f = os.path.join(ROOT, 'art', 'teo', age, os.path.basename(h['file']))
        if not os.path.exists(f): E(f'{age}/{key}: нет файла {h["file"]}'); continue
        him = Image.open(f).convert('RGBA'); cw, ch = h['cell']; cols = h['grid'][0]
        for i, (nx, ny) in enumerate(h['neck']):
            c, r = i % cols, i // cols
            if alpha_at(him, c * cw + nx, r * ch + ny) < 100:
                E(f'{age}/{key}: neck клетки {i} ({h["order"][i]}) на прозрачном пикселе')
    for name, a in (kit.get('acts') or {}).items():
        f = os.path.join(ROOT, 'art', 'teo', age, os.path.basename(a['file']))
        if not os.path.exists(f): E(f'{age}/act-{name}: нет файла'); continue
        ai = Image.open(f).convert('RGBA'); cw, ch = a['cell']; cols = a['grid'][0]
        fl = a.get('floor', 410)
        for fr in range(a['frames']):
            c, r = fr % cols, fr // cols
            cell = ai.crop((c * cw, r * ch, (c + 1) * cw, (r + 1) * ch)).getchannel('A')
            bb = cell.point(lambda v: 255 if v > 24 else 0).getbbox()
            if not bb: E(f'{age}/act-{name}: кадр {fr + 1} пуст'); continue
            if abs(bb[3] - fl) > 3 and not a.get('airborne'): W(f'{age}/act-{name} кадр {fr + 1}: низ {bb[3]}, линия пола {fl}')
            cx = (bb[0] + bb[2]) / 2
            if abs(cx - cw / 2) > cw * 0.2 and not a.get('airborne'): W(f'{age}/act-{name} кадр {fr + 1}: центр по x = {cx:.0f}, должен быть около {cw // 2}')

def preview(task, imgs):
    if not imgs: return
    os.makedirs(os.path.join(ROOT, 'art', '_previews'), exist_ok=True)
    th = 220; tiles = []
    for rel, im in imgs[:60]:
        t = im.convert('RGBA'); s = th / max(t.width, t.height) if max(t.size) > th else 1
        t = t.resize((max(1, int(t.width * s)), max(1, int(t.height * s))), Image.LANCZOS); tiles.append((rel, t))
    cols = 6; cw = max(t.width for _, t in tiles) + 12; rows = (len(tiles) + cols - 1) // cols
    sheet = Image.new('RGBA', (cols * cw, rows * (th + 30)), (70, 70, 80, 255))
    d = ImageDraw.Draw(sheet)
    for i, (rel, t) in enumerate(tiles):
        x, y = (i % cols) * cw + 6, (i // cols) * (th + 30)
        chk = Image.new('RGBA', t.size, (200, 200, 200, 255)); dd = ImageDraw.Draw(chk)
        for yy in range(0, t.height, 16):
            for xx in range(0, t.width, 16):
                if (xx // 16 + yy // 16) % 2: dd.rectangle([xx, yy, xx + 15, yy + 15], fill=(235, 235, 235, 255))
        chk.alpha_composite(t); sheet.paste(chk, (x, y + 18)); d.text((x, y + 2), os.path.basename(rel)[:28], fill=(255, 255, 255, 255))
    out = os.path.join(ROOT, 'art', '_previews', f'{task}.png'); sheet.convert('RGB').save(out); print('контактный лист:', os.path.relpath(out, ROOT))

def main():
    a = sys.argv[1:]
    if not a: print(__doc__); sys.exit(2)
    task = a[0]; age = a[a.index('--age') + 1] if '--age' in a else None
    specs = json.load(open(os.path.join(ROOT, 'tools', 'specs.json'), encoding='utf-8'))
    spec = specs.get(task)
    if spec is None and '--files' in a:
        spec = {'files': [{'path': pat, 'mode': 'RGBA', 'opaque_ok': True} for pat in a[a.index('--files') + 1:] if not pat.startswith('--')]}
    if spec is None and not age:
        E(f'в tools/specs.json нет задачи {task}. Проверь файлы так: validate_assets.py {task} --files "art/путь/*.webp"')
    imgs = []
    for s in (spec or {}).get('files', []):
        imgs += check_file(s, None)
    age = age or (spec or {}).get('age')
    if age: check_rig(age)
    preview(task, imgs)
    for w in warns: print('предупреждение:', w)
    if errs:
        print(f'\nОШИБОК: {len(errs)}')
        for e in errs: print(' -', e)
        sys.exit(1)
    print('ВСЁ ХОРОШО:', task)

main()
