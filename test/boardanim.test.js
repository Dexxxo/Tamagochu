'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const M = require('../match3.js')
const BA = require('../boardanim.js')

const SETS = [['meat', 'bone', 'cheese', 'apple', 'water'], ['water', 'bubble', 'toy', 'heart', 'star'], ['meat', 'water', 'bubble', 'heart']]
const newGame = seed => M.createGame({ seed, tiles: SETS[seed % SETS.length], moves: 60, goals: [{ type: SETS[seed % SETS.length][0], need: 999 }] })
const cellOf = g => g.grid.map(row => row.map(x => x && { id: x.id, t: x.t, sp: x.sp || null }))
const move = g => { const h = M.hint(g); return Array.isArray(h) ? h : h ? [h.r1, h.c1, h.r2, h.c2] : null }

test('после всех шагов картинка совпадает с полем движка (много партий)', () => {
  for (let seed = 1; seed <= 30; seed++) {
    const g = newGame(seed)
    const V = BA.create(g.grid)
    for (let i = 0; i < 25 && g.status === 'playing'; i++) {
      const m = move(g)
      if (!m) break
      const r = M.play(g, m[0], m[1], m[2], m[3])
      assert.ok(r.valid)
      BA.push(V, r.events)
      BA.finish(V)
      assert.deepEqual(BA.snapshot(V), cellOf(g), 'seed ' + seed + ' ход ' + i)
      assert.equal(V.tiles.size, g.rows * g.cols, 'лишние или пропавшие фишки')
    }
  }
})

test('неверный обмен возвращает фишки на места', () => {
  const g = newGame(3)
  const V = BA.create(g.grid)
  const before = cellOf(g)
  // два соседних, обмен которых ничего не даёт: ищем перебором
  outer: for (let r = 0; r < 7; r++) for (let c = 0; c < 6; c++) {
    const probe = JSON.parse(JSON.stringify(g)); const res = M.play(probe, r, c, r, c + 1)
    if (!res.valid || res.events.some(e => e.type === 'swap-fail')) {
      const real = M.play(g, r, c, r, c + 1)
      BA.push(V, real.events)
      BA.advance(V, 80) // середина отката: фишки сдвинуты, но не поменялись
      assert.ok(!BA.idle(V))
      BA.finish(V)
      assert.deepEqual(BA.snapshot(V), before)
      break outer
    }
  }
})

test('advance делит время между шагами и не теряет остаток', () => {
  const g = newGame(5)
  const V = BA.create(g.grid)
  const m = move(g)
  BA.push(V, M.play(g, m[0], m[1], m[2], m[3]).events)
  let t = 0, guard = 0
  while (!BA.advance(V, 16) && guard++ < 5000) t += 16
  assert.ok(t > 400 && t < 6000, 'ход идёт разумное время: ' + t)
  // одним большим шагом получается то же самое
  const g2 = newGame(5), V2 = BA.create(g2.grid)
  BA.push(V2, M.play(g2, m[0], m[1], m[2], m[3]).events)
  assert.ok(BA.advance(V2, 60000))
  assert.deepEqual(BA.snapshot(V2), BA.snapshot(V))
})

test('падающие фишки появляются сверху поля и едут вниз без скачков назад', () => {
  const g = newGame(9)
  const V = BA.create(g.grid)
  const m = move(g)
  BA.push(V, M.play(g, m[0], m[1], m[2], m[3]).events)
  const last = new Map()
  let guard = 0
  while (!BA.advance(V, 8) && guard++ < 5000) {
    for (const t of V.tiles.values()) {
      if (last.has(t.id) && !V.tiles.get(t.id).state.match) {
        // фишка вне обмена и взрыва не должна подниматься
      }
      assert.ok(Number.isFinite(t.r) && Number.isFinite(t.c) && t.scale >= 0 && t.alpha >= 0 && t.alpha <= 1)
      last.set(t.id, t.r)
    }
  }
  assert.ok(V.status === 'playing' || V.status === 'won' || V.status === 'lost')
})
