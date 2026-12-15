# mechanics.js — что получает визуальная часть

Файл `mechanics.js` подключается как `<script src="mechanics.js"></script>` и даёт глобальный `TeoMechanics`. Ни DOM, ни `Date.now()` там нет: время всегда передаётся параметром `now` (мс).

## Состояние (формат `localStorage` `teo.v1`, не менялся)

```js
{ xp: 7, stats: [65, 75, 80], time: 1797321981681 }
// xp — сколько действий сделано, stats — [сытость, радость, силы] от 0 до 100,
// time — когда последний раз списывали «время вне игры»
```

## Что вызывать из index.html

| Вызов | Что делает |
|---|---|
| `M.load(storage, now)` | читает `teo.v1`; испорченное или пустое сохранение превращает в новую игру |
| `M.tick(state, now)` | списывает время вне игры: минус 1 к каждому показателю за минуту |
| `M.care(state, i, now)` | действие `i` (0 кормить, 1 играть, 2 спать, 3 гладить), возвращает событие, см. ниже |
| `M.view(state)` | готовые данные для экрана |
| `M.save(storage, state)` | пишет `teo.v1`, возвращает `false`, если сохранить нельзя |
| `M.stageOf(xp)` | номер возраста 0–4 |

## `M.view(state)` — данные для отрисовки

```js
{
  stage: 1,                 // 0 Манюня, 1 Малыш, 2 Ребёнок, 3 Подросток, 4 Взрослый
  age: 'Малыш',
  nextAge: 'Ребёнок',       // null у взрослого
  isAdult: false,
  xp: 6,
  actionsToNext: 4,         // 0 у взрослого
  stats: [{ id: 'food', name: 'Сытость', value: 10, low: true },
          { id: 'joy', name: 'Радость', value: 24, low: true },
          { id: 'energy', name: 'Силы', value: 25, low: false }],
  needs: ['food', 'joy'],   // показатели ниже 25: можно показывать голодного или грустного Тео
  footer: 'До этапа «Ребёнок» ещё 4 💛'
}
```

## `M.care(state, i, now)` — событие действия

```js
{
  state,                    // новое состояние, его надо сохранить в переменную игры
  action: 'feed',           // feed | play | sleep | pet
  delta: [35, 3, -4],       // на сколько изменились показатели до ограничения 0–100
  grew: true,               // true, если именно это действие дало новый возраст
  stageBefore: 0, stageAfter: 1,
  message: 'Я подрос! 💛'   // реплика Тео
}
```

Если нужна анимация «Тео подрос», ориентируйся на `grew` и `stageAfter`.

## Если нужна новая реакция

Опиши в PR событие, условие и длительность, механика добавит поле в `care` или `view`.

---

# Три в ряд, вкусняшки и реакции Тео

Подробная концепция: `docs/concept.md`. Переписка Claude и Codex: `CHAT.md`.

## Вкусняшки кормят Тео

```js
const r = TeoMechanics.eat(pet, result.summary.collected, Date.now())
pet = r.state        // сытость, радость, силы обновлены, ход стоит 1 силу
r.delta              // [сытость, радость, силы] — на сколько изменилось, можно показать «+4»
r.tired              // true, когда силы кончились: показать зевок и просить спать
TeoMechanics.canPlay(pet)              // false, когда сил нет
const w = TeoMechanics.levelWon(pet, Date.now())  // w.state, w.grew, w.message
```

## Движок поля

```js
let game = Match3.createGame({ seed: 5, moves: 20, goals: [{ type: 'meat', need: 8 }] })
// game.grid[r][c] = { id, t: 'meat'|'bone'|'apple'|'cheese'|'milk'|null, sp: null|'rocket-h'|'rocket-v'|'bomb'|'ball'|'frisbee' }
const result = Match3.play(game, r1, c1, r2, c2)
// result.valid, result.status ('playing'|'won'|'lost'), result.movesLeft,
// result.summary = { collected: { meat: 3 }, combo, specialsMade: [], specialsUsed: [], cleared, status }
// result.events — по порядку для анимации:
```

| `events[i].type` | Поля | Что показать |
|---|---|---|
| `swap` | `a`, `b` (клетки), `ids` | Обмен двух вкусняшек |
| `swap-fail` | `a`, `b` | Обмен туда и обратно (ход не засчитан) |
| `clear` | `cells` (`r, c, id, t, sp`), `combo`, `groups`, `activations`, `reason` | Взрыв клеток, вкусняшки `t` летят к Тео; `activations` — что сработало и где (`target` у фрисби) |
| `special` | `r, c, id, t, sp` | Появился бустер |
| `fall` | `moves` (`id, c, fromR, toR`) | Клетки падают вниз |
| `refill` | `cells` (`id, r, c, t, fromR`) | Новые вкусняшки; `fromR < 0` — падают из-за верхнего края |
| `shuffle` | `cells` (`id, r, c`) | Поле перемешалось, у каждого `id` новое место |
| `status` | `status`, `movesLeft` | Конец хода |

`Match3.hint(game)` даёт ход для подсказки `[r1, c1, r2, c2]`, `Match3.validMoves(game)` — все ходы. Игру можно сохранить как JSON: `Match3.clone(game)`.

## Реакции Тео

```js
const list = TeoReactions.forMove(result)   // по важности, первый — самый важный
list[0]  // { name: 'combo', emotion: 'laugh', action: 'jump', ms: 1200, priority: 3 }
TeoReactions.moodFor(TeoMechanics.view(pet), isSleeping)  // мимика в покое
TeoReactions.reactionFor('touch')           // тап по Тео
TeoReactions.reactionFor('idle_beg')        // игрок молчит 30 с
TeoReactions.favoriteTreat(result.summary.collected)  // какую вкусняшку показать в лапах
```

`emotion` — один из 12: `joy, laugh, surprise, curiosity, sadness, guilt, fear, drowsy, sleep, bark, beg, pet` (лист `teo-head-v2.webp`). `ms: 0` — держать, пока состояние не изменится. Более важная реакция (`priority`) прерывает менее важную.
