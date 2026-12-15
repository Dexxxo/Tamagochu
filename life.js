/* life.js — жизнь Тео: потребности, время, возраст за месяц, монеты, магазин, уход.
 *
 * Без зависимостей и без DOM. Время передаётся параметром now (мс), часовой пояс — tz (минуты от UTC,
 * как -new Date().getTimezoneOffset()). Все функции чистые: состояние на входе не меняется,
 * на выходе новое. Действия возвращают { state, ok, reason?, ... }; state всегда уже пересчитан по времени.
 *
 * Сохранение: localStorage "teo.v2". Старый "teo.v1" (одна лента показателей) здесь не читается.
 */
(function (root, factory) {
  const api = factory()
  if (typeof module === 'object' && module.exports) module.exports = api
  else root.TeoLife = api
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict'

  const MIN = 60000
  const HOUR = 3600000
  const DAY = 86400000
  const STORAGE_KEY = 'teo.v2'

  const NEEDS = ['food', 'water', 'fun', 'energy', 'clean', 'teeth']
  const NEED_NAMES = { food: 'Сытость', water: 'Вода', fun: 'Радость', energy: 'Силы', clean: 'Чистота', teeth: 'Зубки' }
  const LOW = 30 // ниже — Тео просит внимания

  // from — с какого дня жизни начинается возраст
  const STAGES = [
    { id: 'newborn', name: 'Новорождённый', from: 0 },
    { id: 'baby', name: 'Малыш', from: 3 },
    { id: 'puppy', name: 'Щенок', from: 8 },
    { id: 'teen', name: 'Подросток', from: 15 },
    { id: 'young', name: 'Молодой', from: 23 },
    { id: 'adult', name: 'Взрослый', from: 30 },
    { id: 'senior', name: 'Старичок', from: 365 }
  ]

  // Падение в пунктах за час (когда игрок в игре) и рост сил во сне.
  const TUNING = {
    newborn: { decay: { food: 14, water: 10, fun: 6, energy: 10, clean: 4, teeth: 0 }, sleepGain: 22 },
    baby: { decay: { food: 11, water: 8, fun: 7, energy: 8, clean: 3.5, teeth: 1 }, sleepGain: 20 },
    puppy: { decay: { food: 10, water: 8, fun: 9, energy: 7, clean: 3.5, teeth: 2 }, sleepGain: 18 },
    teen: { decay: { food: 9, water: 7, fun: 8, energy: 6, clean: 3, teeth: 2 }, sleepGain: 16 },
    young: { decay: { food: 8, water: 7, fun: 7, energy: 5.5, clean: 2.5, teeth: 1.5 }, sleepGain: 15 },
    adult: { decay: { food: 7, water: 6, fun: 6, energy: 5, clean: 2, teeth: 1.5 }, sleepGain: 14 },
    senior: { decay: { food: 6, water: 5, fun: 4, energy: 6, clean: 2, teeth: 1.5 }, sleepGain: 12 }
  }

  const STEP = 15 * MIN // шаг пересчёта
  const NIGHT_FROM = 22
  const NIGHT_TO = 7
  const SLEEP_DECAY = 0.4 // во сне всё, кроме сил, падает медленнее
  const OFFLINE_GAP = 5 * MIN // дольше — считаем, что игры не было
  const OFFLINE_RATE = 1 / 2.8 // без игрока всё падает медленнее
  const OFFLINE_FLOOR = 10 // и не ниже этого
  const STARVE_LIMIT = 36 * HOUR // столько у нижней границы без еды или воды, и Тео заболевает
  const SICK_MAX = 24 * HOUR // сам выздоравливает через сутки
  const TOY_FUN = 2 // мячик: радость в час
  const PILLOW_SLEEP = 1.3
  const WAKE_DAY = 80 // днём просыпается, когда силы выше
  const NAP_BELOW = 80 // лечь спать самому можно, пока силы ниже
  const PET_COOLDOWN = 8000
  const REJUV_DAYS = 30
  const REJUV_MIN_AGE = 3 * DAY // не младше малыша
  const DAILY_COINS = 20
  const TILES_PER_COIN = 4
  const LEVEL_COINS = 25
  const MOVE_LEFT_COINS = 2
  const BOOSTER_COINS = 2
  const COMBO_COINS = 2
  const START_COINS = 30

  const ALL_STAGES = STAGES.map(s => s.id)
  // kind: food | snack | water | care | medicine | elixir | toy | bed
  const ITEMS = {
    milk: { kind: 'food', name: 'Молоко', price: 4, pack: 1, stages: ['newborn', 'baby'], fx: { food: 30, water: 10 } },
    porridge: { kind: 'food', name: 'Каша', price: 6, pack: 1, stages: ['baby', 'puppy'], fx: { food: 35 } },
    puppyfood: { kind: 'food', name: 'Корм для щенков', price: 8, pack: 1, stages: ['puppy', 'teen'], fx: { food: 40 } },
    kibble: { kind: 'food', name: 'Сухой корм', price: 8, pack: 1, stages: ['teen', 'young', 'adult', 'senior'], fx: { food: 40 } },
    meat: { kind: 'food', name: 'Мясо', price: 20, pack: 1, stages: ['puppy', 'teen', 'young', 'adult', 'senior'], fx: { food: 25, fun: 15 } },
    treat: { kind: 'snack', name: 'Вкусняшка', price: 12, pack: 1, stages: ['puppy', 'teen', 'young', 'adult', 'senior'], fx: { fun: 20, food: 10, teeth: 5 } },
    water: { kind: 'water', name: 'Вода', price: 3, pack: 3, stages: ALL_STAGES, fx: { water: 40 } },
    paste: { kind: 'care', name: 'Зубная паста', price: 10, pack: 4, stages: ALL_STAGES, fx: { teeth: 60, fun: -3 } },
    shampoo: { kind: 'care', name: 'Шампунь', price: 12, pack: 3, stages: ALL_STAGES, fx: { clean: 70, fun: -5 } },
    medicine: { kind: 'medicine', name: 'Лекарство', price: 40, pack: 1, stages: ALL_STAGES, fx: {} },
    elixir: { kind: 'elixir', name: 'Эликсир молодости', price: 3000, pack: 1, stages: ALL_STAGES, fx: {} },
    ball: { kind: 'toy', name: 'Мячик', price: 60, pack: 1, durable: true, stages: ALL_STAGES, fx: {} },
    pillow: { kind: 'bed', name: 'Подушка', price: 120, pack: 1, durable: true, stages: ALL_STAGES, fx: {} }
  }

  const isNum = v => typeof v === 'number' && isFinite(v)
  const clamp = v => Math.min(100, Math.max(0, v))
  const round2 = v => Math.round(v * 100) / 100

  function needNow(now) {
    if (!isNum(now)) throw new TypeError('now должен быть числом (мс)')
  }

  function stageIndexOf(ageMs) {
    const days = (isNum(ageMs) ? Math.max(0, ageMs) : 0) / DAY
    let idx = 0
    STAGES.forEach((s, i) => { if (days >= s.from) idx = i })
    return idx
  }
  const stageOf = ageMs => STAGES[stageIndexOf(ageMs)]

  function isNight(ms, tz) {
    const h = new Date(ms + (tz || 0) * MIN).getUTCHours()
    return h >= NIGHT_FROM || h < NIGHT_TO
  }

  function localDay(ms, tz) {
    return new Date(ms + (tz || 0) * MIN).toISOString().slice(0, 10)
  }

  // ---------- состояние ----------
  function newGame(now, name) {
    needNow(now)
    return {
      v: 2,
      name: cleanName(name),
      bornAt: now,
      time: now,
      ageMs: 0,
      needs: { food: 80, water: 80, fun: 70, energy: 100, clean: 90, teeth: 100 },
      coins: START_COINS,
      items: { milk: 3, water: 3 },
      owned: {},
      sleeping: false,
      wokeUntil: 0,
      sick: false,
      sickMs: 0,
      starveMs: 0,
      lastPet: 0,
      lastDaily: '',
      tileBank: 0,
      bond: 50,
      lastGapMs: 0,
      lastGapAt: 0,
      stats: { levels: 0, rejuvenations: 0, fed: 0, bathed: 0, brushed: 0, coinsEarned: 0 }
    }
  }

  function cleanName(name) {
    const s = typeof name === 'string' ? name.trim().slice(0, 16) : ''
    return s || 'Тео'
  }

  // Приводит любое (в том числе испорченное) сохранение к корректному состоянию.
  function normalize(raw, now) {
    const base = newGame(now)
    if (!raw || typeof raw !== 'object') return base
    const needs = {}
    for (const n of NEEDS) needs[n] = raw.needs && isNum(raw.needs[n]) ? clamp(raw.needs[n]) : base.needs[n]
    const count = o => {
      const out = {}
      if (o && typeof o === 'object') for (const k of Object.keys(o)) if (ITEMS[k] && isNum(o[k]) && o[k] > 0) out[k] = Math.floor(o[k])
      return out
    }
    const owned = {}
    if (raw.owned && typeof raw.owned === 'object') for (const k of Object.keys(raw.owned)) if (ITEMS[k] && ITEMS[k].durable && raw.owned[k]) owned[k] = true
    const st = raw.stats && typeof raw.stats === 'object' ? raw.stats : {}
    const stat = k => (isNum(st[k]) && st[k] >= 0 ? Math.floor(st[k]) : 0)
    return {
      v: 2,
      name: cleanName(raw.name),
      bornAt: isNum(raw.bornAt) ? raw.bornAt : now,
      time: isNum(raw.time) ? raw.time : now,
      ageMs: isNum(raw.ageMs) && raw.ageMs >= 0 ? raw.ageMs : 0,
      needs,
      coins: isNum(raw.coins) && raw.coins >= 0 ? Math.floor(raw.coins) : base.coins,
      items: count(raw.items),
      owned,
      sleeping: !!raw.sleeping,
      wokeUntil: isNum(raw.wokeUntil) ? raw.wokeUntil : 0,
      sick: !!raw.sick,
      sickMs: isNum(raw.sickMs) && raw.sickMs >= 0 ? raw.sickMs : 0,
      starveMs: isNum(raw.starveMs) && raw.starveMs >= 0 ? raw.starveMs : 0,
      lastPet: isNum(raw.lastPet) ? raw.lastPet : 0,
      lastDaily: typeof raw.lastDaily === 'string' ? raw.lastDaily : '',
      tileBank: isNum(raw.tileBank) && raw.tileBank >= 0 ? Math.floor(raw.tileBank) % TILES_PER_COIN : 0,
      bond: isNum(raw.bond) ? clamp(raw.bond) : 50,
      lastGapMs: isNum(raw.lastGapMs) && raw.lastGapMs > 0 ? raw.lastGapMs : 0,
      lastGapAt: isNum(raw.lastGapAt) && raw.lastGapAt > 0 ? raw.lastGapAt : 0,
      stats: { levels: stat('levels'), rejuvenations: stat('rejuvenations'), fed: stat('fed'), bathed: stat('bathed'), brushed: stat('brushed'), coinsEarned: stat('coinsEarned') }
    }
  }

  // ---------- время ----------
  function advance(s, from, to, tz, offline) {
    let t = from
    while (t < to) {
      const dt = Math.min(STEP, to - t)
      const hrs = dt / HOUR
      const night = isNight(t + dt / 2, tz)
      const stage = stageOf(s.ageMs).id
      const tune = TUNING[stage]

      // сон: ночью сам, днём если совсем без сил; просыпается выспавшись
      if (!s.sleeping) {
        if (t >= s.wokeUntil && ((night && s.needs.energy < 85) || s.needs.energy <= 10)) s.sleeping = true
      } else if (s.needs.energy >= (night ? 100 : WAKE_DAY)) {
        s.sleeping = false
      }

      const rate = (offline ? OFFLINE_RATE : 1) * (s.sleeping ? SLEEP_DECAY : 1)
      const drop = (id, perHour) => {
        const v = s.needs[id]
        let nv = v - perHour * rate * hrs
        if (offline) nv = Math.max(nv, Math.min(v, OFFLINE_FLOOR))
        s.needs[id] = clamp(nv)
      }
      for (const id of ['food', 'water', 'fun', 'clean', 'teeth']) drop(id, tune.decay[id])
      if (s.sleeping) s.needs.energy = clamp(s.needs.energy + tune.sleepGain * (s.owned.pillow ? PILLOW_SLEEP : 1) * hrs)
      else drop('energy', tune.decay.energy)
      if (!s.sleeping && s.owned.ball) s.needs.fun = clamp(s.needs.fun + TOY_FUN * hrs)
      if (stage === 'newborn') s.needs.teeth = 100 // зубов ещё нет

      // привязанность: падает, если Тео долго в плохом состоянии, и не быстрее 1 пункта за 3 часа
      const avg = (s.needs.food + s.needs.water + s.needs.fun + s.needs.clean) / 4
      if (avg < 30) s.bond = clamp(s.bond - hrs / 3)

      // болезнь: долго без еды или воды
      const starving = s.needs.food <= OFFLINE_FLOOR || s.needs.water <= OFFLINE_FLOOR
      s.starveMs = starving ? s.starveMs + dt : Math.max(0, s.starveMs - dt)
      if (!s.sick && s.starveMs >= STARVE_LIMIT) { s.sick = true; s.sickMs = 0 }
      if (s.sick) {
        s.sickMs += dt
        if (s.sickMs >= SICK_MAX) { s.sick = false; s.sickMs = 0; s.starveMs = 0 }
      } else {
        s.ageMs += dt // растёт только здоровый
      }
      t += dt
    }
  }

  function tick(state, now, tz) {
    needNow(now)
    const s = normalize(state, now)
    if (now <= s.time) {
      s.time = Math.min(s.time, now) // часы назад: отсчёт от нового «сейчас»
      return finalize(s)
    }
    const gap = now - s.time
    advance(s, s.time, now, tz || 0, gap > OFFLINE_GAP)
    if (gap > OFFLINE_GAP) { s.lastGapMs = gap; s.lastGapAt = now }
    s.time = now
    return finalize(s)
  }

  function finalize(s) {
    for (const n of NEEDS) s.needs[n] = round2(s.needs[n])
    return s
  }

  // ---------- действия ----------
  const fail = (s, reason, extra) => Object.assign({ state: s, ok: false, reason }, extra || {})

  function prep(state, now, tz) {
    return tick(state, now, tz)
  }

  function useItem(s, id) {
    s.items[id] = (s.items[id] || 0) - 1
    if (s.items[id] <= 0) delete s.items[id]
  }

  const bondUp = (s, n) => { s.bond = clamp(s.bond + n) }

  function applyFx(s, fx) {
    const delta = {}
    for (const k of Object.keys(fx)) {
      const before = s.needs[k]
      s.needs[k] = round2(clamp(before + fx[k]))
      delta[k] = round2(s.needs[k] - before)
    }
    return delta
  }

  function checkCommon(s, it, id) {
    if (!it) return 'bad-item'
    if (s.sleeping) return 'sleeping'
    if (!(s.items[id] > 0)) return 'none'
    if (!it.stages.includes(stageOf(s.ageMs).id)) return 'not-for-age'
    return null
  }

  function feed(state, id, now, tz) {
    const s = prep(state, now, tz)
    const it = ITEMS[id]
    if (!it || (it.kind !== 'food' && it.kind !== 'snack')) return fail(s, 'bad-item')
    const bad = checkCommon(s, it, id)
    if (bad) return fail(s, bad)
    if (s.needs.food >= (it.kind === 'snack' ? 97 : 90)) return fail(s, 'full')
    useItem(s, id)
    s.stats.fed++
    bondUp(s, 1)
    const delta = applyFx(s, it.fx)
    return { state: s, ok: true, item: id, delta }
  }

  function drink(state, now, tz) {
    const s = prep(state, now, tz)
    const bad = checkCommon(s, ITEMS.water, 'water')
    if (bad) return fail(s, bad)
    if (s.needs.water >= 90) return fail(s, 'full')
    useItem(s, 'water')
    bondUp(s, 0.5)
    return { state: s, ok: true, item: 'water', delta: applyFx(s, ITEMS.water.fx) }
  }

  function brush(state, now, tz) {
    const s = prep(state, now, tz)
    const bad = checkCommon(s, ITEMS.paste, 'paste')
    if (bad) return fail(s, bad)
    if (stageOf(s.ageMs).id === 'newborn') return fail(s, 'no-teeth')
    if (s.needs.teeth >= 90) return fail(s, 'already-clean')
    useItem(s, 'paste')
    s.stats.brushed++
    bondUp(s, 0.5)
    return { state: s, ok: true, item: 'paste', delta: applyFx(s, ITEMS.paste.fx) }
  }

  function bath(state, now, tz) {
    const s = prep(state, now, tz)
    const bad = checkCommon(s, ITEMS.shampoo, 'shampoo')
    if (bad) return fail(s, bad)
    if (s.needs.clean >= 85) return fail(s, 'already-clean')
    useItem(s, 'shampoo')
    s.stats.bathed++
    bondUp(s, 0.5)
    return { state: s, ok: true, item: 'shampoo', delta: applyFx(s, ITEMS.shampoo.fx) }
  }

  function pet(state, now, tz) {
    const s = prep(state, now, tz)
    if (s.sleeping) return fail(s, 'sleeping')
    if (now - s.lastPet < PET_COOLDOWN) return fail(s, 'cooldown')
    s.lastPet = now
    bondUp(s, 0.5)
    return { state: s, ok: true, delta: applyFx(s, { fun: 3 }) }
  }

  // Уложить спать или разбудить. Спать можно, пока силы ниже 80.
  function toggleSleep(state, now, tz) {
    const s = prep(state, now, tz)
    if (s.sleeping) {
      s.sleeping = false
      s.wokeUntil = now + HOUR
      return { state: s, ok: true, sleeping: false }
    }
    if (s.needs.energy >= NAP_BELOW) return fail(s, 'not-tired')
    s.sleeping = true
    return { state: s, ok: true, sleeping: true }
  }

  function medicine(state, now, tz) {
    const s = prep(state, now, tz)
    if (!(s.items.medicine > 0)) return fail(s, 'none')
    if (!s.sick) return fail(s, 'healthy')
    useItem(s, 'medicine')
    s.sick = false
    s.sickMs = 0
    s.starveMs = 0
    bondUp(s, 2)
    return { state: s, ok: true, item: 'medicine' }
  }

  function elixir(state, now, tz) {
    const s = prep(state, now, tz)
    if (!(s.items.elixir > 0)) return fail(s, 'none')
    const stageBefore = stageIndexOf(s.ageMs)
    useItem(s, 'elixir')
    s.ageMs = Math.max(Math.min(s.ageMs, REJUV_MIN_AGE), s.ageMs - REJUV_DAYS * DAY)
    s.stats.rejuvenations++
    return { state: s, ok: true, item: 'elixir', stageBefore, stageAfter: stageIndexOf(s.ageMs), ageDays: Math.floor(s.ageMs / DAY) }
  }

  // Тео поздоровался после перерыва: сообщение «ты вернулся» больше не показываем.
  function greeted(state, now) {
    const s = normalize(state, now)
    s.lastGapMs = 0
    return s
  }

  // Чем накормить сейчас: подходящая по возрасту еда из запаса. Сначала обычная еда (самая дешёвая), потом вкусняшка.
  function bestFood(state, now) {
    const s = normalize(state, isNum(now) ? now : 0)
    const stage = stageOf(s.ageMs).id
    const have = Object.keys(s.items).filter(id => ITEMS[id] && ITEMS[id].stages.includes(stage))
    const foods = have.filter(id => ITEMS[id].kind === 'food').sort((a, b) => ITEMS[a].price - ITEMS[b].price)
    if (foods.length) return foods[0]
    return have.find(id => ITEMS[id].kind === 'snack') || null
  }

  function rename(state, name, now) {
    const s = normalize(state, now)
    s.name = cleanName(name)
    return s
  }

  // ---------- магазин и монеты ----------
  function buy(state, id, qty, now, tz) {
    const s = prep(state, now, tz)
    const it = ITEMS[id]
    const n = qty == null ? 1 : qty
    if (!it) return fail(s, 'bad-item')
    if (!Number.isInteger(n) || n < 1 || n > 99) return fail(s, 'bad-qty')
    if (it.durable) {
      if (s.owned[id]) return fail(s, 'owned')
      if (n !== 1) return fail(s, 'bad-qty')
    }
    const cost = it.price * n
    if (s.coins < cost) return fail(s, 'poor', { need: cost - s.coins })
    s.coins -= cost
    if (it.durable) s.owned[id] = true
    else s.items[id] = (s.items[id] || 0) + it.pack * n
    return { state: s, ok: true, item: id, qty: n, cost }
  }

  function earn(state, amount, now) {
    const s = normalize(state, now)
    const a = isNum(amount) ? Math.max(0, Math.floor(amount)) : 0
    s.coins += a
    s.stats.coinsEarned += a
    return s
  }

  // Монеты за ход в «три в ряд». summary — Match3.play().summary. Остаток плиток копится в tileBank.
  function rewardMove(state, summary, now) {
    const s = normalize(state, now)
    const cleared = summary && isNum(summary.cleared) ? Math.max(0, summary.cleared) : 0
    const total = s.tileBank + cleared
    let coins = Math.floor(total / TILES_PER_COIN)
    s.tileBank = total % TILES_PER_COIN
    if (summary && Array.isArray(summary.specialsUsed)) coins += summary.specialsUsed.length * BOOSTER_COINS
    if (summary && summary.combo >= 3) coins += COMBO_COINS
    s.coins += coins
    s.stats.coinsEarned += coins
    return { state: s, coins }
  }

  function rewardLevel(state, movesLeft, now) {
    const s = normalize(state, now)
    const left = isNum(movesLeft) ? Math.max(0, Math.floor(movesLeft)) : 0
    const coins = LEVEL_COINS + MOVE_LEFT_COINS * left
    s.coins += coins
    s.stats.coinsEarned += coins
    s.stats.levels++
    bondUp(s, 1)
    return { state: s, coins }
  }

  function claimDaily(state, now, tz) {
    const s = prep(state, now, tz)
    const key = localDay(now, tz)
    if (s.lastDaily === key) return fail(s, 'claimed')
    s.lastDaily = key
    s.coins += DAILY_COINS
    s.stats.coinsEarned += DAILY_COINS
    return { state: s, ok: true, coins: DAILY_COINS }
  }

  // ---------- данные для экрана ----------
  function view(state, now) {
    const s = normalize(state, isNum(now) ? now : 0)
    const idx = stageIndexOf(s.ageMs)
    const st = STAGES[idx]
    const next = STAGES[idx + 1] || null
    const needs = NEEDS.map(id => {
      const value = Math.round(s.needs[id])
      return { id, name: NEED_NAMES[id], value, low: value < LOW, hidden: id === 'teeth' && st.id === 'newborn' }
    })
    return {
      name: s.name,
      stage: { id: st.id, name: st.name, index: idx },
      nextStage: next ? { id: next.id, name: next.name } : null,
      ageDays: Math.floor(s.ageMs / DAY),
      daysToNext: next ? Math.max(0, Math.ceil(next.from - s.ageMs / DAY)) : null,
      needs,
      wants: needs.filter(n => n.low && !n.hidden).map(n => n.id),
      coins: s.coins,
      sleeping: s.sleeping,
      sick: s.sick,
      bond: Math.round(s.bond),
      away: s.lastGapMs > 0 ? { ms: s.lastGapMs, at: s.lastGapAt } : null,
      items: Object.assign({}, s.items),
      owned: Object.assign({}, s.owned)
    }
  }

  // Для магазина: что можно купить и подходит ли Тео сейчас.
  function shop(state, now) {
    const s = normalize(state, isNum(now) ? now : 0)
    const stage = stageOf(s.ageMs).id
    return Object.keys(ITEMS).map(id => {
      const it = ITEMS[id]
      return {
        id,
        name: it.name,
        kind: it.kind,
        price: it.price,
        pack: it.pack,
        durable: !!it.durable,
        fitsNow: it.stages.includes(stage),
        owned: !!s.owned[id],
        have: s.items[id] || 0,
        canAfford: s.coins >= it.price
      }
    })
  }

  // ---------- сохранение ----------
  function load(storage, now) {
    needNow(now)
    let raw = null
    try {
      raw = JSON.parse(storage.getItem(STORAGE_KEY))
    } catch (e) {
      raw = null
    }
    return raw ? normalize(raw, now) : newGame(now)
  }

  function save(storage, state) {
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(state))
      return true
    } catch (e) {
      return false
    }
  }

  const freezeDeep = o => {
    Object.values(o).forEach(v => { if (v && typeof v === 'object') freezeDeep(v) })
    return Object.freeze(o)
  }

  return Object.freeze({
    STORAGE_KEY, NEEDS, NEED_NAMES, LOW, DAY, HOUR, MIN,
    STAGES: freezeDeep(STAGES.map(s => Object.assign({}, s))),
    ITEMS: freezeDeep(JSON.parse(JSON.stringify(ITEMS))),
    TUNING: freezeDeep(JSON.parse(JSON.stringify(TUNING))),
    stageOf, isNight, localDay,
    newGame, normalize, tick,
    feed, drink, brush, bath, pet, toggleSleep, medicine, elixir, rename, greeted, bestFood,
    buy, earn, rewardMove, rewardLevel, claimDaily,
    view, shop, load, save
  })
})
