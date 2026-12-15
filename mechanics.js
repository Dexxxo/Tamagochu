/* mechanics.js — правила «Маленького Тео».
 *
 * Без зависимостей, без DOM, без Date.now(): время всегда передаётся параметром now (мс).
 * Подключается в браузере обычным <script src="mechanics.js"> (глобальный TeoMechanics)
 * и в Node через require('./mechanics.js') — для тестов `node --test`.
 *
 * Все функции чистые: состояние на входе не меняется, на выходе новый объект.
 * Формат состояния совпадает с сохранением localStorage "teo.v1":
 *   { xp: число действий, stats: [сытость, радость, силы] (0–100), time: мс последнего пересчёта }
 */
(function (root, factory) {
  const api = factory()
  if (typeof module === 'object' && module.exports) module.exports = api
  else root.TeoMechanics = api
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict'

  const STORAGE_KEY = 'teo.v1'
  const TICK_MS = 60000 // раз в минуту каждый показатель падает на DECAY_PER_TICK
  const DECAY_PER_TICK = 1
  const STAT_MIN = 0
  const STAT_MAX = 100
  const ACTIONS_PER_STAGE = 5 // каждые 5 действий — новый возраст
  const LOW_STAT = 25 // ниже — показатель считается «просит внимания» (только подсказка для отрисовки)
  const AGES = ['Манюня', 'Малыш', 'Ребёнок', 'Подросток', 'Взрослый']
  const MAX_STAGE = AGES.length - 1
  const STATS = [
    { id: 'food', name: 'Сытость' },
    { id: 'joy', name: 'Радость' },
    { id: 'energy', name: 'Силы' }
  ]
  // delta — изменение [сытость, радость, силы]; индекс действия = индекс кнопки в index.html
  const ACTIONS = [
    { id: 'feed', delta: [35, 3, -4], say: 'Ням! Ещё кусочек?' },
    { id: 'play', delta: [-10, 35, -15], say: 'Лови мячик!' },
    { id: 'sleep', delta: [-6, 0, 40], say: 'Хр-р-р… 💤' },
    { id: 'pet', delta: [0, 12, 0], say: 'Гладь ещё! 💛' }
  ]
  const GROW_SAY = 'Я подрос! 💛'
  // Вкусняшки из «трёх в ряд»: что получает Тео за каждую собранную. Порядок как у STATS: [сытость, радость, силы].
  const TREATS = {
    meat: [4, 1, 0], // мясо
    bone: [1, 3, 0], // косточка
    apple: [2, 0, 2], // яблоко
    cheese: [3, 2, 0], // сыр
    milk: [1, 0, 3] // молоко
  }
  const MOVE_ENERGY = 1 // каждый засчитанный ход тратит силы
  const LEVEL_WIN_JOY = 10 // награда радостью за пройденный уровень
  const START_STATS = [65, 75, 80]

  const isNum = v => typeof v === 'number' && isFinite(v)
  const clamp = v => Math.min(STAT_MAX, Math.max(STAT_MIN, v))

  function needNow(now) {
    if (!isNum(now)) throw new TypeError('now должен быть числом (мс)')
  }

  function newState(now) {
    needNow(now)
    return { xp: 0, stats: START_STATS.slice(), time: now }
  }

  // Приводит что угодно (в том числе старое или испорченное сохранение) к корректному состоянию.
  function normalize(raw, now) {
    const base = newState(now)
    if (!raw || typeof raw !== 'object') return base
    const okStats = Array.isArray(raw.stats) && raw.stats.length === STATS.length && raw.stats.every(isNum)
    return {
      xp: isNum(raw.xp) && raw.xp >= 0 ? Math.floor(raw.xp) : 0,
      stats: okStats ? raw.stats.map(clamp) : base.stats,
      time: isNum(raw.time) ? raw.time : now
    }
  }

  function stageOf(xp) {
    if (!isNum(xp) || xp < 0) return 0
    return Math.min(MAX_STAGE, Math.floor(xp / ACTIONS_PER_STAGE))
  }

  // Время вне игры. Целые минуты списываются, остаток секунд сохраняется в time.
  // Если часы перевели назад (now < time), показатели не меняются, а time выравнивается по now.
  function tick(state, now) {
    needNow(now)
    const s = normalize(state, now)
    if (now < s.time) return { xp: s.xp, stats: s.stats, time: now }
    const ticks = Math.floor((now - s.time) / TICK_MS)
    if (ticks < 1) return s
    return {
      xp: s.xp,
      stats: s.stats.map(v => clamp(v - ticks * DECAY_PER_TICK)),
      time: s.time + ticks * TICK_MS
    }
  }

  // Действие игрока: сначала время вне игры, потом эффект кнопки, xp + 1.
  function care(state, index, now) {
    const action = ACTIONS[index]
    if (!action) throw new RangeError('Неизвестное действие: ' + index)
    const before = tick(state, now)
    const stageBefore = stageOf(before.xp)
    const after = {
      xp: before.xp + 1,
      stats: before.stats.map((v, j) => clamp(v + action.delta[j])),
      time: before.time
    }
    const stageAfter = stageOf(after.xp)
    const grew = stageAfter > stageBefore
    return {
      state: after,
      action: action.id,
      delta: action.delta.slice(),
      grew,
      stageBefore,
      stageAfter,
      message: grew ? GROW_SAY : action.say
    }
  }

  // Можно ли играть в «три в ряд»: без сил Тео просит спать.
  function canPlay(state) {
    return normalize(state, 0).stats[2] > 0
  }

  // Ход в «три в ряд». collected — сколько вкусняшек каждого вида убрали за ход, например { meat: 3, bone: 1 }.
  // Вкусняшки кормят Тео, ход тратит силы. xp здесь не растёт: возраст дают пройденные уровни (levelWon).
  function eat(state, collected, now) {
    const before = tick(state, now)
    const delta = [0, 0, -MOVE_ENERGY]
    for (const id of Object.keys(collected || {})) {
      const t = TREATS[id]
      const n = collected[id]
      if (!t || !isNum(n) || n <= 0) continue
      for (let j = 0; j < 3; j++) delta[j] += t[j] * n
    }
    const stats = before.stats.map((v, j) => clamp(v + delta[j]))
    return {
      state: { xp: before.xp, stats, time: before.time },
      delta,
      tired: stats[2] === 0
    }
  }

  // Уровень пройден: +1 xp (возраст растёт каждые 5 уровней) и немного радости.
  function levelWon(state, now) {
    const before = tick(state, now)
    const stageBefore = stageOf(before.xp)
    const after = {
      xp: before.xp + 1,
      stats: [before.stats[0], clamp(before.stats[1] + LEVEL_WIN_JOY), before.stats[2]],
      time: before.time
    }
    const stageAfter = stageOf(after.xp)
    const grew = stageAfter > stageBefore
    return { state: after, grew, stageBefore, stageAfter, message: grew ? GROW_SAY : 'Ура, уровень пройден! 🦴' }
  }

  // Данные для отрисовки: всё, что нужно показать, без обращения к правилам.
  function view(state) {
    const s = normalize(state, 0)
    const stage = stageOf(s.xp)
    const isAdult = stage === MAX_STAGE
    const left = isAdult ? 0 : ACTIONS_PER_STAGE - (s.xp % ACTIONS_PER_STAGE)
    const stats = STATS.map((st, i) => ({ id: st.id, name: st.name, value: s.stats[i], low: s.stats[i] < LOW_STAT }))
    return {
      stage,
      age: AGES[stage],
      nextAge: isAdult ? null : AGES[stage + 1],
      isAdult,
      xp: s.xp,
      actionsToNext: isAdult ? 0 : left,
      stats,
      needs: stats.filter(x => x.low).map(x => x.id),
      footer: isAdult ? 'Тео вырос! 💛' : 'До этапа «' + AGES[stage + 1] + '» ещё ' + left + ' 💛'
    }
  }

  // storage — localStorage или любой объект с getItem/setItem; null/undefined допустимы.
  function load(storage, now) {
    let raw = null
    try {
      raw = JSON.parse(storage.getItem(STORAGE_KEY))
    } catch (e) {
      raw = null
    }
    return normalize(raw, now)
  }

  function save(storage, state) {
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify({ xp: state.xp, stats: state.stats, time: state.time }))
      return true
    } catch (e) {
      return false
    }
  }

  return Object.freeze({
    STORAGE_KEY, TICK_MS, DECAY_PER_TICK, STAT_MIN, STAT_MAX, ACTIONS_PER_STAGE, LOW_STAT, MAX_STAGE,
    AGES: Object.freeze(AGES.slice()),
    STATS: Object.freeze(STATS.map(x => Object.freeze(x))),
    ACTIONS: Object.freeze(ACTIONS.map(x => Object.freeze(x))),
    TREATS: Object.freeze(Object.assign({}, TREATS)), MOVE_ENERGY, LEVEL_WIN_JOY,
    newState, normalize, stageOf, tick, care, canPlay, eat, levelWon, view, load, save
  })
})
