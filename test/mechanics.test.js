const test = require('node:test')
const assert = require('node:assert/strict')
const M = require('../mechanics.js')

const T0 = Date.UTC(2026, 11, 15, 9, 0, 0) // фиксированное «сейчас» для всех тестов
const MIN = 60000
const HOUR = 60 * MIN
const DAY = 24 * HOUR

// Простое хранилище вместо localStorage
function fakeStorage(initial) {
  const data = Object.assign({}, initial)
  return {
    data,
    getItem: k => (k in data ? data[k] : null),
    setItem: (k, v) => { data[k] = String(v) }
  }
}

function inBounds(state) {
  return state.stats.length === 3 && state.stats.every(v => Number.isFinite(v) && v >= 0 && v <= 100)
}

test('новая игра: те же стартовые значения, что были в index.html', () => {
  assert.deepEqual(M.newState(T0), { xp: 0, stats: [65, 75, 80], time: T0 })
})

test('четыре действия меняют показатели ровно так, как раньше', () => {
  const from = { xp: 0, stats: [50, 50, 50], time: T0 }
  const expected = [
    ['feed', [85, 53, 46], 'Ням! Ещё кусочек?'],
    ['play', [40, 85, 35], 'Лови мячик!'],
    ['sleep', [44, 50, 90], 'Хр-р-р… 💤'],
    ['pet', [50, 62, 50], 'Гладь ещё! 💛']
  ]
  expected.forEach(([id, stats, message], i) => {
    const r = M.care(from, i, T0)
    assert.equal(r.action, id)
    assert.deepEqual(r.state.stats, stats)
    assert.equal(r.state.xp, 1)
    assert.equal(r.message, message)
    assert.equal(r.grew, false)
  })
})

test('показатели всегда в пределах 0–100: потолок и пол', () => {
  let s = { xp: 0, stats: [100, 100, 100], time: T0 }
  s = M.care(s, 0, T0).state // кормить при полной сытости
  assert.deepEqual(s.stats, [100, 100, 96])
  s = M.care(s, 3, T0).state // гладить при полной радости
  assert.equal(s.stats[1], 100)
  let low = { xp: 0, stats: [0, 0, 0], time: T0 }
  low = M.care(low, 1, T0).state // играть при нулях: минусы не уходят ниже нуля
  assert.deepEqual(low.stats, [0, 35, 0])
  low = M.care(low, 2, T0).state
  assert.deepEqual(low.stats, [0, 35, 40])
})

test('случайные серии действий и пауз не выводят показатели за 0–100', () => {
  let seed = 12345
  const rnd = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296
  let s = M.newState(T0)
  let now = T0
  for (let n = 0; n < 5000; n++) {
    now += Math.floor(rnd() * 3 * HOUR) // от 0 до 3 часов между действиями
    s = M.care(s, Math.floor(rnd() * 4), now).state
    assert.ok(inBounds(s), 'шаг ' + n + ': ' + JSON.stringify(s))
  }
})

test('возраст растёт на 5, 10, 15 и 20 действиях', () => {
  let s = M.newState(T0)
  const grewAt = []
  const stageAt = {}
  for (let n = 1; n <= 25; n++) {
    const r = M.care(s, 3, T0)
    s = r.state
    stageAt[n] = M.view(s).stage
    if (r.grew) {
      grewAt.push(n)
      assert.equal(r.message, 'Я подрос! 💛')
    }
  }
  assert.deepEqual(grewAt, [5, 10, 15, 20])
  assert.equal(stageAt[4], 0)
  assert.equal(stageAt[5], 1)
  assert.equal(stageAt[9], 1)
  assert.equal(stageAt[10], 2)
  assert.equal(stageAt[15], 3)
  assert.equal(stageAt[20], 4)
  assert.equal(stageAt[25], 4)
  assert.equal(M.view(s).age, 'Взрослый')
})

test('возраст растёт от любого из четырёх действий, не только от «Гладить»', () => {
  for (let i = 0; i < 4; i++) {
    let s = { xp: 4, stats: [50, 50, 50], time: T0 }
    const r = M.care(s, i, T0)
    assert.equal(r.grew, true, 'действие ' + i)
    assert.equal(r.stageAfter, 1)
  }
})

test('подпись и счётчик «ещё N» для каждого этапа', () => {
  const v = xp => M.view({ xp, stats: [50, 50, 50], time: T0 })
  assert.equal(v(0).footer, 'До этапа «Малыш» ещё 5 💛')
  assert.equal(v(4).footer, 'До этапа «Малыш» ещё 1 💛')
  assert.equal(v(5).footer, 'До этапа «Ребёнок» ещё 5 💛')
  assert.equal(v(14).footer, 'До этапа «Подросток» ещё 1 💛')
  assert.equal(v(19).footer, 'До этапа «Взрослый» ещё 1 💛')
  assert.equal(v(20).footer, 'Тео вырос! 💛')
  assert.equal(v(20).isAdult, true)
  assert.equal(v(20).nextAge, null)
  assert.equal(v(500).stage, 4)
  assert.deepEqual([0, 5, 10, 15, 20].map(xp => v(xp).age), ['Манюня', 'Малыш', 'Ребёнок', 'Подросток', 'Взрослый'])
})

test('время вне игры: минус 1 в минуту, остаток секунд не теряется', () => {
  const s = { xp: 3, stats: [60, 60, 60], time: T0 }
  assert.deepEqual(M.tick(s, T0 + 59999).stats, [60, 60, 60])
  assert.equal(M.tick(s, T0 + 59999).time, T0)
  assert.deepEqual(M.tick(s, T0 + MIN).stats, [59, 59, 59])
  assert.deepEqual(M.tick(s, T0 + 5 * MIN).stats, [55, 55, 55])
  const a = M.tick(s, T0 + 90 * 1000) // 1,5 минуты
  assert.deepEqual(a.stats, [59, 59, 59])
  assert.equal(a.time, T0 + MIN)
  const b = M.tick(a, T0 + 120 * 1000) // ещё полминуты — и набежала вторая минута
  assert.deepEqual(b.stats, [58, 58, 58])
  assert.equal(b.time, T0 + 2 * MIN)
  assert.equal(b.xp, 3)
})

test('долгий перерыв: нули, возраст и xp не теряются', () => {
  const s = { xp: 12, stats: [90, 80, 70], time: T0 }
  for (const gap of [2 * HOUR, 8 * HOUR, 3 * DAY, 400 * DAY]) {
    const r = M.tick(s, T0 + gap)
    assert.ok(inBounds(r))
    assert.equal(r.xp, 12)
    assert.equal(M.view(r).stage, 2)
  }
  assert.deepEqual(M.tick(s, T0 + 2 * HOUR).stats, [0, 0, 0]) // 120 мин > 100
  assert.deepEqual(M.tick(s, T0 + 80 * MIN).stats, [10, 0, 0])
  const week = M.tick(s, T0 + 7 * DAY)
  assert.deepEqual(week.stats, [0, 0, 0])
  assert.equal(week.time, T0 + 7 * DAY)
  // после долгого перерыва игра продолжается обычным образом
  assert.deepEqual(M.care(week, 0, T0 + 7 * DAY).state.stats, [35, 3, 0])
})

test('часы переведены назад: без штрафа, без отрицательного времени, дальше всё идёт как обычно', () => {
  const s = { xp: 6, stats: [60, 60, 60], time: T0 }
  const back = M.tick(s, T0 - 3 * HOUR)
  assert.deepEqual(back.stats, [60, 60, 60])
  assert.equal(back.time, T0 - 3 * HOUR) // отсчёт идёт от нового «сейчас»
  assert.deepEqual(M.tick(back, T0 - 3 * HOUR + 2 * MIN).stats, [58, 58, 58])
  // действие при «часах назад» работает и держит границы
  const r = M.care(s, 0, T0 - DAY)
  assert.ok(inBounds(r.state))
  assert.equal(r.state.xp, 7)
  assert.equal(r.state.time, T0 - DAY)
  // сохранение из «будущего» (дата сильно вперёд) не замораживает затухание на годы
  const future = M.tick({ xp: 1, stats: [50, 50, 50], time: T0 + 5 * 365 * DAY }, T0)
  assert.equal(future.time, T0)
  assert.deepEqual(M.tick(future, T0 + 10 * MIN).stats, [40, 40, 40])
})

test('повторный запуск: сохранить, открыть позже, открыть ещё раз', () => {
  const storage = fakeStorage()
  let s = M.load(storage, T0)
  assert.deepEqual(s, { xp: 0, stats: [65, 75, 80], time: T0 })
  for (let i = 0; i < 7; i++) s = M.care(s, i % 4, T0 + i * 1000).state
  assert.equal(M.save(storage, s), true)
  assert.ok('teo.v1' in storage.data)

  // через 10 минут страницу открыли снова
  const later = T0 + 10 * MIN
  const reopened = M.tick(M.load(storage, later), later)
  assert.equal(reopened.xp, 7)
  assert.equal(M.view(reopened).stage, 1)
  assert.deepEqual(reopened.stats, s.stats.map(v => Math.max(0, v - 10)))

  // сохранили и открыли в ту же секунду: ничего не меняется
  M.save(storage, reopened)
  const again = M.tick(M.load(storage, later), later)
  assert.deepEqual(again, reopened)
})

test('совместимость с teo.v1: старое сохранение читается, формат записи прежний', () => {
  const old = JSON.stringify({ xp: 7, stats: [10, 20, 30], time: T0 - 5 * MIN })
  const storage = fakeStorage({ 'teo.v1': old })
  const s = M.load(storage, T0)
  assert.deepEqual(s, { xp: 7, stats: [10, 20, 30], time: T0 - 5 * MIN })
  assert.deepEqual(M.tick(s, T0).stats, [5, 15, 25])
  M.save(storage, s)
  assert.deepEqual(JSON.parse(storage.data['teo.v1']), { xp: 7, stats: [10, 20, 30], time: T0 - 5 * MIN })
  assert.deepEqual(Object.keys(JSON.parse(storage.data['teo.v1'])).sort(), ['stats', 'time', 'xp'])
  assert.equal(M.STORAGE_KEY, 'teo.v1')
})

test('испорченные сохранения не ломают игру', () => {
  const bad = [
    'не json', '', 'null', '123', '"строка"', '[]', '{}',
    '{"xp":"7","stats":"x","time":"вчера"}',
    '{"xp":-5,"stats":[1,2],"time":null}',
    '{"xp":2.9,"stats":[500,-20,50.5],"time":' + T0 + '}'
  ]
  for (const raw of bad) {
    const s = M.load(fakeStorage({ 'teo.v1': raw }), T0)
    assert.ok(inBounds(s), raw)
    assert.ok(Number.isInteger(s.xp) && s.xp >= 0, raw)
    assert.ok(Number.isFinite(s.time), raw)
    assert.ok(inBounds(M.care(s, 2, T0).state), raw)
  }
  const odd = M.load(fakeStorage({ 'teo.v1': bad[bad.length - 1] }), T0)
  assert.deepEqual(odd, { xp: 2, stats: [100, 0, 50.5], time: T0 })
})

test('нет хранилища или оно падает: игра идёт, сохранение сообщает об ошибке', () => {
  assert.deepEqual(M.load(null, T0), M.newState(T0))
  assert.deepEqual(M.load(undefined, T0), M.newState(T0))
  const broken = { getItem() { throw new Error('нет доступа') }, setItem() { throw new Error('квота') } }
  assert.deepEqual(M.load(broken, T0), M.newState(T0))
  assert.equal(M.save(broken, M.newState(T0)), false)
  assert.equal(M.save(null, M.newState(T0)), false)
})

test('функции чистые: входное состояние не меняется', () => {
  const s = Object.freeze({ xp: 4, stats: Object.freeze([50, 50, 50]), time: T0 })
  const copy = JSON.stringify(s)
  M.tick(s, T0 + 30 * MIN)
  M.care(s, 1, T0 + 30 * MIN)
  M.view(s)
  assert.equal(JSON.stringify(s), copy)
})

test('данные для отрисовки: возраст, показатели, подсказки о потребностях', () => {
  const v = M.view({ xp: 6, stats: [10, 24, 25], time: T0 })
  assert.equal(v.age, 'Малыш')
  assert.equal(v.nextAge, 'Ребёнок')
  assert.equal(v.actionsToNext, 4)
  assert.deepEqual(v.stats.map(x => x.id), ['food', 'joy', 'energy'])
  assert.deepEqual(v.stats.map(x => x.name), ['Сытость', 'Радость', 'Силы'])
  assert.deepEqual(v.stats.map(x => x.value), [10, 24, 25])
  assert.deepEqual(v.needs, ['food', 'joy'])
  assert.deepEqual(M.view(M.newState(T0)).needs, [])
})

test('неизвестное действие и неверное время — понятные ошибки', () => {
  const s = M.newState(T0)
  assert.throws(() => M.care(s, 4, T0), RangeError)
  assert.throws(() => M.care(s, -1, T0), RangeError)
  assert.throws(() => M.care(s, 'x', T0), RangeError)
  assert.throws(() => M.tick(s, undefined), TypeError)
  assert.throws(() => M.tick(s, NaN), TypeError)
  assert.throws(() => M.newState('сейчас'), TypeError)
})
