/* world.js — где что стоит в доме и как Тео ходит. Только числа, никакой отрисовки.
 *
 * Координаты комнаты нормированные и одинаковые для всех трёх комнат:
 *   x: 0 слева … 1 справа,   d: глубина, 0 дальняя стена … 1 край, ближний к зрителю.
 * Codex переводит (x, d) в пиксели комнаты и масштаб Тео по глубине (в art/manifest.json), а не наоборот.
 * Позиции предметов здесь стартовые: когда Codex нарисует комнаты, он пишет настоящие точки в manifest,
 * а Claude подгоняет эти числа. Логика от этого не меняется.
 *
 * Проёмы: правый край кухни (x=1) это левый край главной (x=0), правый край главной это левый край ванной.
 */
(function (root, factory) {
  const api = factory()
  if (typeof module === 'object' && module.exports) module.exports = api
  else root.TeoWorld = api
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict'

  const ROOMS = ['kitchen', 'main', 'bath']
  let DOOR_D = 0.7 // на какой глубине проёмы между комнатами
  const DEPTH_COST = 0.45 // шаг в глубину «стоит» меньше, чем в ширину
  const MIN_D = 0.58 // ближе к стене Тео не ходит
  const MAX_D = 0.94

  // Где Тео стоит у предмета и куда смотрит (face). look — на что смотрит голова.
  let SPOTS = {
    kitchen: {
      'food-bowl': { x: 0.46, d: 0.86, face: 'right', look: 'food-bowl' },
      'water-bowl': { x: 0.68, d: 0.86, face: 'right', look: 'water-bowl' },
      window: { x: 0.18, d: 0.66, face: 'left', look: 'window' },
      center: { x: 0.5, d: 0.76, face: 'right', look: 'player' }
    },
    main: {
      bed: { x: 0.5, d: 0.86, face: 'right', look: 'player' },
      'toy-basket': { x: 0.24, d: 0.68, face: 'left', look: 'toy-basket' },
      ball: { x: 0.64, d: 0.78, face: 'right', look: 'ball' },
      window: { x: 0.5, d: 0.6, face: 'right', look: 'window' },
      phone: { x: 0.82, d: 0.72, face: 'right', look: 'phone' },
      door: { x: 0.12, d: 0.7, face: 'left', look: 'door' },
      bag: { x: 0.7, d: 0.62, face: 'right', look: 'bag' },
      center: { x: 0.5, d: 0.78, face: 'right', look: 'player' }
    },
    bath: {
      tub: { x: 0.46, d: 0.82, face: 'right', look: 'tub' },
      sink: { x: 0.76, d: 0.72, face: 'right', look: 'sink' },
      mat: { x: 0.28, d: 0.86, face: 'right', look: 'player' },
      center: { x: 0.5, d: 0.78, face: 'right', look: 'player' }
    }
  }

  // Предметы: комната и позиция (для отрисовки и для кликов).
  let PROPS = {
    'food-bowl': { room: 'kitchen', x: 0.62, d: 0.86 },
    'water-bowl': { room: 'kitchen', x: 0.85, d: 0.86 },
    bed: { room: 'main', x: 0.5, d: 0.9 },
    'toy-basket': { room: 'main', x: 0.16, d: 0.66 },
    phone: { room: 'main', x: 0.9, d: 0.68 },
    bag: { room: 'main', x: 0.74, d: 0.6 },
    window: { room: 'main', x: 0.5, d: 0.3 },
    tub: { room: 'bath', x: 0.5, d: 0.8 },
    sink: { room: 'bath', x: 0.85, d: 0.66 }
  }

  // Скорость в ширинах комнаты за секунду. gait — что рисовать.
  const SPEED = {
    crawl: { walk: 0.06, run: 0.06 },
    'wobble-walk': { walk: 0.12, run: 0.2 },
    walk: { newborn: 0, baby: 0, puppy: 0.26, teen: 0.3, young: 0.3, adult: 0.28, senior: 0.17 },
    run: { puppy: 0.7, teen: 0.85, young: 0.85, adult: 0.8, senior: 0.34 }
  }

  const clamp = (v, a, b) => Math.min(b, Math.max(a, v))
  const roomIndex = r => ROOMS.indexOf(r)
  const isRoom = r => roomIndex(r) >= 0

  function gaitFor(stage, mode) {
    if (stage === 'newborn') return 'crawl'
    if (stage === 'baby') return 'wobble-walk'
    if (mode === 'run' && stage !== 'senior') return 'run'
    return 'walk'
  }

  function speedFor(stage, gait, mode) {
    if (gait === 'crawl') return SPEED.crawl.walk
    if (gait === 'wobble-walk') return SPEED['wobble-walk'][mode === 'run' ? 'run' : 'walk']
    if (gait === 'run') return SPEED.run[stage]
    return SPEED.walk[stage]
  }

  const dist = (a, b) => Math.hypot(a.x - b.x, (a.d - b.d) * DEPTH_COST)

  function spot(room, id) {
    const s = SPOTS[room] && SPOTS[room][id]
    return s ? Object.assign({ room, id }, s) : null
  }

  // Любая точка из «место» (id или {x,d}) в комнате
  function place(room, where) {
    if (typeof where === 'string') {
      const s = spot(room, where)
      if (!s) throw new RangeError('Нет места ' + where + ' в комнате ' + room)
      return { room, x: s.x, d: s.d, face: s.face, look: s.look, id: where }
    }
    return { room, x: clamp(where.x, 0, 1), d: clamp(where.d, MIN_D, MAX_D), face: where.face, look: where.look || null }
  }

  // Путь из from в to ({room,x,d}). Через проёмы, если комнаты разные.
  function walkPlan(from, to, stage, mode) {
    const m = mode === 'run' ? 'run' : 'walk'
    const gait = gaitFor(stage, m)
    const v = speedFor(stage, gait, m)
    const a = roomIndex(from.room)
    const b = roomIndex(to.room)
    if (a < 0 || b < 0) throw new RangeError('Неизвестная комната')
    const pts = [{ room: from.room, x: from.x, d: from.d }]
    const dir = a <= b ? 1 : -1
    for (let i = a; i !== b; i += dir) {
      pts.push({ room: ROOMS[i], x: dir > 0 ? 1 : 0, d: DOOR_D })
      pts.push({ room: ROOMS[i + dir], x: dir > 0 ? 0 : 1, d: DOOR_D, cross: true })
    }
    pts.push({ room: to.room, x: to.x, d: to.d })
    const segs = []
    let t = 0
    let face = from.facing || 'right'
    for (let i = 1; i < pts.length; i++) {
      const p = pts[i - 1]
      const q = pts[i]
      const dx = q.x - p.x
      if (!q.cross && Math.abs(dx) > 0.002) face = dx > 0 ? 'right' : 'left'
      const dur = q.cross ? 0 : Math.round((dist(p, q) / v) * 1000)
      segs.push({ room: q.room, x0: q.cross ? q.x : p.x, d0: q.cross ? q.d : p.d, x1: q.x, d1: q.d, t0: t, t1: t + dur, face, cross: !!q.cross })
      t += dur
    }
    return { segs, dur: t, gait, speed: v, to: { room: to.room, x: to.x, d: to.d }, endFace: face }
  }

  // Где Тео через t мс после начала пути
  function posAt(plan, t) {
    if (!plan.segs.length || t >= plan.dur) {
      const e = plan.to
      return { room: e.room, x: e.x, d: e.d, facing: plan.endFace, moving: false, gait: plan.gait, done: true }
    }
    const tt = Math.max(0, t)
    for (const s of plan.segs) {
      if (tt <= s.t1) {
        const k = s.t1 === s.t0 ? 1 : (tt - s.t0) / (s.t1 - s.t0)
        return { room: s.room, x: s.x0 + (s.x1 - s.x0) * k, d: s.d0 + (s.d1 - s.d0) * k, facing: s.face, moving: true, gait: plan.gait, done: false }
      }
    }
    const e = plan.to
    return { room: e.room, x: e.x, d: e.d, facing: plan.endFace, moving: false, gait: plan.gait, done: true }
  }

  // Подсказка для Codex: насколько уменьшать Тео вдали. Настоящие числа Codex кладёт в manifest.
  function depthScale(d, far, near) {
    const f = far == null ? 0.7 : far
    const n = near == null ? 1 : near
    return f + (n - f) * clamp(d, 0, 1)
  }

  // Случайная точка пола в комнате (для прогулок). rand даёт 0..1.
  function roamPoint(room, rand) {
    return { room, x: 0.14 + rand() * 0.72, d: 0.72 + rand() * 0.2 }
  }


  // Настоящие точки после отрисовки комнат. Codex кладёт их в art/manifest.json, раздел "world":
  //   { "doorD": 0.7, "spots": { "kitchen": { "food-bowl": { "x": 0.4, "d": 0.88, "face": "right" } } },
  //     "props": { "food-bowl": { "room": "kitchen", "x": 0.6, "d": 0.88 } } }
  // Возвращает { applied, rejected }: неверные записи пропускаются, остальное применяется.
  function configure(cfg) {
    let applied = 0
    let rejected = 0
    const okNum = (v, a, b) => typeof v === 'number' && isFinite(v) && v >= a && v <= b
    if (!cfg || typeof cfg !== 'object') return { applied, rejected: 1 }
    if (cfg.doorD != null) { if (okNum(cfg.doorD, MIN_D, MAX_D)) { DOOR_D = cfg.doorD; applied++ } else rejected++ }
    for (const room of Object.keys(cfg.spots || {})) {
      for (const id of Object.keys(cfg.spots[room] || {})) {
        const s = cfg.spots[room][id]
        if (!isRoom(room) || !s || !okNum(s.x, 0, 1) || !okNum(s.d, MIN_D, MAX_D) || (s.face != null && s.face !== 'left' && s.face !== 'right')) { rejected++; continue }
        SPOTS[room][id] = Object.assign({}, SPOTS[room][id], { x: s.x, d: s.d }, s.face ? { face: s.face } : {}, s.look ? { look: s.look } : {})
        applied++
      }
    }
    for (const id of Object.keys(cfg.props || {})) {
      const p = cfg.props[id]
      if (!p || !isRoom(p.room) || !okNum(p.x, 0, 1) || !okNum(p.d, 0, 1)) { rejected++; continue }
      PROPS[id] = { room: p.room, x: p.x, d: p.d }
      applied++
    }
    return { applied, rejected }
  }

  const api = {
    ROOMS: Object.freeze(ROOMS.slice()),
    MIN_D, MAX_D,
    isRoom, gaitFor, speedFor, dist, spot, place, walkPlan, posAt, depthScale, roamPoint, configure
  }
  Object.defineProperty(api, 'DOOR_D', { get: () => DOOR_D, enumerable: true })
  Object.defineProperty(api, 'SPOTS', { get: () => JSON.parse(JSON.stringify(SPOTS)), enumerable: true })
  Object.defineProperty(api, 'PROPS', { get: () => JSON.parse(JSON.stringify(PROPS)), enumerable: true })
  return Object.freeze(api)
})
