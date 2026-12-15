/* boardanim.js — как поле «три в ряд» выглядит во времени. Без рисования и без часов:
 * время передаётся параметром (advance(dtMs)), поэтому всё проверяется тестами.
 *
 * Движок (match3.js) уже посчитал результат хода и отдал список событий. Здесь они ставятся в очередь шагов,
 * шаги идут по порядку, а у каждой фишки на экране есть своё положение в клетках (r, c — дробные), масштаб и прозрачность.
 * Когда очередь кончилась, картинка в точности совпадает с g.grid. Это проверяет test/boardanim.test.js.
 *
 * Состояния фишки для листа tiles.webp: idle, press, select, match, fly. Здесь ставятся idle и match,
 * press и select выставляет экран (по касанию).
 */
(function (root, factory) {
  const api = factory()
  if (typeof module === 'object' && module.exports) module.exports = api
  else root.BoardAnim = api
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict'

  // длительности, мс
  const T = { swap: 170, fail: 240, clear: 260, pop: 200, dropBase: 110, dropPerRow: 55, dropMax: 520, shuffle: 360, burst: 380 }

  const ease = p => p * p * (3 - 2 * p) // плавное начало и конец
  const accel = p => p * p // падение: ускоряется
  const lerp = (a, b, p) => a + (b - a) * p

  function create(grid) {
    const V = { tiles: new Map(), bursts: [], steps: [], status: 'playing', movesLeft: null, clock: 0, rows: grid.length, cols: grid[0] ? grid[0].length : 0 }
    for (let r = 0; r < grid.length; r++) {
      for (let c = 0; c < grid[r].length; c++) {
        const x = grid[r][c]
        if (x) V.tiles.set(x.id, mk(x.id, x.t, x.sp, r, c))
      }
    }
    return V
  }

  function mk(id, t, sp, r, c) {
    return { id, t, sp: sp || null, r, c, scale: 1, alpha: 1, state: 'idle', lift: 0 }
  }

  const at = (V, r, c) => {
    for (const t of V.tiles.values()) if (t.r === r && t.c === c) return t
    return null
  }

  // ---------- постановка событий в очередь ----------
  function push(V, events) {
    const list = events || []
    for (let i = 0; i < list.length; i++) {
      const e = list[i]
      if (e.type === 'fall' && list[i + 1] && list[i + 1].type === 'refill') { V.steps.push(dropStep(e.moves, list[i + 1].cells)); i++; continue }
      if (e.type === 'swap') V.steps.push(swapStep(e, false))
      else if (e.type === 'swap-fail') V.steps.push(swapStep(e, true))
      else if (e.type === 'clear') V.steps.push(clearStep(e))
      else if (e.type === 'special') V.steps.push(specialStep(e))
      else if (e.type === 'fall') V.steps.push(dropStep(e.moves, []))
      else if (e.type === 'refill') V.steps.push(dropStep([], e.cells))
      else if (e.type === 'shuffle') V.steps.push(shuffleStep(e))
      else if (e.type === 'status') V.steps.push({ dur: 0, begin() {}, tick() {}, end(v) { v.status = e.status; v.movesLeft = e.movesLeft } })
    }
    return V
  }

  function swapStep(e, fail) {
    const [r1, c1] = e.a, [r2, c2] = e.b
    let A, B
    return {
      dur: fail ? T.fail : T.swap,
      begin(V) { A = at(V, r1, c1); B = at(V, r2, c2) },
      tick(V, p) {
        if (!A || !B) return
        // при отказе: доходят до середины и возвращаются
        const q = fail ? (p < 0.5 ? ease(p * 2) * 0.35 : ease((1 - p) * 2) * 0.35) : ease(p)
        A.r = lerp(r1, r2, q); A.c = lerp(c1, c2, q)
        B.r = lerp(r2, r1, q); B.c = lerp(c2, c1, q)
        A.lift = B.lift = Math.sin(p * Math.PI) * 0.06
      },
      end() {
        if (!A || !B) return
        A.lift = B.lift = 0
        if (fail) { A.r = r1; A.c = c1; B.r = r2; B.c = c2 } else { A.r = r2; A.c = c2; B.r = r1; B.c = c1 }
      }
    }
  }

  function clearStep(e) {
    let tiles = []
    return {
      dur: T.clear,
      begin(V) {
        tiles = []
        for (const x of e.cells || []) {
          const t = V.tiles.get(x.id) || at(V, x.r, x.c)
          if (t) { t.state = 'match'; tiles.push(t) }
        }
      },
      tick(V, p) { for (const t of tiles) { t.scale = p < 0.25 ? lerp(1, 1.14, p / 0.25) : lerp(1.14, 0.2, ease((p - 0.25) / 0.75)); t.alpha = p < 0.5 ? 1 : 1 - (p - 0.5) * 2 } },
      end(V) {
        for (const t of tiles) {
          V.bursts.push({ r: t.r, c: t.c, id: t.id, kind: t.t, sp: t.sp, age: 0 })
          V.tiles.delete(t.id)
        }
        if (e.activations && e.activations.length) for (const a of e.activations) V.bursts.push({ r: a.r, c: a.c, id: 'a' + a.r + ':' + a.c, kind: 'special', sp: a.sp || a.id || null, age: 0 })
      }
    }
  }

  function specialStep(e) {
    let t = null
    return {
      dur: T.pop,
      begin(V) {
        const old = at(V, e.r, e.c)
        if (old) V.tiles.delete(old.id)
        t = mk(e.id, e.t, e.sp, e.r, e.c)
        t.scale = 0.2
        V.tiles.set(e.id, t)
      },
      tick(V, p) { if (t) t.scale = p < 0.6 ? lerp(0.2, 1.22, ease(p / 0.6)) : lerp(1.22, 1, ease((p - 0.6) / 0.4)) },
      end() { if (t) t.scale = 1 }
    }
  }

  function dropStep(moves, cells) {
    const jobs = []
    let dur = 0
    return {
      get dur() { return dur },
      set dur(v) { dur = v },
      begin(V) {
        jobs.length = 0
        let maxD = 0
        for (const m of moves || []) {
          const t = V.tiles.get(m.id)
          if (t) { jobs.push({ t, r0: t.r, r1: m.toR, c: m.c }); maxD = Math.max(maxD, Math.abs(m.toR - t.r)) }
        }
        for (const x of cells || []) {
          const t = mk(x.id, x.t, x.sp, x.fromR, x.c)
          V.tiles.set(x.id, t)
          jobs.push({ t, r0: x.fromR, r1: x.r, c: x.c })
          maxD = Math.max(maxD, Math.abs(x.r - x.fromR))
        }
        dur = jobs.length ? Math.min(T.dropMax, T.dropBase + T.dropPerRow * maxD) : 0
      },
      tick(V, p) {
        for (const j of jobs) {
          // у каждой фишки свой путь: короткий проходит раньше, поэтому считаем долю от общего времени
          j.t.r = lerp(j.r0, j.r1, accel(Math.min(1, p * (dur / (T.dropBase + T.dropPerRow * Math.abs(j.r1 - j.r0))))))
          j.t.c = j.c
        }
      },
      end() { for (const j of jobs) { j.t.r = j.r1; j.t.c = j.c } }
    }
  }

  function shuffleStep(e) {
    const jobs = []
    return {
      dur: T.shuffle,
      begin(V) {
        jobs.length = 0
        for (const x of e.cells || []) {
          const t = V.tiles.get(x.id)
          if (t) jobs.push({ t, r0: t.r, c0: t.c, r1: x.r, c1: x.c })
        }
      },
      tick(V, p) { for (const j of jobs) { const q = ease(p); j.t.r = lerp(j.r0, j.r1, q); j.t.c = lerp(j.c0, j.c1, q); j.t.scale = 1 - Math.sin(p * Math.PI) * 0.18 } },
      end() { for (const j of jobs) { j.t.r = j.r1; j.t.c = j.c1; j.t.scale = 1 } }
    }
  }

  // ---------- время ----------
  // Продвинуть анимацию на dt мс. Возвращает true, если очередь пуста (можно принимать ход).
  function advance(V, dt) {
    let left = Math.max(0, dt)
    V.clock += left
    for (let i = V.bursts.length - 1; i >= 0; i--) { V.bursts[i].age += left; if (V.bursts[i].age > T.burst) V.bursts.splice(i, 1) }
    while (V.steps.length) {
      const s = V.steps[0]
      if (!s.started) { s.started = true; s.t = 0; s.begin(V) }
      const dur = s.dur
      if (dur <= 0) { s.end(V); V.steps.shift(); continue }
      const need = dur - s.t
      if (left < need) { s.t += left; s.tick(V, s.t / dur); return false }
      left -= need
      s.tick(V, 1)
      s.end(V)
      V.steps.shift()
    }
    return true
  }

  // Домотать всё сразу (например, при выходе из игры или в тестах).
  function finish(V) { let guard = 1000; while (!advance(V, 100000) && guard--); return V }

  const idle = V => V.steps.length === 0

  // Снимок «что где стоит» после того, как всё доиграно: для сверки с g.grid.
  function snapshot(V) {
    const out = []
    for (let r = 0; r < V.rows; r++) out.push(new Array(V.cols).fill(null))
    for (const t of V.tiles.values()) {
      const r = Math.round(t.r), c = Math.round(t.c)
      if (r >= 0 && r < V.rows && c >= 0 && c < V.cols) out[r][c] = { id: t.id, t: t.t, sp: t.sp }
    }
    return out
  }

  // Видимые фишки в порядке рисования (сверху вниз), с экранным подъёмом.
  function visible(V) { return Array.from(V.tiles.values()).filter(t => t.r > -1.2).sort((a, b) => a.r - b.r || a.id - b.id) }

  return Object.freeze({ T, create, push, advance, finish, idle, snapshot, visible, at })
})
