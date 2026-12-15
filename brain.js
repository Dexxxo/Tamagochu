/* brain.js — что Тео делает и где находится. Только решения, никакой отрисовки.
 *
 * decide(view, ctx) возвращает одно «намерение»: в какой комнате и у какого предмета Тео,
 * какое действие (action), какая мимика (emotion), сколько держать (ms) и какой значок в облачке (bubble).
 * Codex рисует. Случайность приходит параметром ctx.rand, поэтому всё проверяется тестами.
 *
 *   view — результат TeoLife.view()
 *   ctx  — { rand: () => 0..1, here: { room }, viewRoom: комната, которую сейчас смотрит игрок }
 */
(function (root, factory) {
  const api = factory()
  if (typeof module === 'object' && module.exports) module.exports = api
  else root.TeoBrain = api
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict'

  const ROOMS = ['kitchen', 'main', 'bath'] // слева направо
  const HOP_MS = 2500 // сколько идти из комнаты в соседнюю
  const SPOTS = {
    kitchen: ['food-bowl', 'water-bowl', 'window'],
    // 'bed' и 'tub' сюда не входят: в лежанку и ванну Тео идёт только по делу (сон, купание)
    main: ['toy-basket', 'ball', 'window', 'phone', 'door', 'center'],
    bath: ['sink', 'mat']
  }

  // Что делает Тео, когда нужды в порядке. emotion — мимика, ms — сколько держать (от, до).
  // rooms — где так бывает. По возрастам разные веса: щенок носится, старичок лежит.
  const IDLE = {
    sit: { emotion: 'joy', ms: [7000, 14000], rooms: ['main', 'kitchen', 'bath'], spot: 'center' },
    lie: { emotion: 'drowsy', ms: [6000, 14000], rooms: ['main'], spot: 'center' },
    sniff: { emotion: 'curiosity', ms: [3000, 6000], rooms: ['main', 'kitchen', 'bath'], spot: 'center' },
    scratch: { emotion: 'pet', ms: [2500, 4500], rooms: ['main'], spot: 'center' },
    stretch: { emotion: 'joy', ms: [2000, 3500], rooms: ['main'], spot: 'center' },
    yawn: { emotion: 'yawn', ms: [1500, 2500], rooms: ['main'], spot: 'center' },
    wag: { emotion: 'joy', ms: [2000, 4000], rooms: ['main', 'kitchen'], spot: 'center' },
    'look-window': { emotion: 'curiosity', ms: [4000, 8000], rooms: ['main', 'kitchen'], spot: 'window' },
    'chase-tail': { emotion: 'laugh', ms: [3000, 5000], rooms: ['main'], spot: 'center' },
    zoomies: { emotion: 'laugh', ms: [3000, 6000], rooms: ['main'], spot: 'center' },
    roll: { emotion: 'laugh', ms: [2500, 4000], rooms: ['main'], spot: 'center' },
    'play-toy': { emotion: 'joy', ms: [5000, 9000], rooms: ['main'], spot: 'ball', needs: 'ball' },
    'bring-toy': { emotion: 'joy', ms: [3000, 5000], rooms: ['main'], spot: 'center', needs: 'ball' },
    tumble: { emotion: 'surprise', ms: [2500, 4000], rooms: ['main'], spot: 'center' },
    crawl: { emotion: 'curiosity', ms: [4000, 8000], rooms: ['main'], spot: 'center' },
    'wobble-walk': { emotion: 'joy', ms: [3000, 6000], rooms: ['main', 'kitchen'], spot: 'center' },
    squeak: { emotion: 'cry', ms: [1500, 3000], rooms: ['main'], spot: 'center' }
  }

  // Тео всегда новорождённый, поэтому дела зависят от фазы счётчика жизни (view.life.phase):
  // joy — счастливый и весёлый, calm — спокойный, tired — уставший, weak — слабый, faded — крепко спит до эликсира.
  // Правило: без игры Тео не валяется на полу. Лежит он только когда спит или болеет, и тогда в корзинке.
  // Пока игрок играет, Тео в основном сидит и смотрит на поле: так видно, что он «болеет» за игру.
  const WEIGHTS = {
    joy: { sit: 7, wag: 2, sniff: 2, crawl: 2, 'look-window': 1, scratch: 1, 'play-toy': 1 },
    calm: { sit: 8, sniff: 2, crawl: 2, 'look-window': 1, yawn: 1, scratch: 1 },
    tired: { sit: 6, yawn: 4, crawl: 1 },
    weak: { sit: 6, yawn: 3, squeak: 1 }
  }
  const PHASE_SAD = { tired: ['sit', 'wag', 'sniff', 'crawl', 'squeak'], weak: ['sit', 'wag', 'sniff', 'crawl', 'squeak', 'yawn'] }
  const phaseOf = view => (view.life && WEIGHTS[view.life.phase] ? view.life.phase : 'joy')

  // Что просит Тео, когда не хватает. need — id потребности, порог в view.low (30).
  // Порядок и вес решают, что важнее: вода, потом еда, потом радость, потом чистота и зубки.
  const ASK = [
    { need: 'water', weight: 5, room: 'kitchen', spot: 'water-bowl', bubble: 'water' },
    { need: 'food', weight: 4, room: 'kitchen', spot: 'food-bowl', bubble: 'food' },
    { need: 'fun', weight: 3, room: 'main', spot: 'toy-basket', bubble: 'fun' },
    { need: 'clean', weight: 2, room: 'bath', spot: 'tub', bubble: 'clean' },
    { need: 'teeth', weight: 1, room: 'bath', spot: 'sink', bubble: 'teeth' }
  ]
  const ASK_EMOTION = { water: 'beg', food: 'beg', fun: 'sadness', clean: 'guilt', teeth: 'guilt' }

  // Режим веранды: весь дом это одна комната main, станции (миски, ванночка, лежанка, игрушки) — точки на её полу.
  let STRIP = false
  const setStrip = on => { STRIP = !!on }

  const roomIndex = r => Math.max(0, ROOMS.indexOf(r))

  // Путь по комнатам, включая начальную и конечную: ['kitchen','main','bath'].
  function path(from, to) {
    const a = roomIndex(from)
    const b = roomIndex(to)
    const out = []
    const step = a <= b ? 1 : -1
    for (let i = a; i !== b + step; i += step) out.push(ROOMS[i])
    return out
  }

  const travelMs = (from, to) => (path(from, to).length - 1) * HOP_MS

  function pickWeighted(table, rand) {
    const keys = Object.keys(table)
    const total = keys.reduce((s, k) => s + table[k], 0)
    let x = rand() * total
    for (const k of keys) {
      x -= table[k]
      if (x < 0) return k
    }
    return keys[keys.length - 1]
  }

  function intent(here, room, spot, action, emotion, ms, why, bubble) {
    if (STRIP) { here = 'main'; room = 'main' }
    return { room, spot, action, emotion, ms, why, bubble: bubble || null, path: path(here, room), travelMs: travelMs(here, room) }
  }

  // Что сейчас важнее всего: 'sleeping' | 'sick' | 'need-<id>' | 'tired' | 'ok'
  function situation(view) {
    if (view.faded) return 'faded'
    if (view.sleeping) return 'sleeping'
    if (view.sick) return 'sick'
    let best = null
    for (const a of ASK) {
      const n = view.needs.find(x => x.id === a.need)
      if (!n || n.hidden || !n.low) continue
      const score = a.weight * 100 + (30 - n.value)
      if (!best || score > best.score) best = { a, score }
    }
    if (best) return 'need-' + best.a.need
    const energy = view.needs.find(n => n.id === 'energy')
    if (energy && energy.value < 20) return 'tired'
    return 'ok'
  }

  function decide(view, ctx) {
    const c = ctx || {}
    const rand = c.rand || (() => 0.5)
    const here = c.here && ROOMS.includes(c.here.room) ? c.here.room : 'main'
    const phase = phaseOf(view)
    const need = id => view.needs.find(n => n.id === id)
    const sit = situation(view)

    if (sit === 'faded') return intent(here, 'main', 'bed', 'sleep', 'sleep', 0, 'faded', 'elixir')
    if (sit === 'sleeping') return intent(here, 'main', 'bed', 'sleep', 'sleep', 0, 'sleeping')
    if (sit === 'sick') return intent(here, 'main', 'bed', 'lie-sick', 'sick', 0, 'sick', 'medicine')
    if (sit.startsWith('need-')) {
      const a = ASK.find(x => x.need === sit.slice(5))
      const emotion = (a.need === 'food' || a.need === 'water') ? 'cry' : ASK_EMOTION[a.need]
      return intent(here, a.room, a.spot, 'ask', emotion, 0, sit, a.bubble)
    }
    if (sit === 'tired') return intent(here, 'main', 'bed', 'yawn', 'yawn', 0, 'tired', 'energy')

    // Идёт за игроком, если тот листает в другую комнату.
    const followP = 0.45 + (typeof view.bond === 'number' ? view.bond : 50) * 0.0055 // чем сильнее привязан, тем чаще идёт за игроком
    if (c.viewRoom && ROOMS.includes(c.viewRoom) && c.viewRoom !== here && rand() < followP) {
      return intent(here, c.viewRoom, 'center', 'crawl', 'joy', 0, 'follow')
    }

    // Иначе занимается своими делами.
    const weights = {}
    for (const k of Object.keys(WEIGHTS[phase])) {
      const def = IDLE[k]
      if (def.needs === 'ball' && !view.owned.ball) continue
      weights[k] = WEIGHTS[phase][k]
    }
    const action = pickWeighted(weights, rand)
    const def = IDLE[action]
    // иногда уходит гулять в другую комнату, если это дело там возможно
    const others = STRIP ? [] : def.rooms.filter(r => r !== here)
    const wander = def.rooms.includes(here) && others.length > 0 && rand() < 0.25
    const room = wander ? others[Math.floor(rand() * others.length) % others.length] : def.rooms.includes(here) ? here : def.rooms[0]
    const ms = Math.round(def.ms[0] + rand() * (def.ms[1] - def.ms[0]))
    const spot = room === here && def.spot !== 'window' ? def.spot : def.spot === 'window' ? 'window' : def.spot
    const lowMood = view.needs.filter(n => !n.hidden).reduce((s, n) => s + n.value, 0) / view.needs.filter(n => !n.hidden).length < 45
    const sad = lowMood && (action === 'sit' || action === 'wag') || (PHASE_SAD[phase] || []).includes(action)
    const emotion = sad ? 'sadness' : def.emotion
    return intent(here, room, spot, action, emotion, ms, 'idle')
  }

  return Object.freeze({
    ROOMS: Object.freeze(ROOMS.slice()),
    setStrip, strip: () => STRIP,
    HOP_MS,
    SPOTS: Object.freeze(JSON.parse(JSON.stringify(SPOTS))),
    ACTIONS: Object.freeze(Object.keys(IDLE).concat(['sleep', 'lie-sick', 'ask', 'yawn', 'walk', 'crawl', 'wobble-walk'])
      .filter((v, i, a) => a.indexOf(v) === i)),
    path, travelMs, situation, decide
  })
})
