/* pose.js — из действия и эмоции получается набор «деталей», которые надо показать.
 * Названия деталей совпадают с ART.md (раздел 5), поэтому Codex только подставляет картинки.
 *
 *   TeoPose.pose('sit', 'joy', 'puppy')
 *   → { source:'rig', torso:'sit', legsF:'fold', legsB:'sit', tail:'wag', ears:'up', head:{sheet:'heads-core', cell:'joy'}, pitch:'level' }
 *   source:'act' — вместо сборки из деталей играет готовый лист act-<name>.webp (кадры и частота в manifest).
 */
(function (root, factory) {
  const api = factory()
  if (typeof module === 'object' && module.exports) module.exports = api
  else root.TeoPose = api
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict'

  const CORE = ['joy', 'laugh', 'surprise', 'curiosity', 'sadness', 'guilt', 'fear', 'drowsy', 'sleep', 'bark', 'beg', 'pet']
  const EXTRA = ['sick', 'refuse', 'wet', 'lick', 'eat-a', 'eat-b', 'drink-a', 'drink-b', 'brush-a', 'brush-b', 'yawn', 'cry']

  // torso: stand | sit | lie | belly-up | curl
  // legsF: stand | step | fold | raised | bow         legsB: stand | step | sit | scratch | up
  // pitch — наклон головы: level | down | up | tilt
  const S = { torso: 'stand', legsF: 'stand', legsB: 'stand', tail: 'up', pitch: 'level' }
  const rig = o => Object.assign({ source: 'rig' }, S, o)
  const act = (name, o) => Object.assign({ source: 'act', act: name }, o || {})
  // Цельные листы рисуют Тео с одним спокойным выражением. Для грусти, страха, болезни и т.п. играет сборка из деталей (fallbackAction),
  // она умеет все 24 эмоции. emotions — при каких эмоциях можно играть цельный лист.
  const CALM = ['joy', 'laugh', 'curiosity', 'pet', 'lick', 'surprise', 'bark', 'beg']
  const wholeOr = (name, rigAction, emotions) => act(name, { fallbackAction: rigAction, emotions })

  const ACTIONS = {
    idle: rig({}),
    walk: rig({ legsF: 'step', legsB: 'step' }),
    run: rig({ legsF: 'step', legsB: 'step', ears: 'back' }),
    'wobble-walk': rig({ legsF: 'step', legsB: 'step', tail: 'stub', wobble: true }),
    crawl: act('crawl'),
    sit: wholeOr('sit', 'sit-rig', CALM),
    'sit-rig': rig({ torso: 'sit', legsF: 'stand', legsB: 'sit', tail: 'down' }),
    lie: rig({ torso: 'lie', legsF: 'fold', legsB: 'sit', tail: 'down' }),
    sleep: act('sleep-curl'),
    'lie-sick': act('lie-sick'),
    ask: wholeOr('beg', 'beg-rig', ['beg', 'curiosity', 'joy']),
    beg: wholeOr('beg', 'beg-rig', ['beg', 'curiosity', 'joy']),
    'beg-rig': rig({ torso: 'sit', legsF: 'raised', legsB: 'sit', pitch: 'up' }),
    yawn: wholeOr('yawn', 'yawn-rig', ['yawn', 'drowsy']),
    'yawn-rig': rig({ torso: 'sit', legsB: 'sit', pitch: 'up' }),
    // потягивание: цельная анимация act-bow (поклон: 0 1 2 3 2 1 0, на кадре 3 держится). Если у возраста нет листа, играет сборка 'stretch-rig'.
    stretch: act('bow', { fallbackAction: 'stretch-rig' }),
    'stretch-rig': rig({ legsF: 'bow', pitch: 'down' }),
    scratch: wholeOr('scratch', 'scratch-rig', CALM),
    'scratch-rig': rig({ torso: 'sit', legsB: 'scratch', tail: 'down' }),
    sniff: wholeOr('sniff', 'sniff-rig', CALM),
    'sniff-rig': rig({ legsF: 'step', pitch: 'down' }),
    wag: wholeOr('wag', 'wag-rig', CALM),
    'wag-rig': rig({ tail: 'wag' }),
    'happy-jump': wholeOr('happy-jump', 'jump', CALM),
    'look-window': rig({ pitch: 'up' }),
    'look-board': rig({ torso: 'sit', legsB: 'sit', pitch: 'up' }),
    'chase-tail': act('chase-tail'),
    zoomies: act('zoomies'),
    roll: act('roll'),
    tumble: act('tumble'),
    squeak: rig({ torso: 'lie', legsF: 'fold', legsB: 'sit', tail: 'tucked', pitch: 'up' }),
    'play-toy': rig({ legsF: 'bow', pitch: 'down', tail: 'wag' }),
    'bring-toy': rig({ legsF: 'step', legsB: 'step', tail: 'wag' }),
    eat: wholeOr('eat', 'eat-rig', ['eat-a', 'eat-b', 'joy', 'lick']),
    'eat-rig': rig({ pitch: 'down' }),
    drink: wholeOr('drink', 'drink-rig', ['drink-a', 'drink-b', 'joy']),
    'drink-rig': rig({ pitch: 'down' }),
    brush: rig({ torso: 'sit', legsB: 'sit', tail: 'down' }),
    bath: act('bath-sit'),
    shake: act('shake'),
    refuse: rig({ tail: 'down', pitch: 'level', turnAway: true }),
    jump: rig({ legsF: 'raised', legsB: 'up', tail: 'wag', airborne: true }),
    spin: rig({ legsF: 'step', legsB: 'step', tail: 'wag', turning: true }),
    tilt: rig({ pitch: 'tilt' }),
    pet: wholeOr('pet', 'wag-rig', CALM),
    sneeze: wholeOr('sneeze', 'idle', CALM),
    // переходы играют цельным листом при любой мимике (emotions: null): они короткие, а резкая смена на сборку из деталей как раз и была «резко»
    'lie-down': wholeOr('lie-down', 'lie', null),
    'get-up': wholeOr('get-up', 'idle', null),
    'stand-up': wholeOr('stand-up', 'idle', null), // из sit в стойку, 500 мс
    'lie-down-sick': wholeOr('lie-down-sick', 'lie-sick', null), // стойка в позу lie-sick
    'get-up-sick': wholeOr('get-up-sick', 'idle', null), // из позы lie-sick в стойку
    bark: wholeOr('bark', 'bark-rig', ['bark', 'joy', 'laugh', 'surprise']),
    'bark-rig': rig({ legsF: 'bow', pitch: 'up', tail: 'wag' })
  }

  const TAIL_BY_EMOTION = {
    joy: 'wag', laugh: 'wag', bark: 'wag', pet: 'wag', lick: 'wag',
    sadness: 'down', guilt: 'tucked', fear: 'tucked', sick: 'tucked', drowsy: 'down', sleep: 'down', cry: 'tucked', refuse: 'down'
  }
  const EARS_BY_EMOTION = {
    joy: 'up', laugh: 'up', surprise: 'up', curiosity: 'up', bark: 'up', beg: 'up', pet: 'half',
    sadness: 'down', guilt: 'back', fear: 'back', drowsy: 'down', sleep: 'down', sick: 'down', cry: 'down', refuse: 'half',
    wet: 'down', yawn: 'half', lick: 'up'
  }

  function pose(action, emotion, stage, flags) {
    const base = ACTIONS[action]
    if (!base) throw new RangeError('Нет позы для действия: ' + action)
    // цельный лист рисует одно выражение: для остальных эмоций играет сборка из деталей
    if (base.source === 'act' && base.emotions && base.fallbackAction && !base.emotions.includes(emotion)) return pose(base.fallbackAction, emotion, stage, flags)
    const p = Object.assign({}, base)
    const young = stage === 'newborn' || stage === 'baby'
    if (p.source === 'rig') {
      const te = TAIL_BY_EMOTION[emotion]
      // эмоция меняет хвост, только если действие не задаёт его особо (виляние и поджатый хвост важнее)
      if (te && (p.tail === 'up' || p.tail === 'down')) p.tail = te
      if (young && (p.tail === 'up' || p.tail === 'wag')) p.tailVariant = p.tail === 'wag' ? 'stub-wag' : 'stub'
      if (!p.ears) p.ears = EARS_BY_EMOTION[emotion] || 'up'
    }
    if (flags && flags.wet && emotion !== 'wet') p.wet = true
    const sheet = CORE.includes(emotion) ? 'heads-core' : EXTRA.includes(emotion) ? 'heads-extra' : null
    if (!sheet) throw new RangeError('Нет такой мимики: ' + emotion)
    p.head = { sheet, cell: emotion }
    if (p.fallbackAction) p.fallback = pose(p.fallbackAction, emotion, stage, flags)
    return p
  }


  // ---------- точные имена деталей для сборки ----------
  // phase 0/1 — какая нога впереди при ходьбе; wagPhase 0/1 — какой кадр виляния хвоста.
  const LEGS_F = {
    stand: ['legF-stand', 'legF-stand-far'], fold: ['legF-fold', 'legF-fold-far'], raised: ['legF-raised', 'legF-raised-far'], bow: ['legF-bow', 'legF-bow-far']
  }
  const LEGS_B = {
    stand: ['legB-stand', 'legB-stand-far'], sit: ['legB-sit', 'legB-sit-far'], scratch: ['legB-scratch', 'legB-scratch-far'], up: ['legB-up', 'legB-up-far']
  }
  const PERIOD = { 'wobble-walk': 520, walk: 420, run: 280 } // мс на полный шаг (две фазы)

  function phaseAt(now, gait) {
    const per = PERIOD[gait] || 420
    return Math.floor((now % per) / (per / 2)) % 2
  }

  // Что именно нарисовать из body.webp. p — результат pose(), now — время кадра, gait — походка (если идёт).
  function parts(p, stage, now, gait) {
    const young = stage === 'newborn' || stage === 'baby'
    const neckwear = stage === 'newborn' ? 'ribbon' : 'collar'
    if (p.source === 'act') return { source: 'act', act: p.act, head: null, neckwear: null, fallback: p.fallback ? parts(p.fallback, stage, now, gait) : null }
    const ph = phaseAt(now, gait || 'walk')
    let fN, fF, bN, bF
    if (p.legsF === 'step') { fN = ph ? 'legF-step-back' : 'legF-step-forward'; fF = ph ? 'legF-step-forward-far' : 'legF-step-back-far' } else { [fN, fF] = LEGS_F[p.legsF] }
    if (p.legsB === 'step') { bN = ph ? 'legB-step-forward' : 'legB-step-back'; bF = ph ? 'legB-step-back-far' : 'legB-step-forward-far' } else { [bN, bF] = LEGS_B[p.legsB] }
    let tail
    if (p.tail === 'wag') tail = young && stage === 'newborn' ? 'tail-stub' : (Math.floor(now / 240) % 2 ? 'tail-wag-b' : 'tail-wag-a')
    else if (p.tail === 'stub' || (young && p.tail === 'up')) tail = 'tail-stub'
    else tail = 'tail-' + p.tail
    return { source: 'rig', torso: 'torso-' + p.torso, legFN: fN, legFF: fF, legBN: bN, legBF: bF, tail, neckwear, head: p.head, ears: p.ears, pitch: p.pitch }
  }

  // ---------- кадр цельной анимации ----------
  // Разовые анимации: sequence — порядок кадров листа.
  //   loop: [i, j] — отрезок sequence, который повторяется, пока длится действие (начало и конец играют один раз);
  //   hold: i — то же, что loop [i, i] (поза держится);
  //   без loop и hold: sequence играет один раз и остаётся на последнем кадре;
  //   без sequence: лист зациклен по времени (roll, crawl, wag...).
  // Значения по умолчанию лежат здесь, manifest.teo.<возраст>.acts.<имя>.sequence/loop/hold их переопределяют.
  const ACT_TIMING = {
    bow: { sequence: [0, 1, 2, 3, 2, 1, 0], hold: 3 },
    bark: { sequence: [0, 1, 2, 3], loop: [1, 2] },
    scratch: { sequence: [0, 1, 2, 3], loop: [1, 2] },
    yawn: { sequence: [0, 1, 2, 3, 2, 1, 0], hold: 3 },
    'happy-jump': { sequence: [0, 1, 2, 3, 4, 5] },
    'lie-down': { sequence: [0, 1, 2, 3] },
    'get-up': { sequence: [0, 1, 2, 3] },
    'stand-up': { sequence: [0, 1, 2, 3] },
    'lie-down-sick': { sequence: [0, 1, 2, 3] },
    'get-up-sick': { sequence: [0, 1, 2, 3] },
    sneeze: { sequence: [0, 1, 2, 3, 4] },
    sit: { sequence: [0, 1, 2, 3, 4, 5, 4], loop: [3, 6] },
    eat: { sequence: [0, 1, 2, 3, 4, 5], loop: [2, 4] },
    drink: { sequence: [0, 1, 2, 3, 4, 5], loop: [2, 4] },
    beg: { sequence: [0, 1, 2, 3, 4, 5, 4], loop: [3, 6] },
    sniff: { sequence: [0, 1, 2, 3, 1, 0], loop: [2, 3] },
    pet: { sequence: [0, 1, 2, 3, 2, 1], loop: [0, 5] }
  }

  // Номер кадра листа. a — описание листа из manifest (frames, fps, sequence?, loop?, hold?), name — имя листа,
  // t — мс с начала действия, dur — длительность действия (мс), now — общее время (для зацикленных листов).
  function actFrame(a, name, t, dur, now) {
    const def = ACT_TIMING[name] || {}
    const seq = a.sequence || def.sequence
    if (!seq) return Math.floor((now / 1000) * a.fps) % a.frames
    let loop = a.loop || (a.hold != null ? [a.hold, a.hold] : null)
    if (!loop && !a.sequence) loop = def.loop || (def.hold != null ? [def.hold, def.hold] : null)
    const fm = 1000 / a.fps
    t = Math.max(0, t || 0)
    if (!loop) return seq[Math.min(seq.length - 1, Math.floor(t / fm))]
    const [i, j] = loop
    const lp = j - i + 1, tail = seq.length - 1 - j
    const headMs = i * fm
    const loopMs = Math.max(lp * fm, (dur || 0) - (i + tail) * fm)
    if (t < headMs) return seq[Math.floor(t / fm)]
    if (t < headMs + loopMs) return seq[i + (Math.floor((t - headMs) / fm) % lp)]
    return seq[Math.min(seq.length - 1, j + 1 + Math.floor((t - headMs - loopMs) / fm))]
  }

  return Object.freeze({
    CORE_EMOTIONS: Object.freeze(CORE.slice()),
    EXTRA_EMOTIONS: Object.freeze(EXTRA.slice()),
    ACTIONS: Object.freeze(Object.keys(ACTIONS)),
    pose, parts, phaseAt, actFrame, ACT_TIMING
  })
})
