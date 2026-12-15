'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const L = require('../life.js')

const T0 = Date.UTC(2026, 11, 15, 10)
const fresh = () => { const s = L.newGame(T0); s.items = {}; return s } // пустые станции, чтобы считать с нуля

test('deposit: еда и вода падают в запас по штуке на фишку', () => {
  const r = L.deposit(fresh(), { food: 3, water: 2 }, T0, 0)
  assert.equal(r.state.items.porridge, 3)
  assert.equal(r.state.items.water, 2)
  assert.equal(r.accepted.food, 3)
  assert.equal(r.coins, 0)
})

test('deposit: лишнее сверх лимита уходит в монеты, 4 фишки = монета', () => {
  let s = fresh()
  const before = s.coins
  const r = L.deposit(s, { water: 8 + 9 }, T0, 0)
  assert.equal(r.state.items.water, L.STOCK_CAP.water)
  assert.equal(r.over.water, 9)
  assert.equal(r.coins, 2)
  assert.equal(r.state.coins, before + 2)
  assert.equal(r.state.tileBank, 1)
})

test('deposit: пузыри копятся по 3, игрушки по 2, остаток переходит на следующий уровень', () => {
  let r = L.deposit(fresh(), { bubble: 2, toy: 1 }, T0, 0)
  assert.equal(r.state.items.shampoo || 0, 0)
  assert.equal(r.state.toyCharges, 0)
  r = L.deposit(r.state, { bubble: 2, toy: 3 }, T0, 0)
  assert.equal(r.state.items.shampoo, 1)
  assert.equal(r.state.bank.bubble, 1)
  assert.equal(r.state.toyCharges, 2)
  assert.equal(r.state.bank.toy, 0)
})

test('deposit: сердечки радуют сразу, звёзды копятся', () => {
  const s = fresh()
  s.needs.fun = 20
  const r = L.deposit(s, { heart: 2, star: 3 }, T0, 0)
  assert.ok(r.state.needs.fun > 20)
  assert.equal(r.state.stars, 3)
  assert.equal(r.accepted.heart, 2)
})

test('deposit: мусор во входе не ломает состояние', () => {
  const r = L.deposit(fresh(), { food: -5, water: NaN, bubble: 'a', toy: null, star: 1.9 }, T0, 0)
  assert.equal(r.state.items.porridge || 0, 0)
  assert.equal(r.state.stars, 1)
  const r2 = L.deposit(fresh(), null, T0, 0)
  assert.ok(r2.ok)
})

test('playToy: тратит зарядку и радует; без запаса отказ', () => {
  let s = fresh()
  s.needs.fun = 30
  assert.equal(L.playToy(s, T0, 0).reason, 'none')
  s.toyCharges = 2
  const r = L.playToy(s, T0, 0)
  assert.ok(r.ok)
  assert.equal(r.state.toyCharges, 1)
  assert.ok(r.state.needs.fun > 30)
})

test('сохранение с запасом читается обратно, view показывает stock', () => {
  const r = L.deposit(fresh(), { food: 2, bubble: 4, toy: 5, star: 2 }, T0, 0)
  const back = L.view(JSON.parse(JSON.stringify(r.state)), T0)
  assert.equal(back.stock.food, 2)
  assert.equal(back.stock.bubble, 1)
  assert.equal(back.stock.toy, 2)
  assert.equal(back.stars, 2)
  assert.equal(back.stockCap.toy, 5)
})
