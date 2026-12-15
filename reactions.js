/* reactions.js — как Тео реагирует на игру. Только данные и выбор, никакой отрисовки.
 *
 * Codex получает готовый ответ: какую мимику (emotion) и какое действие (action) показать и сколько мс держать.
 * Названия emotion совпадают с листом голов teo-head-v2.webp.
 * Новая реакция = новая строка в RULES + одна запись в docs/concept.md.
 */
(function (root, factory) {
  const api = factory()
  if (typeof module === 'object' && module.exports) module.exports = api
  else root.TeoReactions = api
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict'

  const EMOTIONS = ['joy', 'laugh', 'surprise', 'curiosity', 'sadness', 'guilt', 'fear', 'drowsy', 'sleep', 'bark', 'beg', 'pet']

  // action — что делает тело (рисует Codex): idle, wag, eat, jump, spin, sit, look-board, tilt, beg, yawn, sleep
  // priority — более важная реакция прерывает менее важную; одинаковая — не прерывает, пока идёт
  const RULES = {
    touch: { emotion: 'pet', action: 'wag', ms: 1200, priority: 2 }, // тап по Тео
    match: { emotion: 'joy', action: 'wag', ms: 700, priority: 1 }, // обычное совпадение
    eat: { emotion: 'joy', action: 'eat', ms: 900, priority: 2 }, // вкусняшки долетели до Тео
    combo: { emotion: 'laugh', action: 'jump', ms: 1200, priority: 3 }, // 3–4 каскада подряд
    combo_big: { emotion: 'bark', action: 'jump', ms: 1400, priority: 4 }, // 5+ каскадов
    special_made: { emotion: 'surprise', action: 'look-board', ms: 900, priority: 3 }, // появился бустер
    special_used: { emotion: 'bark', action: 'jump', ms: 900, priority: 3 }, // сработал ракета, бомба или фрисби
    ball_used: { emotion: 'laugh', action: 'spin', ms: 1400, priority: 4 }, // сработал мячик
    invalid_swap: { emotion: 'curiosity', action: 'tilt', ms: 500, priority: 1 }, // ход не удался
    shuffle: { emotion: 'surprise', action: 'look-board', ms: 900, priority: 2 }, // поле перемешалось
    hint: { emotion: 'curiosity', action: 'look-board', ms: 1500, priority: 1 }, // игрок думает дольше 8 секунд
    idle_beg: { emotion: 'beg', action: 'beg', ms: 2000, priority: 1 }, // игрок молчит 30 секунд, а Тео проголодался
    win: { emotion: 'laugh', action: 'jump', ms: 2500, priority: 5 }, // уровень пройден
    lose: { emotion: 'sadness', action: 'sit', ms: 2000, priority: 5 }, // ходы кончились
    grow: { emotion: 'laugh', action: 'spin', ms: 3000, priority: 6 }, // Тео подрос
    tired: { emotion: 'drowsy', action: 'yawn', ms: 1800, priority: 4 }, // силы закончились, нужно спать
    sleeping: { emotion: 'sleep', action: 'sleep', ms: 0, priority: 0 } // 0 = пока не проснётся
  }

  function reactionFor(name) {
    const r = RULES[name]
    if (!r) throw new RangeError('Нет такой реакции: ' + name)
    return Object.assign({ name }, r)
  }

  // Настроение в покое (когда ничего не происходит) по данным TeoMechanics.view().
  // Порядок важен: сначала самое срочное.
  function moodFor(view, sleeping) {
    if (sleeping) return reactionFor('sleeping')
    const v = id => view.stats.find(x => x.id === id).value
    if (v('energy') === 0) return { name: 'mood_exhausted', emotion: 'sleep', action: 'sleep', ms: 0, priority: 0 }
    if (v('energy') < 25) return { name: 'mood_tired', emotion: 'drowsy', action: 'yawn', ms: 0, priority: 0 }
    if (v('food') < 25) return { name: 'mood_hungry', emotion: 'beg', action: 'beg', ms: 0, priority: 0 }
    if (v('joy') < 25) return { name: 'mood_sad', emotion: 'sadness', action: 'sit', ms: 0, priority: 0 }
    return { name: 'mood_ok', emotion: 'joy', action: 'idle', ms: 0, priority: 0 }
  }

  // Все реакции на один ход игрока, по порядку важности. result — ответ Match3.play().
  // Показывать стоит первую (best); остальные нужны, если анимация идёт по шагам.
  function forMove(result) {
    const out = []
    if (!result.valid) return [reactionFor('invalid_swap')]
    const s = result.summary
    if (s.status === 'won') out.push(reactionFor('win'))
    if (s.status === 'lost') out.push(reactionFor('lose'))
    if (s.specialsUsed.includes('ball')) out.push(reactionFor('ball_used'))
    if (s.combo >= 5) out.push(reactionFor('combo_big'))
    else if (s.combo >= 3) out.push(reactionFor('combo'))
    if (s.specialsUsed.some(x => x !== 'ball')) out.push(reactionFor('special_used'))
    if (s.specialsMade.length) out.push(reactionFor('special_made'))
    if (result.events.some(e => e.type === 'shuffle')) out.push(reactionFor('shuffle'))
    if (s.cleared > 0) out.push(reactionFor('match'))
    out.sort((a, b) => b.priority - a.priority)
    return out
  }

  // Что Тео ест: самая частая вкусняшка хода. Нужна, чтобы показать нужную вкусняшку в лапах или в миске.
  function favoriteTreat(collected) {
    let best = null
    let n = 0
    for (const id of Object.keys(collected || {})) if (collected[id] > n) { best = id; n = collected[id] }
    return best
  }

  return Object.freeze({
    EMOTIONS: Object.freeze(EMOTIONS.slice()),
    RULES: Object.freeze(Object.assign({}, RULES)),
    reactionFor, moodFor, forMove, favoriteTreat
  })
})
