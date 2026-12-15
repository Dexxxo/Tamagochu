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

---

# Жизнь Тео (версия 2): `life.js`, `brain.js`, `reactions.js`

Это основной слой игры. `mechanics.js` (`teo.v1`) остаётся только пока `index.html` не переведён на дом из трёх комнат.
Подключение: `<script src="life.js"></script><script src="brain.js"></script><script src="reactions.js"></script>`,
глобальные `TeoLife`, `TeoBrain`, `TeoReactions`. Сохранение в `localStorage` под ключом `teo.v2`.

## Правила

- Время всегда параметр: `now` в миллисекундах, часовой пояс `tz` в минутах от UTC (`-new Date().getTimezoneOffset()`).
- Все функции чистые: на вход состояние, на выход новое. Состояние не меняется на месте.
- Любое действие сначала пересчитывает время (`tick`). Если дальше от прошлого запуска больше 5 минут, это «перерыв»: всё падает медленнее и не ниже 10.
- Часы назад не ломают игру: отсчёт идёт от нового «сейчас».

## TeoLife

```js
let st = TeoLife.load(localStorage, Date.now())          // или newGame(now, 'Тео')
st = TeoLife.tick(st, now, tz)                           // пересчёт по времени, вызывать раз в 1–5 секунд
const v = TeoLife.view(st, now)                          // всё для экрана (ниже)
const r = TeoLife.feed(st, 'milk', now, tz)              // { state, ok, reason?, item, delta }
TeoLife.save(localStorage, r.state)
```

| Функция | Что делает | Причины отказа `reason` |
|---|---|---|
| `feed(st, itemId, now, tz)` | Кормит (`milk, porridge, puppyfood, kibble, meat, treat`) | `bad-item, none, not-for-age, full, sleeping` |
| `drink(st, now, tz)` | Поит | `none, full, sleeping` |
| `brush(st, now, tz)` | Чистит зубы | `none, no-teeth, already-clean, sleeping` |
| `bath(st, now, tz)` | Купает | `none, already-clean, sleeping` |
| `pet(st, now, tz)` | Гладит, не чаще раза в 8 с | `cooldown, sleeping` |
| `toggleSleep(st, now, tz)` | Укладывает (силы < 80) или будит | `not-tired` |
| `medicine(st, now, tz)` | Лечит | `none, healthy` |
| `elixir(st, now, tz)` | Минус 30 дней возраста, но не младше 3 дней | `none` |
| `buy(st, id, qty, now, tz)` | Покупка (мячик и подушка один раз) | `bad-item, bad-qty, poor (need), owned` |
| `claimDaily(st, now, tz)` | Подарок дня +20 | `claimed` |
| `rewardMove(st, summary, now)` | Монеты за ход «три в ряд»: `{ state, coins }` | |
| `rewardLevel(st, movesLeft, now)` | Монеты за уровень: `{ state, coins }` | |
| `earn(st, n, now)`, `rename(st, name, now)` | Служебные | |
| `shop(st, now)` | Список товаров: `id, name, kind, price, pack, durable, fitsNow, owned, have, canAfford` | |

Отказ не списывает ни товар, ни монеты. Состояние в ответе всегда уже пересчитано по времени.

### `view(st, now)` — что получает Codex

```js
{ name, stage: { id, name, index }, nextStage: { id, name } | null,
  ageDays, daysToNext,
  needs: [{ id, name, value 0..100, low (< 30), hidden }],   // food, water, fun, energy, clean, teeth
  wants: ['food', 'water'],                                  // чего не хватает (для облачка)
  coins, sleeping, sick, items: { milk: 3 }, owned: { ball: true } }
```

`stage.id`: `newborn, baby, puppy, teen, young, adult, senior`. Столько же комплектов картинок нужно в `ART.md`.
`hidden: true` у зубов новорождённого: значок не показывать.

## TeoBrain: где Тео и что делает

```js
const intent = TeoBrain.decide(view, { here: { room: 'main' }, viewRoom: 'kitchen', rand: Math.random })
// { room, spot, action, emotion, ms, why, bubble, path, travelMs }
```

- Комнаты слева направо: `kitchen`, `main`, `bath`. `path` — по каким комнатам идти (всегда через центр), `travelMs` — сколько идти (2,5 с на переход).
- `spot` — точка в комнате, на которую Тео смотрит или к которой идёт. Для кухни: `food-bowl, water-bowl, window`. Для главной: `bed, toy-basket, ball, window, phone, door, center`. Для ванной: `tub, sink, mat`. Координаты точек (`pos`) задаёт `art/manifest.json`.
- `action` — что рисовать. `ms` — сколько держать (0 = пока ситуация не изменится: сон, болезнь, просьба).
- `emotion` — мимика из листов голов (`heads-core` и `heads-extra`).
- `bubble` — значок для облачка над Тео: `food, water, fun, clean, teeth, energy, medicine` или `null`.
- `why` — причина (для отладки и тестов): `sleeping, sick, need-water, need-food, need-fun, need-clean, need-teeth, tired, follow, idle`.
- Вызывать, когда у Тео закончилось прошлое действие (`ms` вышло) или поменялась потребность или комната, которую смотрит игрок.

### Все `action`, которые может вернуть мозг

`sleep, lie-sick, ask, yawn, walk, crawl, wobble-walk, sit, lie, sniff, scratch, stretch, wag, look-window, chase-tail, zoomies, roll, play-toy, bring-toy, tumble, squeak`.
К ним добавляются действия из реакций на уход: `eat, drink, brush, bath, shake, refuse, jump, spin, beg, look-board, tilt`.
Для каждого в `ART.md` описано, из каких частей оно собирается и какие кадры нужны.

## TeoReactions для ухода

```js
const res = TeoLife.feed(st, 'milk', now, tz)
const react = TeoReactions.forCare('feed', res)       // null, если ничего показывать не надо
const changes = TeoReactions.forChange(viewBefore, viewAfter)   // рост, болезнь, выздоровление, сон
```

`forCare(kind, res)`: `kind` — `feed, drink, brush, bath, pet, toggleSleep, medicine, elixir, claimDaily, buy`.
Мимики `eat-a/eat-b`, `drink-a/drink-b`, `brush-a/brush-b` чередуются каждые ~300 мс, пока идёт действие.

## Баланс на сегодня

Таблица падения по возрастам и цены: `docs/concept.md`. Все числа собраны в начале `life.js` (`TUNING`, `ITEMS`, константы наверху) и меняются в одном месте. Тесты проверяют границы 0–100, перерыв, часы назад, повторный запуск, месяц до взрослого, болезнь, эликсир и бюджет монет.
