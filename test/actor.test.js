'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const L = require('../life.js')
const B = require('../brain.js')
const W = require('../world.js')
const P = require('../pose.js')
const A = require('../actor.js')
const R = require('../reactions.js')

const T0 = Date.UTC(2026, 11, 15, 12, 0)
const D = L.DAY
const seq = (...v) => { let i = 0; return () => v[i++ % v.length] }
const lcg = seed => () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296 }

function mk(_days, patch) { // первый параметр остался от времён со взрослением: Тео всегда новорождённый
  const s = L.newGame(T0)
  s.ageMs = 0
  s.needs = { food: 80, water: 80, fun: 80, energy: 90, clean: 80, teeth: 80 }
  if (patch) {
    const { needs, ...rest } = patch
    Object.assign(s, rest)
    if (needs) Object.assign(s.needs, needs)
  }
  return s
}
const vw = (s, now) => L.view(s, now == null ? T0 : now)

// ---------- world ----------
test('world: путь внутри комнаты и через проёмы', () => {
  const [lo, hi] = W.xLimits('adult')
  const p = W.walkPlan({ room: 'main', x: lo, d: 0.9 }, { room: 'main', x: hi, d: 0.9 }, 'adult', 'walk')
  assert.equal(p.gait, 'walk')
  assert.ok(Math.abs(p.dur - ((hi - lo) / 0.28) * 1000) < 5)
  assert.equal(W.posAt(p, 0).x, lo)
  assert.ok(Math.abs(W.posAt(p, p.dur / 2).x - (lo + hi) / 2) < 0.01)
  assert.equal(W.posAt(p, p.dur + 5).done, true)
  const far = W.walkPlan({ room: 'kitchen', x: 0.5, d: 0.8 }, { room: 'bath', x: 0.5, d: 0.8 }, 'adult', 'walk')
  const rooms = new Set(far.segs.map(s => s.room))
  assert.deepEqual([...rooms], ['kitchen', 'main', 'bath'])
  assert.equal(W.posAt(far, far.dur / 2).room, 'main')
  const back = W.walkPlan({ room: 'bath', x: 0.2, d: 0.8 }, { room: 'main', x: 0.5, d: 0.8 }, 'adult', 'run')
  assert.equal(back.segs[0].room, 'bath')
  assert.equal(W.posAt(back, 0).facing, 'left')
})

test('world: походка и скорость по возрасту', () => {
  const g = (st, m) => W.walkPlan({ room: 'main', x: 0, d: 0.7 }, { room: 'main', x: 1, d: 0.7 }, st, m)
  assert.equal(g('newborn', 'run').gait, 'crawl')
  assert.equal(g('baby', 'walk').gait, 'wobble-walk')
  assert.equal(g('puppy', 'run').gait, 'run')
  assert.equal(g('senior', 'run').gait, 'walk')
  assert.ok(g('newborn', 'walk').dur > g('baby', 'walk').dur)
  assert.ok(g('baby', 'walk').dur > g('puppy', 'walk').dur)
  assert.ok(g('adult', 'run').dur < g('adult', 'walk').dur)
  assert.ok(g('senior', 'walk').dur > g('adult', 'walk').dur)
})

test('world: все места есть, глубина и границы', () => {
  for (const room of W.ROOMS) {
    assert.ok(W.spot(room, 'center'))
    for (const s of Object.values(W.SPOTS[room])) {
      assert.ok(s.x >= 0 && s.x <= 1 && s.d >= W.MIN_D && s.d <= W.MAX_D, room)
    }
  }
  const p = W.place('main', { x: 5, d: -3 })
  assert.equal(p.x, 1); assert.equal(p.d, W.MIN_D)
  assert.throws(() => W.place('main', 'нет'), RangeError)
  assert.throws(() => W.walkPlan({ room: 'garage', x: 0, d: 0 }, { room: 'main', x: 0, d: 0 }, 'adult'), RangeError)
  assert.ok(W.depthScale(1) > W.depthScale(0))
  for (let i = 0; i < 50; i++) {
    const r = W.roamPoint('bath', Math.random)
    assert.ok(r.x >= 0 && r.x <= 1 && r.d >= W.MIN_D && r.d <= W.MAX_D)
  }
})

// ---------- pose ----------
test('pose: у каждого действия и каждой мимики есть поза', () => {
  const acts = new Set([...P.ACTIONS, ...B.ACTIONS, ...Object.values(R.RULES).map(r => r.action)])
  for (const a of acts) {
    for (const e of [...P.CORE_EMOTIONS, ...P.EXTRA_EMOTIONS]) {
      const p = P.pose(a, e, 'adult')
      assert.ok(p.head.sheet && p.head.cell === e, a + '/' + e)
      assert.ok(p.source === 'rig' || p.act, a)
    }
  }
  assert.throws(() => P.pose('летит', 'joy', 'adult'), RangeError)
  assert.throws(() => P.pose('idle', 'смешно', 'adult'), RangeError)
})

test('pose: эмоция меняет хвост, малышам хвостик-пенёк', () => {
  assert.equal(P.pose('sit-rig', 'joy', 'adult').tail, 'wag')
  // цельный лист sit со спокойной эмоцией, а при грусти играет сборка из деталей
  assert.equal(P.pose('sit', 'joy', 'adult').act, 'sit')
  assert.equal(P.pose('sit', 'joy', 'adult').fallback.tail, 'wag')
  assert.equal(P.pose('sit', 'sadness', 'adult').source, 'rig')
  assert.equal(P.pose('idle', 'fear', 'adult').tail, 'tucked')
  assert.equal(P.pose('idle', 'curiosity', 'baby').tailVariant, 'stub')
  assert.equal(P.pose('sleep', 'sleep', 'adult').act, 'sleep-curl')
  assert.equal(P.pose('crawl', 'curiosity', 'newborn').act, 'crawl')
  assert.equal(P.pose('eat', 'eat-a', 'adult').head.sheet, 'heads-extra')
})

// ---------- actor ----------
function run(actor, from, to, view, ctx, stepMs) {
  let a = actor
  const events = []
  for (let t = from; t <= to; t += stepMs || 250) {
    const r = A.advance(a, t, view, ctx)
    a = r.actor
    events.push(...r.events)
  }
  return { a, events }
}

test('actor: голодный идёт к миске и просит, малыш плачет', () => {
  const s = mk(5, { needs: { food: 10 } })
  const v = vw(s)
  const ctx = { rand: lcg(1), viewRoom: 'main' }
  const { a, events } = run(A.create(T0), T0, T0 + 40000, v, ctx)
  assert.equal(a.room, 'kitchen')
  const f = A.frame(a, T0 + 40000, v)
  assert.equal(f.action, 'ask')
  assert.equal(f.emotion, 'cry')
  assert.equal(f.bubble, 'food')
  assert.ok(events.some(e => e.type === 'walk' && e.to === 'kitchen'))
  const spot = W.spot('kitchen', 'food-bowl')
  assert.ok(Math.abs(f.x - spot.x) < 0.01)
})

test('actor: кормление: идёт к миске, миска наполняется и пустеет, потом лижется', () => {
  const s = mk(10, { needs: { food: 40 } }); s.items.porridge = 2
  const r = L.feed(s, 'porridge', T0)
  assert.equal(r.ok, true)
  const v = vw(r.state)
  const ctx = { rand: lcg(2), viewRoom: 'main' }
  let out = A.onCare(A.create(T0), 'feed', r, T0, v, ctx)
  let a = out.actor
  const events = [...out.events]
  for (let t = T0 + 250; t <= T0 + 70000; t += 250) { const x = A.advance(a, t, v, ctx); a = x.actor; events.push(...x.events) }
  const props = events.filter(e => e.type === 'prop' && e.id === 'food-bowl').map(e => e.state)
  assert.deepEqual(props, ['full', 'half', 'empty'])
  assert.ok(events.some(e => e.type === 'fx' && e.name === 'crumbs'))
  assert.ok(events.some(e => e.type === 'sound' && e.name === 'crunch'))
  assert.equal(a.props['food-bowl'], 'empty')
})

test('actor: нет товара или спит — ничего не рисуем', () => {
  const s = mk(10)
  const none = L.feed(s, 'treat', T0)
  assert.equal(none.reason, 'none')
  const a = A.create(T0)
  const out = A.onCare(a, 'feed', none, T0, vw(s), { rand: lcg(1) })
  assert.equal(out.actor, a)
  assert.deepEqual(out.events, [])
})

test('actor: купание: вода, пена, отряхивание, мокрый, потом сохнет', () => {
  const s = mk(10, { needs: { clean: 10 } }); s.items.shampoo = 1
  const res = L.bath(s, T0)
  const v = vw(res.state)
  const ctx = { rand: lcg(4) }
  const out = A.onCare(A.create(T0), 'bath', res, T0, v, ctx)
  let a = out.actor
  const events = [...out.events]
  const seen = new Set()
  let wetSeen = false
  const bathRooms = new Set()
  for (let t = T0 + 100; t <= T0 + 70000; t += 100) {
    const x = A.advance(a, t, v, ctx); a = x.actor; events.push(...x.events)
    const f = A.frame(a, t, v)
    seen.add(f.action)
    if (f.action === 'bath') bathRooms.add(f.room)
    if (f.wet) wetSeen = true
  }
  assert.ok(seen.has('bath') && seen.has('shake'))
  assert.deepEqual(events.filter(e => e.type === 'prop' && e.id === 'tub').map(e => e.state), ['water', 'foam', 'empty'])
  assert.ok(wetSeen)
  assert.deepEqual([...bathRooms], ['bath'])
  const later = A.advance(a, T0 + 700000, v, ctx).actor
  assert.equal(A.frame(later, T0 + 700000, v).wet, false)
})

test('actor: уложили спать: идёт к кровати, ложится, спит и остаётся спать', () => {
  let s = mk(10, { needs: { energy: 30 } })
  const res = L.toggleSleep(s, T0)
  assert.equal(res.sleeping, true)
  const v = vw(res.state)
  const ctx = { rand: lcg(5) }
  let out = A.onCare(A.create(T0), 'toggleSleep', res, T0, v, ctx)
  let a = out.actor
  for (let t = T0; t <= T0 + 60000; t += 250) a = A.advance(a, t, v, ctx).actor
  const f = A.frame(a, T0 + 60000, v)
  assert.equal(f.action, 'sleep')
  assert.equal(f.sleeping, true)
  assert.equal(f.blink, false)
  assert.equal(f.room, 'main')
  assert.equal(f.pose.act, 'sleep-curl')
})

test('actor: проснулся сам (силы выросли): зевает и потягивается', () => {
  let s = mk(10, { sleeping: true, needs: { energy: 30 } })
  const vs = vw(s)
  const ctx = { rand: lcg(6) }
  let a = A.create(T0)
  for (let t = T0; t <= T0 + 30000; t += 250) a = A.advance(a, t, vs, ctx).actor
  assert.equal(A.frame(a, T0 + 30000, vs).action, 'sleep')
  const awake = vw(L.normalize(Object.assign({}, s, { sleeping: false, needs: Object.assign({}, s.needs, { energy: 90 }) }), T0))
  const acts = new Set()
  for (let t = T0 + 30000; t <= T0 + 45000; t += 250) { a = A.advance(a, t, awake, ctx).actor; acts.add(A.frame(a, t, awake).action) }
  assert.ok(acts.has('yawn') && acts.has('stretch'))
  assert.ok(!acts.has('sleep') || acts.size > 2)
})

test('actor: болен — лежит в кроватке, даже если что-то хочется', () => {
  const s = mk(10, { sick: true, needs: { food: 5 } })
  const v = vw(s)
  let a = A.create(T0)
  for (let t = T0; t <= T0 + 30000; t += 250) a = A.advance(a, t, v, { rand: lcg(7) }).actor
  const f = A.frame(a, T0 + 30000, v)
  assert.equal(f.action, 'lie-sick')
  assert.equal(f.emotion, 'sick')
  assert.equal(f.room, 'main')
})

test('actor: срочное прерывает дела: заиграл и вдруг стал голодным', () => {
  let s = mk(40)
  const ctx = { rand: lcg(8), viewRoom: 'main' }
  let a = A.create(T0)
  const ok = vw(s)
  for (let t = T0; t <= T0 + 3000; t += 250) a = A.advance(a, t, ok, ctx).actor
  const hungry = vw(mk(40, { needs: { food: 5 } }))
  a = A.advance(a, T0 + 3250, hungry, ctx).actor
  for (let t = T0 + 3500; t <= T0 + 20000; t += 250) a = A.advance(a, t, hungry, ctx).actor
  assert.equal(a.room, 'kitchen')
  assert.equal(A.frame(a, T0 + 20000, hungry).action, 'ask')
})

test('actor: идёт за игроком, привязанный чаще', () => {
  const s = mk(40, { bond: 90 })
  let follows = 0
  for (let i = 0; i < 20; i++) {
    let a = A.create(T0 + i, { seed: i })
    const v = vw(s)
    a = A.advance(a, T0 + i, v, { rand: lcg(100 + i), viewRoom: 'bath' }).actor
    for (let t = T0 + i; t <= T0 + i + 45000; t += 250) a = A.advance(a, t, v, { rand: lcg(100 + i), viewRoom: 'bath' }).actor
    if (a.room === 'bath') follows++
  }
  assert.ok(follows >= 8, 'follows=' + follows)
})

test('actor: радостно встречает после долгого перерыва, но один раз', () => {
  let s = L.tick(mk(40), T0 + 6 * L.HOUR)
  s = Object.assign({}, s, { needs: Object.assign({}, s.needs, { food: 80, water: 80, fun: 80, clean: 80 }) })
  const now = T0 + 6 * L.HOUR
  const v = vw(s, now)
  assert.ok(v.away && v.away.ms >= 6 * L.HOUR - 1)
  let a = A.create(now)
  const events = []
  const ctx = { rand: lcg(9) }
  for (let t = now; t <= now + 12000; t += 250) { const r = A.advance(a, t, v, ctx); a = r.actor; events.push(...r.events) }
  assert.equal(events.filter(e => e.type === 'greeted').length, 1)
  const acts = events.filter(e => e.type === 'fx').map(e => e.name)
  assert.ok(acts.includes('heart'))
  // после «greeted» UI сбрасывает перерыв и больше не встречает
  const s2 = L.greeted(s, now)
  assert.equal(vw(s2, now).away, null)
  const ev2 = []
  for (let t = now + 12000; t <= now + 60000; t += 250) { const r = A.advance(a, t, vw(s2, now), ctx); a = r.actor; ev2.push(...r.events) }
  assert.equal(ev2.filter(e => e.type === 'greeted').length, 0)
})

test('actor: грустно встречает, если его запустили', () => {
  let s = mk(40, { bond: 5, needs: { food: 20, water: 20, fun: 20, clean: 20 } })
  s.lastGapMs = 10 * L.HOUR; s.lastGapAt = T0
  const v = vw(s)
  let a = A.create(T0)
  const acts = new Set(), emos = new Set()
  const ctx = { rand: lcg(10) }
  for (let t = T0; t <= T0 + 8000; t += 250) { a = A.advance(a, t, v, ctx).actor; const f = A.frame(a, t, v); acts.add(f.action); emos.add(f.emotion) }
  assert.ok(emos.has('guilt'))
  assert.ok(!acts.has('jump'))
})

test('actor: касания: на Тео → pet; предметы → действия; пол → подзывает', () => {
  const s = mk(40)
  const v = vw(s)
  const ctx = { rand: lcg(11), viewRoom: 'main' }
  const a = A.create(T0)
  assert.equal(A.tap(a, { kind: 'teo' }, T0, v, ctx).want, 'pet')
  assert.equal(A.tap(a, { kind: 'prop', id: 'food-bowl' }, T0, v, ctx).want, 'feed')
  assert.equal(A.tap(a, { kind: 'prop', id: 'water-bowl' }, T0, v, ctx).want, 'drink')
  assert.equal(A.tap(a, { kind: 'prop', id: 'tub' }, T0, v, ctx).want, 'bath')
  assert.equal(A.tap(a, { kind: 'prop', id: 'sink' }, T0, v, ctx).want, 'brush')
  assert.equal(A.tap(a, { kind: 'prop', id: 'bed' }, T0, v, ctx).want, 'toggleSleep')
  assert.equal(A.tap(a, { kind: 'prop', id: 'phone' }, T0, v, ctx).want, 'play')
  assert.equal(A.tap(a, { kind: 'prop', id: 'bag' }, T0, v, ctx).want, 'shop')
  assert.equal(A.tap(a, { kind: 'prop', id: 'нет-такого' }, T0, v, ctx).want, null)
  const vs = vw(mk(40, { sleeping: true, needs: { energy: 20 } }))
  assert.equal(A.tap(a, { kind: 'teo' }, T0, vs, ctx).want, null)
  const call = A.tap(a, { kind: 'floor', room: 'main', x: 0.9, d: 0.9 }, T0, v, ctx)
  let b = call.actor
  let arrived = A.frame(b, T0, v)
  for (let t = T0; t <= T0 + 20000; t += 100) { // новорождённый ползёт, поэтому ждём прихода
    b = A.advance(b, t, v, ctx).actor
    arrived = A.frame(b, t, v)
    if (arrived.action === 'wag') break
  }
  const hiX = W.xLimits('newborn')[1] // точка на полу подтягивается на экран, тело не уходит за край
  assert.ok(Math.abs(arrived.x - hiX) < 0.02 && Math.abs(arrived.d - 0.9) < 0.02, JSON.stringify([arrived.x, arrived.d, hiX]))
  assert.equal(arrived.action, 'wag')
  assert.equal(A.tap(a, { kind: 'floor', room: 'main', x: 0.9, d: 0.9 }, T0, vs, ctx).actor, a)
})

test('actor: мячик: приносит игрушку и кладёт у игрока', () => {
  const s = mk(40); s.owned.ball = true
  const v = vw(s)
  const ctx = { rand: lcg(12), viewRoom: 'main' }
  const out = A.tap(A.create(T0), { kind: 'prop', id: 'toy-basket' }, T0, v, ctx)
  let a = out.actor
  let carried = false
  for (let t = T0; t <= T0 + 15000; t += 100) { a = A.advance(a, t, v, ctx).actor; if (A.frame(a, t, v).carry === 'ball') carried = true }
  assert.ok(carried)
  assert.equal(a.ball.carried, false)
  assert.ok(Math.abs(a.ball.x - 0.5) < 0.12)
})

test('actor: без мячика игрушечных дел нет', () => {
  const v = vw(mk(10))
  const seen = new Set()
  for (let i = 0; i < 40; i++) {
    let a = A.create(T0, { seed: i })
    for (let t = T0; t <= T0 + 6000; t += 250) a = A.advance(a, t, v, { rand: lcg(i + 50), viewRoom: 'main' }).actor
    seen.add(A.frame(a, T0 + 6000, v).action)
  }
  assert.ok(!seen.has('play-toy') && !seen.has('bring-toy'))
})

test('actor: долго не вызывали advance — не проигрываем накопленное, а продолжаем с «сейчас»', () => {
  const v = vw(mk(40))
  const ctx = { rand: lcg(13), viewRoom: 'main' }
  let a = A.create(T0)
  a = A.advance(a, T0, v, ctx).actor
  const r = A.advance(a, T0 + 3 * 3600000, v, ctx)
  assert.ok(r.events.length < 40)
  assert.ok(r.actor.stepEnd >= T0 + 3 * 3600000)
})

test('actor: время назад не ломает', () => {
  const v = vw(mk(40))
  const ctx = { rand: lcg(14), viewRoom: 'main' }
  let a = A.advance(A.create(T0), T0 + 50000, v, ctx).actor
  a = A.advance(a, T0 - 50000, v, ctx).actor
  const f = A.frame(a, T0 - 50000, v)
  assert.ok(f.x >= 0 && f.x <= 1 && f.d >= 0 && f.d <= 1)
})

test('actor: advance не меняет исходный объект', () => {
  const v = vw(mk(40))
  const a = A.create(T0)
  const copy = JSON.stringify(a)
  A.advance(a, T0 + 5000, v, { rand: lcg(1) })
  assert.equal(JSON.stringify(a), copy)
})

test('actor: все возрасты в любой ситуации живут без ошибок 5 минут, кадры корректны', () => {
  const situations = [{}, { needs: { food: 5 } }, { needs: { water: 5, fun: 5 } }, { needs: { clean: 5, teeth: 5 } }, { needs: { energy: 5 } }, { sleeping: true, needs: { energy: 30 } }, { sick: true }]
  const emotions = new Set([...P.CORE_EMOTIONS, ...P.EXTRA_EMOTIONS])
  for (const days of [0.5, 5, 12, 20, 27, 40, 400]) {
    for (const sit of situations) {
      const s = mk(days, sit); s.owned.ball = true
      const v = vw(s)
      for (const seed of [1, 2]) {
        const ctx = { rand: lcg(seed * 31 + Math.floor(days)), viewRoom: W.ROOMS[seed % 3] }
        let a = A.create(T0, { seed })
        for (let t = T0; t <= T0 + 300000; t += 500) {
          a = A.advance(a, t, v, ctx).actor
          const f = A.frame(a, t, v)
          assert.ok(W.ROOMS.includes(f.room))
          assert.ok(f.x >= -1e-9 && f.x <= 1 + 1e-9 && f.d >= 0 && f.d <= 1, 'pos')
          assert.ok(emotions.has(f.emotion), f.emotion)
          assert.ok(f.pose.head)
          assert.ok(f.breath >= 0 && f.breath <= 1)
        }
      }
    }
  }
})

test('actor: scene: кровать, ночь, лампа', () => {
  const night = Date.UTC(2026, 11, 15, 23, 0)
  const sc = A.scene(vw(mk(1)), night, 0)
  assert.equal(sc.bed, 'basket'); assert.equal(sc.night, true); assert.equal(sc.lamp, 'on'); assert.equal(sc.window, 'night')
  const p = mk(40); p.owned.pillow = true
  assert.equal(A.scene(vw(p), T0, 0).bed, 'dog-pillow')
  assert.equal(A.scene(vw(mk(40)), T0, 0).bed, 'basket')
  assert.equal(A.scene(vw(mk(40, { sick: true })), T0, 0).tint, 'sick')
  assert.equal(A.scene(vw(mk(40, { needs: { fun: 5 } })), T0, 0).phone, 'glow')
})

test('life: привязанность растёт от ухода и падает от заброшенности', () => {
  let s = mk(10, { needs: { food: 40, energy: 100 } }); s.items.kibble = 3
  const b0 = s.bond
  s = L.feed(s, 'kibble', T0).state
  s = L.pet(s, T0 + 20000).state
  assert.ok(s.bond > b0)
  let bad = mk(10, { needs: { food: 5, water: 5, fun: 5, clean: 5 } })
  bad.bond = 60
  const after = L.tick(bad, T0 + 12 * L.HOUR)
  assert.ok(after.bond < 60)
  assert.ok(L.normalize({ bond: 999 }, T0).bond === 100)
  assert.equal(L.normalize({ bond: 'x' }, T0).bond, 50)
})

test('life: bestFood выбирает подходящее и дешёвое, затем вкусняшку', () => {
  const s = mk(10); s.items = { porridge: 1, treat: 1, milk: 1 }
  assert.equal(L.bestFood(s, T0), 'milk')
  s.items = { treat: 1, water: 2 }
  assert.equal(L.bestFood(s, T0), 'treat')
  const empty = mk(1); empty.items = {}
  assert.equal(L.bestFood(empty, T0), null)
  const nb = mk(1); nb.items = { milk: 2, meat: 1 }
  assert.equal(L.bestFood(nb, T0), 'milk')
})

test('world.configure: настоящие точки из manifest, мусор пропускается', () => {
  const before = W.spot('kitchen', 'food-bowl')
  const r = W.configure({
    doorD: 0.66,
    spots: { kitchen: { 'food-bowl': { x: 0.4, d: 0.9, face: 'left' }, 'bad': { x: 7, d: 0.9 } }, garage: { a: { x: 0.1, d: 0.7 } } },
    props: { 'food-bowl': { room: 'kitchen', x: 0.55, d: 0.9 }, 'oops': { room: 'moon', x: 0, d: 0 } }
  })
  assert.equal(r.applied, 3)
  assert.equal(r.rejected, 3)
  const s = W.spot('kitchen', 'food-bowl')
  assert.equal(s.x, 0.4); assert.equal(s.face, 'left'); assert.equal(s.look, before.look)
  assert.equal(W.DOOR_D, 0.66)
  assert.equal(W.PROPS['food-bowl'].x, 0.55)
  assert.equal(W.configure(null).rejected, 1)
  // вернуть как было, чтобы не влиять на другие тесты
  W.configure({ doorD: 0.7, spots: { kitchen: { 'food-bowl': { x: before.x, d: before.d, face: before.face } } }, props: { 'food-bowl': { room: 'kitchen', x: 0.62, d: 0.86 } } })
})

// ---------- интеграция с картинками Codex (если комплект возраста уже в art/) ----------
const fs = require('node:fs')
const path = require('node:path')
const manifestPath = path.join(__dirname, '..', 'art', 'manifest.json')

test('parts: имена деталей и эмоции существуют в comплекте', () => {
  assert.equal(P.parts(P.pose('walk', 'joy', 'adult'), 'adult', 0, 'walk').legFN, 'legF-step-forward')
  assert.equal(P.parts(P.pose('walk', 'joy', 'adult'), 'adult', 300, 'walk').legFN, 'legF-step-back')
  assert.equal(P.parts(P.pose('wag-rig', 'joy', 'adult'), 'adult', 0).tail, 'tail-wag-a')
  assert.equal(P.parts(P.pose('wag-rig', 'joy', 'adult'), 'adult', 250).tail, 'tail-wag-b')
  assert.equal(P.parts(P.pose('idle', 'curiosity', 'baby'), 'baby', 0).tail, 'tail-stub')
  assert.equal(P.parts(P.pose('sit-rig', 'joy', 'newborn'), 'newborn', 0).neckwear, 'ribbon')
  assert.equal(P.parts(P.pose('sit-rig', 'joy', 'adult'), 'adult', 0).neckwear, 'collar')
  assert.equal(P.parts(P.pose('sleep', 'sleep', 'adult'), 'adult', 0).act, 'sleep-curl')
})

test('newborn: всё, что Тео может показать, есть в комплекте Codex', { skip: !fs.existsSync(manifestPath) || !JSON.parse(fs.readFileSync(manifestPath, 'utf8')).teo.newborn.body }, () => {
  const man = JSON.parse(fs.readFileSync(manifestPath, 'utf8')).teo.newborn
  const have = new Set(Object.keys(man.body.parts))
  const cells = new Set([...man.headsCore.order, ...man.headsExtra.order])
  const acts = new Set(Object.keys(man.acts))
  const missing = new Set()
  const note = (kind, v) => { missing.add(kind + ':' + v) }
  // цельный лист должен быть в комплекте; если листа нет, должна играть запасная сборка, и все её детали должны быть
  const coverage = (parts, label) => {
    if (parts.source === 'act') {
      if (acts.has(parts.act)) return
      if (!parts.fallback) return note('act', label)
      return coverage(parts.fallback, label)
    }
    for (const k of ['torso', 'legFN', 'legFF', 'legBN', 'legBF', 'tail', 'neckwear']) if (!have.has(parts[k])) note('part', parts[k])
  }
  const situations = [{}, { needs: { food: 5 } }, { needs: { water: 5, fun: 5 } }, { needs: { clean: 5, teeth: 5 } }, { needs: { energy: 5 } }, { sleeping: true, needs: { energy: 30 } }, { sick: true }]
  for (const sit of situations) {
    for (const seed of [1, 2, 3]) {
      const s = mk(1, sit)
      const v = vw(s)
      const ctx = { rand: lcg(seed * 7), viewRoom: W.ROOMS[seed % 3] }
      let a = A.create(T0, { seed })
      for (let t = T0; t <= T0 + 240000; t += 250) {
        a = A.advance(a, t, v, ctx).actor
        const f = A.frame(a, t, v)
        coverage(f.parts, f.parts.act)
        if (!cells.has(f.emotion)) note('head', f.emotion)
      }
    }
  }
  // уход тоже
  const care = [['feed', 'milk'], ['drink'], ['bath'], ['brush'], ['toggleSleep']]
  for (const [kind, item] of care) {
    const s = mk(1, { needs: { food: 30, water: 30, clean: 30, teeth: 30, energy: 30 } }); s.items = { milk: 2, water: 2, shampoo: 2, paste: 2 }
    const res = kind === 'feed' ? L.feed(s, item, T0) : kind === 'drink' ? L.drink(s, T0) : kind === 'bath' ? L.bath(s, T0) : kind === 'brush' ? L.brush(s, T0) : L.toggleSleep(s, T0)
    const v = vw(res.state)
    let a = A.onCare(A.create(T0), kind, res, T0, v, { rand: lcg(5) }).actor
    for (let t = T0; t <= T0 + 60000; t += 250) {
      a = A.advance(a, t, v, { rand: lcg(5) }).actor
      const f = A.frame(a, t, v)
      coverage(f.parts, kind + '→' + f.parts.act)
      if (!cells.has(f.emotion)) note('head', kind + '→' + f.emotion)
    }
  }
  assert.deepEqual([...missing].sort(), [])
})

test('blink: у новорождённого нет, у малыша есть', () => {
  const nb = A.create(T0, { seed: 1 }); nb.stage = 'newborn'
  const bb = A.create(T0, { seed: 1 }); bb.stage = 'baby'
  let blinkNb = 0, blinkBb = 0
  for (let t = T0; t < T0 + 20000; t += 50) {
    if (A.frame(nb, t, null).blink) blinkNb++
    if (A.frame(bb, t, null).blink) blinkBb++
  }
  assert.equal(blinkNb, 0)
  assert.ok(blinkBb > 0)
})

test('react: короткая реакция, не прерывает сон и уход', () => {
  const v = vw(mk(10))
  const ctx = { rand: lcg(21) }
  const a = A.advance(A.create(T0), T0, v, ctx).actor
  const r = A.react(a, R.reactionFor('combo'), T0 + 100, v, ctx)
  assert.equal(A.frame(r.actor, T0 + 150, v).action, 'jump')
  const sv = vw(mk(10, { sleeping: true, needs: { energy: 20 } }))
  assert.equal(A.react(a, R.reactionFor('combo'), T0, sv, ctx).actor, a)
  assert.equal(A.react(a, null, T0, v, ctx).actor, a)
})

test('frame отдаёт время и длительность текущего действия (для разовых цельных анимаций)', () => {
  const v = vw(mk(1))
  const a = A.create(T0)
  a.step = { type: 'do', action: 'stretch', emotion: 'joy', ms: 1500 }
  a.stepStart = T0 - 400
  a.stepEnd = T0 + 1100
  const f = A.frame(a, T0, v)
  assert.equal(f.t, 400)
  assert.equal(f.dur, 1500)
  assert.equal(f.parts.act, 'bow')
})

test('actor: переходы: из лёжа и из сидя сначала встаёт, в лёжа сначала ложится', () => {
  const kindOf = a => (a.step ? (a.step.type === 'go' ? 'walk' : a.step.action) : null)
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    for (const patch of [{ needs: { energy: 30 } }, { needs: { energy: 100 } }, { sleeping: true, needs: { energy: 30 } }, { sick: true }]) {
      const s = mk(10, patch)
      const v = vw(s)
      const ctx = { rand: lcg(seed) }
      let a = A.create(T0)
      if (patch.needs && patch.needs.energy === 30 && !patch.sleeping) a = A.onCare(a, 'toggleSleep', L.toggleSleep(s, T0), T0, vw(L.toggleSleep(s, T0).state), ctx).actor
      const seen = []
      for (let t = T0; t <= T0 + 240000; t += 100) {
        a = A.advance(a, t, v, ctx).actor
        const k = kindOf(a)
        if (k && seen[seen.length - 1] !== k) seen.push(k)
      }
      const LOW = ['sit', 'beg', 'ask', 'roll']
      const LYING = ['lie', 'sleep', 'lie-sick', 'lie-down', 'lie-down-sick']
      for (let i = 1; i < seen.length; i++) {
        const p = seen[i - 1], n = seen[i]
        assert.ok(!(LYING.includes(p) && n === 'walk'), `из лёжа сразу идёт: ${seen.slice(Math.max(0, i - 3), i + 1)}`)
        assert.ok(!(LOW.includes(p) && n === 'walk'), `из позы внизу сразу идёт: ${seen.slice(Math.max(0, i - 3), i + 1)}`)
        assert.ok(!(['lie', 'sleep', 'lie-sick'].includes(n) && !LYING.includes(p)), `ложится без перехода: ${seen.slice(Math.max(0, i - 3), i + 1)}`)
        // больной ложится и встаёт своими листами, здоровый своими
        if (n === 'lie-sick' && !LYING.includes(p)) assert.fail('больной ложится без перехода')
        if (n === 'lie-down') assert.ok(!patch.sick, 'больной ложится листом для сна')
        if (p === 'lie-sick' && n !== 'lie-sick') assert.equal(n, 'get-up-sick', `больной встаёт не своим листом: ${seen.slice(Math.max(0, i - 3), i + 1)}`)
        if (p === 'sit' && n === 'walk') assert.fail('из sit идёт без stand-up')
        if (n === 'stand-up') assert.equal(p, 'sit', 'stand-up начинается из sit')
      }
    }
  }
})

test('actor: вылечили в корзинке: встаёт листом get-up-sick, потом сидит и прыгает уже рядом, а не внутри', () => {
  const s = mk(1, { sick: true }); s.items.medicine = 1
  const v = vw(s)
  const ctx = { rand: lcg(21) }
  let a = A.create(T0)
  let t = T0
  for (; t <= T0 + 60000; t += 100) { a = A.advance(a, t, v, ctx).actor; if (a.curAction === 'lie-sick') break }
  assert.equal(a.curAction, 'lie-sick')
  const res = L.medicine(s, t)
  assert.equal(res.ok, true)
  const v2 = vw(res.state, t)
  a = A.onCare(a, 'medicine', res, t, v2, ctx).actor
  const seen = []
  const bed = W.OBSTACLES.main.find(o => o.id === 'bed')
  for (let i = 0; i < 400; i++) {
    t += 100
    a = A.advance(a, t, v2, ctx).actor
    const f = A.frame(a, t, v2)
    if (!seen.length || seen[seen.length - 1] !== a.curAction) seen.push(a.curAction)
    if (['sit', 'jump', 'wag'].includes(a.curAction)) assert.ok(!(f.x > bed.x0 && f.x < bed.x1 && f.d > bed.d0 && f.d < bed.d1), `${a.curAction} внутри корзинки`)
  }
  assert.equal(seen[0], 'get-up-sick')
  assert.ok(seen.includes('sit') && seen.includes('jump'))
  const sleepAt = seen.indexOf('lie-down') // дальше он может сам лечь спать, это нормально
  const head = sleepAt < 0 ? seen : seen.slice(0, sleepAt)
  assert.ok(!head.includes('get-up'), 'больной встаёт листом для сна')
})
