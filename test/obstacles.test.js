'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')
const W = require('../world.js')
const man = JSON.parse(fs.readFileSync(path.join(__dirname, '../art/manifest.json'), 'utf8'))
W.configure(man.world)

const inRect = (o, p) => p.x > o.x0 + 1e-6 && p.x < o.x1 - 1e-6 && p.d > o.d0 + 1e-6 && p.d < o.d1 - 1e-6
const spotsOf = room => Object.keys(man.world.spots[room])
const STAGES = ['newborn', 'baby', 'puppy', 'adult']

test('места: стоят вне мебели (кроме лежанки и ванны) и целиком на экране у новорождённого', () => {
  const [lo, hi] = W.xLimits('newborn')
  for (const room of W.ROOMS) {
    for (const id of spotsOf(room)) {
      const s = man.world.spots[room][id]
      for (const o of W.OBSTACLES[room]) if (o.id !== id) assert.ok(!inRect(o, s), `${room}/${id} внутри ${o.id}`)
      assert.ok(s.x >= lo - 1e-9 && s.x <= hi + 1e-9, `${room}/${id}: x=${s.x} вне [${lo.toFixed(2)}, ${hi.toFixed(2)}]`)
    }
  }
})

test('пути между любыми местами комнаты не заходят в мебель', () => {
  for (const stage of STAGES) {
    for (const room of W.ROOMS) {
      for (const a of spotsOf(room)) {
        for (const b of spotsOf(room)) {
          if (a === b) continue
          const plan = W.walkPlan(W.place(room, a), W.place(room, b), stage, 'walk')
          for (let t = 0; t <= plan.dur; t += 40) {
            const p = W.posAt(plan, t)
            for (const o of W.OBSTACLES[room]) {
              if (o.id === b || o.id === a) continue // начало и конец могут быть внутри своей лежанки или ванны
              assert.ok(!inRect(o, p), `${stage} ${room}: ${a}→${b} заходит в ${o.id} при t=${t}: ${p.x.toFixed(2)},${p.d.toFixed(2)}`)
            }
          }
        }
      }
    }
  }
})

test('в лежанку и в ванну можно только по имени места', () => {
  const into = (room, id) => W.walkPlan({ room, x: 0.5, d: 0.92 }, W.place(room, id), 'newborn', 'walk')
  const bed = into('main', 'bed'), tub = into('bath', 'tub')
  assert.ok(inRect(W.OBSTACLES.main.find(o => o.id === 'bed'), W.posAt(bed, bed.dur + 1)))
  assert.ok(W.OBSTACLES.bath.find(o => o.id === 'tub').d0 <= W.posAt(tub, tub.dur + 1).d)
  // свободная точка в лежанке выталкивается наружу
  for (const [room, id] of [['main', 'bed'], ['bath', 'tub']]) {
    const o = W.OBSTACLES[room].find(q => q.id === id)
    const f = W.free(room, { x: (o.x0 + o.x1) / 2, d: (o.d0 + o.d1) / 2 }, 'newborn')
    assert.ok(!inRect(o, f), `${id}: свободная точка осталась внутри`)
  }
})

test('случайные прогулки: на экране и не в мебели', () => {
  let seed = 7
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  for (const stage of STAGES) {
    const [lo, hi] = W.xLimits(stage)
    for (const room of W.ROOMS) {
      for (let i = 0; i < 300; i++) {
        const p = W.roamPoint(room, rand, stage)
        assert.ok(p.x >= lo - 1e-9 && p.x <= hi + 1e-9, `${stage} ${room} x=${p.x}`)
        assert.ok(p.d >= W.MIN_D && p.d <= W.MAX_D)
        for (const o of W.OBSTACLES[room]) assert.ok(!inRect(o, p), `${stage} ${room}: прогулка в ${o.id}`)
      }
    }
  }
})

test('путь из комнаты в комнату обходит мебель по пути (кухня → ванна)', () => {
  const plan = W.walkPlan(W.place('kitchen', 'food-bowl'), W.place('bath', 'mat'), 'newborn', 'walk')
  for (let t = 0; t <= plan.dur; t += 40) {
    const p = W.posAt(plan, t)
    for (const o of W.OBSTACLES[p.room] || []) assert.ok(!inRect(o, p), `${p.room}: заходит в ${o.id}`)
  }
  assert.equal(W.posAt(plan, plan.dur + 1).room, 'bath')
})
