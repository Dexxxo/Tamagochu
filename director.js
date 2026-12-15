/* director.js — когда Тео сам занимается делом. Чистая функция: на входе вид TeoLife.view(), на выходе что сделать.
 *
 * Логика «под влиянием игры»: Тео берёт из запаса станций то, что принесли уровни. Что он хочет и когда:
 *   сытость < 50 и есть еда   → ест из миски
 *   вода < 50 и есть вода      → пьёт
 *   чистота < 45 и есть пена   → купается
 *   радость < 45 и есть игрушки → играет
 * Если запаса нет, он просто просит (это делает TeoBrain: подходит к пустой миске и просит), и игроку понятно, зачем играть.
 * Спит и просыпается он сам по счётчику жизни (TeoLife), это здесь не трогаем.
 */
(function (root, factory) {
  const api = factory()
  if (typeof module === 'object' && module.exports) module.exports = api
  else root.TeoDirector = api
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict'

  const GAP_MS = 9000 // пауза между его делами, чтобы не бегал без остановки
  // [потребность, ресурс в запасе, порог, действие TeoLife]
  const ERRANDS = [
    ['water', 'water', 50, 'drink'],
    ['food', 'food', 50, 'feed'],
    ['clean', 'bubble', 45, 'bath'],
    ['fun', 'toy', 45, 'playToy']
  ]

  // view — TeoLife.view(). Возвращает { kind, need, value } или null.
  function errand(view) {
    if (!view || view.faded || view.sleeping || view.sick || !view.stock) return null
    let best = null
    for (const [need, res, limit, kind] of ERRANDS) {
      const n = (view.needs || []).find(x => x.id === need)
      if (!n || n.hidden || !Number.isFinite(n.value)) continue
      if (n.value >= limit || !(view.stock[res] > 0)) continue
      const urgency = limit - n.value
      if (!best || urgency > best.urgency) best = { kind, need, value: n.value, urgency }
    }
    return best ? { kind: best.kind, need: best.need, value: best.value } : null
  }

  // Можно ли сейчас начинать дело: пауза прошла и актор никуда не занят (idle без сценария).
  function ready(now, lastAt, actor) {
    if (now - (lastAt || 0) < GAP_MS) return false
    return !!actor && actor.kind === 'idle' && !(actor.script && actor.script.length)
  }

  return Object.freeze({ errand, ready, GAP_MS, ERRANDS })
})
