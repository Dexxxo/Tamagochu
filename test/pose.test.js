const test = require('node:test')
const assert = require('node:assert')
const P = require('../pose.js')

test('stretch: цельная анимация bow с запасной сборкой для возрастов без листа', () => {
  const pz = P.pose('stretch', 'joy', 'newborn')
  assert.equal(pz.source, 'act')
  assert.equal(pz.act, 'bow')
  const parts = P.parts(pz, 'newborn', 0)
  assert.equal(parts.source, 'act')
  assert.equal(parts.fallback.source, 'rig')
  assert.equal(parts.fallback.legFN, 'legF-bow')
  assert.ok(parts.fallback.head && parts.fallback.head.cell === 'joy')
})

test('actFrame bow: 0 1 2 3, удержание на 3 до конца действия, потом 2 1 0', () => {
  const a = { frames: 4, fps: 8 } // 125 мс на кадр
  const at = (t, dur) => P.actFrame(a, 'bow', t, dur, 0)
  assert.deepEqual([0, 125, 250, 375].map(t => at(t, 1500)), [0, 1, 2, 3])
  assert.equal(at(700, 1500), 3)
  assert.equal(at(1000, 1500), 3)
  // отпускание: последние три кадра 2 1 0 укладываются в конец действия
  assert.deepEqual([1125, 1250, 1375].map(t => at(t, 1500)), [2, 1, 0])
  assert.equal(at(5000, 1500), 0) // после конца остаётся последний кадр
  // короткое действие не ломает порядок
  const short = [0, 125, 250, 375, 500, 625, 750, 875].map(t => at(t, 800))
  assert.deepEqual(short.slice(0, 4), [0, 1, 2, 3])
  assert.equal(short[short.length - 1], 0)
})

test('actFrame: зацикленные листы идут по времени, sequence и hold из манифеста важнее таблицы', () => {
  assert.equal(P.actFrame({ frames: 4, fps: 8 }, 'crawl', 0, 0, 0), 0)
  assert.equal(P.actFrame({ frames: 4, fps: 8 }, 'crawl', 0, 0, 125), 1)
  assert.equal(P.actFrame({ frames: 4, fps: 8 }, 'crawl', 0, 0, 500), 0)
  const custom = { frames: 3, fps: 10, sequence: [0, 1, 2], hold: 2 }
  assert.equal(P.actFrame(custom, 'bow', 5000, 6000, 0), 2)
})

test('actFrame: loop повторяет середину, пока идёт действие (bark, scratch)', () => {
  const a = { frames: 4, fps: 8 } // 125 мс на кадр
  const at = (t, dur) => P.actFrame(a, 'bark', t, dur, 0)
  // 0 | 1 2 1 2 ... | 3: начало и конец играют один раз
  assert.equal(at(0, 900), 0)
  assert.deepEqual([125, 250, 375, 500, 625].map(t => at(t, 900)), [1, 2, 1, 2, 1])
  assert.equal(at(800, 900), 3)
  assert.equal(at(5000, 900), 3)
  // очень короткое действие не ломает порядок
  assert.deepEqual([0, 125, 250, 375].map(t => at(t, 100)), [0, 1, 2, 3])
  // разовый прыжок без loop: идёт 0..5 и остаётся на последнем
  const j = { frames: 6, fps: 10 }
  assert.deepEqual([0, 100, 200, 300, 400, 500, 900].map(t => P.actFrame(j, 'happy-jump', t, 2000, 0)), [0, 1, 2, 3, 4, 5, 5])
})

test('цельные листы подключены с запасной сборкой для неспокойных эмоций', () => {
  for (const [action, emo] of [['sit', 'joy'], ['wag', 'joy'], ['eat', 'eat-a'], ['drink', 'drink-b'], ['yawn', 'yawn'], ['bark', 'bark'], ['scratch', 'joy'], ['sniff', 'curiosity'], ['beg', 'beg'], ['happy-jump', 'laugh']]) {
    const pz = P.pose(action, emo, 'newborn')
    assert.equal(pz.source, 'act', action)
    assert.equal(P.parts(pz, 'newborn', 0).fallback.source, 'rig', action)
  }
  assert.equal(P.pose('bark', 'fear', 'newborn').source, 'rig')
})
