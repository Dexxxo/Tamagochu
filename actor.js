/* actor.js — Тео живёт сам: ходит по дому, занимается делами, реагирует на уход и касания.
 *
 * Два слоя:
 *   advance(actor, now, view, ctx)  — решения и цепочки действий. Звать раз в 200–500 мс.
 *                                     Возвращает { actor, events }.
 *   frame(actor, now, view)         — готовый кадр для отрисовки. Звать каждый кадр анимации.
 *                                     Только читает, ничего не меняет.
 *
 *   const a = TeoActor.create(now)
 *   ({ actor, events } = TeoActor.advance(a, now, TeoLife.view(st, now), { rand: Math.random, viewRoom: 'main', tz }))
 *   const f = TeoActor.frame(actor, now, view)      // { room, x, d, facing, action, emotion, pose, props, ... }
 *
 * Уход: после TeoLife.feed/drink/... вызвать TeoActor.onCare(actor, 'feed', res, now, view, ctx).
 * Касания: TeoActor.tap(actor, { kind: 'teo' | 'prop' | 'floor', id, room, x, d }, now, view, ctx).
 * Время и случайность приходят параметрами, поэтому всё проверяется тестами.
 */
(function (root, factory) {
  const api = factory(typeof require === 'function' && typeof module === 'object' ? { W: require('./world.js'), B: require('./brain.js'), P: require('./pose.js') } : { W: root.TeoWorld, B: root.TeoBrain, P: root.TeoPose })
  if (typeof module === 'object' && module.exports) module.exports = api
  else root.TeoActor = api
})(typeof self !== 'undefined' ? self : this, function (deps) {
  'use strict'
  const W = deps.W
  const B = deps.B
  const P = deps.P

  const FAST = 20000 // если приложение «спало» дольше, не проигрываем накопленное, а начинаем с текущего момента
  const GREET_MIN = 30 * 60000 // после такого перерыва Тео здоровается
  const WET_MS = 25000 // сколько Тео ходит мокрым после ванны
  const MAX_LOOPS = 40

  const BREATH = { newborn: 1400, baby: 1800, puppy: 2200, teen: 2600, young: 2800, adult: 3000, senior: 3400 }
  const PROP_START = { 'food-bowl': 'empty', 'water-bowl': 'empty', tub: 'empty' }
  const SOUND = { eat: 'crunch', drink: 'lap', bark: 'bark', cry: 'whimper', squeak: 'whimper', sleep: 'snore', yawn: 'yawn', sniff: 'sniff', shake: 'shake', refuse: 'huff', ask: null }
  const WANT = { 'food-bowl': 'feed', 'water-bowl': 'drink', tub: 'bath', sink: 'brush', bed: 'toggleSleep', phone: 'play', bag: 'shop' }

  const clone = o => JSON.parse(JSON.stringify(o))
  const near = (a, x, d) => Math.abs(a.x - x) < 0.04 && Math.abs(a.d - d) < 0.06
  const jit = (ms, rand, k) => Math.round(ms * (1 - (k || 0.2) + rand() * 2 * (k || 0.2)))
  const hash = n => { let h = (n | 0) ^ 0x9e3779b9; h = Math.imul(h ^ (h >>> 16), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35); return (h ^ (h >>> 16)) >>> 0 }

  function create(now, opts) {
    const o = opts || {}
    const seed = o.seed != null ? o.seed : (now % 100000)
    return {
      v: 1, seed, stage: 'newborn',
      room: o.room || 'main', x: 0.5, d: 0.9, facing: 'right',
      plan: null, step: null, stepStart: now, stepEnd: now,
      script: [], kind: 'idle', sitKey: '',
      action: 'idle', emotion: 'joy', bubble: null, look: null,
      asleep: false, greeted: 0, wetUntil: 0,
      props: Object.assign({}, PROP_START),
      ball: { room: 'main', x: 0.62, d: 0.9, carried: false }
    }
  }

  // ---------- шаги ----------
  // в режиме веранды (TeoBrain.setStrip) весь дом это комната main
  const rm = room => (B.strip && B.strip() ? 'main' : room)
  const MIN_WALK_MS = 300
  const go = (room, where, mode, extra) => Object.assign({ type: 'go', room: rm(room), where, mode: mode || 'walk' }, extra || {})
  const doing = (action, emotion, ms, extra) => Object.assign({ type: 'do', action, emotion, ms }, extra || {})

  // Повторяющиеся кадры еды, питья и чистки: две мимики по очереди. props меняются на середине и в конце.
  function cycle(action, emos, each, total, firstExtra, midProps, endProps) {
    const n = Math.max(2, Math.round(total / each))
    const out = []
    for (let i = 0; i < n; i++) {
      const extra = {}
      if (i === 0 && firstExtra) Object.assign(extra, firstExtra)
      if (i === Math.floor(n / 2) && midProps) extra.props = midProps
      if (i === n - 1 && endProps) extra.endProps = endProps
      out.push(doing(action, emos[i % emos.length], each, extra))
    }
    return out
  }

  // ---------- запуск шагов ----------
  function resolve(a, st) {
    return W.place(st.room, st.where)
  }

  // Позы «внизу»: из них нельзя сразу пойти, сначала встаёт. И позы, в которые сначала ложатся.
  const LOW_POSE = { sit: 1, beg: 1, ask: 1, roll: 1 }
  const LYING = { lie: 1, sleep: 1, 'lie-sick': 1, 'lie-down': 1, 'lie-down-sick': 1 }
  const SICK_LYING = { 'lie-sick': 1, 'lie-down-sick': 1 }
  const STANDING_UP = { 'get-up': 1, 'get-up-sick': 1, 'stand-up': 1 }
  // длительности шагов-переходов = кадры листа Codex ÷ fps: 4 кадра при 6 к/с ≈ 670 мс, stand-up 4 при 8 к/с = 500 мс
  const TR_MS = { 'lie-down': 700, 'get-up': 700, 'lie-down-sick': 700, 'get-up-sick': 700, 'stand-up': 500 }

  // Плавный переход между позами: вставляет короткий шаг «встаёт» или «ложится», если без него было бы резко.
  // Возвращает шаг-переход или null. Листы act-get-up и act-lie-down рисует Codex, пока их нет, играет сборка из деталей.
  // Что Тео может делать, лёжа в корзинке: остальное (сидит, прыгает, виляет) он делает рядом, а не внутри
  const BED_STAY = { sleep: 1, lie: 1, 'lie-sick': 1, spin: 1, yawn: 1, 'lie-down': 1, 'lie-down-sick': 1, 'get-up': 1, 'get-up-sick': 1 }
  const bedRect = () => (W.OBSTACLES.main || []).find(q => q.id === 'bed')
  function inBed(a) {
    const o = bedRect()
    return a.room === 'main' && !!o && a.x > o.x0 && a.x < o.x1 && a.d > o.d0 && a.d < o.d1
  }

  function transitionFor(a, st) {
    const prev = a.curAction || 'idle'
    const next = st.type === 'go' ? 'walk' : st.action
    // встал в корзинке (например, после лекарства): сидеть, прыгать и виляя не внутри, сначала выходит
    if (st.type !== 'go' && !BED_STAY[next] && !LYING[prev] && inBed(a)) return go('main', { x: a.x, d: bedRect().d1 + 0.06 }, 'walk') // шаг вперёд из корзинки, в центр комнаты не нужно
    const nextSick = !!SICK_LYING[next]
    // из лёжа в любое другое: встаёт (больной своим листом)
    if (LYING[prev] && !LYING[next] && !STANDING_UP[next]) return doing(SICK_LYING[prev] ? 'get-up-sick' : 'get-up', SICK_LYING[prev] ? 'sick' : 'drowsy', TR_MS['get-up'])
    // из sit/beg/ask в движение: сначала опускает лапы до sit (если просил), потом stand-up
    if (LOW_POSE[prev] && !LOW_POSE[next] && !LYING[next] && !STANDING_UP[next] && st.type === 'go') {
      if (prev === 'beg' || prev === 'ask') return doing('sit', 'joy', 350)
      if (prev === 'sit') return doing('stand-up', 'joy', TR_MS['stand-up'])
      return doing('idle', 'joy', 350) // roll: лежит на спине, отдельного листа нет
    }
    // в лёжа из стойки: ложится (больной своим листом); из sit сначала встаёт
    if (!LYING[prev] && LYING[next] && next !== 'lie-down' && next !== 'lie-down-sick') {
      if (LOW_POSE[prev] && prev === 'sit') return doing('stand-up', 'joy', TR_MS['stand-up'])
      if (LOW_POSE[prev] && (prev === 'beg' || prev === 'ask')) return doing('sit', 'joy', 350)
      if (!LOW_POSE[prev]) return doing(nextSick ? 'lie-down-sick' : 'lie-down', nextSick ? 'sick' : 'drowsy', TR_MS['lie-down'])
    }
    return null
  }

  function startStep(a, st, t, events, ctx) {
    a.step = st
    a.curAction = st.type === 'go' ? 'walk' : st.action
    a.stepStart = t
    if (st.type === 'go') {
      const target = resolve(a, st)
      const plan = W.walkPlan({ room: a.room, x: a.x, d: a.d, facing: a.facing }, target, a.stage, st.mode)
      // слишком короткий шаг (меньше MIN_WALK_MS) не показываем: иначе поза мигает между «ползёт» и тем, что он делал
      if (plan.dur > 0 && plan.dur < MIN_WALK_MS) plan.dur = 0
      st.target = target
      a.plan = plan
      a.stepEnd = t + plan.dur
      a.action = plan.gait
      a.look = null
      if (st.emotion) a.emotion = st.emotion
      if (st.carry === 'ball') a.ball.carried = true
      if (plan.dur > 0) events.push({ type: 'walk', from: a.room, to: target.room, ms: plan.dur, gait: plan.gait, at: t })
      if (st.fx) events.push({ type: 'fx', name: st.fx, at: t, room: a.room, x: a.x, d: a.d })
    } else {
      a.plan = null
      a.stepEnd = t + st.ms
      a.action = st.action
      a.emotion = st.emotion
      a.bubble = st.bubble !== undefined ? st.bubble : null
      a.look = st.look !== undefined ? st.look : null
      if (st.face) a.facing = st.face
      if (st.props) for (const k of Object.keys(st.props)) { a.props[k] = st.props[k]; events.push({ type: 'prop', id: k, state: st.props[k], at: t }) }
      if (st.ball === 'carry') a.ball.carried = true
      if (st.ball === 'drop') dropBall(a)
      if (st.wet) a.wetUntil = t + st.ms + WET_MS
      if (st.fx) events.push({ type: 'fx', name: st.fx, at: t, room: a.room, x: a.x, d: a.d })
      const snd = st.sound !== undefined ? st.sound : SOUND[st.action] || SOUND[st.emotion]
      if (snd) events.push({ type: 'sound', name: snd, at: t })
      if (st.event) events.push(Object.assign({ at: t }, st.event))
    }
  }

  function dropBall(a) {
    const off = a.facing === 'right' ? 0.07 : -0.07
    a.ball = { room: a.room, x: Math.min(0.95, Math.max(0.05, a.x + off)), d: a.d, carried: false }
  }

  function endStep(a, events) {
    const st = a.step
    if (!st) return
    if (st.type === 'go' && a.plan) {
      const e = a.plan.to
      a.room = e.room; a.x = e.x; a.d = e.d; a.facing = a.plan.endFace
      if (st.target && st.target.face && !st.keepFacing) a.facing = st.target.face
      a.plan = null
    }
    if (st.endProps) for (const k of Object.keys(st.endProps)) { a.props[k] = st.endProps[k]; events.push({ type: 'prop', id: k, state: st.endProps[k], at: a.stepEnd }) }
    a.step = null
  }

  // Остановить на текущем месте (прервали посреди дороги)
  function commit(a, now) {
    if (a.plan && a.step) {
      const p = W.posAt(a.plan, now - a.stepStart)
      a.room = p.room; a.x = p.x; a.d = p.d; a.facing = p.facing
      a.plan = null
    }
  }

  // ---------- мышление ----------
  const modeFor = (stage, rand, hot) => ((stage === 'puppy' || stage === 'teen' || stage === 'young') && (hot || rand() < 0.3) ? 'run' : 'walk')

  function atSpot(a, room, id) {
    room = rm(room)
    const s = W.spot(room, id)
    return !!s && a.room === room && near(a, s.x, s.d)
  }

  function gotoSpot(a, room, id, mode) {
    return atSpot(a, room, id) ? [] : [go(room, id, mode)]
  }

  function roam(a, room, rand) { return W.roamPoint(room, rand, a.stage) }

  function scriptFor(a, intent, view, ctx) {
    const rand = ctx.rand
    const stage = a.stage
    const steps = []
    const kindOf = { sleeping: 'sleep', sick: 'sick' }

    switch (intent.why) {
      case 'sleeping': {
        a.kind = 'sleep'
        if (a.action === 'sleep' && atSpot(a, 'main', 'bed')) {
          steps.push(doing('sleep', 'sleep', 4000, { fx: 'z', look: null }))
        } else {
          steps.push(...gotoSpot(a, 'main', 'bed', 'walk'))
          steps.push(doing('spin', 'drowsy', 1100))
          steps.push(doing('lie', 'drowsy', 1100))
          steps.push(doing('sleep', 'sleep', 4000, { fx: 'z' }))
        }
        return steps
      }
      case 'sick': {
        a.kind = 'sick'
        if (a.action === 'lie-sick' && atSpot(a, 'main', 'bed')) steps.push(doing('lie-sick', 'sick', 4000, { bubble: 'medicine' }))
        else {
          steps.push(...gotoSpot(a, 'main', 'bed', 'walk'))
          steps.push(doing('lie-sick', 'sick', 4000, { bubble: 'medicine', fx: 'sweat' }))
        }
        return steps
      }
      case 'tired':
        a.kind = 'need'
        steps.push(...gotoSpot(a, 'main', 'bed', 'walk'))
        steps.push(doing('yawn', 'yawn', 2500, { bubble: 'energy' }))
        steps.push(doing('sit', 'drowsy', 2500, { bubble: 'energy' }))
        return steps
      case 'follow': {
        a.kind = 'follow'
        steps.push(go(intent.room, 'center', 'walk'))
        steps.push(doing('sit', 'joy', jit(1800, rand), { look: 'player' }))
        return steps
      }
      default:
        break
    }

    if (intent.why.startsWith('need-')) {
      a.kind = 'need'
      steps.push(...gotoSpot(a, intent.room, intent.spot, modeFor(stage, rand, true)))
      steps.push(doing('ask', intent.emotion, jit(3500, rand), { bubble: intent.bubble, look: 'player', fx: stage === 'newborn' || stage === 'baby' ? 'exclaim' : null }))
      if (intent.emotion === 'cry') steps[steps.length - 1].sound = 'whimper'
      return steps
    }

    // свободное время
    a.kind = 'idle'
    const room = intent.room
    const act = intent.action
    const emo = intent.emotion
    const ms = intent.ms
    const rp = () => roam(a, room, rand)
    const maybeMove = () => (rand() < 0.5 ? [] : [go(room, rp(), 'walk')])

    switch (act) {
      case 'zoomies':
        steps.push(go(room, rp(), 'run', { emotion: 'laugh' }), go(room, rp(), 'run'), go(room, rp(), 'run'))
        steps[0].fx = 'dust'
        steps.push(doing('stretch', 'joy', 1200, { fx: 'dust' }), doing('sit', 'joy', 2200, { look: 'player' }))
        break
      case 'wobble-walk':
      case 'crawl':
        steps.push(go(room, rp(), 'walk', { emotion: emo }), doing(act === 'crawl' ? 'lie' : 'sit', 'curiosity', jit(2500, rand)))
        break
      case 'sniff':
        steps.push(go(room, rp(), 'walk'), doing('sniff', emo, ms))
        break
      case 'look-window': {
        const has = W.spot(room, 'window')
        if (has) steps.push(...gotoSpot(a, room, 'window', 'walk'))
        steps.push(doing('look-window', emo, ms, { look: 'window' }))
        break
      }
      case 'play-toy':
        steps.push(...gotoSpotBall(a), doing('sniff', 'curiosity', 700), doing('sniff', 'joy', 200, { ball: 'carry' }))
        steps.push(go('main', W.roamPoint('main', rand, stage), 'walk'), doing('wag', 'joy', 400, { ball: 'drop' }))
        steps.push(doing('play-toy', 'joy', ms, { fx: 'note' }), doing('jump', 'laugh', 900))
        break
      case 'bring-toy':
        steps.push(...gotoSpotBall(a), doing('sniff', 'curiosity', 500), doing('sniff', 'joy', 200, { ball: 'carry' }))
        steps.push(go('main', 'center', 'walk'), doing('wag', 'joy', 1800, { ball: 'drop', look: 'player', fx: 'heart' }))
        break
      case 'chase-tail':
        steps.push(...maybeMove(), doing('chase-tail', emo, ms, { fx: 'dust' }))
        break
      default:
        steps.push(...maybeMove(), doing(act, emo, ms, act === 'wag' ? { look: 'player' } : {}))
    }
    return steps
  }

  function gotoSpotBall(a) {
    const b = a.ball
    if (b.room !== 'main') b.room = 'main' // мячик всегда возвращается в главную комнату
    return [go('main', { x: Math.max(0.05, b.x - (a.facing === 'right' ? 0.06 : -0.06)), d: b.d }, 'walk')]
  }

  function greetScript(a, view, ctx) {
    const rand = ctx.rand
    const stage = a.stage
    const needs = view.needs.filter(n => !n.hidden)
    const avg = needs.reduce((s, n) => s + n.value, 0) / needs.length
    a.kind = 'greet'
    a.greeted = view.away.at
    const happy = avg >= 40 && view.bond >= 20
    const out = []
    if (happy) {
      out.push(go('main', 'center', modeFor(stage, rand, true), { emotion: 'joy' }))
      out.push(doing('jump', 'joy', 1100, { fx: 'heart', event: { type: 'greeted' } }))
      out.push(doing('bark', 'bark', 900))
      out.push(doing('wag', 'pet', 1800, { look: 'player', fx: 'heart' }))
    } else {
      out.push(go('main', 'center', 'walk', { emotion: 'guilt' }))
      out.push(doing('sit', 'guilt', 2600, { look: 'player', event: { type: 'greeted' } }))
      out.push(doing('beg', 'beg', 1800, { look: 'player', bubble: view.wants[0] || null }))
    }
    return out
  }

  function think(a, view, ctx, t, events) {
    const sit = B.situation(view)
    a.sitKey = sit
    const steps = []
    // проснулся: потянулся
    if (a.asleep && sit !== 'sleeping') {
      a.asleep = false
      steps.push(doing('yawn', 'yawn', 1500), doing('stretch', 'joy', 1500, { fx: 'sparkle' }))
    }
    if (view.away && view.away.ms >= GREET_MIN && a.greeted !== view.away.at && sit !== 'sleeping' && sit !== 'sick') {
      steps.push(...greetScript(a, view, ctx))
      return steps
    }
    const intent = B.decide(view, { rand: ctx.rand, here: { room: a.room }, viewRoom: ctx.viewRoom })
    if (intent.why === 'sleeping') a.asleep = true
    steps.push(...scriptFor(a, intent, view, ctx))
    return steps
  }

  // ---------- главный шаг времени ----------
  function advance(actor, now, view, ctx) {
    const a = clone(actor)
    const c = Object.assign({ rand: Math.random, viewRoom: null }, ctx || {})
    const events = []
    a.stage = view.stage.id
    const sit = B.situation(view)

    // срочное прерывает дела по настроению, но не уход
    if (a.step && now < a.stepEnd) {
      const urgent = sit !== a.sitKey && (a.kind === 'idle' || a.kind === 'follow' || a.kind === 'call' || a.kind === 'need' || a.kind === 'greet')
      if (!urgent) return { actor: a, events }
      commit(a, now)
      a.step = null
      a.script = []
      a.stepEnd = now
    }

    for (let i = 0; i < MAX_LOOPS; i++) {
      if (a.step) {
        if (now < a.stepEnd) break
        endStep(a, events)
      }
      let t = a.stepEnd
      if (now - t > FAST) t = now
      if (!a.script.length) a.script = think(a, view, c, t, events)
      if (!a.script.length) a.script = [doing('idle', 'joy', 1000)]
      let next = a.script.shift()
      const tr = transitionFor(a, next)
      if (tr) { a.script.unshift(next); next = tr }
      startStep(a, next, t, events, c)
      if (a.stepEnd > now) break
    }
    return { actor: a, events }
  }

  // ---------- уход и касания ----------
  function interrupt(actor, now, view) {
    const a = clone(actor)
    a.stage = view.stage.id
    commit(a, now)
    a.step = null
    a.script = []
    a.stepEnd = now
    a.kind = 'care'
    return a
  }

  function carePlan(a, kind, res, view, rand) {
    const stage = a.stage
    const hungry = view.needs.find(n => n.id === 'food').low
    const s = []
    if (!res.ok) {
      switch (res.reason) {
        case 'not-for-age':
          if (kind === 'feed') s.push(...gotoSpot(a, 'kitchen', 'food-bowl', 'walk'), doing('sniff', 'curiosity', 900, { props: { 'food-bowl': 'full' } }), doing('refuse', 'refuse', 1400, { endProps: { 'food-bowl': 'empty' } }))
          else s.push(doing('refuse', 'refuse', 1400))
          break
        case 'full': case 'already-clean': case 'not-tired': case 'no-teeth':
          s.push(doing('refuse', 'refuse', 1200))
          break
        case 'cooldown':
          s.push(doing('wag', 'joy', 700))
          break
        default:
          return null // нет товара, спит: рисовать нечего
      }
      return s
    }
    switch (kind) {
      case 'feed': {
        const snack = res.item === 'treat'
        s.push(...gotoSpot(a, 'kitchen', 'food-bowl', modeFor(stage, rand, hungry)))
        s.push(doing('sniff', 'curiosity', 600, { props: { 'food-bowl': 'full' } }))
        s.push(...cycle('eat', ['eat-a', 'eat-b'], 320, snack ? 1600 : 2400, { fx: 'crumbs' }, { 'food-bowl': 'half' }, { 'food-bowl': 'empty' }))
        s.push(doing('sit', 'lick', 1200, { fx: 'heart', look: 'player' }))
        break
      }
      case 'drink':
        s.push(...gotoSpot(a, 'kitchen', 'water-bowl', 'walk'))
        s.push(doing('sniff', 'curiosity', 500, { props: { 'water-bowl': 'full' } }))
        s.push(...cycle('drink', ['drink-a', 'drink-b'], 340, 2000, { fx: 'drops' }, null, { 'water-bowl': 'half' }))
        s.push(doing('sit', 'lick', 1000, { look: 'player' }))
        break
      case 'brush':
        s.push(...gotoSpot(a, 'bath', 'sink', 'walk'))
        s.push(doing('sit', 'curiosity', 500, { look: 'sink' }))
        s.push(...cycle('brush', ['brush-a', 'brush-b'], 400, 2400, { fx: 'bubbles' }))
        s.push(doing('sit', 'lick', 1200, { fx: 'sparkle', look: 'player' }))
        break
      case 'bath':
        s.push(...gotoSpot(a, 'bath', 'tub', 'walk'))
        s.push(doing('bath', 'wet', 1300, { props: { tub: 'water' }, fx: 'drops', wet: true }))
        s.push(doing('bath', 'wet', 2000, { props: { tub: 'foam' }, fx: 'bubbles' }))
        s.push(doing('shake', 'wet', 1500, { fx: 'drops', endProps: { tub: 'empty' }, wet: true }))
        s.push(doing('sit', 'wet', 1200, { look: 'player', wet: true }))
        break
      case 'pet':
        s.push(doing('wag', 'pet', 1500, { fx: 'heart', look: 'player' }))
        break
      case 'toggleSleep':
        if (res.sleeping) {
          s.push(...gotoSpot(a, 'main', 'bed', 'walk'), doing('spin', 'drowsy', 1000), doing('lie', 'drowsy', 1000), doing('sleep', 'sleep', 4000, { fx: 'z' }))
          a.asleep = true
        } else {
          s.push(doing('yawn', 'yawn', 1500), doing('stretch', 'joy', 1500, { fx: 'sparkle' }))
          a.asleep = false
        }
        break
      case 'medicine':
        s.push(doing('sit', 'surprise', 1300, { fx: 'plus' }), doing('jump', 'laugh', 1200, { fx: 'confetti' }), doing('wag', 'joy', 1500, { look: 'player', fx: 'heart' }))
        break
      case 'elixir':
        s.push(doing('spin', 'surprise', 2000, { fx: 'rejuvenate' }), doing('jump', 'laugh', 1500, { fx: 'sparkle' }), doing('wag', 'joy', 1500, { look: 'player' }))
        break
      case 'claimDaily':
        s.push(doing('wag', 'joy', 1200, { fx: 'sparkle', look: 'player' }))
        break
      case 'buy':
        s.push(doing('sniff', 'curiosity', 1000))
        break
      default:
        return null
    }
    return s
  }

  // После TeoLife.<kind>(...). kind: feed|drink|brush|bath|pet|toggleSleep|medicine|elixir|claimDaily|buy
  function onCare(actor, kind, res, now, view, ctx) {
    const c = Object.assign({ rand: Math.random }, ctx || {})
    const a = interrupt(actor, now, view)
    const plan = carePlan(a, kind, res, view, c.rand)
    if (!plan) return { actor, events: [] }
    a.script = plan
    a.sitKey = B.situation(view)
    return advance(a, now, view, c)
  }

  // Касание. Возвращает { actor, events, want }, где want — какое действие UI должен выполнить в TeoLife.
  function tap(actor, target, now, view, ctx) {
    const c = Object.assign({ rand: Math.random }, ctx || {})
    if (target.kind === 'teo') return { actor, events: [], want: view.sleeping ? null : 'pet' }
    if (target.kind === 'prop') {
      const want = WANT[target.id] || null
      if (want) return { actor, events: [], want }
      if (view.sleeping || view.sick) return { actor, events: [], want: null }
      const a = interrupt(actor, now, view)
      a.kind = 'call'
      if (target.id === 'toy-basket') {
        if (view.owned.ball) a.script = [...gotoSpotBall(a), doing('sniff', 'joy', 300, { ball: 'carry' }), go('main', 'center', 'walk'), doing('wag', 'joy', 1800, { ball: 'drop', look: 'player', fx: 'heart' })]
        else a.script = [...gotoSpot(a, 'main', 'toy-basket', 'walk'), doing('sniff', 'curiosity', 1200), doing('wag', 'joy', 900)]
      } else if (target.id === 'window') {
        a.script = [...gotoSpot(a, 'main', 'window', 'walk'), doing('look-window', 'curiosity', 4000, { look: 'window' })]
      } else {
        return { actor, events: [], want: null }
      }
      a.sitKey = B.situation(view)
      const r = advance(a, now, view, c)
      return { actor: r.actor, events: r.events, want: null }
    }
    if (target.kind === 'floor') {
      if (view.sleeping || view.sick) return { actor, events: [], want: null }
      const a = interrupt(actor, now, view)
      a.kind = 'call'
      const room = W.isRoom(target.room) ? target.room : a.room
      const where = W.place(room, { x: target.x, d: target.d })
      a.script = [go(room, where, modeFor(a.stage, c.rand, false)), doing('wag', 'joy', 1500, { look: 'player' })]
      a.sitKey = B.situation(view)
      const r = advance(a, now, view, c)
      return { actor: r.actor, events: r.events, want: null }
    }
    return { actor, events: [], want: null }
  }


  // Короткая реакция из reactions.js (радость от хода в «три в ряд» и т.п.): одна поза на ms.
  // Не прерывает уход и сон. rule — { emotion, action, ms } из TeoReactions.
  function react(actor, rule, now, view, ctx) {
    if (!rule || !rule.action || view.sleeping || view.sick || actor.kind === 'care') return { actor, events: [] }
    const c = Object.assign({ rand: Math.random }, ctx || {})
    const a = interrupt(actor, now, view)
    a.kind = 'care'
    a.script = [doing(rule.action, rule.emotion, Math.max(300, rule.ms || 800), { look: 'player' })]
    return advance(a, now, view, c)
  }

  // ---------- кадр для отрисовки ----------
  function scene(view, now, tz) {
    const h = new Date(now + (tz || 0) * 60000).getUTCHours()
    const night = h >= 22 || h < 7
    const young = view.stage.id === 'newborn' || view.stage.id === 'baby'
    return {
      night,
      window: night ? 'night' : 'day',
      lamp: night ? 'on' : 'off',
      bed: view.owned.pillow ? 'dog-pillow' : 'basket', // Тео всегда новорождённый: корзинка, а после покупки подушка
      toy: !!view.owned.ball,
      phone: view.wants.includes('fun') ? 'glow' : 'idle',
      tint: view.sick ? 'sick' : null,
      room: view.sleeping ? 'dim' : null
    }
  }

  function frame(actor, now, view, opts) {
    const a = actor
    const st = a.step
    let pos = { room: a.room, x: a.x, d: a.d, facing: a.facing, moving: false, gait: null }
    let action = st && st.type === 'do' ? st.action : 'idle'
    if (st && st.type === 'go' && a.plan) {
      const p = W.posAt(a.plan, now - a.stepStart)
      pos = p
      action = p.moving ? p.gait : 'idle'
    } else if (!st) {
      action = a.action
    }
    const emotion = st ? (st.type === 'do' ? st.emotion : st.emotion || a.emotion) : a.emotion
    const sleeping = action === 'sleep'
    const wet = now < a.wetUntil
    const stage = a.stage
    const seed = a.seed
    const P1 = 3600 + (seed % 7) * 130
    const blinkPhase = (now + seed * 37) % P1
    const earPhase = (now + seed * 91) % 7500
    const br = BREATH[stage] * (sleeping ? 1.4 : 1)
    const pz = P.pose(action, emotion, stage, { wet })
    const ball = a.ball.carried ? { room: pos.room, x: pos.x + (pos.facing === 'right' ? 0.05 : -0.05), d: pos.d, carried: true } : Object.assign({}, a.ball)
    return {
      now, room: pos.room, x: pos.x, d: pos.d, facing: pos.facing,
      t: st ? Math.max(0, now - a.stepStart) : 0, dur: st ? Math.max(0, a.stepEnd - a.stepStart) : 0, // время и длительность текущего действия (для разовых цельных анимаций)
      moving: !!pos.moving, gait: pos.moving ? pos.gait : null,
      action, emotion, bubble: st && st.type === 'do' ? a.bubble : null, look: pos.moving ? null : a.look,
      carry: a.ball.carried ? 'ball' : null,
      wet, sleeping,
      pose: pz,
      parts: P.parts(pz, stage, now, pos.moving ? pos.gait : null),
      // у новорождённого глаза закрыты или щёлочкой, моргать нечем
      blink: stage !== 'newborn' && !sleeping && action !== 'lie-sick' && blinkPhase < 140,
      earTwitch: !sleeping && earPhase < 140,
      breath: (Math.sin((now / br) * Math.PI * 2) + 1) / 2,
      props: Object.assign({}, a.props),
      ball
    }
  }

  return Object.freeze({ GREET_MIN, WET_MS, WANT: Object.freeze(Object.assign({}, WANT)), create, advance, onCare, react, tap, frame, scene })
})
