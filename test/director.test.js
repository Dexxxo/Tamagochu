'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const L = require('../life.js')
const D = require('../director.js')

const T0 = Date.UTC(2026, 11, 15, 12)
const mk = (needs, stock) => {
  const s = L.newGame(T0)
  s.items = {}
  Object.assign(s.needs, needs)
  if (stock) { if (stock.food) s.items.porridge = stock.food; if (stock.water) s.items.water = stock.water; if (stock.bubble) s.items.shampoo = stock.bubble; if (stock.toy) s.toyCharges = stock.toy }
  return L.view(s, T0)
}

test('голодный Тео с едой в запасе идёт к миске, без запаса не идёт', () => {
  assert.equal(D.errand(mk({ food: 30 }, { food: 2 })).kind, 'feed')
  assert.equal(D.errand(mk({ food: 30 }, {})), null)
})

test('сытый и напоенный ничего не делает', () => {
  assert.equal(D.errand(mk({ food: 80, water: 80, clean: 90, fun: 70 }, { food: 5, water: 5, bubble: 3, toy: 5 })), null)
})

test('из нескольких дел выбирается самое срочное', () => {
  const v = mk({ food: 45, water: 10, clean: 40, fun: 40 }, { food: 3, water: 3, bubble: 3, toy: 3 })
  assert.equal(D.errand(v).kind, 'drink')
})

test('купается при грязи и пене, играет при скуке и игрушках', () => {
  assert.equal(D.errand(mk({ clean: 20 }, { bubble: 1 })).kind, 'bath')
  assert.equal(D.errand(mk({ fun: 20 }, { toy: 1 })).kind, 'playToy')
})

test('спящий, больной и угасший ничего сам не делают', () => {
  const sleeping = mk({ food: 10 }, { food: 3 }); sleeping.sleeping = true
  assert.equal(D.errand(sleeping), null)
  const sick = mk({ food: 10 }, { food: 3 }); sick.sick = true
  assert.equal(D.errand(sick), null)
  const faded = mk({ food: 10 }, { food: 3 }); faded.faded = true
  assert.equal(D.errand(faded), null)
})

test('ready: ждёт паузу и свободного актора', () => {
  const idle = { kind: 'idle', script: [] }
  assert.equal(D.ready(T0, 0, idle), true)
  assert.equal(D.ready(T0 + 1000, T0, idle), false)
  assert.equal(D.ready(T0 + D.GAP_MS, T0, idle), true)
  assert.equal(D.ready(T0 + D.GAP_MS, T0, { kind: 'care', script: [] }), false)
  assert.equal(D.ready(T0 + D.GAP_MS, T0, { kind: 'idle', script: [1] }), false)
})

test('мусор на входе не ломает', () => {
  assert.equal(D.errand(null), null)
  assert.equal(D.errand({}), null)
  assert.equal(D.errand({ needs: [{ id: 'food', value: NaN }], stock: { food: 3 } }), null)
})
