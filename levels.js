/* levels.js — какой уровень собрать для «три в ряд». Чистая функция, без часов и без случайности снаружи.
 *
 * Идея: уровень отвечает на вопрос «чего сейчас не хватает Тео». Берём две самые низкие потребности
 * (еда, вода, ванночка, игрушки), делаем из них цели, а в набор из пяти видов фишек добавляем сердечки
 * и звёзды, чтобы поле всегда было живым. Награда не зависит от этого: каждая убранная фишка и так уходит в запас станции.
 */
(function (root, factory) {
  const api = factory()
  if (typeof module === 'object' && module.exports) module.exports = api
  else root.TeoLevels = api
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict'

  const FOOD_TILES = ['meat', 'bone', 'cheese', 'apple'] // молока в tiles.webp нет: его фишка была бы невидимой
  // какой потребности соответствует какой ресурс
  const RES_NEED = { food: 'food', water: 'water', bubble: 'clean', toy: 'fun' }
  const RES_TILE = { water: 'water', bubble: 'bubble', toy: 'toy', heart: 'heart', star: 'star' }
  const SET_SIZE = 5

  // needs: { food, water, clean, fun } в 0..100 (или массив view.needs). rand: () => [0,1).
  function make(o) {
    o = o || {}
    const rand = o.rand || (() => 0.5)
    const level = Math.max(1, Math.floor(o.level || 1))
    const raw = o.needs || {}
    const val = id => {
      if (Array.isArray(raw)) { const n = raw.find(x => x.id === id); return n && Number.isFinite(n.value) ? n.value : 100 }
      return Number.isFinite(raw[id]) ? raw[id] : 100
    }
    const order = Object.keys(RES_NEED)
      .map((res, i) => ({ res, v: Math.max(0, Math.min(100, val(RES_NEED[res]))), i }))
      .sort((a, b) => a.v - b.v || a.i - b.i)
    const picked = order.slice(0, 2)

    const goals = picked.map(p => ({
      resource: p.res,
      need: Math.max(5, Math.min(14, Math.round(5 + (100 - p.v) / 14 + Math.min(level, 20) * 0.15)))
    }))

    const foodTile = FOOD_TILES[Math.floor(rand() * FOOD_TILES.length) % FOOD_TILES.length]
    const tileFor = res => (res === 'food' ? foodTile : RES_TILE[res])
    const tiles = []
    const add = t => { if (t && !tiles.includes(t) && tiles.length < SET_SIZE) tiles.push(t) }
    for (const g of goals) add(tileFor(g.resource))
    add('heart'); add('star')
    // добор до пяти: ещё один вид из ресурсов станций, которого нет в наборе
    const rest = order.map(p => tileFor(p.res)).filter(t => !tiles.includes(t))
    while (tiles.length < SET_SIZE && rest.length) add(rest.shift())

    const moves = 20 + (goals[0].need + goals[1].need > 20 ? 2 : 0)
    const seed = Math.floor(rand() * 2147483646) + 1
    return { rows: 7, cols: 7, tiles, goals, moves, seed, level }
  }

  // Какой ресурс какой фишкой показывать в цели HUD: первая подходящая фишка набора.
  function tileOfGoal(opts, resource) {
    const hit = { food: FOOD_TILES }
    return (opts.tiles || []).find(t => (hit[resource] || [RES_TILE[resource]]).includes(t)) || null
  }

  return Object.freeze({ make, tileOfGoal, FOOD_TILES, SET_SIZE })
})
