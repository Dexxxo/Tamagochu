'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const T = require('../layout.js')

const near = (a, b, e = 0.01) => assert.ok(Math.abs(a - b) <= e, `${a} ≠ ${b}`)
const SIZES = [[390, 724, 0, 0], [360, 800, 24, 0], [360, 640, 24, 0], [390, 844, 47, 34], [412, 915, 30, 0], [430, 932, 59, 34], [375, 667, 20, 0], [320, 568, 20, 0], [393, 852, 59, 34]]

test('эталон 390×724 совпадает с docs/match3-art.md', () => {
  const L = T.compute(390, 724)
  assert.deepEqual(L.board.frame, { x: 7, y: 73, w: 376, h: 376 })
  assert.equal(L.board.step, 52)
  const c = L.board.cell(3, 4) // центр клетки (39 + 52·столбец, 105 + 52·строка)
  near(c.cx, 39 + 52 * 4); near(c.cy, 105 + 52 * 3)
  assert.deepEqual(L.world, { x: 0, y: 449, w: 390, h: 275 })
  assert.deepEqual(L.hud.moves, { x: 8, y: 6, w: 76, h: 60 })
  assert.deepEqual(L.hud.goals, { x: 88, y: 6, w: 144, h: 60 })
  assert.deepEqual(L.hud.coins, { x: 236, y: 6, w: 146, h: 60 })
  const t = id => L.stations[id].touch
  assert.deepEqual(t('bed'), { x: 2, y: 528, w: 80, h: 52 })
  assert.deepEqual(t('toys'), { x: 86, y: 518, w: 56, h: 48 }) // в спецификации 504: опущена на настил
  assert.deepEqual(t('food-bowl'), { x: 212, y: 625, w: 84, h: 54 })
  assert.deepEqual(t('water-bowl'), { x: 306, y: 625, w: 84, h: 54 })
  assert.deepEqual(t('tub'), { x: 268, y: 516, w: 120, h: 68 })
  assert.deepEqual(L.stations['food-bowl'].arrive, { x: 254, y: 644 })
  assert.equal(L.stations.bed.arrive, null) // лежанка ресурсы не принимает
  near(L.teo.bodyW, 187)
  assert.equal(T.problems(L).length, 0)
})

test('экран 360 px: шаг поля 48, сетка по центру', () => {
  const L = T.compute(360, 800)
  assert.equal(L.board.step, 48)
  near(L.board.grid.x + L.board.grid.w / 2, 180, 1)
})

test('все типовые экраны: клетка ≥ 44, зоны ≥ 44 и не пересекаются, всё в экране', () => {
  for (const [w, h, st, sb] of SIZES) {
    const L = T.compute(w, h, { safeTop: st, safeBottom: sb })
    assert.deepEqual(T.problems(L), [], `${w}×${h}`)
    assert.ok(L.board.step >= 44, `${w}×${h}`)
    for (const id of L.ids) {
      const t = L.stations[id].touch
      assert.ok(t.w >= 43.99 && t.h >= 43.99, `${w}×${h} ${id}`)
    }
    assert.ok(L.hud.moves.y >= st, `HUD под вырезом ${w}×${h}`)
    assert.ok(L.stations['food-bowl'].touch.y + L.stations['food-bowl'].touch.h <= h - sb + 0.01)
  }
})

test('вырез сдвигает верх, а предметы мира остаются у низа', () => {
  const a = T.compute(390, 844)
  const b = T.compute(390, 844, { safeTop: 59 })
  assert.ok(b.hud.moves.y > a.hud.moves.y)
  near(a.stations.tub.anchor.y, b.stations.tub.anchor.y)
  assert.ok(b.board.frame.y > a.board.frame.y)
})

test('длинный экран: лишняя высота идёт в мир, а не растягивает поле', () => {
  const a = T.compute(390, 724), b = T.compute(390, 900)
  assert.equal(a.board.step, b.board.step)
  near(b.world.h - a.world.h, 900 - 724)
})

test('Тео: размер постоянен, пол внутри экрана, перевод координат туда и обратно', () => {
  for (const [w, h, st, sb] of SIZES) {
    const L = T.compute(w, h, { safeTop: st, safeBottom: sb })
    assert.ok(L.teo.floor.yFar < L.teo.floor.yNear)
    assert.ok(L.teo.floor.yFar > L.board.frame.y + L.board.frame.h, 'пол ниже поля')
    for (const [x, d] of [[0.2, 0], [0.5, 0.5], [0.9, 1]]) {
      const p = L.teo.toScreen(x, d)
      const q = L.teo.toWorld(p.x, p.y)
      near(q.x, x, 0.01); near(q.d, d, 0.02)
    }
  }
})

test('ошибки: нулевой размер, поле другого размера', () => {
  assert.throws(() => T.compute(0, 700), RangeError)
  assert.throws(() => T.compute(390, NaN), RangeError)
  const L = T.compute(390, 724, { rows: 8, cols: 6 })
  assert.equal(L.board.grid.w, 6 * L.board.step)
  assert.equal(L.board.grid.h, 8 * L.board.step)
})

test('stripConfig: мир веранды принимается TeoWorld целиком, Тео ходит к станциям', () => {
  const W = require('../world.js'), A = require('../actor.js'), B = require('../brain.js'), Lf = require('../life.js')
  const cfg = require('../layout.js').stripConfig()
  const r = W.configure(cfg)
  assert.equal(r.rejected, 0)
  B.setStrip(true)
  try {
    const t0 = Date.UTC(2026, 11, 15, 12)
    let st = Lf.newGame(t0)
    st.needs.water = 5 // хочет пить: пойдёт к миске воды
    let a = A.create(t0)
    let now = t0
    let rn = 0.3
    const rand = () => (rn = (rn * 9301 + 49297) % 233280 / 233280)
    const seenRooms = new Set()
    let atBowl = false
    for (let i = 0; i < 4000; i++) {
      now += 100
      st = Lf.tick(st, now, 0)
      const view = Lf.view(st, now)
      a = A.advance(a, now, view, { rand, viewRoom: 'main' }).actor
      const f = A.frame(a, now, view)
      seenRooms.add(f.room)
      assert.ok(f.x >= 0 && f.x <= 1 && f.d >= 0 && f.d <= 1, 'в кадре')
      if (Math.abs(f.x - 285 / 390) < 0.06 && Math.abs(f.d - 0.6) < 0.08) atBowl = true
    }
    assert.deepEqual([...seenRooms], ['main'])
    assert.ok(atBowl, 'Тео дошёл до миски воды')
  } finally { B.setStrip(false) }
})
