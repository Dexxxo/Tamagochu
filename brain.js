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
    sit: { emotion: 'joy', ms: [4000, 9000], rooms: ['main', 'kitchen', 'bath'], spot: 'center' },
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

  const WEIGHTS = {
    newborn: { crawl: 5, lie: 5, squeak: 2, yawn: 2 },
    baby: { 'wobble-walk': 4, sit: 3, sniff: 3, tumble: 2, yawn: 2, wag: 2 },
    puppy: { zoomies: 5, 'chase-tail': 4, sniff: 3, 'play-toy': 4, tumble: 2, sit: 2, wag: 2, roll: 2 },
    teen: { zoomies: 3, 'play-toy': 3, 'bring-toy': 2, sniff: 3, scratch: 2, sit: 2, 'look-window': 2, stretch: 2, roll: 1 },
    young: { sit: 3, sniff: 3, stretch: 3, 'look-window': 3, scratch: 2, wag: 3, 'play-toy': 3, 'bring-toy': 2, zoomies: 2, roll: 1 },
    adult: { sit: 4, sniff: 3, stretch: 3, 'look-window': 3, scratch: 2, wag: 3, 'play-toy': 2, 'bring-toy': 1, zoomies: 1, roll: 1 },
    senior: { lie: 5, sit: 4, yawn: 3, stretch: 2, 'look-window': 3, wag: 2, sniff: 1 }
  }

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
    return { room, spot, action, emotion, ms, why, bubble: bubble || null, path: path(here, room), travelMs: travelMs(here, room) }
  }

  // Что сейчас важнее всего: 'sleeping' | 'sick' | 'need-<id>' | 'tired' | 'ok'
  function situation(view) {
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
    const stage = view.stage.id
    const need = id => view.needs.find(n => n.id === id)
    const sit = situation(view)

    if (sit === 'sleeping') return intent(here, 'main', 'bed', 'sleep', 'sleep', 0, 'sleeping')
    if (sit === 'sick') return intent(here, 'main', 'bed', 'lie-sick', 'sick', 0, 'sick', 'medicine')
    if (sit.startsWith('need-')) {
      const a = ASK.find(x => x.need === sit.slice(5))
      const young = stage === 'newborn' || stage === 'baby'
      const emotion = young && (a.need === 'food' || a.need === 'water') ? 'cry' : ASK_EMOTION[a.need]
      return intent(here, a.room, a.spot, 'ask', emotion, 0, sit, a.bubble)
    }
    if (sit === 'tired') return intent(here, 'main', 'bed', 'yawn', 'yawn', 0, 'tired', 'energy')

    // Идёт за игроком, если тот листает в другую комнату.
    const followP = 0.45 + (typeof view.bond === 'number' ? view.bond : 50) * 0.0055 // чем сильнее привязан, тем чаще идёт за игроком
    if (c.viewRoom && ROOMS.includes(c.viewRoom) && c.viewRoom !== here && rand() < followP) {
      const walk = stage === 'newborn' ? 'crawl' : stage === 'baby' ? 'wobble-walk' : 'walk'
      return intent(here, c.viewRoom, 'center', walk, 'joy', 0, 'follow')
    }

    // Иначе занимается своими делами.
    const weights = {}
    for (const k of Object.keys(WEIGHTS[stage])) {
      const def = IDLE[k]
      if (def.needs === 'ball' && !view.owned.ball) continue
      weights[k] = WEIGHTS[stage][k]
    }
    const action = pickWeighted(weights, rand)
    const def = IDLE[action]
    // иногда уходит гулять в другую комнату, если это дело там возможно
    const others = def.rooms.filter(r => r !== here)
    const wander = def.rooms.includes(here) && others.length > 0 && rand() < 0.25
    const room = wander ? others[Math.floor(rand() * others.length) % others.length] : def.rooms.includes(here) ? here : def.rooms[0]
    const ms = Math.round(def.ms[0] + rand() * (def.ms[1] - def.ms[0]))
    const spot = room === here && def.spot !== 'window' ? def.spot : def.spot === 'window' ? 'window' : def.spot
    const lowMood = view.needs.filter(n => !n.hidden).reduce((s, n) => s + n.value, 0) / view.needs.filter(n => !n.hidden).length < 45
    const emotion = lowMood && (action === 'sit' || action === 'wag') ? 'sadness' : def.emotion
    return intent(here, room, spot, action, emotion, ms, 'idle')
  }

  return Object.freeze({
    ROOMS: Object.freeze(ROOMS.slice()),
    HOP_MS,
    SPOTS: Object.freeze(JSON.parse(JSON.stringify(SPOTS))),
    ACTIONS: Object.freeze(Object.keys(IDLE).concat(['sleep', 'lie-sick', 'ask', 'yawn', 'walk', 'crawl', 'wobble-walk'])
      .filter((v, i, a) => a.indexOf(v) === i)),
    path, travelMs, situation, decide
  })
})
