/* layout.js — раскладка экрана «три в ряд + мир Тео». Только числа, без DOM и рисования.
 *
 * Размеры взяты из docs/match3-art.md (эскиз match3-world-v2) для экрана 390×724 CSS px и масштабируются:
 *   k = min(W/390, (H − сдвиг под вырез)/724)  — единый масштаб; верхний блок (HUD, поле) стоит от верха,
 *   мир с предметами от низа. Лишняя высота на длинных экранах уходит в мир над предметами.
 * Клетка поля не меньше 44 px (палец), зоны касания не меньше 44 по каждой стороне и не пересекаются.
 *
 *   TeoLayout.compute(W, H, { safeTop, safeBottom, rows, cols }) → объект с rect-ами в CSS px экрана.
 */
(function (root, factory) {
  const api = factory()
  if (typeof module === 'object' && module.exports) module.exports = api
  else root.TeoLayout = api
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict'

  const DW = 390, DH = 724
  const MIN_TOUCH = 44
  const MIN_STEP = 44
  // эталон 390×724 (x, y, w, h в CSS px)
  const D = {
    hudY: 6, hudH: 60,
    moves: { x: 8, w: 76 }, goals: { x: 88, w: 144 }, coins: { x: 236, w: 146 },
    frame: { x: 7, y: 73, w: 376, h: 376 },
    grid: { x: 13, y: 79, step: 52 },
    world: { y: 449, h: 275 },
    // якорь = центр низа картинки; size = размер на экране; touch = зона касания; arrive = точка прилёта фишки
    stations: {
      bed: { anchor: [46, 580], size: [92, 52], touch: [2, 528, 80, 52], arrive: null },
      // корзина игрушек опущена на 14 px с линии забора на настил (в спецификации 553, 504, 523): иначе она висела на заборе
      toys: { anchor: [113, 567], size: [64, 46], touch: [86, 518, 56, 48], arrive: [113, 537] },
      'food-bowl': { anchor: [254, 679], size: [84, 51], touch: [212, 625, 84, 54], arrive: [254, 644] },
      'water-bowl': { anchor: [348, 679], size: [84, 51], touch: [306, 625, 84, 54], arrive: [348, 644] },
      tub: { anchor: [328, 584], size: [120, 68], touch: [268, 516, 120, 68], arrive: [328, 541] }
    },
    // пол Тео: где могут стоять его подошвы (дальний и ближний край), центр подошв Тео на эскизе (108, 678)
    floor: { yFar: 640, yNear: 706 },
    teo: { bodyW: 187, supportY: 678 }
  }
  const STATION_IDS = Object.keys(D.stations)

  const r2 = v => Math.round(v * 100) / 100
  const rect = (x, y, w, h) => ({ x: r2(x), y: r2(y), w: r2(w), h: r2(h) })
  const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

  function compute(W, H, opt) {
    if (!(W > 0) || !(H > 0)) throw new RangeError('Нужны размеры экрана W и H')
    const o = opt || {}
    const rows = o.rows || 7, cols = o.cols || 7
    const safeTop = Math.max(0, o.safeTop || 0), safeBottom = Math.max(0, o.safeBottom || 0)
    // вырез сдвигает верхний блок вниз так, чтобы HUD начинался не выше выреза (масштаб и сдвиг зависят друг от друга, три прохода хватает)
    let dy = 0, k = 1
    for (let i = 0; i < 4; i++) {
      k = Math.min(W / DW, (H - dy - safeBottom) / DH)
      dy = Math.max(0, safeTop - D.hudY * k)
    }
    k = Math.min(W / DW, (H - dy - safeBottom) / DH)
    const ox = (W - DW * k) / 2
    const X = x => ox + x * k
    const Yt = y => dy + y * k // от верха
    const Yb = y => H - safeBottom - (DH - y) * k // от низа

    // HUD
    const hy = Yt(D.hudY), hh = D.hudH * k
    const hud = {
      moves: rect(X(D.moves.x), hy, D.moves.w * k, hh),
      goals: rect(X(D.goals.x), hy, D.goals.w * k, hh),
      coins: rect(X(D.coins.x), hy, D.coins.w * k, hh),
      lifeLine: rect(X(D.coins.x), hy + 30 * k, D.coins.w * k, 16 * k), // «N д M ч»
      forecastLine: rect(X(D.coins.x), hy + 46 * k, D.coins.w * k, 14 * k) // «при такой жизни: N д», красная
    }

    // поле: клетка не меньше 44 px, сетка по центру экрана
    let step = Math.max(MIN_STEP, Math.floor(D.grid.step * k))
    const maxStep = Math.floor((W - 12) / cols)
    step = Math.min(step, maxStep) // на очень узком экране не вылезаем за края (там клетка может стать меньше 44, тест это поймает)
    const gw = step * cols, gh = step * rows
    const gx = Math.round((W - gw) / 2), gy = Math.round(Yt(D.grid.y))
    const board = {
      frame: rect(gx - 6, gy - 6, gw + 12, gh + 12),
      grid: rect(gx, gy, gw, gh),
      step, rows, cols,
      cell: (r, c) => ({ x: gx + c * step, y: gy + r * step, cx: gx + (c + 0.5) * step, cy: gy + (r + 0.5) * step })
    }
    const boardBottom = board.frame.y + board.frame.h

    // мир
    const world = rect(0, boardBottom, W, H - boardBottom)
    const stations = {}
    for (const id of STATION_IDS) {
      const s = D.stations[id]
      const w = s.size[0] * k, h = s.size[1] * k
      const ax = X(s.anchor[0]), ay = Yb(s.anchor[1])
      let tx = X(s.touch[0]), ty = Yb(s.touch[1]), tw = s.touch[2] * k, th = s.touch[3] * k
      // каждая сторона зоны не меньше 44: растём к центру картинки, чтобы зоны не разъезжались
      if (tw < MIN_TOUCH) { tx -= (MIN_TOUCH - tw) / 2; tw = MIN_TOUCH }
      if (th < MIN_TOUCH) { ty -= (MIN_TOUCH - th) / 2; th = MIN_TOUCH }
      stations[id] = {
        id,
        sprite: rect(ax - w / 2, ay - h, w, h),
        anchor: { x: r2(ax), y: r2(ay) },
        touch: rect(tx, ty, tw, th),
        arrive: s.arrive ? { x: r2(X(s.arrive[0])), y: r2(Yb(s.arrive[1])) } : null
      }
    }
    // пол Тео и его размер: масштаб постоянен
    const yFar = Yb(D.floor.yFar), yNear = Math.min(Yb(D.floor.yNear), H - safeBottom - 4)
    const bw = D.teo.bodyW * k
    const teo = {
      bodyW: r2(bw), scale: r2(k),
      floor: { yFar: r2(yFar), yNear: r2(yNear) },
      xMin: r2(bw / 2), xMax: r2(W - bw / 2),
      // экран ↔ мир: x 0..1 по ширине, d 0..1 от дальнего края пола к ближнему
      toScreen: (x, d) => ({ x: r2(x * W), y: r2(yFar + (yNear - yFar) * d) }),
      toWorld: (px, py) => ({ x: r2(px / W), d: r2(Math.min(1, Math.max(0, (py - yFar) / (yNear - yFar)))) })
    }
    return { W, H, k: r2(k), hud, board, world, stations, teo, ids: STATION_IDS.slice() }
  }

  // Проверка раскладки для тестов и отладки: список проблем (пустой = всё в порядке).
  function problems(L) {
    const out = []
    if (L.board.step < MIN_STEP) out.push('клетка меньше ' + MIN_STEP + ': ' + L.board.step)
    const fr = L.board.frame
    if (fr.x < 0 || fr.x + fr.w > L.W + 0.01) out.push('рамка поля вылезает по ширине')
    if (fr.y + fr.h > L.H) out.push('поле не помещается по высоте')
    const ids = L.ids
    for (const id of ids) {
      const t = L.stations[id].touch
      if (t.w < MIN_TOUCH - 0.01 || t.h < MIN_TOUCH - 0.01) out.push(id + ': зона меньше 44')
      if (t.x < -0.01 || t.x + t.w > L.W + 0.01) out.push(id + ': зона вылезает по ширине')
      if (t.y + t.h > L.H + 0.01) out.push(id + ': зона ниже экрана')
      if (t.y < fr.y + fr.h - 0.01) out.push(id + ': зона заходит на поле')
    }
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
      if (overlap(L.stations[ids[i]].touch, L.stations[ids[j]].touch)) out.push('зоны пересекаются: ' + ids[i] + ', ' + ids[j])
    }
    const h = L.hud
    if (h.moves.x + h.moves.w > h.goals.x + 0.01 || h.goals.x + h.goals.w > h.coins.x + 0.01) out.push('панели HUD пересекаются')
    if (h.coins.x + h.coins.w > L.W + 0.01) out.push('HUD вылезает по ширине')
    if (L.teo.floor.yNear > L.H) out.push('пол Тео ниже экрана')
    if (L.teo.bodyW > L.W) out.push('Тео шире экрана')
    return out
  }

  // Мир веранды для TeoWorld.configure: одна комната main, x = экранная доля ширины, d = глубина пола.
  // Станции стоят выше пола, поэтому Тео подходит к ним на пол ПЕРЕД спрайтом и смотрит на них.
  // px — где стоит центр Тео (в дизайн-пикселях 390 по ширине). Тело 187 px = BODY_FRAC новорождённого, края не выходят.
  // Тео в полосе рисуется в 0.7 от размера из макета: в 187 px он перекрывал миски и ванночку.
  const TEO_DRAW = 0.7
  const STRIP_SPOTS = {
    bed: { px: 100, d: 0.9, face: 'left', look: 'bed' },
    'toy-basket': { px: 118, d: 0.62, face: 'left', look: 'toy-basket' },
    'food-bowl': { px: 172, d: 0.6, face: 'right', look: 'food-bowl' },
    'water-bowl': { px: 285, d: 0.6, face: 'right', look: 'water-bowl' },
    tub: { px: 290, d: 0.8, face: 'right', look: 'tub' },
    window: { px: 195, d: 0.9, face: 'right', look: 'window' },
    center: { px: 195, d: 0.78, face: 'right', look: 'player' }
  }
  function stripConfig() {
    const spots = {}
    for (const id of Object.keys(STRIP_SPOTS)) {
      const s = STRIP_SPOTS[id]
      spots[id] = { x: Math.round((s.px / DW) * 1000) / 1000, d: s.d, face: s.face, look: s.look }
    }
    return {
      view: { visible: 1 },
      crawlSpeed: 0.09, // ширин экрана в секунду: около 35 px/с, чтобы добраться до миски за 3–6 секунд
      bodyFrac: { newborn: TEO_DRAW * 0.5 }, // доля ширины экрана, которую занимает уменьшенный Тео
      spots: { main: spots },
      // препятствий на полу нет: миски и ванночка стоят выше пола (одна невидимая заглушка, чтобы список заменился)
      obstacles: { main: [{ id: 'none', x0: 0.985, x1: 0.99, d0: 0.985, d1: 0.99 }] }
    }
  }

  return Object.freeze({ compute, problems, stripConfig, STRIP_SPOTS, TEO_DRAW, DESIGN: D, DW, DH, MIN_TOUCH, MIN_STEP, STATION_IDS })
})
