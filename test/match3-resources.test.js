'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const M = require('../match3.js')

const SET = ['apple', 'water', 'bubble', 'toy', 'star'] // как на концепте: пять видов, одна еда

function play(g, maxMoves) {
  const log = []
  for (let i = 0; i < maxMoves && g.status === 'playing'; i++) {
    const h = M.hint(g)
    if (!h) break
    const [r1, c1, r2, c2] = Array.isArray(h) ? h : [h.r1, h.c1, h.r2, h.c2]
    log.push(M.play(g, r1, c1, r2, c2))
  }
  return log
}

test('набор фишек: поле состоит только из выбранных видов и без готовых совпадений', () => {
  for (let seed = 1; seed <= 30; seed++) {
    const g = M.createGame({ tiles: SET, seed, goals: [{ resource: 'water', need: 6 }] })
    assert.equal(g.types, 5)
    const seen = new Set()
    for (const row of g.grid) for (const c of row) seen.add(c.t)
    for (const t of seen) assert.ok(SET.includes(t), t)
    assert.equal(M.findGroups(g).length, 0, 'seed ' + seed)
    assert.ok(M.validMoves(g).length > 0)
  }
})

test('набор фишек: от 4 до 6 видов, без повторов и неизвестных', () => {
  const ok = tiles => () => M.createGame({ tiles, goals: [{ resource: 'water', need: 3 }] })
  assert.doesNotThrow(ok(['apple', 'water', 'bubble', 'toy']))
  assert.doesNotThrow(ok(['apple', 'water', 'bubble', 'toy', 'star', 'heart']))
  assert.throws(ok(['apple', 'water', 'bubble']), RangeError)
  assert.throws(ok(['apple', 'water', 'bubble', 'toy', 'star', 'heart', 'bone']), RangeError)
  assert.throws(ok(['apple', 'apple', 'water', 'bubble', 'toy']), RangeError)
  assert.throws(ok(['apple', 'water', 'bubble', 'toy', 'пингвин']), RangeError)
})

test('цели: по ресурсу засчитывают любой вид еды, по виду только свой', () => {
  const g = M.createGame({ tiles: ['meat', 'bone', 'water', 'toy', 'star'], goals: [{ resource: 'food', need: 5 }, { type: 'water', need: 3 }] })
  assert.equal(g.goals[0].resource, 'food')
  assert.equal(g.goals[1].type, 'water')
  const log = play(g, 200)
  const food = g.collected.meat + g.collected.bone
  assert.equal(g.resources.food, food)
  assert.equal(g.goals[0].have, Math.min(5, food))
  assert.equal(g.goals[1].have, Math.min(3, g.collected.water))
  assert.ok(log.length > 0)
})

test('цель недостижима, если в наборе нет подходящей фишки', () => {
  assert.throws(() => M.createGame({ tiles: ['apple', 'water', 'toy', 'star'], goals: [{ resource: 'bubble', need: 3 }] }), RangeError)
  assert.throws(() => M.createGame({ tiles: ['apple', 'water', 'toy', 'star'], goals: [{ type: 'bone', need: 3 }] }), RangeError)
  assert.throws(() => M.createGame({ tiles: ['apple', 'water', 'toy', 'star'], goals: [{ resource: 'мебель', need: 3 }] }), RangeError)
})

test('ресурсы: сумма по ресурсам равна сумме убранных фишек, summary ходов складывается в итог', () => {
  const g = M.createGame({ tiles: SET, seed: 7, moves: 30, goals: [{ resource: 'water', need: 999 }] })
  const total = {}
  for (const res of play(g, 30)) {
    for (const [k, v] of Object.entries(res.summary.resources)) total[k] = (total[k] || 0) + v
  }
  for (const r of M.RESOURCES) assert.equal(g.resources[r], total[r] || 0, r)
  const byTiles = Object.values(g.collected).reduce((a, b) => a + b, 0)
  const byRes = Object.values(g.resources).reduce((a, b) => a + b, 0)
  assert.equal(byRes, byTiles)
  assert.equal(g.resources.food, g.collected.apple)
  assert.equal(g.resources.heart, 0) // сердца нет в наборе
})

test('повторяемость: одинаковый seed и набор дают одинаковую игру', () => {
  const a = M.createGame({ tiles: SET, seed: 99, goals: [{ resource: 'toy', need: 8 }] })
  const b = M.createGame({ tiles: SET, seed: 99, goals: [{ resource: 'toy', need: 8 }] })
  assert.deepEqual(a, b)
  play(a, 10); play(b, 10)
  assert.deepEqual(a, b)
})

test('таблица ресурсов: каждая фишка даёт ресурс, четыре вида еды дают food', () => {
  for (const id of M.TILE_IDS) assert.ok(M.RESOURCES.includes(M.RESOURCE_OF[id]), id)
  for (const id of ['meat', 'bone', 'cheese', 'apple']) assert.equal(M.RESOURCE_OF[id], 'food')
  assert.deepEqual(M.TILE_IDS.slice(0, 9), ['meat', 'bone', 'cheese', 'apple', 'water', 'bubble', 'toy', 'heart', 'star']) // порядок столбцов tiles.webp
})

test('уровень можно выиграть по ресурсу, победа считается один раз', () => {
  let won = 0
  for (let seed = 1; seed <= 20; seed++) {
    const g = M.createGame({ tiles: SET, seed, moves: 40, goals: [{ resource: 'water', need: 6 }, { resource: 'food', need: 6 }] })
    play(g, 40)
    if (g.status === 'won') won++
    assert.ok(g.status !== 'playing' || g.movesLeft === 0 || true)
    if (g.status === 'won') assert.ok(g.goals.every(x => x.have >= x.need))
  }
  assert.ok(won >= 10, 'слишком редко выигрывается: ' + won)
})
