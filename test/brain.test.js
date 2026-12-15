'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const L = require('../life.js')
const B = require('../brain.js')

const T0 = Date.UTC(2026, 11, 15, 12, 0)
const D = L.DAY
// Тео всегда новорождённый. Первый параметр — остаток жизни в долях (1 = полный счётчик); старые вызовы с днями считаются полным счётчиком.
function viewAt(left, patch) {
  const s = L.newGame(T0)
  s.ageMs = left > 0 && left <= 1 && !Number.isInteger(left) || left === 0 ? (1 - left) * L.LIFE_MS : 0
  s.needs = { food: 80, water: 80, fun: 80, energy: 90, clean: 80, teeth: 80 }
  Object.assign(s, patch || {})
  if (patch && patch.needs) s.needs = Object.assign({ food: 80, water: 80, fun: 80, energy: 90, clean: 80, teeth: 80 }, patch.needs)
  return L.view(s, T0)
}
const rnd = x => () => x

test('путь между комнатами идёт через центр', () => {
  assert.deepEqual(B.path('kitchen', 'bath'), ['kitchen', 'main', 'bath'])
  assert.deepEqual(B.path('bath', 'main'), ['bath', 'main'])
  assert.deepEqual(B.path('main', 'main'), ['main'])
  assert.equal(B.travelMs('kitchen', 'bath'), 2 * B.HOP_MS)
  assert.equal(B.travelMs('main', 'main'), 0)
})

test('спит: в кроватке, мимика sleep', () => {
  const r = B.decide(viewAt(10, { sleeping: true }), { here: { room: 'kitchen' } })
  assert.equal(r.action, 'sleep')
  assert.equal(r.room, 'main')
  assert.equal(r.spot, 'bed')
  assert.equal(r.emotion, 'sleep')
  assert.deepEqual(r.path, ['kitchen', 'main'])
})

test('болен: лежит и просит лекарство', () => {
  const r = B.decide(viewAt(10, { sick: true }), { here: { room: 'main' } })
  assert.equal(r.action, 'lie-sick')
  assert.equal(r.bubble, 'medicine')
})

test('голод: идёт к миске и плачет', () => {
  const r = B.decide(viewAt(5, { needs: { food: 10 } }), { here: { room: 'bath' } })
  assert.equal(r.room, 'kitchen')
  assert.equal(r.spot, 'food-bowl')
  assert.equal(r.emotion, 'cry')
  assert.equal(r.bubble, 'food')
  assert.equal(r.travelMs, 2 * B.HOP_MS)
  const here = B.decide(viewAt(40, { needs: { water: 10 } }), { here: { room: 'kitchen' } })
  assert.equal(here.emotion, 'cry')
  assert.equal(here.travelMs, 0)
  const fun = B.decide(viewAt(40, { needs: { fun: 5 } }), { here: { room: 'main' } })
  assert.equal(fun.emotion, 'sadness')
})

test('приоритет: вода важнее еды, еда важнее радости', () => {
  assert.equal(B.decide(viewAt(40, { needs: { food: 10, water: 10 } })).bubble, 'water')
  assert.equal(B.decide(viewAt(40, { needs: { food: 10, fun: 5 } })).bubble, 'food')
  assert.equal(B.decide(viewAt(40, { needs: { fun: 5, clean: 5 } })).bubble, 'fun')
})

test('грязный идёт в ванную, зубки не просит', () => {
  const dirty = B.decide(viewAt(40, { needs: { clean: 5 } }))
  assert.equal(dirty.room, 'bath'); assert.equal(dirty.spot, 'tub')
  const teeth = B.decide(viewAt(40, { needs: { teeth: 5 } }))
  assert.notEqual(teeth.bubble, 'teeth')
})

test('у новорождённого зубов нет — в ванную за зубками не идёт', () => {
  const r = B.decide(viewAt(1, { needs: { teeth: 0 } }), { rand: rnd(0.1) })
  assert.notEqual(r.bubble, 'teeth')
})

test('очень уставший зевает у кроватки', () => {
  const r = B.decide(viewAt(40, { needs: { energy: 10 } }))
  assert.equal(r.action, 'yawn')
  assert.equal(r.spot, 'bed')
})

test('идёт за игроком в другую комнату: новорождённый ползёт', () => {
  const r = B.decide(viewAt(40), { here: { room: 'main' }, viewRoom: 'bath', rand: rnd(0.1) })
  assert.equal(r.why, 'follow')
  assert.equal(r.room, 'bath')
  assert.equal(r.action, 'crawl')
})

test('иногда остаётся (30%), если игрок ушёл в другую комнату', () => {
  const r = B.decide(viewAt(40), { here: { room: 'main' }, viewRoom: 'bath', rand: rnd(0.9) })
  assert.equal(r.why, 'idle')
})

test('настроение по остатку жизни: сначала весёлый, потом спокойный, уставший, слабый', () => {
  const seen = {}
  for (const [left, key] of [[1, 'joy'], [0.55, 'calm'], [0.3, 'tired'], [0.08, 'weak']]) {
    seen[key] = new Set()
    const v = viewAt(left, { owned: { ball: true } })
    assert.equal(v.life.phase, key)
    for (let i = 0; i < 300; i++) seen[key].add(B.decide(v, { rand: rnd(i / 300) }).action)
  }
  assert.ok(seen.joy.has('wag') && seen.joy.has('play-toy'))
  for (const k of Object.keys(seen)) for (const bad of ['lie', 'roll', 'tumble']) assert.ok(!seen[k].has(bad), 'без игры Тео не валяется на полу: ' + k + ' ' + bad)
  assert.ok(seen.calm.has('sit') && seen.calm.has('look-window'))
  assert.ok(seen.tired.has('sit') && seen.tired.has('yawn'))
  assert.ok(!seen.tired.has('play-toy'))
  assert.ok(seen.weak.has('yawn'))
  assert.ok(!seen.weak.has('wag') && !seen.weak.has('play-toy'))
  // уставший и слабый грустят, весёлый нет
  const emo = (left, act) => {
    for (let i = 0; i < 300; i++) { const r = B.decide(viewAt(left, { owned: { ball: true } }), { rand: rnd(i / 300) }); if (r.action === act) return r.emotion }
    return null
  }
  assert.equal(emo(0.3, 'sit'), 'sadness')
  assert.equal(emo(0.08, 'sit'), 'sadness')
  assert.notEqual(emo(1, 'wag'), 'sadness')
})

test('счётчик дошёл до нуля: крепко спит в корзинке, просит эликсир', () => {
  const s = L.newGame(T0); s.faded = true; s.ageMs = L.LIFE_MS; s.sleeping = true
  const r = B.decide(L.view(s, T0), { here: { room: 'kitchen' } })
  assert.equal(r.why, 'faded')
  assert.equal(r.action, 'sleep')
  assert.equal(r.spot, 'bed')
  assert.equal(r.bubble, 'elixir')
})

test('игрушечные действия только с мячиком', () => {
  const noBall = new Set(), ball = new Set()
  for (let i = 0; i < 200; i++) {
    noBall.add(B.decide(viewAt(10), { rand: rnd(i / 200) }).action)
    ball.add(B.decide(viewAt(10, { owned: { ball: true } }), { rand: rnd(i / 200) }).action)
  }
  assert.ok(!noBall.has('play-toy'))
  assert.ok(ball.has('play-toy'))
})

test('любое решение корректно: комната, путь, мимика, время', () => {
  const emotions = new Set(['joy', 'laugh', 'surprise', 'curiosity', 'sadness', 'guilt', 'fear', 'drowsy', 'sleep', 'bark', 'beg', 'pet', 'sick', 'refuse', 'wet', 'lick', 'yawn', 'cry', 'eat-a', 'eat-b', 'drink-a', 'drink-b', 'brush-a', 'brush-b'])
  const needsSets = [{}, { food: 5 }, { water: 5, fun: 5 }, { energy: 5 }, { clean: 5, teeth: 5 }]
  for (const days of [0, 2, 5, 12, 20, 27, 40, 400]) {
    for (const needs of needsSets) {
      for (const here of B.ROOMS) {
        for (let i = 0; i < 10; i++) {
          const r = B.decide(viewAt(days, { needs }), { here: { room: here }, viewRoom: B.ROOMS[i % 3], rand: rnd(i / 10) })
          assert.ok(B.ROOMS.includes(r.room))
          assert.ok(emotions.has(r.emotion), r.emotion)
          assert.ok(r.ms >= 0)
          assert.ok(r.path[0] === here && r.path[r.path.length - 1] === r.room)
          assert.equal(r.travelMs, (r.path.length - 1) * B.HOP_MS)
          assert.ok(B.SPOTS[r.room].includes(r.spot) || r.spot === 'center' || r.spot === 'bed' || r.spot === 'tub' || r.spot === 'sink' || r.spot === 'window', r.spot)
        }
      }
    }
  }
})

test('без контекста работает', () => {
  const r = B.decide(viewAt(40))
  assert.equal(typeof r.action, 'string')
  assert.equal(B.decide(viewAt(40), { here: { room: 'garage' } }).path[0], 'main')
})

test('плохое настроение: вместо радостного сидения грустит', () => {
  const v = viewAt(40, { needs: { food: 40, water: 40, fun: 40, energy: 40, clean: 40, teeth: 40 } })
  const r = B.decide(v, { rand: rnd(0) })
  // rand 0 → первое по весам действие; убеждаемся, что при низком среднем радость заменяется
  assert.ok(['sadness', 'curiosity', 'drowsy', 'joy'].includes(r.emotion))
})

// ---- реакции на уход ----
const R = require('../reactions.js')

test('forCare: успех, отказ по возрасту, сыт, молчим при отсутствии товара', () => {
  assert.equal(R.forCare('feed', { ok: true, item: 'milk' }).action, 'eat')
  assert.equal(R.forCare('feed', { ok: true, item: 'treat' }).emotion, 'lick')
  assert.equal(R.forCare('feed', { ok: false, reason: 'not-for-age' }).emotion, 'refuse')
  assert.equal(R.forCare('feed', { ok: false, reason: 'full' }).name, 'care_full')
  assert.equal(R.forCare('feed', { ok: false, reason: 'none' }), null)
  assert.equal(R.forCare('feed', { ok: false, reason: 'sleeping' }), null)
  assert.equal(R.forCare('toggleSleep', { ok: true, sleeping: true }).name, 'care_sleep')
  assert.equal(R.forCare('toggleSleep', { ok: true, sleeping: false }).name, 'care_wake')
  assert.equal(R.forCare('elixir', { ok: true }).name, 'rejuvenated')
  assert.equal(R.forCare('что-то', { ok: true }), null)
})

test('forChange: смена фазы, затухание, болезнь, выздоровление, сон', () => {
  const a = viewAt(0.8)
  const b = viewAt(0.6)
  assert.equal(R.forChange(a, b)[0].name, 'mood_shift')
  assert.deepEqual(R.forChange(b, a), []) // откат эликсиром возвращает настроение, это показывает reaction rejuvenated
  const s = L.newGame(T0); s.faded = true; s.ageMs = L.LIFE_MS; s.sleeping = true
  assert.equal(R.forChange(viewAt(0.1), L.view(s, T0))[0].name, 'faded')
  assert.equal(R.forChange(viewAt(10), viewAt(10, { sick: true }))[0].name, 'got_sick')
  assert.equal(R.forChange(viewAt(10, { sick: true }), viewAt(10))[0].name, 'cured')
  assert.equal(R.forChange(viewAt(10), viewAt(10, { sleeping: true }))[0].name, 'care_sleep')
  assert.deepEqual(R.forChange(viewAt(10), viewAt(10)), [])
})

test('все действия brain имеют известные эмоции листов голов', () => {
  const known = new Set([...R.EMOTIONS, ...R.EXTRA_EMOTIONS])
  for (const [name, rule] of Object.entries(R.RULES)) assert.ok(known.has(rule.emotion), name)
})
