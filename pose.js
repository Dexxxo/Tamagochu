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
    stretch: rig({ legsF: 'bow', pitch: 'down' }),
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
    return p
  }

  return Object.freeze({
    CORE_EMOTIONS: Object.freeze(CORE.slice()),
    EXTRA_EMOTIONS: Object.freeze(EXTRA.slice()),
    ACTIONS: Object.freeze(Object.keys(ACTIONS)),
    pose
  })
})
