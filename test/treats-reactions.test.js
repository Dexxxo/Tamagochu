const test = require('node:test')
const assert = require('node:assert/strict')
const M = require('../mechanics.js')
const M3 = require('../match3.js')
const R = require('../reactions.js')

const T0 = Date.UTC(2026, 11, 15, 9, 0, 0)
const MIN = 60000
const inBounds = s => s.stats.every(v => Number.isFinite(v) && v >= 0 && v <= 100)

test('вкусняшки кормят Тео, ход тратит силы, значения в пределах 0–100', () => {
  const s = { xp: 3, stats: [50, 50, 50], time: T0 }
  const r = M.eat(s, { meat: 3, bone: 1 }, T0)
  // мясо 3×[4,1,0] + кость 1×[1,3,0] − ход [0,0,1]
  assert.deepEqual(r.delta, [13, 6, -1])
  assert.deepEqual(r.state.stats, [63, 56, 49])
  assert.equal(r.state.xp, 3) // xp от вкусняшек не растёт
  assert.equal(r.tired, false)
  const top = M.eat({ xp: 0, stats: [99, 99, 99], time: T0 }, { milk: 20, meat: 20 }, T0)
  assert.deepEqual(top.state.stats, [100, 100, 100])
  const low = M.eat({ xp: 0, stats: [0, 0, 1], time: T0 }, {}, T0)
  assert.deepEqual(low.state.stats, [0, 0, 0])
  assert.equal(low.tired, true)
})

test('неизвестные вкусняшки и странные количества игнорируются', () => {
  const s = { xp: 0, stats: [50, 50, 50], time: T0 }
  const r = M.eat(s, { pizza: 5, meat: -2, bone: 'много', apple: NaN, cheese: 1 }, T0)
  assert.deepEqual(r.delta, [3, 2, -1])
  assert.deepEqual(M.eat(s, null, T0).delta, [0, 0, -1])
})

test('время вне игры списывается перед ходом', () => {
  const s = { xp: 0, stats: [50, 50, 50], time: T0 }
  const r = M.eat(s, { meat: 1 }, T0 + 10 * MIN)
  assert.deepEqual(r.state.stats, [40 + 4, 40 + 1, 40 - 1])
})

test('без сил играть нельзя, сон возвращает силы', () => {
  assert.equal(M.canPlay({ xp: 0, stats: [50, 50, 0], time: T0 }), false)
  assert.equal(M.canPlay({ xp: 0, stats: [50, 50, 1], time: T0 }), true)
  const slept = M.care({ xp: 0, stats: [50, 50, 0], time: T0 }, 2, T0).state
  assert.equal(M.canPlay(slept), true)
})

test('уровень пройден: xp, радость, взросление каждые 5 уровней', () => {
  let s = M.newState(T0)
  const grew = []
  for (let n = 1; n <= 21; n++) {
    const r = M.levelWon(s, T0)
    s = r.state
    assert.ok(inBounds(s))
    if (r.grew) grew.push(n)
  }
  assert.deepEqual(grew, [5, 10, 15, 20])
  assert.equal(M.view(s).isAdult, true)
  assert.equal(M.levelWon(M.newState(T0), T0).state.stats[1], 85)
})

test('реакции: все эмоции из листа голов, у каждой правила есть время и приоритет', () => {
  const heads = ['joy', 'laugh', 'surprise', 'curiosity', 'sadness', 'guilt', 'fear', 'drowsy', 'sleep', 'bark', 'beg', 'pet']
  assert.deepEqual([...R.EMOTIONS], heads)
  for (const [name, rule] of Object.entries(R.RULES)) {
    assert.ok(heads.includes(rule.emotion) || R.EXTRA_EMOTIONS.includes(rule.emotion), name)
    assert.ok(Number.isInteger(rule.ms) && rule.ms >= 0, name)
    assert.ok(Number.isInteger(rule.priority), name)
    assert.ok(typeof rule.action === 'string' && rule.action, name)
  }
  assert.throws(() => R.reactionFor('нет такой'), RangeError)
})

test('настроение в покое идёт по срочности', () => {
  const v = (f, j, e) => M.view({ xp: 0, stats: [f, j, e], time: T0 })
  assert.equal(R.moodFor(v(80, 80, 80)).emotion, 'joy')
  assert.equal(R.moodFor(v(10, 80, 80)).emotion, 'beg')
  assert.equal(R.moodFor(v(80, 10, 80)).emotion, 'sadness')
  assert.equal(R.moodFor(v(10, 10, 20)).emotion, 'drowsy') // усталость важнее голода
  assert.equal(R.moodFor(v(80, 80, 0)).emotion, 'sleep')
  assert.equal(R.moodFor(v(80, 80, 80), true).emotion, 'sleep')
})

test('реакции на настоящие ходы: недопустимый ход, обычное совпадение, победа', () => {
  const g = M3.createGame({ seed: 4, goals: [{ type: 'meat', need: 9999 }] })
  const bad = [...Array(7).keys()].flatMap(r => [...Array(6).keys()].map(c => [r, c, r, c + 1])).find(m => !M3.isMoveValid(g, ...m))
  const rb = R.forMove(M3.play(g, ...bad))
  assert.equal(rb[0].name, 'invalid_swap')
  const ok = R.forMove(M3.play(g, ...M3.hint(g)))
  assert.ok(ok.length >= 1)
  assert.ok(ok.some(x => x.name === 'match'))
  for (let i = 1; i < ok.length; i++) assert.ok(ok[i - 1].priority >= ok[i].priority)

  const probe = M3.createGame({ seed: 4, goals: [{ type: 'meat', need: 9999 }] })
  const firstType = Object.keys(M3.play(probe, ...M3.hint(probe)).summary.collected)[0]
  const win = M3.createGame({ seed: 4, goals: [{ type: firstType, need: 1 }], moves: 5 })
  const rw = M3.play(win, ...M3.hint(win))
  assert.equal(rw.status, 'won')
  assert.equal(R.forMove(rw)[0].name, 'win')
})

test('любимая вкусняшка хода', () => {
  assert.equal(R.favoriteTreat({ meat: 1, bone: 3, apple: 2 }), 'bone')
  assert.equal(R.favoriteTreat({}), null)
  assert.equal(R.favoriteTreat(null), null)
})

test('целый вечер: ходы, еда и сон держат Тео в пределах, а игра доходит до взрослого', () => {
  let pet = M.newState(T0)
  let now = T0
  let levels = 0
  for (let seed = 1; seed <= 40 && levels < 20; seed++) {
    const g = M3.createGame({ seed, moves: 25, goals: [{ type: 'meat', need: 8 }, { type: 'bone', need: 8 }] })
    while (g.status === 'playing') {
      if (!M.canPlay(pet)) {
        pet = M.care(pet, 2, now).state // спать
        now += 8 * 60 * MIN
        continue
      }
      const r = M3.play(g, ...M3.hint(g))
      now += 6000
      pet = M.eat(pet, r.summary.collected, now).state
      assert.ok(inBounds(pet))
    }
    if (g.status === 'won') {
      pet = M.levelWon(pet, now).state
      levels++
    }
  }
  assert.ok(levels >= 1)
  assert.ok(inBounds(pet))
})
