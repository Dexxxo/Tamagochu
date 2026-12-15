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

  const ACTIONS = {
    idle: rig({}),
    walk: rig({ legsF: 'step', legsB: 'step' }),
    run: rig({ legsF: 'step', legsB: 'step', ears: 'back' }),
    'wobble-walk': rig({ legsF: 'step', legsB: 'step', tail: 'stub', wobble: true }),
    crawl: act('crawl'),
    sit: rig({ torso: 'sit', legsF: 'stand', legsB: 'sit', tail: 'down' }),
    lie: rig({ torso: 'lie', legsF: 'fold', legsB: 'sit', tail: 'down' }),
    sleep: act('sleep-curl'),
    'lie-sick': act('lie-sick'),
    ask: rig({ torso: 'sit', legsF: 'raised', legsB: 'sit', pitch: 'up' }),
    beg: rig({ torso: 'sit', legsF: 'raised', legsB: 'sit', pitch: 'up' }),
    yawn: rig({ torso: 'sit', legsB: 'sit', pitch: 'up' }),
    // потягивание: цельная анимация act-bow (поклон: 0 1 2 3 2 1 0, на кадре 3 держится). Если у возраста нет листа, играет сборка 'stretch-rig'.
    stretch: act('bow', { fallbackAction: 'stretch-rig' }),
    'stretch-rig': rig({ legsF: 'bow', pitch: 'down' }),
    scratch: rig({ torso: 'sit', legsB: 'scratch', tail: 'down' }),
    sniff: rig({ legsF: 'step', pitch: 'down' }),
    wag: rig({ tail: 'wag' }),
    'look-window': rig({ pitch: 'up' }),
    'look-board': rig({ torso: 'sit', legsB: 'sit', pitch: 'up' }),
    'chase-tail': act('chase-tail'),
    zoomies: act('zoomies'),
    roll: act('roll'),
    tumble: act('tumble'),
    squeak: rig({ torso: 'lie', legsF: 'fold', legsB: 'sit', tail: 'tucked', pitch: 'up' }),
    'play-toy': rig({ legsF: 'bow', pitch: 'down', tail: 'wag' }),
    'bring-toy': rig({ legsF: 'step', legsB: 'step', tail: 'wag' }),
    eat: rig({ pitch: 'down' }),
    drink: rig({ pitch: 'down' }),
    brush: rig({ torso: 'sit', legsB: 'sit', tail: 'down' }),
    bath: act('bath-sit'),
    shake: act('shake'),
    refuse: rig({ tail: 'down', pitch: 'level', turnAway: true }),
    jump: rig({ legsF: 'raised', legsB: 'up', tail: 'wag', airborne: true }),
    spin: rig({ legsF: 'step', legsB: 'step', tail: 'wag', turning: true }),
    tilt: rig({ pitch: 'tilt' }),
    bark: rig({ legsF: 'bow', pitch: 'up', tail: 'wag' })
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
  // Разовые анимации с «удержанием»: sequence — порядок кадров листа, hold — индекс в sequence, где поза держится до конца действия.
  // Значения по умолчанию лежат здесь, manifest.teo.<возраст>.acts.<имя>.sequence/hold их переопределяют.
  const ACT_TIMING = { bow: { sequence: [0, 1, 2, 3, 2, 1, 0], hold: 3 } }

  // Номер кадра листа. a — описание листа из manifest (frames, fps, sequence?, hold?), name — имя листа,
  // t — мс с начала действия, dur — длительность действия (мс), now — общее время (для зацикленных листов).
  function actFrame(a, name, t, dur, now) {
    const seq = a.sequence || (ACT_TIMING[name] && ACT_TIMING[name].sequence)
    if (!seq) return Math.floor((now / 1000) * a.fps) % a.frames // зацикленные: roll, crawl, sleep-curl...
    const hold = a.hold != null ? a.hold : ACT_TIMING[name] ? ACT_TIMING[name].hold : null
    const fm = 1000 / a.fps
    t = Math.max(0, t || 0)
    if (hold == null) return seq[Math.min(seq.length - 1, Math.floor(t / fm))]
    const rise = hold, fall = seq.length - hold - 1
    const holdMs = Math.max(fm, (dur || 0) - (rise + fall) * fm)
    if (t < rise * fm) return seq[Math.floor(t / fm)]
    if (t < rise * fm + holdMs) return seq[hold]
    return seq[Math.min(seq.length - 1, hold + 1 + Math.floor((t - rise * fm - holdMs) / fm))]
  }

  return Object.freeze({
    CORE_EMOTIONS: Object.freeze(CORE.slice()),
    EXTRA_EMOTIONS: Object.freeze(EXTRA.slice()),
    ACTIONS: Object.freeze(Object.keys(ACTIONS)),
    pose, parts, phaseAt, actFrame, ACT_TIMING
  })
})
