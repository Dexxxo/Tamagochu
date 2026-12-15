'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const LV = require('../levels.js')
const M = require('../match3.js')

const rng = seed => { let s = seed >>> 0 || 1; return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296 }

test('цели берутся из двух самых низких потребностей', () => {
  const o = LV.make({ needs: { food: 80, water: 10, clean: 30, fun: 95 }, rand: rng(1) })
  assert.deepEqual(o.goals.map(g => g.resource).sort(), ['bubble', 'water'])
  const o2 = LV.make({ needs: [{ id: 'food', value: 5 }, { id: 'water', value: 90 }, { id: 'clean', value: 90 }, { id: 'fun', value: 40 }], rand: rng(2) })
  assert.deepEqual(o2.goals.map(g => g.resource).sort(), ['food', 'toy'])
})

test('набор из пяти разных фишек, каждая цель достижима, движок принимает уровень', () => {
  for (let seed = 1; seed <= 60; seed++) {
    const r = rng(seed)
    const needs = { food: r() * 100, water: r() * 100, clean: r() * 100, fun: r() * 100 }
    const o = LV.make({ needs, level: 1 + (seed % 12), rand: r })
    assert.equal(o.tiles.length, 5)
    assert.equal(new Set(o.tiles).size, 5)
    assert.equal(o.goals.length, 2)
    for (const g of o.goals) { assert.ok(g.need >= 5 && g.need <= 14); assert.ok(LV.tileOfGoal(o, g.resource), 'у цели есть фишка') }
    const g = M.createGame(o) // бросит, если что-то не так
    assert.equal(g.status, 'playing')
  }
})

test('чем ниже потребность, тем больше нужно собрать', () => {
  const low = LV.make({ needs: { food: 0, water: 0, clean: 100, fun: 100 }, rand: rng(3) })
  const high = LV.make({ needs: { food: 90, water: 90, clean: 100, fun: 100 }, rand: rng(3) })
  assert.ok(low.goals[0].need > high.goals[0].need)
})

test('пустые и кривые данные не ломают сборку', () => {
  assert.doesNotThrow(() => M.createGame(LV.make()))
  assert.doesNotThrow(() => M.createGame(LV.make({ needs: { food: NaN, water: -5, clean: 500 }, level: -3, rand: () => 0.999999 })))
})

test('простой бот по подсказкам выигрывает заметную часть уровней', () => {
  let won = 0, total = 40
  for (let seed = 1; seed <= total; seed++) {
    const r = rng(seed * 7)
    const o = LV.make({ needs: { food: 20 + r() * 40, water: 20 + r() * 40, clean: 50, fun: 50 }, level: 3, rand: r })
    const g = M.createGame(o)
    for (let i = 0; i < o.moves && g.status === 'playing'; i++) {
      const h = M.hint(g); if (!h) break
      const m = Array.isArray(h) ? h : [h.r1, h.c1, h.r2, h.c2]
      M.play(g, m[0], m[1], m[2], m[3])
    }
    if (g.status === 'won') won++
  }
  console.log('# бот выиграл', won, 'из', total)
  assert.ok(won >= total * 0.3, 'уровни проходимы: ' + won + '/' + total)
})
