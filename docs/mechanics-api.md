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

---

# Живое поведение: `world.js`, `actor.js`, `pose.js` (добавлено 15.12)

Этот слой делает Тео живым: он сам ходит по дому, идёт к миске, спит, здоровается, приносит мячик и реагирует на уход и касания.
Подключение в браузере: `world.js`, `brain.js`, `pose.js`, `actor.js` (в таком порядке) после `life.js` и `reactions.js`. Глобальные: `TeoWorld`, `TeoBrain`, `TeoPose`, `TeoActor`.

## Как это подключается (весь цикл экрана)

```js
let st = TeoLife.load(localStorage, Date.now())
let actor = TeoActor.create(Date.now())
const tz = -new Date().getTimezoneOffset()
let viewRoom = 'main'                                    // какую комнату сейчас видит игрок (свайп)

// 1) раз в 250–500 мс: время и мозг
setInterval(() => {
  const now = Date.now()
  st = TeoLife.tick(st, now, tz)
  const view = TeoLife.view(st, now)
  const r = TeoActor.advance(actor, now, view, { rand: Math.random, viewRoom, tz })
  actor = r.actor
  r.events.forEach(handleEvent)                          // fx, sound, prop, walk, greeted
}, 300)

// 2) каждый кадр анимации: рисуем
function draw(now) {
  const f = TeoActor.frame(actor, now, TeoLife.view(st, now))
  // f.room === viewRoom ? рисуем Тео в этой комнате : не рисуем (он за стеной)
  requestAnimationFrame(draw)
}

// 3) действие игрока
const res = TeoLife.feed(st, TeoLife.bestFood(st, now), now, tz); st = res.state
const out = TeoActor.onCare(actor, 'feed', res, now, TeoLife.view(st, now), { rand: Math.random, viewRoom, tz })
actor = out.actor; out.events.forEach(handleEvent)

// 4) касание
const t = TeoActor.tap(actor, { kind: 'prop', id: 'food-bowl' }, now, view, ctx)   // t.want === 'feed' → выполнить шаг 3
```

Когда пришло событие `{ type: 'greeted' }`, вызови `st = TeoLife.greeted(st, now)`, чтобы Тео не здоровался повторно.

## Что в кадре: `TeoActor.frame(actor, now, view)`

| Поле | Что значит |
|---|---|
| `room`, `x`, `d`, `facing` | Где Тео: комната, `x` 0…1 слева направо, `d` глубина (0 дальняя стена, 1 ближний край), куда смотрит (`left` / `right`) |
| `moving`, `gait` | Идёт ли и какая походка: `crawl`, `wobble-walk`, `walk`, `run` |
| `action` | Что рисовать (список в `ART.md`, раздел 5.5) |
| `emotion` | Мимика: `heads-core` или `heads-extra` |
| `parts` | **Точные имена деталей для сборки** (из `body.json`): `torso`, `legFN`/`legFF` (передняя ближняя/дальняя), `legBN`/`legBF`, `tail`, `neckwear` (`ribbon` у newborn, `collar` у остальных), `head: { sheet, cell }`. При ходьбе ноги и хвост уже чередуются по времени кадра. Если `source: 'act'`, вместо сборки играет лист `act-<act>` |
| `pose` | Какие детали показать: `source: 'rig' \| 'act'`, `torso`, `legsF`, `legsB`, `tail`, `ears`, `pitch`, `head: { sheet, cell }`; для `act` ещё `act` (имя листа) |
| `bubble` | Значок в облачке над Тео (`food, water, fun, clean, teeth, energy, medicine`) или `null` |
| `look` | Куда смотрит голова: `player, window, food-bowl, water-bowl, toy-basket, ball, phone, bag, sink, tub, door` или `null` |
| `carry` | `'ball'`, если несёт мячик в зубах |
| `wet` | Мокрый (25 с после ванны) |
| `sleeping` | Спит |
| `blink`, `earTwitch` | Короткие булевы на 140 мс: моргнуть, дёрнуть ухом. У `newborn` моргания нет: глаза закрыты или щёлочкой |
| `breath` | 0…1, дыхание: грудка вверх и вниз |
| `props` | Состояние предметов: `food-bowl` и `water-bowl` (`empty, half, full`), `tub` (`empty, water, foam`) |
| `ball` | Где мячик: `{ room, x, d, carried }` |

`TeoActor.scene(view, now, tz)` отдельно говорит про дом: `night`, `window` (`day|night`), `lamp` (`on|off`), `bed` (`basket` для newborn и baby, `dog`, `dog-pillow`), `toy` (куплен мячик), `phone` (`glow|idle`), `tint` (`sick` или `null`), `room` (`dim` пока Тео спит).

## События `advance` и `onCare`

| `type` | Поля | Когда |
|---|---|---|
| `walk` | `from, to, ms, gait` | Тео пошёл в другую комнату или к предмету (`to` — комната назначения) |
| `fx` | `name, room, x, d` | Эффект из `fx-a/fx-b`: `heart, sparkle, z, bubbles, drops, crumbs, dust, plus, confetti, rejuvenate, sweat, exclaim, note` |
| `sound` | `name` | Звук, если когда-нибудь добавим: `crunch, lap, bark, whimper, snore, yawn, sniff, shake, huff` |
| `prop` | `id, state` | Предмет сменил вид (миска наполнилась, пена в ванне) |
| `greeted` | | Тео поздоровался после долгого перерыва |

## Касания: `TeoActor.tap(actor, target, now, view, ctx)`

| `target` | Что делает Тео | `want` (что вызвать в `TeoLife`) |
|---|---|---|
| `{ kind: 'teo' }` | Ничего сам. Если не спит, просит погладить | `pet` (спит: `null`) |
| `{ kind: 'prop', id: 'food-bowl' }` | | `feed` (еду выбирает `TeoLife.bestFood`) |
| `'water-bowl'`, `'tub'`, `'sink'`, `'bed'`, `'phone'`, `'bag'` | | `drink`, `bath`, `brush`, `toggleSleep`, `play` (открыть «три в ряд»), `shop` (открыть магазин) |
| `'toy-basket'` | Приносит мячик (если куплен) или роется в корзине | `null` |
| `'window'` | Идёт к окну, смотрит | `null` |
| `{ kind: 'floor', room, x, d }` | Подходит к игроку в эту точку и виляет хвостом | `null` |

## Характер по возрасту

| Возраст | Ходит | Любит |
|---|---|---|
| newborn | ползёт (`crawl`, 0,06 ширины комнаты в секунду) | лежать, пищать, зевать, ползать по главной комнате |
| baby | переваливается (`wobble-walk`) | сидеть, нюхать, кувыркаться, неуклюже ходить |
| puppy | идёт и бегает | носиться, гоняться за хвостом, играть с мячиком, кувыркаться |
| teen | идёт и бегает | нюхать, играть, смотреть в окно, потягиваться, почёсываться |
| young, adult | идёт, иногда бегает | сидеть, нюхать, смотреть в окно, потягиваться, вилять хвостом |
| senior | идёт медленно (бегать не бегает) | лежать, смотреть в окно, зевать |

Просит ли Тео еду, воду, ванну: решает `brain.js` по `wants` (вода важнее еды, еда важнее радости, потом ванна и зубки).
Чем выше привязанность (`view.bond`, 0…100, растёт от ухода и поглаживания, падает, если Тео долго в плохом состоянии), тем чаще он идёт за игроком в другую комнату и радостнее здоровается.
Если не заходили больше 30 минут, Тео здоровается: радостно (прыгает, лает, виляет) или виновато (сидит, просит), смотря на потребности и привязанность.

## Точки и предметы: `TeoWorld`

Стартовые позиции в `world.js` (комнаты `kitchen`, `main`, `bath`, места `food-bowl, water-bowl, bed, toy-basket, ball, window, phone, bag, tub, sink, mat, center, door`). Когда Codex нарисует комнаты, он пишет настоящие точки в `art/manifest.json`, раздел `world` (формат в `ART.md`, раздел 3), и в браузере вызывается `TeoWorld.configure(manifest.world)` один раз при старте.
Скорости ходьбы (ширин комнаты в секунду): ползком 0,06; валкой походкой 0,12; щенок идёт 0,26, бежит 0,7; взрослый 0,28 и 0,8; старичок 0,17.

## Новое в `TeoLife`

`view.bond` (привязанность), `view.away` (`{ ms, at }`, если игрока не было дольше 5 минут), `TeoLife.greeted(st, now)`, `TeoLife.bestFood(st, now)`.
