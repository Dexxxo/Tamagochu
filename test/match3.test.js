const test = require('node:test')
const assert = require('node:assert/strict')
const M3 = require('../match3.js')

// Собирает игру из текстовой схемы. Буквы: m мясо, b косточка, a яблоко, c сыр, k молоко.
// Строка из двух символов через ":" даёт бустер: "m:h" ракета-ряд, "m:v" ракета-столбец, "m:o" бомба, "m:f" фрисби, "*" мячик.
const LET = { m: 'meat', b: 'bone', a: 'apple', c: 'cheese', k: 'milk' }
const SP = { h: 'rocket-h', v: 'rocket-v', o: 'bomb', f: 'frisbee' }
function board(rows, opts) {
  opts = opts || {}
  const g = M3.createGame({ rows: rows.length, cols: rows[0].trim().split(/\s+/).length, seed: opts.seed || 7, moves: opts.moves || 10, goals: opts.goals || [{ type: 'meat', need: 99 }] })
  rows.forEach((line, r) => {
    line.trim().split(/\s+/).forEach((tok, c) => {
      if (tok === '*') g.grid[r][c] = { id: g.nextId++, t: null, sp: 'ball' }
      else {
        const [l, s] = tok.split(':')
        g.grid[r][c] = { id: g.nextId++, t: LET[l], sp: s ? SP[s] : null }
      }
    })
  })
  return g
}
const types = g => g.grid.map(row => row.map(x => (x ? x.t : null)))
const noGroups = g => M3.findGroups(g).length === 0
const full = g => g.grid.every(row => row.every(Boolean))

test('новое поле: размер, без готовых совпадений, есть ход, одинаковый seed даёт одинаковое поле', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const g = M3.createGame({ seed })
    assert.equal(g.grid.length, 7)
    assert.ok(g.grid.every(r => r.length === 7))
    assert.ok(noGroups(g), 'seed ' + seed)
    assert.ok(M3.validMoves(g).length > 0, 'seed ' + seed)
    assert.ok(full(g))
  }
  assert.deepEqual(types(M3.createGame({ seed: 5 })), types(M3.createGame({ seed: 5 })))
  assert.notDeepEqual(types(M3.createGame({ seed: 5 })), types(M3.createGame({ seed: 6 })))
  assert.throws(() => M3.createGame({ types: 3 }), RangeError)
})

test('ход без совпадения не засчитывается и ничего не меняет', () => {
  const g = board([
    'm b m b',
    'b m b m',
    'm b m b',
    'b m b m'
  ])
  const before = JSON.stringify(g.grid)
  const r = M3.play(g, 0, 0, 0, 1)
  assert.equal(r.valid, false)
  assert.equal(r.reason, 'no-match')
  assert.equal(g.movesLeft, 10)
  assert.equal(JSON.stringify(g.grid), before)
  assert.equal(r.events[0].type, 'swap-fail')
  assert.equal(M3.play(g, 0, 0, 2, 2).valid, false) // не соседние
  assert.equal(M3.play(g, 0, 0, 9, 9).valid, false) // за пределами
})

test('три в ряд: убираются, падают, досыпаются, ход тратится, вкусняшки считаются', () => {
  const g = board([
    'b a b c',
    'a b a k',
    'm m b m',
    'c k a b'
  ])
  g.seed = 3
  const r = M3.play(g, 2, 2, 2, 3) // поменять b и m: получается три m в ряду 0..2
  assert.equal(r.valid, true)
  assert.equal(g.movesLeft, 9)
  assert.ok(r.summary.collected.meat >= 3)
  assert.ok(full(g))
  assert.ok(noGroups(g))
  const kinds = r.events.map(e => e.type)
  assert.deepEqual(kinds.slice(0, 2), ['swap', 'clear'])
  assert.ok(kinds.includes('fall') || kinds.includes('refill'))
  assert.equal(kinds[kinds.length - 1], 'status')
  assert.ok(g.collected.meat >= 3)
  assert.ok(g.score >= 30)
})

test('4 в ряд — ракета, 5 в ряд — мячик, Г — бомба, квадрат — фрисби', () => {
  // первый появившийся бустер: дальше каскады на случайных вкусняшках могут добавить другие
  const firstSpecial = r => r.events.find(e => e.type === 'special').sp
  // горизонтальные 4: ракета вдоль столбца
  let g = board([
    'k a b c k',
    'm m a m b',
    'a k m b c',
    'b c k a k'
  ])
  let r = M3.play(g, 2, 2, 1, 2) // m поднимается на место a: m m m m в ряду 1 (колонки 0..3)
  assert.equal(r.valid, true)
  assert.equal(firstSpecial(r), 'rocket-v')

  g = board([
    'k a b c k',
    'm m a m m',
    'a k m b c',
    'b c k a k'
  ])
  r = M3.play(g, 2, 2, 1, 2) // пять m в ряд
  assert.equal(r.valid, true)
  assert.equal(firstSpecial(r), 'ball')
  assert.equal(r.events.find(e => e.type === 'special').t, null)

  g = board([
    'k a m c k',
    'a k m b a',
    'm m a m b',
    'b c k a c'
  ])
  r = M3.play(g, 2, 2, 2, 3) // m m m по ряду 2 плюс m в столбце 2 — Г/Т-образная фигура
  assert.equal(r.valid, true)
  assert.equal(firstSpecial(r), 'bomb')

  g = board([
    'k a b c k',
    'a m m k a',
    'b m a m c',
    'c k b a k'
  ])
  r = M3.play(g, 2, 2, 2, 3) // m m / m m — квадрат 2×2
  assert.equal(r.valid, true)
  assert.equal(firstSpecial(r), 'frisbee')
})

test('ракета убирает целый ряд или столбец, мячик — все вкусняшки одного вида', () => {
  let g = board([
    'k a b c k',
    'a b m:h k a',
    'b c a b c',
    'c k b a k'
  ])
  let r = M3.play(g, 1, 2, 2, 2) // обмен ракеты-ряда с яблоком: ракета срабатывает
  assert.equal(r.valid, true)
  const first = r.events.find(e => e.type === 'clear')
  assert.equal(first.reason, 'booster-swap')
  assert.ok(first.cells.length >= 5)
  assert.ok(full(g))

  g = board([
    'k a b c k',
    'a * m k a',
    'b c a b m',
    'c m b a k'
  ])
  const meats = g.grid.flat().filter(x => x.t === 'meat').length
  r = M3.play(g, 1, 1, 1, 2) // мячик меняется с мясом — убирается всё мясо
  assert.equal(r.valid, true)
  assert.ok(r.summary.collected.meat >= meats)
  assert.ok(full(g))
})

test('бомба убирает 3×3, мячик с мячиком убирает всё поле', () => {
  let g = board([
    'k a b c k',
    'a b m:o k a',
    'b c a b c',
    'c k b a k'
  ])
  let r = M3.play(g, 1, 2, 2, 2)
  const first = r.events.find(e => e.type === 'clear')
  assert.equal(first.activations[0].sp, 'bomb')
  assert.equal(first.cells.length, 9)

  g = board([
    'k a b c',
    'a * * k',
    'b c a b'
  ])
  r = M3.play(g, 1, 1, 1, 2)
  const all = r.events.find(e => e.type === 'clear')
  assert.equal(all.cells.length, 12)
  assert.ok(full(g))
})

test('цепочка: бустер внутри области тоже срабатывает', () => {
  const g = board([
    'k a b c k',
    'a b m:h k a',
    'b c a b c',
    'c k a:h a k'
  ])
  const r = M3.play(g, 1, 2, 2, 2)
  const first = r.events.find(e => e.type === 'clear')
  assert.ok(first.activations.length >= 1)
  assert.ok(r.summary.specialsUsed.length >= 1)
})

test('цели и победа, проигрыш при нуле ходов', () => {
  const g = board([
    'b a b c',
    'a b a k',
    'm m b m',
    'c k a b'
  ], { moves: 1, goals: [{ type: 'meat', need: 3 }] })
  const r = M3.play(g, 2, 2, 2, 3)
  assert.equal(r.status, 'won')
  assert.equal(g.goals[0].have, 3)
  assert.equal(M3.play(g, 0, 0, 0, 1).valid, false) // после конца игры ходить нельзя
  assert.equal(M3.play(g, 0, 0, 0, 1).reason, 'over')

  const g2 = board([
    'b a b c',
    'a b a k',
    'm m b m',
    'c k a b'
  ], { moves: 1, goals: [{ type: 'milk', need: 50 }] })
  const r2 = M3.play(g2, 2, 2, 2, 3)
  assert.equal(r2.status, 'lost')
  assert.equal(g2.movesLeft, 0)
})

test('если ходов не осталось, поле перемешивается и снова играбельно', () => {
  const g = board([
    'm b a c',
    'b a c m',
    'a c m b',
    'c m b a'
  ])
  assert.equal(M3.validMoves(g).length, 0)
  M3.shuffle(g)
  assert.ok(noGroups(g))
  assert.ok(M3.validMoves(g).length > 0)
  assert.ok(full(g))
})

test('подсказка возвращает рабочий ход', () => {
  for (let seed = 1; seed <= 30; seed++) {
    const g = M3.createGame({ seed })
    const h = M3.hint(g)
    assert.ok(h, 'seed ' + seed)
    assert.equal(M3.isMoveValid(g, ...h), true)
    assert.equal(M3.play(g, ...h).valid, true)
  }
})

test('длинная игра: поле всегда полное и без готовых совпадений, ходы и цели согласованы', () => {
  for (let seed = 1; seed <= 25; seed++) {
    const g = M3.createGame({ seed, moves: 60, goals: [{ type: 'bone', need: 9999 }] })
    for (let n = 0; n < 60 && g.status === 'playing'; n++) {
      const moves = M3.validMoves(g)
      assert.ok(moves.length > 0)
      const m = moves[(seed + n * 7) % moves.length]
      const r = M3.play(g, ...m)
      assert.equal(r.valid, true)
      assert.ok(full(g), 'seed ' + seed + ' ход ' + n)
      assert.ok(noGroups(g), 'seed ' + seed + ' ход ' + n)
      assert.equal(g.movesLeft, 60 - n - 1)
      assert.ok(g.grid.every(row => row.every(x => x.t === null || ['meat', 'bone', 'apple', 'cheese', 'milk'].includes(x.t))))
      const ids = g.grid.flat().map(x => x.id)
      assert.equal(new Set(ids).size, ids.length, 'id клеток уникальны')
    }
  }
})

test('одинаковый seed и одинаковые ходы дают одинаковую игру; clone не зависит от оригинала', () => {
  const play10 = () => {
    const g = M3.createGame({ seed: 99, goals: [{ type: 'meat', need: 9999 }] })
    for (let i = 0; i < 10; i++) M3.play(g, ...M3.hint(g))
    return g
  }
  const a = play10()
  const b = play10()
  assert.deepEqual(a, b)
  const copy = M3.clone(a)
  M3.play(a, ...M3.hint(a))
  assert.notDeepEqual(copy, a)
  assert.equal(JSON.stringify(copy), JSON.stringify(M3.clone(copy)))
})

test('события отдают всё нужное для анимации', () => {
  const g = M3.createGame({ seed: 11 })
  const r = M3.play(g, ...M3.hint(g))
  const swap = r.events[0]
  assert.equal(swap.type, 'swap')
  assert.equal(swap.ids.length, 2)
  const clear = r.events.find(e => e.type === 'clear')
  assert.ok(clear.cells.every(x => 'r' in x && 'c' in x && 'id' in x && 't' in x))
  assert.equal(clear.combo, 1)
  assert.ok(Array.isArray(clear.groups))
  const refill = r.events.find(e => e.type === 'refill')
  assert.ok(refill.cells.every(x => x.fromR < 0 || x.fromR < x.r))
  assert.ok(r.summary.cleared >= 3)
  assert.ok(r.summary.combo >= 1)
})
