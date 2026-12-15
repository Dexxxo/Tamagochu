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

  // Препятствия на полу: прямоугольники в (x, d). Тео их обходит. Внутрь можно только в то место, чьё имя совпадает с id
  // (лежанка 'bed', ванна 'tub'). Настоящие размеры кладёт Codex/Claude в manifest.world.obstacles.
  let OBSTACLES = {
    kitchen: [{ id: 'food-bowl', x0: 0.2, x1: 0.4, d0: 0.81, d1: 0.86 }, { id: 'water-bowl', x0: 0.6, x1: 0.8, d0: 0.81, d1: 0.86 }],
    main: [
      { id: 'bed', x0: 0.28, x1: 0.72, d0: 0.71, d1: 0.81 }, { id: 'toy-basket', x0: 0.08, x1: 0.34, d0: 0.58, d1: 0.64 },
      { id: 'phone', x0: 0.66, x1: 0.89, d0: 0.62, d1: 0.7 }, { id: 'bag', x0: 0.57, x1: 0.71, d0: 0.56, d1: 0.62 }
    ],
    bath: [{ id: 'tub', x0: 0.1, x1: 0.7, d0: 0.74, d1: 0.86 }, { id: 'sink', x0: 0.59, x1: 0.87, d0: 0.58, d1: 0.64 }]
  }
  const MARGIN = { x: 0.03, d: 0.02 } // запас вокруг препятствия при обходе
  const PATH_X = [0.14, 0.86] // при обходе Тео может чуть выйти к краю кадра, но не дальше
  // Доля ширины экрана, которую занимает тело Тео (как BODY_FRAC в render.js), и какая доля комнаты видна (zoom 1.18)
  let BODY_FRAC = { newborn: 0.5, baby: 0.58, puppy: 0.66, teen: 0.74, young: 0.8, adult: 0.84, senior: 0.84 }
  let VISIBLE = 1 / 1.18

  // Скорость в ширинах комнаты за секунду. gait — что рисовать.
  let SPEED = {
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

  // Где центр Тео должен стоять, чтобы тело целиком было на экране (когда он стоит или гуляет внутри комнаты)
  function xLimits(stage) {
    const half = (BODY_FRAC[stage] || 0.5) / 2
    const lo = (1 - VISIBLE) / 2 + half * VISIBLE
    const hi = (1 + VISIBLE) / 2 - half * VISIBLE
    return lo < hi ? [lo, hi] : [0.5, 0.5]
  }

  const inside = (o, p, e) => p.x >= o.x0 - (e || 0) && p.x <= o.x1 + (e || 0) && p.d >= o.d0 - (e || 0) && p.d <= o.d1 + (e || 0)
  const grow = o => ({ id: o.id, x0: o.x0 - MARGIN.x, x1: o.x1 + MARGIN.x, d0: o.d0 - MARGIN.d, d1: o.d1 + MARGIN.d })
  const strictlyInside = (o, p) => p.x > o.x0 + 1e-6 && p.x < o.x1 - 1e-6 && p.d > o.d0 + 1e-6 && p.d < o.d1 - 1e-6

  // Пересекает ли отрезок pq внутренность прямоугольника (Liang–Barsky)
  function cuts(o, p, q) {
    let t0 = 0, t1 = 1
    const dx = q.x - p.x, dd = q.d - p.d
    const clip = (pp, qq) => {
      if (Math.abs(pp) < 1e-12) return qq > 1e-9
      const r = qq / pp
      if (pp < 0) { if (r > t1) return false; if (r > t0) t0 = r } else { if (r < t0) return false; if (r < t1) t1 = r }
      return true
    }
    if (!clip(-dx, p.x - o.x0) || !clip(dx, o.x1 - p.x) || !clip(-dd, p.d - o.d0) || !clip(dd, o.d1 - p.d)) return false
    return t1 - t0 > 1e-6 && t1 > 1e-6 && t0 < 1 - 1e-6
  }

  // Обход препятствий: кратчайший путь по углам увеличенных прямоугольников. Возвращает промежуточные точки.
  function detour(room, a, b, ignore) {
    // если начало или конец стоит впритык к мебели (внутри запаса), для этой мебели берём её настоящий размер без запаса
    const list = (OBSTACLES[room] || []).filter(o => !(ignore && ignore.indexOf(o.id) >= 0) && !inside(o, a, 0.003) && !inside(o, b, 0.003))
      .map(o => { const g = grow(o); return strictlyInside(g, a) || strictlyInside(g, b) ? o : g })
    if (!list.length || !list.some(o => cuts(o, a, b))) return []
    const nodes = [a, b]
    for (const o of list) {
      for (const c of [[o.x0, o.d0], [o.x1, o.d0], [o.x0, o.d1], [o.x1, o.d1]]) {
        const n = { x: clamp(c[0], PATH_X[0], PATH_X[1]), d: clamp(c[1], MIN_D, MAX_D) }
        if (!list.some(q => strictlyInside(q, n))) nodes.push(n)
      }
    }
    const n = nodes.length
    const best = new Array(n).fill(Infinity), prev = new Array(n).fill(-1), done = new Array(n).fill(false)
    best[0] = 0
    for (let it = 0; it < n; it++) {
      let u = -1
      for (let i = 0; i < n; i++) if (!done[i] && (u < 0 || best[i] < best[u])) u = i
      if (u < 0 || best[u] === Infinity) break
      done[u] = true
      if (u === 1) break
      for (let v = 0; v < n; v++) {
        if (done[v] || list.some(o => cuts(o, nodes[u], nodes[v]))) continue
        const w = best[u] + dist(nodes[u], nodes[v])
        if (w < best[v]) { best[v] = w; prev[v] = u }
      }
    }
    if (best[1] === Infinity) return []
    const out = []
    for (let v = prev[1]; v > 0; v = prev[v]) out.unshift({ x: nodes[v].x, d: nodes[v].d })
    return out
  }

  // Свободная точка пола: внутри экрана и вне мебели (не для мест 'bed' и 'tub', они заданы по имени)
  function free(room, p, stage) {
    const [lo, hi] = xLimits(stage || 'newborn')
    let x = clamp(p.x, lo, hi), d = clamp(p.d, MIN_D, MAX_D)
    for (let i = 0; i < 3; i++) {
      const o = (OBSTACLES[room] || []).find(q => inside(q, { x, d }, 0))
      if (!o) break
      d = Math.min(MAX_D, o.d1 + MARGIN.d + 0.01)
      if (d >= MAX_D && inside(o, { x, d }, 0)) x = x < (o.x0 + o.x1) / 2 ? Math.max(lo, o.x0 - MARGIN.x - 0.01) : Math.min(hi, o.x1 + MARGIN.x + 0.01)
    }
    return { x, d }
  }

  // Путь из from в to ({room,x,d}). Через проёмы, если комнаты разные.
  function walkPlan(from, to, stage, mode) {
    const m = mode === 'run' ? 'run' : 'walk'
    const gait = gaitFor(stage, m)
    const v = speedFor(stage, gait, m)
    const a = roomIndex(from.room)
    const b = roomIndex(to.room)
    if (a < 0 || b < 0) throw new RangeError('Неизвестная комната')
    const raw = [{ room: from.room, x: from.x, d: from.d }]
    const dir = a <= b ? 1 : -1
    for (let i = a; i !== b; i += dir) {
      raw.push({ room: ROOMS[i], x: dir > 0 ? 1 : 0, d: DOOR_D })
      raw.push({ room: ROOMS[i + dir], x: dir > 0 ? 0 : 1, d: DOOR_D, cross: true })
    }
    // Место по имени (to.id) стоит там, где задано; свободная точка подтягивается на экран и выводится из мебели
    const dest = to.id ? { x: to.x, d: to.d } : free(to.room, to, stage)
    raw.push({ room: to.room, x: dest.x, d: dest.d })
    // Внутри комнаты обходим мебель; внутрь лежанки и ванны идём только если это цель
    const pts = [raw[0]]
    for (let i = 1; i < raw.length; i++) {
      const p = raw[i - 1], q = raw[i]
      if (p.room === q.room && !q.cross) for (const m of detour(q.room, p, q, i === raw.length - 1 && to.id ? [to.id] : [])) pts.push({ room: q.room, x: m.x, d: m.d })
      pts.push(q)
    }
    to = Object.assign({}, to, dest)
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
  function roamPoint(room, rand, stage) {
    const [lo, hi] = xLimits(stage || 'newborn')
    const f = free(room, { x: lo + rand() * (hi - lo), d: 0.72 + rand() * 0.2 }, stage)
    return { room, x: f.x, d: f.d }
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
    if (cfg.bodyFrac && typeof cfg.bodyFrac === 'object') {
      const nf = Object.assign({}, BODY_FRAC)
      for (const k of Object.keys(cfg.bodyFrac)) { if (k in nf && okNum(cfg.bodyFrac[k], 0.1, 1)) { nf[k] = cfg.bodyFrac[k]; applied++ } else rejected++ }
      BODY_FRAC = nf
    }
    if (cfg.crawlSpeed != null) { if (okNum(cfg.crawlSpeed, 0.02, 0.5)) { SPEED = Object.assign({}, SPEED, { crawl: { walk: cfg.crawlSpeed, run: cfg.crawlSpeed } }); applied++ } else rejected++ }
    if (cfg.view && okNum(cfg.view.visible, 0.5, 1)) { VISIBLE = cfg.view.visible; applied++ }
    for (const room of Object.keys(cfg.obstacles || {})) {
      const list = cfg.obstacles[room]
      if (!isRoom(room) || !Array.isArray(list)) { rejected++; continue }
      const ok = list.filter(o => o && typeof o.id === 'string' && okNum(o.x0, 0, 1) && okNum(o.x1, 0, 1) && okNum(o.d0, 0, 1) && okNum(o.d1, 0, 1) && o.x0 < o.x1 && o.d0 < o.d1)
      rejected += list.length - ok.length
      if (ok.length) { OBSTACLES[room] = ok.map(o => ({ id: o.id, x0: o.x0, x1: o.x1, d0: o.d0, d1: o.d1 })); applied++ }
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
    isRoom, gaitFor, speedFor, dist, spot, place, walkPlan, posAt, depthScale, roamPoint, configure, xLimits, detour, free
  }
  Object.defineProperty(api, 'DOOR_D', { get: () => DOOR_D, enumerable: true })
  Object.defineProperty(api, 'SPOTS', { get: () => JSON.parse(JSON.stringify(SPOTS)), enumerable: true })
  Object.defineProperty(api, 'OBSTACLES', { get: () => JSON.parse(JSON.stringify(OBSTACLES)), enumerable: true })
  Object.defineProperty(api, 'PROPS', { get: () => JSON.parse(JSON.stringify(PROPS)), enumerable: true })
  return Object.freeze(api)
})
