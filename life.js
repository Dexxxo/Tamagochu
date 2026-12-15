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
  // Тео всегда новорождённый. Вместо взросления у него счётчик жизни: LIFE_MS при хорошем уходе, быстрее при плохом.
  const STAGES = [{ id: 'newborn', name: 'Новорождённый', from: 0 }]
  const LIFE_MS = 30 * DAY // сколько жизни при хорошем уходе
  const BURN_MAX = 3 // как быстро тает счётчик при совсем плохом уходе
  const CARE_OK = 60 // средняя сытость, вода, радость и чистота не ниже этого: счётчик идёт в обычном темпе
  // Настроение по остатку жизни: сначала весёлый, потом спокойный, уставший, слабый
  const PHASES = [
    { id: 'joy', from: 0.7 }, { id: 'calm', from: 0.4 }, { id: 'tired', from: 0.15 }, { id: 'weak', from: 0.0001 }, { id: 'faded', from: 0 }
  ]

  // Падение в пунктах за час (когда игрок в игре) и рост сил во сне.
  const TUNING = {
    newborn: { decay: { food: 14, water: 10, fun: 6, energy: 10, clean: 4, teeth: 0 }, sleepGain: 22 }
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
  const DAILY_COINS = 20
  const TILES_PER_COIN = 4
  const LEVEL_COINS = 25
  const MOVE_LEFT_COINS = 2
  const BOOSTER_COINS = 2
  const COMBO_COINS = 2
  const START_COINS = 30
  // Запас станций мира: что и сколько помещается, и сколько фишек нужно на одну единицу запаса.
  const STOCK_CAP = { food: 8, water: 8, bubble: 3, toy: 5 }
  const STOCK_PER = { food: 1, water: 1, bubble: 3, toy: 2 } // фишек на единицу
  const HEART_FUN = 3, HEART_BOND = 0.5
  const TOY_PLAY_FUN = 25

  const ALL_STAGES = STAGES.map(s => s.id)
  // kind: food | snack | water | care | medicine | elixir | toy | bed
  const ITEMS = {
    milk: { kind: 'food', name: 'Молоко', price: 4, pack: 1, stages: ['newborn'], fx: { food: 30, water: 10 } },
    porridge: { kind: 'food', name: 'Каша', price: 6, pack: 1, stages: ['newborn'], fx: { food: 35 } },
    treat: { kind: 'snack', name: 'Вкусняшка', price: 12, pack: 1, stages: ['newborn'], fx: { fun: 20, food: 10, teeth: 5 } },
    water: { kind: 'water', name: 'Вода', price: 3, pack: 3, stages: ALL_STAGES, fx: { water: 40 } },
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

  function stageIndexOf() { return 0 } // возраст один
  const stageOf = ageMs => STAGES[stageIndexOf(ageMs)]

  // Во сколько раз быстрее обычного тает жизнь при таком уходе (1 = обычно, до BURN_MAX при совсем плохом)
  function burnRate(needs, sick) {
    const avg = (needs.food + needs.water + needs.fun + needs.clean) / 4
    let b = 1 + (BURN_MAX - 1) * clamp01((CARE_OK - avg) / CARE_OK)
    if (sick) b *= 1.5
    return Math.min(BURN_MAX, b)
  }
  const clamp01 = v => Math.min(1, Math.max(0, v))

  function phaseOf(fraction, faded) {
    if (faded || fraction <= 0) return 'faded'
    for (const p of PHASES) if (fraction >= p.from) return p.id
    return 'weak'
  }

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
      lifeV: 1,
      needs: { food: 80, water: 80, fun: 70, energy: 100, clean: 90, teeth: 100 },
      coins: START_COINS,
      items: { milk: 3, water: 3 },
      owned: {},
      sleeping: false,
      wokeUntil: 0,
      faded: false,
      sick: false,
      sickMs: 0,
      starveMs: 0,
      lastPet: 0,
      lastDaily: '',
      tileBank: 0,
      stars: 0,
      toyCharges: 0,
      bank: { bubble: 0, toy: 0 }, // остатки фишек до целой единицы запаса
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
      ageMs: isNum(raw.ageMs) && raw.ageMs >= 0 ? Math.min(raw.ageMs, raw.lifeV === 1 ? LIFE_MS : LIFE_MS * 0.3) : 0, // старые сохранения с возрастами начинают с 30% счётчика
      lifeV: 1,
      faded: !!raw.faded && isNum(raw.ageMs) && raw.ageMs >= LIFE_MS,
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
      stars: isNum(raw.stars) && raw.stars >= 0 ? Math.floor(raw.stars) : 0,
      toyCharges: isNum(raw.toyCharges) && raw.toyCharges >= 0 ? Math.min(STOCK_CAP.toy, Math.floor(raw.toyCharges)) : 0,
      bank: {
        bubble: raw.bank && isNum(raw.bank.bubble) && raw.bank.bubble >= 0 ? Math.floor(raw.bank.bubble) % STOCK_PER.bubble : 0,
        toy: raw.bank && isNum(raw.bank.toy) && raw.bank.toy >= 0 ? Math.floor(raw.bank.toy) % STOCK_PER.toy : 0
      },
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
      const stage = 'newborn'
      const tune = TUNING[stage]
      if (s.faded) { s.sleeping = true; t += dt; continue } // крепко спит, пока не разбудит эликсир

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
      }
      // жизнь тает: в обычном темпе при хорошем уходе, быстрее при плохом, без игрока не медленнее обычного
      const burn = burnRate(s.needs, s.sick)
      s.ageMs += dt * (offline ? Math.max(1, burn * OFFLINE_RATE) : burn)
      if (s.ageMs >= LIFE_MS) { s.ageMs = LIFE_MS; s.faded = true; s.sleeping = true }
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
    if (s.faded) return 'faded'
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

  // У новорождённого зубов нет, а он теперь всегда новорождённый: действие оставлено для совместимости
  function brush(state, now, tz) {
    const s = prep(state, now, tz)
    return fail(s, 'no-teeth')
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
    if (s.faded) return fail(s, 'faded')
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
    if (s.faded) return fail(s, 'faded')
    if (!(s.items.medicine > 0)) return fail(s, 'none')
    if (!s.sick) return fail(s, 'healthy')
    useItem(s, 'medicine')
    s.sick = false
    s.sickMs = 0
    s.starveMs = 0
    bondUp(s, 2)
    return { state: s, ok: true, item: 'medicine' }
  }

  // Эликсир молодости откатывает счётчик на 30 дней назад (то есть добавляет 30 дней жизни) и будит, если Тео крепко спит
  function elixir(state, now, tz) {
    const s = prep(state, now, tz)
    if (!(s.items.elixir > 0)) return fail(s, 'none')
    const wasFaded = s.faded
    useItem(s, 'elixir')
    s.ageMs = Math.max(0, s.ageMs - REJUV_DAYS * DAY)
    s.faded = false
    s.stats.rejuvenations++
    if (wasFaded) {
      s.sleeping = false
      s.wokeUntil = now + HOUR
      for (const n of ['food', 'water', 'fun', 'clean']) s.needs[n] = Math.max(s.needs[n], 60)
      s.needs.energy = Math.max(s.needs.energy, 70)
    }
    s.sick = false; s.sickMs = 0; s.starveMs = 0
    return { state: s, ok: true, item: 'elixir', wasFaded, leftDays: Math.ceil((LIFE_MS - s.ageMs) / DAY), ageDays: Math.floor(s.ageMs / DAY) }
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

  // ---------- запас станций мира ----------
  const foodCount = s => Object.keys(s.items).reduce((n, id) => n + (ITEMS[id] && ITEMS[id].kind === 'food' ? s.items[id] : 0), 0)
  const stockOf = s => ({ food: foodCount(s), water: s.items.water || 0, bubble: s.items.shampoo || 0, toy: s.toyCharges })

  // Положить собранные за уровень ресурсы в станции. resources: { food, water, bubble, toy, heart, star } — число фишек.
  // Лишнее, что не влезло в миску или ванночку, превращается в монеты (4 фишки = монета). Возвращает, что принято и что ушло в монеты.
  function deposit(state, resources, now, tz) {
    const s = prep(state, now, tz)
    const res = resources && typeof resources === 'object' ? resources : {}
    const n = k => (isNum(res[k]) && res[k] > 0 ? Math.floor(res[k]) : 0)
    const accepted = { food: 0, water: 0, bubble: 0, toy: 0, heart: 0, star: 0 } // фишек
    const over = { food: 0, water: 0, bubble: 0, toy: 0 } // фишек, которые не влезли
    // еда и вода: фишка = порция
    const foodFree = Math.max(0, STOCK_CAP.food - foodCount(s))
    const food = Math.min(n('food'), foodFree)
    if (food) s.items.porridge = (s.items.porridge || 0) + food
    accepted.food = food; over.food = n('food') - food
    const waterFree = Math.max(0, STOCK_CAP.water - (s.items.water || 0))
    const water = Math.min(n('water'), waterFree)
    if (water) s.items.water = (s.items.water || 0) + water
    accepted.water = water; over.water = n('water') - water
    // пузыри и мячи: несколько фишек = единица запаса, остаток копится в bank
    for (const [k, store] of [['bubble', 'shampoo'], ['toy', null]]) {
      let units = Math.floor((s.bank[k] + n(k)) / STOCK_PER[k])
      let rest = (s.bank[k] + n(k)) % STOCK_PER[k]
      const have = k === 'bubble' ? s.items.shampoo || 0 : s.toyCharges
      const free = Math.max(0, STOCK_CAP[k] - have)
      const take = Math.min(units, free)
      if (take) { if (store) s.items[store] = have + take; else s.toyCharges = have + take }
      if (take < units) { over[k] = (units - take) * STOCK_PER[k]; rest = 0 } // полный запас: остаток не копим
      accepted[k] = n(k) - over[k]
      s.bank[k] = rest
    }
    // сердечки радуют сразу, звёзды копятся на декор
    const hearts = n('heart')
    if (hearts) { applyFx(s, { fun: HEART_FUN * hearts }); bondUp(s, HEART_BOND * hearts) }
    accepted.heart = hearts
    const stars = n('star')
    s.stars += stars
    accepted.star = stars
    // что не влезло, уходит в монеты
    const overflow = over.food + over.water + over.bubble + over.toy
    const total = s.tileBank + overflow
    const coins = Math.floor(total / TILES_PER_COIN)
    s.tileBank = total % TILES_PER_COIN
    s.coins += coins
    s.stats.coinsEarned += coins
    return { state: s, ok: true, accepted, over, coins, stock: stockOf(s) }
  }

  // Поиграть с игрушкой из запаса: тратит одну зарядку.
  function playToy(state, now, tz) {
    const s = prep(state, now, tz)
    if (s.faded) return fail(s, 'faded')
    if (s.sleeping) return fail(s, 'sleeping')
    if (!(s.toyCharges > 0)) return fail(s, 'none')
    if (s.needs.fun >= 90) return fail(s, 'full')
    s.toyCharges--
    bondUp(s, 1)
    return { state: s, ok: true, item: 'toy', delta: applyFx(s, { fun: TOY_PLAY_FUN, energy: -4 }) }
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
    const idx = 0
    const st = STAGES[0]
    const needs = NEEDS.map(id => {
      const value = Math.round(s.needs[id])
      return { id, name: NEED_NAMES[id], value, low: value < LOW, hidden: id === 'teeth' && st.id === 'newborn' }
    })
    return {
      name: s.name,
      stage: { id: st.id, name: st.name, index: idx },
      nextStage: null,
      ageDays: Math.floor(s.ageMs / DAY),
      daysToNext: null,
      life: lifeView(s),
      faded: s.faded,
      needs,
      wants: needs.filter(n => n.low && !n.hidden).map(n => n.id),
      coins: s.coins,
      sleeping: s.sleeping,
      sick: s.sick,
      bond: Math.round(s.bond),
      away: s.lastGapMs > 0 ? { ms: s.lastGapMs, at: s.lastGapAt } : null,
      items: Object.assign({}, s.items),
      owned: Object.assign({}, s.owned),
      stock: stockOf(s),
      stockCap: Object.assign({}, STOCK_CAP),
      stars: s.stars
    }
  }

  // Счётчик жизни: сколько осталось сейчас, сколько останется при таком уходе (projectedMs), настроение по остатку
  function lifeView(s) {
    const leftMs = Math.max(0, LIFE_MS - s.ageMs)
    const fraction = leftMs / LIFE_MS
    const burn = s.faded ? 1 : burnRate(s.needs, s.sick)
    return {
      totalMs: LIFE_MS, leftMs, leftDays: leftMs / DAY, fraction: round2(fraction),
      burn: round2(burn), projectedMs: Math.round(leftMs / burn), phase: phaseOf(fraction, s.faded)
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
    stageOf, isNight, localDay, burnRate, phaseOf, LIFE_MS,
    newGame, normalize, tick,
    feed, drink, brush, bath, pet, toggleSleep, medicine, elixir, rename, greeted, bestFood,
    buy, earn, rewardMove, rewardLevel, claimDaily, deposit, playToy, STOCK_CAP, STOCK_PER,
    view, shop, load, save
  })
})
