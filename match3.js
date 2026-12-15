/* match3.js — движок «три в ряд» для «Маленького Тео».
 *
 * Без зависимостей, без DOM, без таймеров и без Math.random: случайность идёт от seed,
 * поэтому любой ход можно повторить в тесте. Движок ничего не рисует: он меняет поле
 * и возвращает список событий events по порядку. Отрисовка (Codex) просто проигрывает
 * события: обмен, взрыв, падение, новые вкусняшки.
 *
 * Правила взяты из «Тео и друзья», без собак, сезонов, льда и боссов:
 *   3+ в ряд        — убираются
 *   4 в ряд         — ракета (убирает ряд или столбец)
 *   Г или Т         — бомба (убирает квадрат 3×3)
 *   5+ в ряд        — мячик (обмен с вкусняшкой убирает все такие же)
 *   квадрат 2×2     — фрисби (убирает соседей и летит в случайную клетку)
 *
 * Игра сериализуется через JSON (clone) — это обычный объект без функций.
 */
(function (root, factory) {
  const api = factory()
  if (typeof module === 'object' && module.exports) module.exports = api
  else root.Match3 = api
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict'

  const TREATS = ['meat', 'bone', 'apple', 'cheese', 'milk'] // мясо, косточка, яблоко, сыр, молоко
  // Все виды фишек в порядке столбцов tiles.webp (мясо, косточка, сыр, яблоко, вода, пузыри, мяч, сердце, звезда) плюс молоко из старых уровней.
  const TILE_IDS = ['meat', 'bone', 'cheese', 'apple', 'water', 'bubble', 'toy', 'heart', 'star', 'milk']
  // Какой ресурс даёт фишка. Четыре вида еды это один ресурс food. Станции мира получают ресурсы, а не виды.
  const RESOURCE_OF = { meat: 'food', bone: 'food', cheese: 'food', apple: 'food', milk: 'food', water: 'water', bubble: 'bubble', toy: 'toy', heart: 'heart', star: 'star' }
  const RESOURCES = ['food', 'water', 'bubble', 'toy', 'heart', 'star']
  const MIN_TILES = 4, MAX_TILES = 6
  const SCORE_PER_TILE = 10

  // ---------- случайность по seed ----------
  function rand(g) {
    let t = (g.rs = (g.rs + 0x6d2b79f5) | 0)
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const randInt = (g, n) => Math.floor(rand(g) * n)

  // ---------- поле ----------
  const key = (g, r, c) => r * g.cols + c
  const rc = (g, k) => [Math.floor(k / g.cols), k % g.cols]
  const inside = (g, r, c) => r >= 0 && c >= 0 && r < g.rows && c < g.cols
  const cellAt = (g, r, c) => (inside(g, r, c) ? g.grid[r][c] : null)
  const typeAt = (g, r, c) => {
    const x = cellAt(g, r, c)
    return x ? x.t : null
  }
  const newCell = (g, t, sp) => ({ id: g.nextId++, t, sp: sp || null })

  function createGame(o) {
    o = o || {}
    const g = {
      rows: o.rows || 7,
      cols: o.cols || 7,
      types: 0,
      tiles: [],
      moves: o.moves || 20,
      movesLeft: o.moves || 20,
      goals: (o.goals || [{ type: 'meat', need: 10 }]).map(x => (x.resource ? { resource: x.resource, need: x.need, have: 0 } : { type: x.type, need: x.need, have: 0 })),
      score: 0,
      collected: {},
      resources: {}, // сколько фишек каждого ресурса убрано за уровень (food, water, bubble, toy, heart, star)
      rs: (o.seed == null ? 1 : o.seed) | 0,
      nextId: 1,
      status: 'playing', // playing | won | lost
      grid: []
    }
    // набор фишек уровня: явный список o.tiles (4–6 видов) или первые o.types из старого списка
    g.tiles = o.tiles ? o.tiles.slice() : TREATS.slice(0, Math.min(o.types || 5, TREATS.length))
    for (const id of g.tiles) if (TILE_IDS.indexOf(id) < 0) throw new RangeError('Неизвестная фишка: ' + id)
    if (new Set(g.tiles).size !== g.tiles.length) throw new RangeError('Фишки в наборе повторяются')
    if (g.tiles.length < MIN_TILES || g.tiles.length > MAX_TILES) throw new RangeError('В наборе уровня от ' + MIN_TILES + ' до ' + MAX_TILES + ' видов фишек')
    g.types = g.tiles.length
    for (const goal of g.goals) {
      if (goal.resource && RESOURCES.indexOf(goal.resource) < 0) throw new RangeError('Неизвестный ресурс: ' + goal.resource)
      if (!g.tiles.some(id => goalHit(goal, id))) throw new RangeError('Цель недостижима: в наборе нет подходящей фишки')
    }
    for (const id of g.tiles) g.collected[id] = 0
    for (const r of RESOURCES) g.resources[r] = 0
    fillBoard(g)
    return g
  }

  function randomType(g) {
    return g.tiles[randInt(g, g.tiles.length)]
  }

  // цель по виду (type) или по ресурсу (resource)
  const goalHit = (goal, t) => t != null && (goal.resource ? RESOURCE_OF[t] === goal.resource : goal.type === t)

  // Поле без готовых совпадений и хотя бы с одним ходом.
  function fillBoard(g) {
    for (let attempt = 0; attempt < 200; attempt++) {
      g.grid = []
      for (let r = 0; r < g.rows; r++) {
        g.grid.push([])
        for (let c = 0; c < g.cols; c++) {
          let t
          let guard = 0
          do {
            t = randomType(g)
            guard++
          } while (guard < 40 && makesMatchOnFill(g, r, c, t))
          g.grid[r].push(newCell(g, t))
        }
      }
      if (!findGroups(g).length && validMoves(g).length) return
    }
    throw new Error('Не удалось собрать поле')
  }

  function makesMatchOnFill(g, r, c, t) {
    if (c >= 2 && typeAt(g, r, c - 1) === t && typeAt(g, r, c - 2) === t) return true
    if (r >= 2 && typeAt(g, r - 1, c) === t && typeAt(g, r - 2, c) === t) return true
    if (r >= 1 && c >= 1 && typeAt(g, r - 1, c) === t && typeAt(g, r, c - 1) === t && typeAt(g, r - 1, c - 1) === t) return true
    return false
  }

  // ---------- поиск совпадений ----------
  function findRuns(g) {
    const runs = []
    for (let r = 0; r < g.rows; r++) {
      let c = 0
      while (c < g.cols) {
        const t = typeAt(g, r, c)
        if (t == null) { c++; continue }
        let j = c
        while (j + 1 < g.cols && typeAt(g, r, j + 1) === t) j++
        if (j - c + 1 >= 3) {
          const cells = []
          for (let x = c; x <= j; x++) cells.push(key(g, r, x))
          runs.push({ dir: 'h', len: j - c + 1, t, cells })
        }
        c = j + 1
      }
    }
    for (let c = 0; c < g.cols; c++) {
      let r = 0
      while (r < g.rows) {
        const t = typeAt(g, r, c)
        if (t == null) { r++; continue }
        let j = r
        while (j + 1 < g.rows && typeAt(g, j + 1, c) === t) j++
        if (j - r + 1 >= 3) {
          const cells = []
          for (let y = r; y <= j; y++) cells.push(key(g, y, c))
          runs.push({ dir: 'v', len: j - r + 1, t, cells })
        }
        r = j + 1
      }
    }
    for (let r = 0; r < g.rows - 1; r++) {
      for (let c = 0; c < g.cols - 1; c++) {
        const t = typeAt(g, r, c)
        if (t != null && typeAt(g, r, c + 1) === t && typeAt(g, r + 1, c) === t && typeAt(g, r + 1, c + 1) === t) {
          runs.push({ dir: 's', len: 4, t, cells: [key(g, r, c), key(g, r, c + 1), key(g, r + 1, c), key(g, r + 1, c + 1)] })
        }
      }
    }
    return runs
  }

  // Пересекающиеся ряды одного вида склеиваются в одну группу (Г, Т, крест).
  function findGroups(g) {
    const runs = findRuns(g)
    const parent = runs.map((_, i) => i)
    const find = i => (parent[i] === i ? i : (parent[i] = find(parent[i])))
    const owner = new Map()
    runs.forEach((ru, i) => {
      ru.cells.forEach(k => {
        if (owner.has(k)) parent[find(i)] = find(owner.get(k))
        else owner.set(k, i)
      })
    })
    const groups = new Map()
    runs.forEach((ru, i) => {
      const p = find(i)
      if (!groups.has(p)) groups.set(p, { t: ru.t, cells: new Set(), runs: [] })
      const gr = groups.get(p)
      ru.cells.forEach(k => gr.cells.add(k))
      gr.runs.push(ru)
    })
    return [...groups.values()]
  }

  function decideSpecial(group) {
    let max = 0
    let h = false
    let v = false
    let sq = false
    for (const ru of group.runs) {
      if (ru.dir === 's') sq = true
      else {
        max = Math.max(max, ru.len)
        if (ru.dir === 'h') h = true
        else v = true
      }
    }
    if (max >= 5) return 'ball'
    if (h && v) return 'bomb'
    if (max === 4) {
      const ru = group.runs.find(x => x.len === 4)
      return ru.dir === 'h' ? 'rocket-v' : 'rocket-h' // ряд из 4 по горизонтали — ракета вдоль столбца
    }
    if (sq) return 'frisbee'
    return null
  }

  function spawnCell(g, group, sp, swapKeys) {
    for (const k of swapKeys) if (group.cells.has(k)) return k
    if (sp === 'bomb') {
      const hs = new Set()
      const vs = new Set()
      group.runs.forEach(ru => ru.cells.forEach(k => (ru.dir === 'h' ? hs : ru.dir === 'v' ? vs : new Set()).add(k)))
      for (const k of hs) if (vs.has(k)) return k
    }
    const ru = group.runs.reduce((a, b) => (b.len > a.len ? b : a))
    return ru.cells[Math.floor((ru.cells.length - 1) / 2)]
  }

  // ---------- ходы ----------
  function matchAround(g, r, c) {
    const t = typeAt(g, r, c)
    if (t == null) return false
    let n = 1
    for (let j = c - 1; typeAt(g, r, j) === t; j--) n++
    for (let j = c + 1; typeAt(g, r, j) === t; j++) n++
    if (n >= 3) return true
    n = 1
    for (let i = r - 1; typeAt(g, i, c) === t; i--) n++
    for (let i = r + 1; typeAt(g, i, c) === t; i++) n++
    if (n >= 3) return true
    for (const [a, b] of [[0, 0], [-1, 0], [0, -1], [-1, -1]]) {
      const r0 = r + a
      const c0 = c + b
      if (typeAt(g, r0, c0) === t && typeAt(g, r0, c0 + 1) === t && typeAt(g, r0 + 1, c0) === t && typeAt(g, r0 + 1, c0 + 1) === t) return true
    }
    return false
  }

  function swapCells(g, r1, c1, r2, c2) {
    const t = g.grid[r1][c1]
    g.grid[r1][c1] = g.grid[r2][c2]
    g.grid[r2][c2] = t
  }

  function isMoveValid(g, r1, c1, r2, c2) {
    const a = cellAt(g, r1, c1)
    const b = cellAt(g, r2, c2)
    if (!a || !b || Math.abs(r1 - r2) + Math.abs(c1 - c2) !== 1) return false
    if (a.sp || b.sp) return true
    swapCells(g, r1, c1, r2, c2)
    const ok = matchAround(g, r1, c1) || matchAround(g, r2, c2)
    swapCells(g, r1, c1, r2, c2)
    return ok
  }

  function validMoves(g) {
    const out = []
    for (let r = 0; r < g.rows; r++) {
      for (let c = 0; c < g.cols; c++) {
        if (isMoveValid(g, r, c, r, c + 1)) out.push([r, c, r, c + 1])
        if (isMoveValid(g, r, c, r + 1, c)) out.push([r, c, r + 1, c])
      }
    }
    return out
  }

  function hint(g) {
    const m = validMoves(g)
    return m.length ? m[0] : null
  }

  // ---------- действие бустеров ----------
  function area(g, k, cell) {
    const [r, c] = rc(g, k)
    const out = []
    if (cell.sp === 'rocket-h') for (let x = 0; x < g.cols; x++) out.push(key(g, r, x))
    else if (cell.sp === 'rocket-v') for (let y = 0; y < g.rows; y++) out.push(key(g, y, c))
    else if (cell.sp === 'bomb') {
      for (let y = r - 1; y <= r + 1; y++) for (let x = c - 1; x <= c + 1; x++) if (inside(g, y, x)) out.push(key(g, y, x))
    } else if (cell.sp === 'frisbee') {
      out.push(k)
      for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (inside(g, r + a, c + b)) out.push(key(g, r + a, c + b))
    }
    return out
  }

  function allOfType(g, t) {
    const out = []
    for (let r = 0; r < g.rows; r++) for (let c = 0; c < g.cols; c++) if (typeAt(g, r, c) === t) out.push(key(g, r, c))
    return out
  }

  function mostCommonType(g) {
    const n = {}
    let best = g.tiles[0]
    let bn = -1
    for (let r = 0; r < g.rows; r++) {
      for (let c = 0; c < g.cols; c++) {
        const t = typeAt(g, r, c)
        if (t == null) continue
        n[t] = (n[t] || 0) + 1
        if (n[t] > bn) { bn = n[t]; best = t }
      }
    }
    return best
  }

  function frisbeeTarget(g, cleared) {
    const open = g.goals.filter(x => x.have < x.need)
    let pool = []
    for (let r = 0; r < g.rows; r++) for (let c = 0; c < g.cols; c++) {
      const k = key(g, r, c)
      const x = g.grid[r][c]
      if (x && !cleared.has(k) && open.some(gl => goalHit(gl, x.t))) pool.push(k)
    }
    if (!pool.length) {
      for (let r = 0; r < g.rows; r++) for (let c = 0; c < g.cols; c++) {
        const k = key(g, r, c)
        if (g.grid[r][c] && !cleared.has(k)) pool.push(k)
      }
    }
    return pool.length ? pool[randInt(g, pool.length)] : null
  }

  // Раскрывает цепочку: убранный бустер срабатывает и убирает свою область, в ней могут быть другие бустеры.
  // protect — клетки, где в этом шаге появляются новые бустеры: их не трогаем.
  function expand(g, cleared, protect) {
    const activations = []
    const done = new Set()
    const queue = [...cleared]
    while (queue.length) {
      const k = queue.shift()
      if (done.has(k)) continue
      const [r, c] = rc(g, k)
      const cell = g.grid[r][c]
      if (!cell || !cell.sp) continue
      done.add(k)
      let cells
      let target = null
      if (cell.sp === 'ball') {
        cells = allOfType(g, mostCommonType(g)).concat([k])
      } else {
        cells = area(g, k, cell)
        if (cell.sp === 'frisbee') {
          target = frisbeeTarget(g, new Set([...cleared, ...cells]))
          if (target != null) cells.push(target)
        }
      }
      cells = cells.filter(x => !protect.has(x))
      activations.push({ r, c, sp: cell.sp, t: cell.t, cells: cells.map(x => rc(g, x)), target: target == null ? null : rc(g, target) })
      for (const x of cells) {
        if (!cleared.has(x)) { cleared.add(x); queue.push(x) }
      }
    }
    return activations
  }

  // ---------- один шаг: убрать, упасть, досыпать ----------
  function clearStep(g, cleared, spawns, combo, events, summary, reason) {
    const protect = new Set(spawns.map(s => s.k))
    protect.forEach(k => cleared.delete(k))
    const activations = expand(g, cleared, protect)
    activations.forEach(a => summary.specialsUsed.push(a.sp))

    const cells = []
    let tiles = 0
    for (const k of cleared) {
      const [r, c] = rc(g, k)
      const x = g.grid[r][c]
      if (!x) continue
      cells.push({ r, c, id: x.id, t: x.t, sp: x.sp })
      if (x.t != null) {
        g.collected[x.t] = (g.collected[x.t] || 0) + 1
        summary.collected[x.t] = (summary.collected[x.t] || 0) + 1
        const res = RESOURCE_OF[x.t]
        if (res) {
          g.resources[res] = (g.resources[res] || 0) + 1
          summary.resources[res] = (summary.resources[res] || 0) + 1
        }
        for (const goal of g.goals) if (goalHit(goal, x.t)) goal.have = Math.min(goal.need, goal.have + 1)
      }
      tiles++
      g.grid[r][c] = null
    }
    g.score += tiles * SCORE_PER_TILE * combo
    summary.cleared += tiles
    summary.combo = Math.max(summary.combo, combo)
    events.push({ type: 'clear', reason, combo, cells, activations })

    for (const s of spawns) {
      const [r, c] = rc(g, s.k)
      const cell = newCell(g, s.sp === 'ball' ? null : s.t, s.sp)
      g.grid[r][c] = cell
      summary.specialsMade.push(s.sp)
      events.push({ type: 'special', r, c, id: cell.id, t: cell.t, sp: s.sp })
    }
    gravityAndRefill(g, events)
  }

  function gravityAndRefill(g, events) {
    const falls = []
    for (let c = 0; c < g.cols; c++) {
      let write = g.rows - 1
      for (let r = g.rows - 1; r >= 0; r--) {
        const x = g.grid[r][c]
        if (!x) continue
        if (r !== write) {
          g.grid[write][c] = x
          g.grid[r][c] = null
          falls.push({ id: x.id, c, fromR: r, toR: write })
        }
        write--
      }
    }
    if (falls.length) events.push({ type: 'fall', moves: falls })
    const fresh = []
    for (let c = 0; c < g.cols; c++) {
      let empty = 0
      for (let r = 0; r < g.rows; r++) if (!g.grid[r][c]) empty++
      for (let r = empty - 1; r >= 0; r--) {
        const cell = newCell(g, randomType(g))
        g.grid[r][c] = cell
        fresh.push({ id: cell.id, r, c, t: cell.t, fromR: r - empty }) // fromR < 0: появляется над полем
      }
    }
    if (fresh.length) events.push({ type: 'refill', cells: fresh })
  }

  function resolveCascades(g, events, summary, swapKeys) {
    let combo = summary.combo
    for (let guard = 0; guard < 60; guard++) {
      const groups = findGroups(g)
      if (!groups.length) return
      combo++
      const cleared = new Set()
      const spawns = []
      const info = []
      for (const gr of groups) {
        gr.cells.forEach(k => cleared.add(k))
        const sp = decideSpecial(gr)
        info.push({ t: gr.t, size: gr.cells.size, special: sp })
        if (sp) spawns.push({ k: spawnCell(g, gr, sp, combo === 1 ? swapKeys : []), sp, t: gr.t })
      }
      const before = events.length
      clearStep(g, cleared, spawns, combo, events, summary, 'match')
      events[before].groups = info
    }
  }

  // ---------- ход игрока ----------
  function play(g, r1, c1, r2, c2) {
    const none = reason => ({ valid: false, reason, events: [], status: g.status, movesLeft: g.movesLeft })
    if (g.status !== 'playing') return none('over')
    if (!isMoveValid(g, r1, c1, r2, c2)) {
      return cellAt(g, r1, c1) && cellAt(g, r2, c2) && Math.abs(r1 - r2) + Math.abs(c1 - c2) === 1
        ? { valid: false, reason: 'no-match', events: [{ type: 'swap-fail', a: [r1, c1], b: [r2, c2] }], status: g.status, movesLeft: g.movesLeft }
        : none('bad-cells')
    }
    const a0 = g.grid[r1][c1]
    const b0 = g.grid[r2][c2]
    g.movesLeft--
    const events = [{ type: 'swap', a: [r1, c1], b: [r2, c2], ids: [a0.id, b0.id] }]
    const summary = { collected: {}, resources: {}, combo: 0, specialsMade: [], specialsUsed: [], cleared: 0 }
    swapCells(g, r1, c1, r2, c2)
    const swapKeys = [key(g, r1, c1), key(g, r2, c2)]
    if (a0.sp || b0.sp) {
      // бустер сработает от обмена, даже без совпадения
      // после обмена a0 стоит в (r2,c2), b0 — в (r1,c1)
      const cleared = new Set()
      const bothBalls = a0.sp === 'ball' && b0.sp === 'ball'
      const balls = []
      if (a0.sp === 'ball') balls.push({ cell: a0, r: r2, c: c2, other: b0 })
      if (b0.sp === 'ball') balls.push({ cell: b0, r: r1, c: c1, other: a0 })
      if (balls.length) {
        for (const b of balls) {
          b.cell.sp = null // мячик срабатывает здесь, повторно в цепочке не нужен
          cleared.add(key(g, b.r, b.c))
          if (!bothBalls) allOfType(g, b.other.t).forEach(k => cleared.add(k))
        }
        if (bothBalls) for (let r = 0; r < g.rows; r++) for (let c = 0; c < g.cols; c++) cleared.add(key(g, r, c))
      } else {
        if (a0.sp) cleared.add(key(g, r2, c2))
        if (b0.sp) cleared.add(key(g, r1, c1))
      }
      clearStep(g, cleared, [], 1, events, summary, 'booster-swap')
    }
    resolveCascades(g, events, summary, swapKeys)
    finish(g, events, summary)
    return { valid: true, events, summary, status: g.status, movesLeft: g.movesLeft }
  }

  function finish(g, events, summary) {
    if (g.goals.every(x => x.have >= x.need)) g.status = 'won'
    else if (g.movesLeft <= 0) g.status = 'lost'
    if (g.status === 'playing' && !validMoves(g).length) {
      shuffle(g)
      events.push({ type: 'shuffle', cells: shuffleView(g) })
    }
    events.push({ type: 'status', status: g.status, movesLeft: g.movesLeft })
    summary.status = g.status
  }

  function shuffleView(g) {
    const out = []
    for (let r = 0; r < g.rows; r++) for (let c = 0; c < g.cols; c++) out.push({ id: g.grid[r][c].id, r, c })
    return out
  }

  // Перемешивает клетки так, чтобы не было готовых совпадений и остался хотя бы один ход.
  function shuffle(g) {
    const cells = []
    for (let r = 0; r < g.rows; r++) for (let c = 0; c < g.cols; c++) cells.push(g.grid[r][c])
    for (let attempt = 0; attempt < 100; attempt++) {
      for (let i = cells.length - 1; i > 0; i--) {
        const j = randInt(g, i + 1)
        const t = cells[i]
        cells[i] = cells[j]
        cells[j] = t
      }
      for (let r = 0; r < g.rows; r++) for (let c = 0; c < g.cols; c++) g.grid[r][c] = cells[r * g.cols + c]
      if (!findGroups(g).length && validMoves(g).length) return true
    }
    // запасной путь: новые обычные вкусняшки, бустеры остаются на местах
    for (let r = 0; r < g.rows; r++) for (let c = 0; c < g.cols; c++) {
      if (!g.grid[r][c].sp) g.grid[r][c].t = randomType(g)
    }
    for (let attempt = 0; attempt < 100 && (findGroups(g).length || !validMoves(g).length); attempt++) {
      for (let r = 0; r < g.rows; r++) for (let c = 0; c < g.cols; c++) if (!g.grid[r][c].sp) g.grid[r][c].t = randomType(g)
    }
    return true
  }

  const clone = g => JSON.parse(JSON.stringify(g))

  return Object.freeze({
    TREATS: Object.freeze(TREATS.slice()),
    TILE_IDS: Object.freeze(TILE_IDS.slice()),
    RESOURCES: Object.freeze(RESOURCES.slice()),
    RESOURCE_OF: Object.freeze(Object.assign({}, RESOURCE_OF)),
    createGame, play, validMoves, hint, isMoveValid, findGroups, shuffle, clone
  })
})
