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

  // Дополнительные мимики из листа heads-extra.webp (см. ART.md, раздел 5.2)
  const EXTRA_EMOTIONS = ['sick', 'refuse', 'wet', 'lick', 'eat-a', 'eat-b', 'drink-a', 'drink-b', 'brush-a', 'brush-b', 'yawn', 'cry']

  // action — что делает тело (рисует Codex): idle, wag, eat, jump, spin, sit, look-board, tilt, beg, yawn, sleep
  // priority — более важная реакция прерывает менее важную; одинаковая — не прерывает, пока идёт
  const RULES = {
    touch: { emotion: 'pet', action: 'wag', ms: 1200, priority: 2 }, // тап по Тео
    match: { emotion: 'joy', action: 'wag', ms: 700, priority: 1 }, // обычное совпадение
    heart: { emotion: 'pet', action: 'wag', ms: 1300, priority: 2 }, // собрал сердечки: Тео радуется им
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
    mood_shift: { emotion: 'sadness', action: 'yawn', ms: 2200, priority: 5 }, // счётчик жизни перешёл в следующую фазу: стал спокойнее, устал или ослаб
    faded: { emotion: 'sleep', action: 'sleep', ms: 0, priority: 7 }, // счётчик дошёл до нуля: крепко спит, будит эликсир
    tired: { emotion: 'drowsy', action: 'yawn', ms: 1800, priority: 4 }, // силы закончились, нужно спать
    sleeping: { emotion: 'sleep', action: 'sleep', ms: 0, priority: 0 }, // 0 = пока не проснётся

    // Уход (TeoLife). eat/drink/brush показывают две мимики по очереди (a, b) каждые ~300 мс
    care_eat: { emotion: 'eat-a', action: 'eat', ms: 2200, priority: 3 },
    care_snack: { emotion: 'lick', action: 'eat', ms: 1600, priority: 3 },
    care_drink: { emotion: 'drink-a', action: 'drink', ms: 2000, priority: 3 },
    care_brush: { emotion: 'brush-a', action: 'brush', ms: 2600, priority: 3 },
    care_bath: { emotion: 'wet', action: 'bath', ms: 3500, priority: 3 },
    care_bath_done: { emotion: 'wet', action: 'shake', ms: 1500, priority: 3 }, // после ванны
    care_pet: { emotion: 'pet', action: 'wag', ms: 1500, priority: 2 },
    care_refuse: { emotion: 'refuse', action: 'refuse', ms: 1400, priority: 4 }, // не тот возраст
    care_full: { emotion: 'refuse', action: 'refuse', ms: 1200, priority: 3 }, // сыт или чист
    care_sleep: { emotion: 'drowsy', action: 'yawn', ms: 1800, priority: 4 }, // уложили
    care_wake: { emotion: 'yawn', action: 'stretch', ms: 1800, priority: 4 }, // разбудили
    coins: { emotion: 'joy', action: 'jump', ms: 900, priority: 2 }, // монеты на счёт
    bought: { emotion: 'curiosity', action: 'sniff', ms: 1200, priority: 2 }, // покупка
    medicine: { emotion: 'surprise', action: 'sit', ms: 1800, priority: 4 },
    cured: { emotion: 'laugh', action: 'jump', ms: 2500, priority: 5 },
    got_sick: { emotion: 'sick', action: 'lie-sick', ms: 0, priority: 5 }, // 0 = пока болеет
    rejuvenated: { emotion: 'laugh', action: 'spin', ms: 3500, priority: 6 }, // эликсир
    daily_gift: { emotion: 'joy', action: 'wag', ms: 1500, priority: 2 }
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

  // Реакция на результат действия TeoLife: ответ feed/drink/brush/bath/pet/toggleSleep/medicine/elixir/claimDaily.
  // kind — имя действия; res — то, что вернула функция (ok, reason, item).
  function forCare(kind, res) {
    if (!res.ok) {
      if (res.reason === 'not-for-age' || res.reason === 'no-teeth') return reactionFor('care_refuse')
      if (res.reason === 'full' || res.reason === 'already-clean' || res.reason === 'not-tired') return reactionFor('care_full')
      return null // нет товара, спит, остыл: ничего не показываем, интерфейс решает сам
    }
    switch (kind) {
      case 'feed': return reactionFor(res.item === 'treat' ? 'care_snack' : 'care_eat')
      case 'drink': return reactionFor('care_drink')
      case 'brush': return reactionFor('care_brush')
      case 'bath': return reactionFor('care_bath')
      case 'pet': return reactionFor('care_pet')
      case 'toggleSleep': return reactionFor(res.sleeping ? 'care_sleep' : 'care_wake')
      case 'medicine': return reactionFor('medicine')
      case 'elixir': return reactionFor('rejuvenated')
      case 'claimDaily': return reactionFor('daily_gift')
      case 'buy': return reactionFor('bought')
      default: return null
    }
  }

  const PHASE_ORDER = ['joy', 'calm', 'tired', 'weak', 'faded']

  // Что показать, когда тик перевёл Тео из одного состояния в другое. before, after — TeoLife.view().
  function forChange(before, after) {
    const out = []
    const pb = before.life && before.life.phase, pa = after.life && after.life.phase
    if (after.faded && !before.faded) out.push(reactionFor('faded'))
    else if (pb && pa && pb !== pa && PHASE_ORDER.indexOf(pa) > PHASE_ORDER.indexOf(pb)) out.push(reactionFor('mood_shift'))
    if (!before.sick && after.sick) out.push(reactionFor('got_sick'))
    if (before.sick && !after.sick) out.push(reactionFor('cured'))
    if (!before.sleeping && after.sleeping) out.push(reactionFor('care_sleep'))
    if (before.sleeping && !after.sleeping) out.push(reactionFor('care_wake'))
    return out.sort((a, b) => b.priority - a.priority)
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
    if (s.resources && s.resources.heart > 0) out.push(reactionFor('heart'))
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
    EXTRA_EMOTIONS: Object.freeze(EXTRA_EMOTIONS.slice()),
    RULES: Object.freeze(Object.assign({}, RULES)),
    reactionFor, moodFor, forMove, favoriteTreat, forCare, forChange
  })
})
