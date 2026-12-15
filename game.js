/* game.js — склейка: состояние (TeoLife), поведение (TeoActor), отрисовка (TeoRender), ввод.
 * Первая сборка экрана (Claude). Оверлеи магазина и «три в ряд» — ЗАГЛУШКИ на HTML, под картинки Codex их заменят.
 * Правила игры здесь не живут: каждое действие — вызов TeoLife/TeoActor/Match3, здесь только привязка кнопок.
 */
(function () {
  'use strict'
  const L = window.TeoLife, A = window.TeoActor, R = window.TeoReactions, M = window.Match3, RD = window.TeoRender

  const params = new URLSearchParams(location.search)
  const DEV = params.has('dev')
  const OLD = params.has('old') // старая комната-прогулка вместо «трёх в ряд» (ничего не удалено)
  let screen = null // игровой экран «три в ряд» (screen.js)
  const TZ = -new Date().getTimezoneOffset() // минуты от UTC
  let offset = 0 // сдвиг времени для проверки (только ?dev=1)
  const nowMs = () => Date.now() + offset

  const canvas = document.getElementById('stage')
  const ctx = canvas.getContext('2d')
  const toastEl = document.getElementById('toast')
  let W = 0, H = 0, dpr = 1

  const TEXT = {
    none: 'Этого нет в запасе — загляни в магазин',
    full: 'Тео пока не хочет, он сыт',
    'already-clean': 'Он и так чистый',
    'not-tired': 'Тео ещё не хочет спать',
    sleeping: 'Тео спит. Не буди',
    faded: 'Тео крепко спит. Разбудит только эликсир',
    'not-for-age': 'Это ему пока рано',
    'no-teeth': 'Зубки ещё не выросли',
    healthy: 'Тео не болеет',
    poor: 'Не хватает монет',
    owned: 'Это уже куплено'
  }
  const ICON = { milk: '🍼', porridge: '🥣', puppyfood: '🥫', kibble: '🥣', meat: '🥩', treat: '🦴', water: '💧', paste: '🪥', shampoo: '🧴', medicine: '💊', elixir: '🧪', ball: '🎾', pillow: '🛏' }
  const TREAT = { meat: '🍖', bone: '🦴', apple: '🍎', cheese: '🧀', milk: '🥛' }
  const SPECIAL = { 'rocket-h': '↔️', 'rocket-v': '↕️', bomb: '💣', frisbee: '🥏', ball: '🎾' }

  let assets = null
  let state = L.load(localStorage, nowMs())
  let actor = A.create(nowMs())
  let view = L.view(state, nowMs())
  let prevView = view
  let cam = 1, camTarget = 1
  let hits = []
  const fx = []
  let toastTimer = 0

  function toast(text) {
    toastEl.textContent = text
    toastEl.classList.add('on')
    clearTimeout(toastTimer)
    toastTimer = setTimeout(() => toastEl.classList.remove('on'), 2200)
  }

  const ctxFor = () => ({ rand: Math.random, viewRoom: RD.ROOMS[Math.round(cam)] })

  // ---------- события актёра ----------
  function handle(events) {
    for (const e of events || []) {
      if (e.type === 'greeted') state = L.greeted(state, nowMs())
      else if (e.type === 'fx') fx.push({ name: e.name, t0: nowMs(), room: e.room })
    }
  }

  function save() { L.save(localStorage, state) }

  // ---------- шаг времени ----------
  function step() {
    const now = nowMs()
    state = L.tick(state, now, TZ)
    view = L.view(state, now)
    const r = A.advance(actor, now, view, ctxFor())
    actor = r.actor
    handle(r.events)
    view = L.view(state, now)
    try {
      const rule = R.forChange(prevView, view)[0]
      if (rule) { const rr = A.react(actor, rule, now, view, ctxFor()); actor = rr.actor; handle(rr.events) }
    } catch (e) { /* нет реакции — не страшно */ }
    prevView = view
    errands(now)
  }

  // Тео сам берёт из запаса, что ему нужно (TeoDirector): ест, пьёт, купается, играет. В режиме «три в ряд» это его дело, не игрока.
  let lastErrand = 0
  function errands(now) {
    if (!screen || !window.TeoDirector) return
    if (!window.TeoDirector.ready(now, lastErrand, actor)) return
    const e = window.TeoDirector.errand(view)
    if (!e) return
    lastErrand = now
    care(e.kind, true)
  }

  // ---------- уход ----------
  function care(kind, quiet) {
    const now = nowMs()
    let res
    if (kind === 'feed') {
      const id = L.bestFood(state, now)
      if (!id) { if (!quiet) toast(TEXT.none); return }
      res = L.feed(state, id, now, TZ)
    } else if (kind === 'drink') res = L.drink(state, now, TZ)
    else if (kind === 'brush') res = L.brush(state, now, TZ)
    else if (kind === 'bath') res = L.bath(state, now, TZ)
    else if (kind === 'pet') res = L.pet(state, now, TZ)
    else if (kind === 'playToy') res = L.playToy(state, now, TZ)
    else if (kind === 'toggleSleep') res = L.toggleSleep(state, now, TZ)
    else if (kind === 'medicine') res = L.medicine(state, now, TZ)
    else if (kind === 'elixir') res = L.elixir(state, now, TZ)
    else return
    state = res.state
    view = L.view(state, now)
    if (!res.ok && !quiet && TEXT[res.reason] && res.reason !== 'cooldown') toast(TEXT[res.reason])
    if (kind === 'playToy') {
      // игрушка из запаса: своей сцены у актора нет, Тео радуется как при поглаживании
      const rule = res.ok ? R.reactionFor('care_pet') : null
      if (rule) { const rr = A.react(actor, rule, now, view, ctxFor()); actor = rr.actor; handle(rr.events) }
    } else {
      const r = A.onCare(actor, kind, res, now, view, ctxFor())
      actor = r.actor
      handle(r.events)
    }
    prevView = L.view(state, now)
    save()
  }

  function doWant(want) {
    if (want === 'play') openPlay()
    else if (want === 'shop') openShop()
    else if (want) care(want)
  }

  // ---------- ввод ----------
  let drag = null
  function pt(e) { return { x: e.clientX, y: e.clientY } }
  canvas.addEventListener('pointerdown', e => {
    canvas.setPointerCapture(e.pointerId)
    const p = pt(e)
    if (screen) { screen.pointer('down', p.x, p.y); return }
    drag = { x0: p.x, y0: p.y, t0: performance.now(), cam0: cam, moved: false, last: p.x, lastT: performance.now(), v: 0 }
  })
  canvas.addEventListener('pointermove', e => {
    if (screen) { screen.pointer('move', e.clientX, e.clientY); return }
    if (!drag) return
    const p = pt(e)
    const dx = p.x - drag.x0
    if (!drag.moved && Math.abs(dx) > 12) drag.moved = true
    if (drag.moved) {
      cam = Math.max(-0.15, Math.min(2.15, drag.cam0 - dx / RD.layout(W, H).wR))
      const t = performance.now()
      drag.v = (p.x - drag.last) / Math.max(1, t - drag.lastT)
      drag.last = p.x; drag.lastT = t
    }
  })
  function endDrag(e) {
    if (screen) { screen.pointer('up', e.clientX, e.clientY); return }
    if (!drag) return
    const d = drag
    drag = null
    if (d.moved) {
      const bias = -d.v * 0.9 // px/мс → доля комнаты
      camTarget = Math.max(0, Math.min(2, Math.round(cam + bias)))
    } else tapAt(e.clientX, e.clientY)
  }
  canvas.addEventListener('pointerup', endDrag)
  canvas.addEventListener('pointercancel', () => { if (screen) { screen.pointer('cancel', 0, 0); return } drag = null; camTarget = Math.max(0, Math.min(2, Math.round(cam))) })

  function tapAt(px, py) {
    if (Math.abs(cam - Math.round(cam)) > 0.04) return
    const ri = Math.round(cam)
    const now = nowMs()
    for (let i = hits.length - 1; i >= 0; i--) {
      const h = hits[i]
      if (h.room !== -1 && h.room !== ri) continue
      if (px < h.x || px > h.x + h.w || py < h.y || py > h.y + h.h) continue
      if (h.kind === 'button') { if (h.id === 'btn-shop') openShop(); else openPlay(); return }
      let target
      if (h.kind === 'floor') {
        const fp = RD.floorPoint(h, px, py)
        target = { kind: 'floor', room: RD.ROOMS[ri], x: fp.x, d: fp.d }
      } else target = { kind: h.kind, id: h.id }
      const r = A.tap(actor, target, now, view, ctxFor())
      actor = r.actor
      handle(r.events)
      if (r.want) doWant(r.want)
      return
    }
  }

  // ---------- оверлеи ----------
  const shopOv = document.getElementById('shopOv'), shopSheet = document.getElementById('shopSheet')
  const playOv = document.getElementById('playOv'), playSheet = document.getElementById('playSheet')
  shopOv.addEventListener('pointerdown', e => { if (e.target === shopOv) closeShop() })
  playOv.addEventListener('pointerdown', e => { if (e.target === playOv) closePlay() })

  function openShop() { shopOv.classList.add('on'); renderShop() }
  function closeShop() { shopOv.classList.remove('on') }
  function renderShop() {
    const now = nowMs()
    const list = L.shop(state, now)
    const v = L.view(state, now)
    let html = `<h2><span>🪙 ${v.coins} — магазин</span><button data-act="close">✕</button></h2>`
    for (const it of list) {
      const dim = !it.fitsNow && !it.durable
      const sub = it.durable ? (it.owned ? 'куплено' : 'навсегда') : `в запасе: ${it.have}${it.pack > 1 ? ' · в упаковке ' + it.pack : ''}${dim ? ' · не по возрасту' : ''}`
      const useBtn = (it.id === 'medicine' || it.id === 'elixir') && it.have > 0 ? `<button data-use="${it.id}" style="background:#4aa8e8">Дать</button>` : ''
      html += `<div class="row ${dim ? 'dim' : ''}"><span style="font-size:28px">${ICON[it.id] || '🎁'}</span><span class="nm">${it.name}<small>${sub}</small></span>${useBtn}<button data-buy="${it.id}" ${it.owned || !it.canAfford ? 'disabled' : ''}>🪙 ${it.price}</button></div>`
    }
    shopSheet.innerHTML = html
  }
  shopSheet.addEventListener('click', e => {
    const b = e.target.closest('button')
    if (!b) return
    if (b.dataset.act === 'close') return closeShop()
    const now = nowMs()
    if (b.dataset.buy) {
      const res = L.buy(state, b.dataset.buy, 1, now, TZ)
      state = res.state
      if (!res.ok) toast(TEXT[res.reason] || 'Не получилось')
      else {
        const rr = A.react(actor, R.forCare('buy', res), now, L.view(state, now), ctxFor())
        actor = rr.actor
      }
      save(); renderShop()
    } else if (b.dataset.use) {
      closeShop()
      care(b.dataset.use)
    }
  })

  // --- «три в ряд» (ЗАГЛУШКА) ---
  let game = null, level = 1, sel = null, shownHint = null
  function newLevel() {
    game = M.createGame({ rows: 7, cols: 7, types: 5, moves: 20, goals: [{ type: 'meat', need: 8 + level * 2 }], seed: (Date.now() % 100000) | 0 })
    sel = null; shownHint = null
  }
  function openPlay() { if (!game) newLevel(); playOv.classList.add('on'); renderPlay() }
  function closePlay() { playOv.classList.remove('on') }
  function renderPlay() {
    const g = game
    const goal = g.goals[0]
    let html = `<h2><span>🪙 ${state.coins} · уровень ${level}</span><button data-act="close">✕</button></h2>`
    html += `<div id="mhud">Ходов: <b>${g.movesLeft}</b> · собрать ${TREAT[goal.type]} ${Math.min(goal.have, goal.need)}/${goal.need}</div>`
    html += `<div id="board" style="grid-template-columns:repeat(${g.cols},1fr)">`
    for (let r = 0; r < g.rows; r++) for (let c = 0; c < g.cols; c++) {
      const cell = g.grid[r][c]
      const txt = cell ? (cell.sp ? (SPECIAL[cell.sp] || '✨') : '') + (cell.t ? TREAT[cell.t] : '') : ''
      const cls = (sel && sel.r === r && sel.c === c ? 'sel ' : '') + (shownHint && ((shownHint.r1 === r && shownHint.c1 === c) || (shownHint.r2 === r && shownHint.c2 === c)) ? 'hint' : '')
      html += `<button data-r="${r}" data-c="${c}" class="${cls}">${txt}</button>`
    }
    html += '</div>'
    if (g.status === 'won') html += `<div class="row"><span class="nm">Победа! Тео доволен 🎉</span><button data-act="next">Дальше</button></div>`
    else if (g.status === 'lost') html += `<div class="row"><span class="nm">Ходы кончились</span><button data-act="retry">Ещё раз</button></div>`
    else html += `<div class="row"><span class="nm">Меняй соседние вкусняшки. 3 в ряд — монетки</span><button data-act="hint" style="background:#f2b33d">Подсказка</button></div>`
    playSheet.innerHTML = html
  }
  playSheet.addEventListener('click', e => {
    const b = e.target.closest('button')
    if (!b) return
    const a = b.dataset.act
    if (a === 'close') return closePlay()
    if (a === 'next') { level++; newLevel(); return renderPlay() }
    if (a === 'retry') { newLevel(); return renderPlay() }
    if (a === 'hint') { const h = M.hint(game); shownHint = h ? { r1: h.r1 != null ? h.r1 : h[0], c1: h.c1 != null ? h.c1 : h[1], r2: h.r2 != null ? h.r2 : h[2], c2: h.c2 != null ? h.c2 : h[3] } : null; return renderPlay() }
    if (b.dataset.r == null || game.status !== 'playing') return
    const r = +b.dataset.r, c = +b.dataset.c
    shownHint = null
    if (!sel) { sel = { r, c }; return renderPlay() }
    if (sel.r === r && sel.c === c) { sel = null; return renderPlay() }
    if (Math.abs(sel.r - r) + Math.abs(sel.c - c) !== 1) { sel = { r, c }; return renderPlay() }
    const res = M.play(game, sel.r, sel.c, r, c)
    sel = null
    const now = nowMs()
    if (res.valid) {
      const rw = L.rewardMove(state, res.summary, now)
      state = rw.state
      if (game.status === 'won') {
        const lv = L.rewardLevel(state, game.movesLeft, now)
        state = lv.state
        toast('Уровень пройден: +' + (rw.coins + lv.coins) + ' 🪙')
      } else if (rw.coins) toast('+' + rw.coins + ' 🪙')
      const rules = R.forMove(res)
      if (rules.length) { const rr = A.react(actor, rules[0], now, L.view(state, now), ctxFor()); actor = rr.actor; handle(rr.events) }
      save()
    } else if (res.reason !== 'over') toast('Так не получится')
    renderPlay()
  })

  // ---------- рисование ----------
  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2)
    W = window.innerWidth; H = window.innerHeight
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr)
    if (screen) screen.resize(W, H, safeInsets())
  }
  // вырез и жест-полоса: меряем через CSS env(), без них 0
  function safeInsets() {
    try {
      const el = document.createElement('div')
      el.style.cssText = 'position:fixed;visibility:hidden;padding-top:env(safe-area-inset-top);padding-bottom:env(safe-area-inset-bottom)'
      document.body.appendChild(el)
      const cs = getComputedStyle(el)
      const out = { safeTop: parseFloat(cs.paddingTop) || 0, safeBottom: parseFloat(cs.paddingBottom) || 0 }
      el.remove()
      return out
    } catch (e) { return { safeTop: 0, safeBottom: 0 } }
  }
  window.addEventListener('resize', resize)

  const FX_ICON = { heart: '❤️', zzz: '💤', sparkle: '✨', note: '🎵', water: '💧', bubbles: '🫧', drool: '💧', question: '❓', star: '⭐' }
  function frame() {
    const now = nowMs()
    // камера: пружина к цели
    if (!drag || !drag.moved) cam += (camTarget - cam) * 0.18
    if (Math.abs(camTarget - cam) < 0.001) cam = camTarget
    if (assets && screen) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      const f = A.frame(actor, now, view)
      screen.draw(ctx, now, { frame: f, view, stage: 'newborn', fx: fx.map(q => ({ t0: q.t0, icon: FX_ICON[q.name] })) })
      if (view.sleeping || view.faded) { ctx.fillStyle = 'rgba(30,30,80,0.22)'; ctx.fillRect(0, 0, W, H) }
      if (A.scene(view, now, TZ).tint === 'sick') { ctx.fillStyle = 'rgba(120,160,100,0.14)'; ctx.fillRect(0, 0, W, H) }
      for (let i = fx.length - 1; i >= 0; i--) if (now - fx[i].t0 > 1400) fx.splice(i, 1)
    } else if (assets) {
      const f = A.frame(actor, now, view)
      const sc = A.scene(view, now, TZ)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      hits = RD.draw(ctx, W, H, {
        assets, cam, frame: f, scene: sc, now, stage: view.stage.id,
        hud: { coins: view.coins, life: view.life, faded: view.faded }
      })
      // тёплая затемнялка для сна/ночи — заглушка, цвет подберёт Codex
      if (!RD.hasNightArt(assets) && (sc.room === 'dim' || sc.night)) { ctx.fillStyle = sc.room === 'dim' ? 'rgba(20,20,60,0.35)' : 'rgba(30,30,80,0.18)'; ctx.fillRect(0, 0, W, H) }
      if (sc.tint === 'sick') { ctx.fillStyle = 'rgba(120,160,100,0.14)'; ctx.fillRect(0, 0, W, H) }
      const teo = hits.find(h => h.kind === 'teo')
      for (let i = fx.length - 1; i >= 0; i--) {
        const q = fx[i], age = now - q.t0
        if (age > 1400) { fx.splice(i, 1); continue }
        if (teo && RD.ROOMS[Math.round(cam)] === q.room) {
          ctx.globalAlpha = 1 - age / 1400
          ctx.font = '32px system-ui'; ctx.textAlign = 'center'
          ctx.fillText(FX_ICON[q.name] || '✨', teo.x + teo.w / 2 + 40, teo.y - age * 0.04)
          ctx.globalAlpha = 1
        }
      }
    }
    requestAnimationFrame(frame)
  }

  // ---------- «три в ряд»: крючки экрана ----------
  const STATION_CARE = { 'food-bowl': 'feed', 'water-bowl': 'drink', tub: 'bath', toys: 'playToy', bed: 'toggleSleep' }
  function screenHooks() {
    return {
      getState: () => state,
      setState: s => { state = s; view = L.view(state, nowMs()) },
      now: nowMs, tz: () => TZ, save, toast,
      onMove: res => {
        const rules = R.forMove(res)
        if (rules.length) { const rr = A.react(actor, rules[0], nowMs(), L.view(state, nowMs()), ctxFor()); actor = rr.actor; handle(rr.events) }
      },
      onLevelEnd: () => {}, // итог показывает карточка экрана
      onStation: id => { const k = STATION_CARE[id]; if (k) care(k) },
      onTeo: () => care('pet'),
      onShop: () => openShop()
    }
  }

  // ---------- старт ----------
  async function start() {
    resize()
    assets = await RD.load('art/manifest.json')
    window.TeoWorld.configure(assets.manifest.world)
    if (!OLD && window.TeoScreen && window.TeoLayout) {
      // «три в ряд»: весь мир это одна веранда, станции — точки на её полу
      window.TeoWorld.configure(window.TeoLayout.stripConfig())
      window.TeoBrain.setStrip(true)
      const art = await window.TeoScreen.loadArt(assets.manifest)
      screen = window.TeoScreen.create({ assets, art, hooks: screenHooks() })
      screen.resize(W, H, safeInsets())
      screen.newLevel()
    }
    const now = nowMs()
    step()
    const d = L.claimDaily(state, now, TZ)
    state = d.state
    if (d.ok) toast('Подарок дня: +' + d.coins + ' 🪙')
    save()
    setInterval(() => { step(); save() }, 300)
    document.addEventListener('visibilitychange', () => { if (!document.hidden) step() })
    requestAnimationFrame(frame)
    window.__teo = { get state() { return state }, get actor() { return actor }, get view() { return view }, get hits() { return hits }, get screen() { return screen }, care, doWant, get cam() { return cam }, set camTarget(v) { camTarget = v }, get game() { return game } }
    if (DEV) devPanel()
  }

  // ---------- панель разработчика (?dev=1) ----------
  function devPanel() {
    const el = document.getElementById('dev')
    el.style.display = 'block'
    const btns = [
      ['+1ч', () => { offset += 36e5 }], ['+1д', () => { offset += 864e5 }], ['+30д', () => { offset += 30 * 864e5 }],
      ['голод', () => { state = Object.assign({}, state, { needs: Object.assign({}, state.needs, { food: 8, water: 8 }) }) }],
      ['грязный', () => { state = Object.assign({}, state, { needs: Object.assign({}, state.needs, { clean: 5, teeth: 5 }) }) }],
      ['+500🪙', () => { state = L.earn(state, 500, nowMs()) }],
      ['сброс', () => { localStorage.clear(); location.reload() }]
    ]
    for (const [t, fn] of btns) { const b = document.createElement('button'); b.textContent = t; b.onclick = () => { fn(); save(); step() }; el.appendChild(b) }
  }

  start().catch(err => { document.body.insertAdjacentHTML('beforeend', '<pre style="position:fixed;top:0;background:#fff;padding:8px;z-index:9">' + err.message + '</pre>'); console.error(err) })
})()
