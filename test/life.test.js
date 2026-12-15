'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const L = require('../life.js')

const H = L.HOUR
const D = L.DAY
// 2026-12-15 12:00 UTC — день
const T0 = Date.UTC(2026, 11, 15, 12, 0, 0)
const fresh = () => L.newGame(T0)
const inRange = s => L.NEEDS.every(n => s.needs[n] >= 0 && s.needs[n] <= 100)

test('новая игра: Тео новорождённый, есть стартовый запас', () => {
  const s = fresh()
  const v = L.view(s, T0)
  assert.equal(v.stage.id, 'newborn')
  assert.equal(v.coins, 30)
  assert.equal(s.items.milk, 3)
  assert.equal(s.items.water, 3)
  assert.equal(v.ageDays, 0)
})

test('Тео всегда новорождённый, возраст один', () => {
  assert.equal(L.STAGES.length, 1)
  for (const d of [0, 3, 30, 365, -5, NaN]) assert.equal(L.stageOf(d * D).id, 'newborn')
})

test('tick не меняет исходное состояние и держит 0–100', () => {
  const s = fresh()
  const copy = JSON.stringify(s)
  const t = L.tick(s, T0 + 10 * D)
  assert.equal(JSON.stringify(s), copy)
  assert.ok(inRange(t))
})

test('tick: за час играя еда падает на скорость возраста', () => {
  let s = fresh()
  s.sleeping = false
  s.needs.energy = 100
  let t = s
  for (let m = 4; m <= 60; m += 4) t = L.tick(t, T0 + m * 60000) // шаги короче 5 минут — игрок в игре
  assert.ok(Math.abs(s.needs.food - t.needs.food - 14) < 0.2)
  assert.ok(Math.abs(s.needs.water - t.needs.water - 10) < 0.2)
  // один скачок на час считается перерывом и падает медленнее
  const gap = L.tick(s, T0 + H)
  assert.ok(s.needs.food - gap.needs.food < 14 / 2)
})

test('счётчик жизни: при хорошем уходе ровно 30 дней', () => {
  let s = fresh()
  const v0 = L.view(s, T0)
  assert.equal(v0.life.leftMs, 30 * D)
  assert.equal(v0.life.phase, 'joy')
  for (let t = T0; t < T0 + 10 * D; t += 6 * H) {
    s = L.tick(s, t)
    for (const n of ['food', 'water', 'fun', 'clean']) s.needs[n] = 90
    s.needs.energy = Math.max(s.needs.energy, 60)
  }
  s = L.tick(s, T0 + 10 * D)
  const v = L.view(s, T0 + 10 * D)
  assert.ok(Math.abs(v.life.leftMs - 20 * D) < D / 4, String(v.life.leftMs / D))
  assert.equal(v.life.burn, 1)
  assert.equal(v.life.projectedMs, v.life.leftMs)
})

test('плохой уход тратит жизнь быстрее, но не более чем втрое', () => {
  assert.equal(L.burnRate({ food: 90, water: 90, fun: 90, clean: 90 }, false), 1)
  assert.equal(L.burnRate({ food: 60, water: 60, fun: 60, clean: 60 }, false), 1)
  const mid = L.burnRate({ food: 30, water: 30, fun: 30, clean: 30 }, false)
  assert.ok(mid > 1.9 && mid < 2.1, String(mid))
  assert.equal(L.burnRate({ food: 0, water: 0, fun: 0, clean: 0 }, false), 3)
  assert.equal(L.burnRate({ food: 0, water: 0, fun: 0, clean: 0 }, true), 3)
  assert.ok(L.burnRate({ food: 50, water: 50, fun: 50, clean: 50 }, true) > L.burnRate({ food: 50, water: 50, fun: 50, clean: 50 }, false))
  const v = L.view(Object.assign(fresh(), { needs: { food: 0, water: 0, fun: 0, energy: 100, clean: 0, teeth: 100 } }), T0)
  assert.equal(v.life.burn, 3)
  assert.equal(v.life.projectedMs, Math.round(30 * D / 3)) // «при такой жизни» осталось 10 дней
})

test('фазы настроения по остатку жизни', () => {
  const at = f => L.phaseOf(f, false)
  assert.equal(at(1), 'joy')
  assert.equal(at(0.71), 'joy')
  assert.equal(at(0.69), 'calm')
  assert.equal(at(0.41), 'calm')
  assert.equal(at(0.39), 'tired')
  assert.equal(at(0.16), 'tired')
  assert.equal(at(0.14), 'weak')
  assert.equal(at(0.001), 'weak')
  assert.equal(at(0), 'faded')
  assert.equal(L.phaseOf(0.9, true), 'faded')
})

test('счётчик дошёл до нуля: Тео крепко спит, ничем не покормить, эликсир будит и возвращает 30 дней', () => {
  let s = fresh(); s.ageMs = 29 * D + 23 * H; s.items.milk = 3; s.items.elixir = 1; s.needs.food = 50
  s = L.tick(s, T0 + 2 * H)
  assert.equal(s.faded, true)
  assert.equal(s.sleeping, true)
  assert.equal(s.ageMs, 30 * D)
  const v = L.view(s, T0 + 2 * H)
  assert.equal(v.faded, true)
  assert.equal(v.life.leftMs, 0)
  assert.equal(v.life.phase, 'faded')
  assert.equal(L.feed(s, 'milk', T0 + 2 * H).reason, 'faded')
  assert.equal(L.toggleSleep(s, T0 + 2 * H).reason, 'faded')
  // ничего не теряется: еда и потребности не тают, пока он спит
  const later = L.tick(s, T0 + 5 * D)
  assert.equal(later.needs.food, s.needs.food)
  assert.equal(later.ageMs, 30 * D)
  const e = L.elixir(later, T0 + 5 * D)
  assert.equal(e.ok, true)
  assert.equal(e.wasFaded, true)
  assert.equal(e.state.faded, false)
  assert.equal(e.state.sleeping, false)
  assert.equal(e.state.ageMs, 0) // полный счётчик, потому что больше 30 дней откатить нельзя
  assert.ok(e.state.needs.food >= 60 && e.state.needs.water >= 60)
  assert.equal(L.view(e.state, T0 + 5 * D).life.phase, 'joy')
})

test('возраст идёт реальным временем, а не числом тапов', () => {
  let s = fresh()
  for (let i = 0; i < 100; i++) s = L.pet(s, T0 + i * 10000).state
  assert.equal(L.view(s, T0 + 1000000).stage.id, 'newborn')
})

test('перерыв: офлайн падает медленнее и не ниже 10', () => {
  const s = fresh()
  const away = L.tick(s, T0 + 3 * D)
  for (const n of ['food', 'water', 'fun', 'clean']) assert.ok(away.needs[n] >= 10, n)
  assert.ok(away.needs.food >= 10)
  // онлайн те же три дня дали бы ноль
  let online = fresh()
  for (let t = T0 + 4 * 60000; t <= T0 + 3 * D; t += 4 * 60000) online = L.tick(online, t)
  assert.ok(online.needs.food < 1)
})

test('часы назад: время не замирает и ничего не ломается', () => {
  const s = L.tick(fresh(), T0 + 5 * H)
  const back = L.tick(s, T0 - 2 * D)
  assert.equal(back.time, T0 - 2 * D)
  assert.ok(inRange(back))
  const next = L.tick(back, T0 - 2 * D + H)
  assert.ok(next.needs.food < back.needs.food)
})

test('повторный tick в тот же момент ничего не меняет', () => {
  const a = L.tick(fresh(), T0 + 3 * H)
  const b = L.tick(a, T0 + 3 * H)
  assert.deepEqual(a, b)
})

test('ночь: засыпает сам, силы растут, утром просыпается', () => {
  let s = fresh()
  s.needs.energy = 60
  const dusk = Date.UTC(2026, 11, 15, 22, 30)
  s = L.tick(s, dusk)
  s = L.tick(s, dusk + 15 * 60000)
  assert.equal(s.sleeping, true)
  const e0 = s.needs.energy
  s = L.tick(s, dusk + 3 * H)
  assert.ok(s.needs.energy > e0)
  s = L.tick(s, dusk + 12 * H)
  assert.equal(s.sleeping, false)
})

test('часовой пояс: ночь по местному времени', () => {
  const utcNoon = Date.UTC(2026, 11, 15, 12, 0)
  assert.equal(L.isNight(utcNoon, 0), false)
  assert.equal(L.isNight(utcNoon, 600), true) // UTC+10: 22:00
  assert.equal(L.isNight(utcNoon, 120), false) // Киев
})

test('сон: падение вдвое-втрое медленнее', () => {
  let a = fresh(); a.needs.energy = 50
  let b = JSON.parse(JSON.stringify(a)); b.sleeping = true
  const ta = L.tick(a, T0 + H)
  const tb = L.tick(b, T0 + H)
  assert.ok(a.needs.food - tb.needs.food < (a.needs.food - ta.needs.food) * 0.5)
})

test('кормление: молоко малышу работает, расход списывается', () => {
  let s = fresh(); s.needs.food = 40; s.needs.energy = 100
  const r = L.feed(s, 'milk', T0)
  assert.equal(r.ok, true)
  assert.equal(r.state.items.milk, 2)
  assert.ok(r.state.needs.food > 40)
})

test('кормление: нет в магазине, сытый, нет товара, сонный', () => {
  let s = fresh(); s.needs.food = 40; s.needs.energy = 100
  s.items.porridge = 1
  assert.equal(L.feed(s, 'meat', T0).reason, 'bad-item') // взрослой еды больше нет
  assert.equal(L.feed(s, 'treat', T0).reason, 'none')
  assert.equal(L.feed(s, 'water', T0).reason, 'bad-item')
  assert.equal(L.feed(s, 'нет', T0).reason, 'bad-item')
  const full = JSON.parse(JSON.stringify(s)); full.needs.food = 100
  assert.equal(L.feed(full, 'milk', T0).reason, 'full')
  const sl = JSON.parse(JSON.stringify(s)); sl.sleeping = true; sl.needs.energy = 20
  assert.equal(L.feed(sl, 'milk', T0).reason, 'sleeping')
  // отказ не списывает товар
  assert.equal(L.feed(s, 'treat', T0).state.items.porridge, 1)
})

test('вода, шампунь: эффект, и «уже чисто» не тратит', () => {
  let s = fresh(); s.needs.water = 30; s.needs.clean = 30; s.items.shampoo = 1
  s.needs.energy = 100
  s.needs.fun = 90
  const d = L.drink(s, T0)
  assert.equal(d.ok, true); assert.ok(d.state.needs.water >= 69)
  const b = L.bath(s, T0)
  assert.equal(b.ok, true); assert.ok(b.state.needs.clean >= 98 - 3)
  assert.ok(b.state.needs.fun < 90)
  const clean = JSON.parse(JSON.stringify(s)); clean.needs.clean = 95
  assert.equal(L.bath(clean, T0).reason, 'already-clean')
  assert.equal(L.bath(clean, T0).state.items.shampoo, 1)
})

test('новорождённому зубы не чистят', () => {
  const s = fresh()
  assert.equal(L.brush(s, T0).reason, 'no-teeth')
})

test('глаженье: радость растёт, но не чаще раза в 8 секунд', () => {
  let s = fresh(); s.needs.fun = 40; s.needs.energy = 100
  const a = L.pet(s, T0)
  assert.equal(a.ok, true)
  assert.ok(a.state.needs.fun > 40)
  const b = L.pet(a.state, T0 + 3000)
  assert.equal(b.reason, 'cooldown')
  assert.equal(L.pet(a.state, T0 + 9000).ok, true)
})

test('toggleSleep: бодрого не уложить, уставшего можно, разбудить можно', () => {
  let s = fresh(); s.needs.energy = 90
  assert.equal(L.toggleSleep(s, T0).reason, 'not-tired')
  s.needs.energy = 50
  const a = L.toggleSleep(s, T0)
  assert.equal(a.sleeping, true)
  const b = L.toggleSleep(a.state, T0 + 60000)
  assert.equal(b.sleeping, false)
  // после ручной побудки час не засыпает сам, пока силы не на нуле
  const c = L.tick(b.state, T0 + 30 * 60000)
  assert.equal(c.sleeping, false)
})

test('болезнь: 36 часов без еды → болеет, жизнь тает втрое быстрее', () => {
  let s = fresh(); s.needs.food = 0; s.needs.water = 0
  s = L.tick(s, T0 + 2 * H)
  const age0 = s.ageMs
  let t = T0 + 2 * H
  for (let i = 0; i < 40; i++) { t += H; s = L.tick(s, t); s.needs.food = 0 }
  assert.equal(s.sick, true)
  const before = s.ageMs
  s = L.tick(s, t + 3 * H)
  assert.ok(s.ageMs > before) // жизнь не стоит, а тает
  assert.ok(s.ageMs - before <= 3 * H * 3 + 1) // но не быстрее, чем втрое
  assert.ok(before > age0)
})

test('лекарство лечит, здорового не лечит', () => {
  let s = fresh(); s.sick = true; s.items.medicine = 1
  const r = L.medicine(s, T0)
  assert.equal(r.ok, true)
  assert.equal(r.state.sick, false)
  assert.equal(r.state.items.medicine, undefined)
  const h = L.medicine(r.state, T0)
  assert.equal(h.reason, 'none')
  const h2 = fresh(); h2.items.medicine = 1
  assert.equal(L.medicine(h2, T0).reason, 'healthy')
})

test('болезнь проходит сама за сутки', () => {
  let s = fresh(); s.sick = true; s.needs.food = 50; s.needs.water = 50
  s = L.tick(s, T0 + 25 * H)
  assert.equal(s.sick, false)
})

test('эликсир: откатывает счётчик на 30 дней назад, но не выше полного', () => {
  let s = fresh(); s.ageMs = 100 * D; s.items.elixir = 1
  s.ageMs = 20 * D // осталось 10 дней
  const r = L.elixir(s, T0)
  assert.equal(r.ok, true)
  assert.equal(r.state.ageMs, 0) // осталось бы 40, но полный счётчик 30
  assert.equal(r.state.stats.rejuvenations, 1)
  assert.equal(r.wasFaded, false)
  let mid = fresh(); mid.ageMs = 25 * D + 0.5 * D; mid.items.elixir = 1
  const m = L.elixir(mid, T0)
  assert.ok(m.state.ageMs === 0)
  // эликсир лечит
  let sick = fresh(); sick.ageMs = 5 * D; sick.sick = true; sick.items.elixir = 1
  assert.equal(L.elixir(sick, T0).state.sick, false)
  assert.equal(L.elixir(fresh(), T0).reason, 'none')
})

test('магазин: покупка, пачки, нехватка денег, вечные вещи', () => {
  let s = fresh(); s.coins = 100
  const r = L.buy(s, 'water', 1, T0)
  assert.equal(r.state.coins, 97)
  assert.equal(r.state.items.water, 6) // 3 было + пачка 3
  assert.equal(L.buy(s, 'elixir', 1, T0).reason, 'poor')
  assert.equal(L.buy(s, 'elixir', 1, T0).need, 2900)
  assert.equal(L.buy(s, 'nope', 1, T0).reason, 'bad-item')
  assert.equal(L.buy(s, 'milk', 0, T0).reason, 'bad-qty')
  assert.equal(L.buy(s, 'milk', 1.5, T0).reason, 'bad-qty')
  assert.equal(L.buy(s, 'milk', 100, T0).reason, 'bad-qty')
  const b = L.buy(s, 'ball', 1, T0)
  assert.equal(b.state.owned.ball, true)
  assert.equal(L.buy(b.state, 'ball', 1, T0).reason, 'owned')
  assert.equal(L.buy(s, 'ball', 2, T0).reason, 'bad-qty')
})

test('мячик и подушка действуют', () => {
  let s = fresh(); s.needs.fun = 40; s.needs.energy = 100; s.owned.ball = true
  const t = L.tick(s, T0 + H)
  let n = fresh(); n.needs.fun = 40; n.needs.energy = 100
  const t2 = L.tick(n, T0 + H)
  assert.ok(t.needs.fun > t2.needs.fun)
})

test('монеты за ход: каждые 4 плитки, остаток копится, бустеры и комбо', () => {
  let s = fresh()
  let r = L.rewardMove(s, { cleared: 3, combo: 1, specialsUsed: [] }, T0)
  assert.equal(r.coins, 0)
  r = L.rewardMove(r.state, { cleared: 3, combo: 1, specialsUsed: [] }, T0)
  assert.equal(r.coins, 1) // 3+3=6 → 1, остаток 2
  r = L.rewardMove(r.state, { cleared: 10, combo: 3, specialsUsed: ['rocket-h'] }, T0)
  assert.equal(r.coins, 3 + 2 + 2) // (2+10)/4=3, бустер 2, комбо 2
  assert.equal(L.rewardMove(s, null, T0).coins, 0)
  assert.equal(L.rewardMove(s, { cleared: -5 }, T0).coins, 0)
})

test('монеты за уровень', () => {
  const r = L.rewardLevel(fresh(), 4, T0)
  assert.equal(r.coins, 25 + 8)
  assert.equal(r.state.coins, 30 + 33)
  assert.equal(r.state.stats.levels, 1)
  assert.equal(L.rewardLevel(fresh(), -3, T0).coins, 25)
})

test('подарок дня: раз в местные сутки', () => {
  let s = fresh()
  const a = L.claimDaily(s, T0)
  assert.equal(a.ok, true)
  assert.equal(a.state.coins, 50)
  assert.equal(L.claimDaily(a.state, T0 + H).reason, 'claimed')
  assert.equal(L.claimDaily(a.state, T0 + D).ok, true)
})

test('подарок дня: граница полуночи считается по часовому поясу', () => {
  const s = fresh()
  const a = L.claimDaily(s, Date.UTC(2026, 11, 15, 21, 30), 180) // уже 16-е по Москве
  const b = L.claimDaily(a.state, Date.UTC(2026, 11, 15, 20, 30), 180) // 15-е: время назад, но другой день
  assert.equal(a.ok, true)
  assert.equal(b.ok, true)
})

test('earn: отрицательное и мусор не списывают', () => {
  assert.equal(L.earn(fresh(), -50, T0).coins, 30)
  assert.equal(L.earn(fresh(), 'x', T0).coins, 30)
  assert.equal(L.earn(fresh(), 7.9, T0).coins, 37)
})

test('view: что просит, скрытые зубки у новорождённого', () => {
  let s = fresh(); s.needs.food = 10; s.needs.teeth = 0
  const v = L.view(s, T0)
  assert.ok(v.wants.includes('food'))
  assert.ok(!v.wants.includes('teeth'))
  assert.equal(v.needs.find(n => n.id === 'teeth').hidden, true)
  assert.equal(v.daysToNext, null)
})

test('shop: что подходит сейчас', () => {
  const list = L.shop(fresh(), T0)
  assert.equal(list.find(i => i.id === 'milk').fitsNow, true)
  assert.equal(list.find(i => i.id === 'meat'), undefined)
  assert.ok(list.every(i => i.fitsNow))
  assert.equal(list.find(i => i.id === 'elixir').canAfford, false)
})

test('normalize: мусор в сохранении', () => {
  for (const bad of [null, undefined, 5, 'x', [], { needs: { food: 'a' } }, { coins: -9, ageMs: -1, items: { milk: -4, ghost: 9 } }]) {
    const s = L.normalize(bad, T0)
    assert.ok(inRange(s))
    assert.ok(s.coins >= 0)
    assert.ok(s.ageMs >= 0)
    assert.equal(s.items.ghost, undefined)
  }
  const s = L.normalize({ needs: { food: 500, water: -20 }, name: '  ' }, T0)
  assert.equal(s.needs.food, 100)
  assert.equal(s.needs.water, 0)
  assert.equal(s.name, 'Тео')
  assert.equal(L.normalize({ name: 'x'.repeat(50) }, T0).name.length, 16)
})

test('сохранение: load/save, битый JSON, закрытое хранилище', () => {
  const mem = {}
  const store = { getItem: k => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = v } }
  const s = L.earn(fresh(), 5, T0)
  assert.equal(L.save(store, s), true)
  assert.equal(L.load(store, T0).coins, 35)
  mem['teo.v2'] = '{oops'
  assert.equal(L.load(store, T0).coins, 30)
  assert.equal(L.load({ getItem() { throw new Error('closed') } }, T0).coins, 30)
  assert.equal(L.save({ setItem() { throw new Error('quota') } }, s), false)
  // старое teo.v1 не читается и не ломает
  const old = { getItem: k => (k === 'teo.v1' ? '{"xp":9,"stats":[1,2,3]}' : null) }
  assert.equal(L.load(old, T0).coins, 30)
})

test('now обязателен и числовой', () => {
  assert.throws(() => L.newGame(), TypeError)
  assert.throws(() => L.tick(fresh(), 'вчера'), TypeError)
})

test('цена всех товаров и подходящий возраст заданы корректно', () => {
  for (const [id, it] of Object.entries(L.ITEMS)) {
    assert.ok(it.price > 0, id)
    assert.ok(it.pack >= 1, id)
    assert.ok(it.stages.includes('newborn'), id) // Тео всегда новорождённый, всё в магазине ему подходит
  }
  assert.ok(Object.values(L.ITEMS).some(i => i.kind === 'food'))
})

test('бюджет: уход за сутки стоит меньше, чем приносят два уровня', () => {
  const decay = L.TUNING.newborn.decay
  const foodPerDay = (decay.food * 24 * 0.7) / 30 * L.ITEMS.milk.price // 0.7 — часть суток не спит
  const waterPerDay = (decay.water * 24 * 0.7) / 40 * (L.ITEMS.water.price / L.ITEMS.water.pack)
  assert.ok(foodPerDay + waterPerDay < 60, String(foodPerDay + waterPerDay))
})
