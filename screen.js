/* screen.js — игровой экран «три в ряд» на canvas: фон веранды, HUD, поле, станции мира и Тео.
 * Правила не живут здесь: ход считает Match3, награды — TeoLife, раскладку — TeoLayout, движение фишек — BoardAnim.
 * Экран только рисует, принимает касания и зовёт крючки игры (hooks).
 *
 *   const S = TeoScreen.create({ assets, hooks })
 *   S.resize(W, H, { safeTop, safeBottom })
 *   S.draw(ctx, now, { frame, view, fx })      // каждый кадр
 *   S.pointer('down' | 'move' | 'up', x, y)    // CSS px
 *
 * hooks: getState(), setState(s), now(), tz(), save(), toast(text), view(),
 *        onMove(res), onLevelEnd({ won, deposit, coins }), onStation(id), onTeo()
 */
(function (root, factory) {
  const api = factory(root)
  if (typeof module === 'object' && module.exports) module.exports = api
  else root.TeoScreen = api
})(typeof self !== 'undefined' ? self : this, function (root) {
  'use strict'

  const ART = 'art/'
  const INK = '#5b3a1e'
  const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif'
  const SPECIAL_COL = { rocket: 0, bomb: 1, ball: 2, rainbow: 2, frisbee: 3 }
  const HINT_AFTER = 7000
  const FLIGHT_MS = 620, FLIGHT_GAP = 60, FLIGHT_MAX = 3
  const STATION_OF = { food: 'food-bowl', water: 'water-bowl', bubble: 'tub', toy: 'toys' }

  function loadImage(src) {
    return new Promise(res => {
      const im = new Image()
      im.onload = () => res(im)
      im.onerror = () => { console.warn('нет картинки', src); res(null) }
      im.src = src
    })
  }

  // Картинки «трёх в ряд» из manifest.match3 (остальные грузит TeoRender).
  async function loadArt(manifest) {
    const m = manifest.match3 || {}
    const files = { tiles: m.tiles && m.tiles.file, boosters: m.boosters && m.boosters.file, board: m.board && m.board.file, backdrop: m.backdrop && m.backdrop.file, hud: m.hud && m.hud.file, hudIcons: m.hudIcons && m.hudIcons.file }
    const out = { meta: m }
    await Promise.all(Object.keys(files).map(async k => { out[k] = files[k] ? await loadImage(ART + files[k]) : null }))
    return out
  }

  const ease = p => p * p * (3 - 2 * p)
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v))

  function create(cfg) {
    const { assets, hooks } = cfg
    const art = cfg.art
    const LY = cfg.LY || root.TeoLayout, M = cfg.M || root.Match3, BA = cfg.BA || root.BoardAnim, LV = cfg.LV || root.TeoLevels
    const L = cfg.L || root.TeoLife, RD = cfg.RD || root.TeoRender

    let W = 390, H = 724, safe = { safeTop: 0, safeBottom: 0 }
    let lay = LY.compute(W, H, safe)
    const S = { blend: { bed: 0, tub: 0 }, dt: 16, level: null, levelNo: 1, sel: null, down: null, overlay: null, flights: [], stockBefore: null, lastInput: 0, hint: null, hits: [], teoHit: null }

    function resize(w, h, opt) {
      W = w; H = h; safe = Object.assign({ safeTop: 0, safeBottom: 0 }, opt || {})
      lay = LY.compute(W, H, safe)
    }

    // ---------- уровень ----------
    function newLevel(rand) {
      const st = hooks.getState()
      const v = L.view(st, hooks.now())
      const opts = LV.make({ needs: v.needs, level: S.levelNo, rand: rand || Math.random })
      const g = M.createGame(opts)
      S.level = { opts, g, V: BA.create(g.grid), ended: false, result: null, start: hooks.now() }
      S.sel = null; S.down = null; S.overlay = null; S.hint = null; S.flights = []; S.stockBefore = null
      S.lastInput = hooks.now()
    }

    const cellAt = (x, y) => {
      const b = lay.board.grid
      if (x < b.x || y < b.y || x >= b.x + b.w || y >= b.y + b.h) return null
      return { r: Math.floor((y - b.y) / lay.board.step), c: Math.floor((x - b.x) / lay.board.step) }
    }
    const busy = () => !S.level || !BA.idle(S.level.V) || S.level.ended || !!S.overlay

    function tryMove(a, b) {
      const lv = S.level
      if (!lv || busy() || lv.g.status !== 'playing') return false
      if (Math.abs(a.r - b.r) + Math.abs(a.c - b.c) !== 1) return false
      const res = M.play(lv.g, a.r, a.c, b.r, b.c)
      if (!res.valid) return false
      BA.push(lv.V, res.events)
      S.sel = null; S.hint = null; S.lastInput = hooks.now()
      const now = hooks.now()
      // за ход: бонусы за бустеры и комбо. Убранные фишки идут в запас станций, а не в монеты
      const rw = L.rewardMove(hooks.getState(), Object.assign({}, res.summary, { cleared: 0 }), now)
      hooks.setState(rw.state)
      if (rw.coins) hooks.toast('+' + rw.coins + ' 🪙')
      if (hooks.onMove) hooks.onMove(res)
      if (lv.g.status !== 'playing') finishLevel(lv)
      hooks.save()
      return true
    }

    // Конец уровня: механика применяется сразу и сохраняется, экран потом красиво это показывает.
    function finishLevel(lv) {
      lv.ended = true
      const won = lv.g.status === 'won'
      const now = hooks.now()
      const before = L.view(hooks.getState(), now).stock
      let st = hooks.getState()
      const dep = L.deposit(st, lv.g.resources, now, hooks.tz())
      st = dep.state
      let levelCoins = 0
      if (won) { const rl = L.rewardLevel(st, lv.g.movesLeft, now); st = rl.state; levelCoins = rl.coins }
      hooks.setState(st)
      lv.result = { won, deposit: dep, coins: dep.coins + levelCoins, levelCoins, resources: Object.assign({}, lv.g.resources), before, movesLeft: lv.g.movesLeft }
      if (hooks.onLevelEnd) hooks.onLevelEnd(lv.result)
    }

    // Когда анимация хода доиграла, показываем итог: фишки летят к станциям, потом карточка.
    function startFlights(lv, now) {
      const res = lv.result
      const flights = []
      const cx = lay.board.grid.x + lay.board.grid.w / 2, cy = lay.board.grid.y + lay.board.grid.h / 2
      let n = 0
      const kinds = ['food', 'water', 'bubble', 'toy', 'heart', 'star']
      for (const k of kinds) {
        const count = res.resources[k] || 0
        if (!count) continue
        const show = Math.min(FLIGHT_MAX, Math.max(1, Math.ceil(count / 3)))
        const tile = k === 'food' ? (lv.opts.tiles.find(t => LV.FOOD_TILES.includes(t)) || 'apple') : k
        for (let i = 0; i < show; i++) {
          flights.push({ k, tile, n: n++, from: { x: cx + (Math.random() - 0.5) * lay.board.grid.w * 0.6, y: cy + (Math.random() - 0.5) * lay.board.grid.h * 0.6 }, t0: now + n * FLIGHT_GAP })
        }
      }
      S.flights = flights
      S.stockBefore = res.before
      S.endAt = flights.length ? flights[flights.length - 1].t0 + FLIGHT_MS + 150 : now + 200
    }

    // ---------- касания ----------
    function pointer(type, x, y) {
      const now = hooks.now()
      if (type === 'down') {
        S.lastInput = now
        if (S.overlay) { const b = S.overlay.buttons.find(q => x >= q.x && x < q.x + q.w && y >= q.y && y < q.y + q.h); if (b) b.act(); return }
        const cell = cellAt(x, y)
        if (cell && !busy()) { S.down = { cell, x, y, moved: false } ; return }
        S.down = { cell: null, x, y, moved: false }
        return
      }
      if (type === 'move') {
        const d = S.down
        if (!d || !d.cell || d.moved || busy()) return
        const dx = x - d.x, dy = y - d.y, th = lay.board.step * 0.32
        if (Math.max(Math.abs(dx), Math.abs(dy)) < th) return
        d.moved = true
        const b = Math.abs(dx) > Math.abs(dy) ? { r: d.cell.r, c: d.cell.c + Math.sign(dx) } : { r: d.cell.r + Math.sign(dy), c: d.cell.c }
        if (b.r >= 0 && b.r < lay.board.rows && b.c >= 0 && b.c < lay.board.cols) tryMove(d.cell, b)
        return
      }
      if (type === 'cancel') { S.down = null; return }
      if (type === 'up') {
        const d = S.down; S.down = null
        if (!d) return
        if (d.cell) {
          if (d.moved || busy()) return
          const cell = cellAt(x, y)
          if (!cell || cell.r !== d.cell.r || cell.c !== d.cell.c) return
          if (S.sel && S.sel.r === cell.r && S.sel.c === cell.c) { S.sel = null; return }
          if (S.sel && Math.abs(S.sel.r - cell.r) + Math.abs(S.sel.c - cell.c) === 1) { tryMove(S.sel, cell); return }
          S.sel = cell
          return
        }
        // касание монет: магазин
        const hc = lay.hud.coins
        if (x >= hc.x && x < hc.x + hc.w && y >= hc.y && y < hc.y + hc.h) { if (hooks.onShop) hooks.onShop(); return }
        // касание мира: Тео или станция
        if (Math.abs(x - d.x) > 12 || Math.abs(y - d.y) > 12) return
        const t = S.teoHit
        if (t && x >= t.x && x < t.x + t.w && y >= t.y && y < t.y + t.h) { if (hooks.onTeo) hooks.onTeo(); return }
        for (const id of lay.ids) {
          const z = lay.stations[id].touch
          if (x >= z.x && x < z.x + z.w && y >= z.y && y < z.y + z.h) { if (hooks.onStation) hooks.onStation(id); return }
        }
      }
    }

    // ---------- рисование ----------
    const img = id => assets.img['prop:' + id]
    const T = () => (art.meta && art.meta.tiles) || { order: [], cell: [104, 104], states: ['idle', 'press', 'select', 'match', 'fly'] }

    function tile(ctx, name, state, cx, cy, size, alpha) {
      const t = T()
      const col = t.order.indexOf(name), row = Math.max(0, t.states.indexOf(state))
      if (!art.tiles || col < 0) return
      const [cw, ch] = t.cell
      if (alpha != null && alpha < 1) ctx.globalAlpha = alpha
      ctx.drawImage(art.tiles, col * cw, row * ch, cw, ch, cx - size / 2, cy - size / 2, size, size)
      ctx.globalAlpha = 1
    }

    function booster(ctx, sp, cx, cy, size) {
      const b = art.meta && art.meta.boosters
      if (!art.boosters || !b) return false
      const kind = sp.startsWith('rocket') ? 'rocket' : sp
      const col = SPECIAL_COL[kind]
      if (col == null) return false
      const [cw, ch] = b.cell
      ctx.save()
      ctx.translate(cx, cy)
      if (sp === 'rocket-v') ctx.rotate(Math.PI / 2)
      ctx.drawImage(art.boosters, col * cw, 0, cw, ch, -size / 2, -size / 2, size, size)
      ctx.restore()
      return true
    }

    function text(ctx, str, x, y, o) {
      o = o || {}
      ctx.font = (o.weight || '700') + ' ' + (o.size || 16) * lay.k + 'px ' + FONT
      ctx.textAlign = o.align || 'center'
      ctx.textBaseline = o.base || 'middle'
      if (o.stroke) { ctx.lineJoin = 'round'; ctx.lineWidth = o.stroke * lay.k; ctx.strokeStyle = o.strokeColor || 'rgba(255,248,236,0.95)'; ctx.strokeText(str, x, y) }
      ctx.fillStyle = o.color || INK
      ctx.fillText(str, x, y)
    }

    function icon(ctx, name, x, y, size) {
      const m = art.meta && art.meta.hudIcons
      if (!art.hudIcons || !m) return
      const i = m.order.indexOf(name)
      if (i < 0) return
      const [cw, ch] = m.cell
      ctx.drawImage(art.hudIcons, i * cw, 0, cw, ch, x - size / 2, y - size / 2, size, size)
    }

    function drawBackdrop(ctx) {
      ctx.fillStyle = '#f4e4c8'
      ctx.fillRect(0, 0, W, H)
      if (!art.backdrop) return
      const s = Math.max(W / art.backdrop.width, (H - safe.safeBottom) / art.backdrop.height)
      const w = art.backdrop.width * s, h = art.backdrop.height * s
      ctx.drawImage(art.backdrop, (W - w) / 2, H - safe.safeBottom - h, w, h)
    }

    function drawHud(ctx, view) {
      const h = lay.hud, k = lay.k
      const live = S.level
      // панели: каждая вырезается из hud.webp (2x от CSS 390×72)
      if (art.hud) {
        for (const key of ['moves', 'goals', 'coins']) {
          const r = h[key]
          const sx = (key === 'moves' ? 8 : key === 'goals' ? 88 : 236) * 2 - 0, sw = (key === 'moves' ? 76 : key === 'goals' ? 144 : 146) * 2
          ctx.drawImage(art.hud, sx, 12, sw, 120, r.x, r.y, r.w, r.h)
        }
      }
      // ходы
      text(ctx, 'Ходы', h.moves.x + h.moves.w / 2, h.moves.y + h.moves.h * 0.27, { size: 12, weight: '600', color: '#8a6a45' })
      text(ctx, String(live ? live.g.movesLeft : 0), h.moves.x + h.moves.w / 2, h.moves.y + h.moves.h * 0.66, { size: 28 })
      // цели
      text(ctx, 'Цели', h.goals.x + h.goals.w / 2, h.goals.y + h.goals.h * 0.2, { size: 11, weight: '600', color: '#8a6a45' })
      if (live) {
        const gs = live.g.goals
        gs.forEach((goal, i) => {
          const cx = h.goals.x + h.goals.w * (gs.length === 1 ? 0.5 : 0.28 + 0.44 * i), cy = h.goals.y + h.goals.h * 0.62
          const name = LV.tileOfGoal(live.opts, goal.resource)
          const done = goal.have >= goal.need
          if (name) tile(ctx, name, 'idle', cx - 15 * k, cy, 30 * k)
          if (done) icon(ctx, 'goal-done', cx + 18 * k, cy, 24 * k)
          else text(ctx, String(goal.need - goal.have), cx + 20 * k, cy, { size: 20, align: 'center' })
        })
      }
      // монеты и жизнь
      icon(ctx, 'coin', h.coins.x + 22 * k, h.coins.y + h.coins.h * 0.27, 24 * k)
      text(ctx, String(view.coins), h.coins.x + 40 * k, h.coins.y + h.coins.h * 0.27, { size: 20, align: 'left' })
      if (view.life) {
        icon(ctx, 'life', h.coins.x + 22 * k, h.coins.y + h.coins.h * 0.6, 20 * k)
        text(ctx, lifeText(view), h.coins.x + 40 * k, h.coins.y + h.coins.h * 0.6, { size: 14, align: 'left', color: view.faded ? '#b3402f' : INK })
        const fc = forecastText(view)
        if (fc) text(ctx, fc, h.coins.x + 12 * k, h.coins.y + h.coins.h * 0.86, { size: 10.5, align: 'left', color: '#c0392b', weight: '700' })
      }
    }

    const DAY = 864e5, HOUR = 36e5
    function lifeText(view) {
      if (view.faded) return 'Тео спит'
      const ms = view.life.leftMs
      const d = Math.floor(ms / DAY), hh = Math.floor((ms % DAY) / HOUR)
      return d + ' д ' + hh + ' ч'
    }
    function forecastText(view) {
      const l = view.life
      if (!l || view.faded || !(l.projectedMs < l.leftMs * 0.97)) return ''
      return 'при такой жизни: ' + Math.max(0, Math.floor(l.projectedMs / DAY)) + ' д'
    }

    function drawBoard(ctx, now) {
      const b = lay.board, fr = b.frame
      if (art.board) ctx.drawImage(art.board, fr.x, fr.y, fr.w, fr.h)
      const lv = S.level
      if (!lv) return
      const gp = b.grid
      ctx.save()
      ctx.beginPath(); ctx.rect(gp.x, gp.y, gp.w, gp.h); ctx.clip()
      const hintSet = S.hint ? [S.hint.a, S.hint.b] : []
      for (const t of BA.visible(lv.V)) {
        const cx = gp.x + (t.c + 0.5) * b.step, cy = gp.y + (t.r + 0.5 - t.lift) * b.step
        let state = t.state === 'match' ? 'match' : 'idle'
        let scale = t.scale
        const selected = S.sel && S.sel.r === t.r && S.sel.c === t.c
        const pressed = S.down && S.down.cell && S.down.cell.r === t.r && S.down.cell.c === t.c && !S.down.moved
        if (selected) { state = 'select'; scale *= 1.04 + 0.025 * Math.sin(now / 160) }
        else if (pressed) state = 'press'
        else if (hintSet.some(h => h && h.r === t.r && h.c === t.c)) scale *= 1 + 0.07 * Math.sin(now / 150)
        const size = b.step * 0.98 * scale
        if (t.sp && booster(ctx, t.sp, cx, cy, size)) { ctx.globalAlpha = 1; continue }
        tile(ctx, t.t, state, cx, cy, size, t.alpha)
      }
      // вспышки на месте убранных фишек
      for (const f of lv.V.bursts) {
        const p = f.age / BA.T.burst
        const cx = gp.x + (f.c + 0.5) * b.step, cy = gp.y + (f.r + 0.5) * b.step
        ctx.globalAlpha = 1 - p
        ctx.strokeStyle = '#ffe9a8'; ctx.lineWidth = 3 * lay.k
        ctx.beginPath(); ctx.arc(cx, cy, b.step * (0.3 + 0.45 * p), 0, Math.PI * 2); ctx.stroke()
        ctx.globalAlpha = 1
      }
      ctx.restore()
    }

    // уровень наполнения мисок и ванночки по запасу (картинки есть для empty / half / full и tub empty / low / mid / full)
    function stockLevel(view) {
      const s = S.stockBefore || view.stock
      return {
        bowlFood: s.food <= 0 ? 'empty' : s.food < 5 ? 'half' : 'full',
        bowlWater: s.water <= 0 ? 'empty' : s.water < 5 ? 'half' : 'full',
        tub: s.bubble <= 0 ? 'empty' : s.bubble === 1 ? 'low' : s.bubble === 2 ? 'mid' : 'full',
        toys: s.toy
      }
    }

    // У картинок внизу прозрачное поле (5–10% высоты), из-за него предметы висели над полом.
    // Меряем по альфе, где кончается видимое, и сдвигаем спрайт так, чтобы основание встало на точку привязки.
    const gapCache = {}
    function gapOf(id) {
      if (id in gapCache) return gapCache[id]
      let gap = 0
      const im = img(id)
      try {
        if (im) {
          const w = 96, h = Math.max(1, Math.round(96 * im.height / im.width))
          const c = document.createElement('canvas'); c.width = w; c.height = h
          const x = c.getContext('2d'); x.drawImage(im, 0, 0, w, h)
          const d = x.getImageData(0, 0, w, h).data
          let last = h - 1
          outer: for (; last >= 0; last--) for (let i = 0; i < w; i++) if (d[(last * w + i) * 4 + 3] > 40) break outer
          gap = Math.max(0, (h - 1 - last) / h)
        }
      } catch (e) { gap = 0 }
      gapCache[id] = gap
      return gap
    }
    // какая картинка задаёт «землю» станции: у ванночки и корзинки основание у переднего слоя
    const GROUND_IMG = { bed: 'bed-basket-front', tub: 'tub-front-empty', toys: 'toy-basket', 'food-bowl': 'bowl-food-full', 'water-bowl': 'bowl-water-full' }
    // прямоугольник станции со сдвигом на пол
    function grounded(id) {
      const s = lay.stations[id].sprite
      return { x: s.x, y: s.y + gapOf(GROUND_IMG[id]) * s.h, w: s.w, h: s.h }
    }
    function sprite(ctx, id, r) {
      const im = img(id)
      if (im) ctx.drawImage(im, r.x, r.y, r.w, r.h)
    }
    // мягкая плоская тень под основанием: предмет стоит на настиле, а не висит
    function contactShadow(ctx, id) {
      const g = grounded(id), s = lay.stations[id].sprite
      const cx = g.x + g.w / 2, by = s.y + s.h
      const rx = g.w * (id === 'tub' || id === 'bed' ? 0.46 : 0.4), ry = Math.max(3, rx * 0.2)
      ctx.save()
      ctx.translate(cx, by - ry * 0.35)
      ctx.scale(1, ry / rx)
      const gr = ctx.createRadialGradient(0, 0, rx * 0.2, 0, 0, rx)
      gr.addColorStop(0, 'rgba(70,42,15,0.5)'); gr.addColorStop(1, 'rgba(70,42,15,0)')
      ctx.fillStyle = gr
      ctx.beginPath(); ctx.arc(0, 0, rx, 0, Math.PI * 2); ctx.fill()
      ctx.restore()
    }

    // Что нарисовано на станциях: ванночка с водой или пеной, пока Тео в ней купается, иначе по запасу
    let tubLook = null
    function drawStations(ctx, view, frontLater) {
      const lvl = stockLevel(view)
      const tub = tubLook || lvl.tub
      for (const id of lay.ids) if (id !== 'bed' || true) contactShadow(ctx, id)
      sprite(ctx, 'tub-back-' + tub, grounded('tub'))
      if (!frontLater.tub) sprite(ctx, 'tub-front-' + tub, grounded('tub'))
      sprite(ctx, 'bed-basket-back', grounded('bed'))
      if (!frontLater.bed) sprite(ctx, 'bed-basket-front', grounded('bed'))
      sprite(ctx, 'toy-basket', grounded('toys'))
      sprite(ctx, 'bowl-food-' + lvl.bowlFood, grounded('food-bowl'))
      sprite(ctx, 'bowl-water-' + lvl.bowlWater, grounded('water-bowl'))
    }
    // передний бортик корзины и ванночки рисуется поверх Тео, когда он в них
    function drawFronts(ctx, view, frontLater) {
      const lvl = stockLevel(view)
      if (frontLater.tub) sprite(ctx, 'tub-front-' + (tubLook || lvl.tub), grounded('tub'))
      if (frontLater.bed) sprite(ctx, 'bed-basket-front', grounded('bed'))
    }

    // Где сейчас Тео: на полу или внутри корзины/ванночки. Лежит он только в корзинке, плещется только в ванночке.
    const IN_BED = { sleep: 1, lie: 1, 'lie-sick': 1, 'lie-down': 1, 'lie-down-sick': 1, 'get-up': 1, 'get-up-sick': 1 }
    const IN_STATION_K = { bed: 0.6, tub: 0.55 } // размер Тео внутри: по ширине станции
    function placeTeo(f) {
      let p = lay.teo.toScreen(f.x, f.d)
      const bedX = (LY.STRIP_SPOTS.bed.px / LY.DW) * 1
      const want = { bed: !!IN_BED[f.action] && Math.abs(f.x - bedX) < 0.14, tub: f.action === 'bath' || !!(f.props && (f.props.tub === 'water' || f.props.tub === 'foam')) }
      let k = 1
      for (const id of ['bed', 'tub']) {
        const target = want[id] ? 1 : 0
        const rate = Math.min(1, S.dt / 420)
        S.blend[id] += (target - S.blend[id]) * rate
        if (Math.abs(S.blend[id] - target) < 0.004) S.blend[id] = target
        const q = ease(clamp(S.blend[id], 0, 1))
        if (q <= 0) continue
        const sp = grounded(id)
        const to = { x: sp.x + sp.w * 0.5, y: sp.y + sp.h * (id === 'bed' ? 0.8 : 0.72) }
        p = { x: p.x + (to.x - p.x) * q, y: p.y + (to.y - p.y) * q }
        k *= 1 + (IN_STATION_K[id] - 1) * q
      }
      return { p, k }
    }

    function drawTeo(ctx, now, o) {
      S.teoHit = null
      const f = o.frame
      if (!f) return
      const pl = placeTeo(f), p = pl.p
      const teoW = lay.teo.bodyW * (LY.TEO_DRAW || 1) * pl.k // в полосе Тео меньше, чем в макете, чтобы не заслонять миски и ванночку
      const sc = teoW / (RD.LENGTH.newborn || 180)
      // мягкая тень на полу
      ctx.fillStyle = 'rgba(80,50,20,' + (0.16 * (1 - Math.max(S.blend.bed, S.blend.tub))).toFixed(3) + ')'
      ctx.beginPath(); ctx.ellipse(p.x, p.y + 2 * lay.k, teoW * 0.36, 7 * lay.k, 0, 0, Math.PI * 2); ctx.fill()
      RD.drawTeo(ctx, assets, o.stage || 'newborn', f, p.x, p.y, sc, now)
      const w = teoW * 0.7, h = teoW * 0.6 // только тело: чтобы касание миски рядом не принималось за касание Тео
      S.teoHit = { x: p.x - w / 2, y: p.y - h, w, h }
      // всплески эмоций над головой
      for (const q of o.fx || []) {
        const age = now - q.t0
        if (age > 1400 || age < 0) continue
        ctx.globalAlpha = 1 - age / 1400
        ctx.font = 30 * lay.k + 'px ' + FONT; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
        ctx.fillText(q.icon || '✨', p.x + 40 * lay.k, p.y - h - age * 0.03)
        ctx.globalAlpha = 1
      }
    }

    // полёт фишек к станциям
    function drawFlights(ctx, now, view) {
      if (!S.flights.length) return
      let landed = 0
      for (const f of S.flights) {
        const p = (now - f.t0) / FLIGHT_MS
        if (p < 0) continue
        if (p >= 1) { landed++; continue }
        const to = target(f.k, view)
        const q = ease(p)
        const x = f.from.x + (to.x - f.from.x) * q
        const y = f.from.y + (to.y - f.from.y) * q - Math.sin(p * Math.PI) * 60 * lay.k
        tile(ctx, f.tile, 'fly', x, y, lay.board.step * (1 - 0.35 * q), 1)
      }
      if (landed === S.flights.length && S.level && S.level.result && !S.overlay) { S.stockBefore = null }
    }

    function target(kind, view) {
      if (kind === 'heart' && S.teoHit) return { x: S.teoHit.x + S.teoHit.w / 2, y: S.teoHit.y + S.teoHit.h * 0.3 }
      if (kind === 'star') return { x: lay.hud.goals.x + lay.hud.goals.w / 2, y: lay.hud.goals.y + lay.hud.goals.h / 2 }
      const st = lay.stations[STATION_OF[kind]]
      return st && st.arrive ? st.arrive : { x: lay.W / 2, y: lay.world.y }
    }

    // карточка в конце уровня
    function buildOverlay(res) {
      const cw = Math.min(W - 40, 320 * lay.k), ch = 220 * lay.k
      const x = (W - cw) / 2, y = lay.board.frame.y + lay.board.frame.h * 0.22
      const bw = cw * 0.62, bh = 46 * lay.k
      const btn = { x: (W - bw) / 2, y: y + ch - bh - 18 * lay.k, w: bw, h: bh, label: res.won ? 'Дальше' : 'Ещё раз', act: () => { if (res.won) S.levelNo++; newLevel() } }
      S.overlay = { x, y, w: cw, h: ch, res, buttons: [btn], t0: hooks.now() }
    }

    function drawOverlay(ctx, now) {
      const o = S.overlay
      if (!o) return
      const k = lay.k, r = o.res
      const p = ease(clamp((now - o.t0) / 260, 0, 1))
      ctx.fillStyle = 'rgba(60,35,10,' + 0.42 * p + ')'
      ctx.fillRect(0, 0, W, H)
      ctx.save()
      ctx.translate(W / 2, o.y + o.h / 2); ctx.scale(0.88 + 0.12 * p, 0.88 + 0.12 * p); ctx.globalAlpha = p; ctx.translate(-W / 2, -(o.y + o.h / 2))
      ctx.fillStyle = '#fff6e4'; ctx.strokeStyle = '#d9a962'; ctx.lineWidth = 4 * k
      rr(ctx, o.x, o.y, o.w, o.h, 22 * k); ctx.fill(); ctx.stroke()
      text(ctx, r.won ? 'Уровень пройден!' : 'Ходы закончились', W / 2, o.y + 34 * k, { size: 22 })
      const lines = []
      const names = { food: 'еда', water: 'вода', bubble: 'пена', toy: 'игрушки', heart: 'сердечки', star: 'звёзды' }
      for (const key of ['food', 'water', 'bubble', 'toy', 'heart', 'star']) if (r.resources[key]) lines.push(names[key] + ' ' + r.resources[key])
      const rows = lines.length ? [lines.slice(0, 3).join(' · '), lines.slice(3).join(' · ')].filter(Boolean) : ['Ничего не собрано']
      rows.forEach((s, i) => text(ctx, s, W / 2, o.y + (68 + i * 18) * k, { size: 13, weight: '600', color: '#8a6a45' }))
      text(ctx, r.won ? 'Всё уже у Тео' : 'Всё собранное уже у Тео', W / 2, o.y + 106 * k, { size: 14, weight: '600', color: '#8a6a45' })
      if (r.coins) { icon(ctx, 'coin', W / 2 - 34 * k, o.y + 138 * k, 26 * k); text(ctx, '+' + r.coins, W / 2 - 14 * k, o.y + 138 * k, { size: 24, align: 'left' }) }
      for (const b of o.buttons) {
        ctx.fillStyle = '#f2b33d'; ctx.strokeStyle = '#c98a1c'; ctx.lineWidth = 3 * k
        rr(ctx, b.x, b.y, b.w, b.h, 16 * k); ctx.fill(); ctx.stroke()
        text(ctx, b.label, b.x + b.w / 2, b.y + b.h / 2, { size: 19, color: '#4a2d0c' })
      }
      ctx.restore()
    }

    function rr(ctx, x, y, w, h, r) {
      ctx.beginPath()
      ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath()
    }

    let lastDraw = 0
    function draw(ctx, now, o) {
      o = o || {}
      const dt = lastDraw ? Math.min(100, now - lastDraw) : 16
      lastDraw = now
      const view = o.view
      if (!S.level) newLevel()
      const lv = S.level
      BA.advance(lv.V, dt)
      // анимация хода доиграла: если уровень кончился, запускаем полёт, потом карточку
      if (lv.ended && lv.result && BA.idle(lv.V) && !lv.flying) { lv.flying = true; startFlights(lv, now) }
      if (lv.flying && !S.overlay && now >= S.endAt) buildOverlay(lv.result)
      // подсказка после паузы
      if (!S.hint && !busy() && now - S.lastInput > HINT_AFTER && lv.g.status === 'playing') {
        const h = M.hint(lv.g)
        if (h) { const a = Array.isArray(h) ? h : [h.r1, h.c1, h.r2, h.c2]; S.hint = { a: { r: a[0], c: a[1] }, b: { r: a[2], c: a[3] } } }
      }
      S.dt = dt
      drawBackdrop(ctx)
      const f = o.frame
      tubLook = f && f.props && (f.props.tub === 'water' || f.props.tub === 'foam') ? f.props.tub : null
      const later = { bed: S.blend.bed > 0.02, tub: S.blend.tub > 0.02 }
      drawStations(ctx, view, later)
      drawTeo(ctx, now, o)
      drawFronts(ctx, view, later)
      drawBoard(ctx, now)
      drawHud(ctx, view)
      drawFlights(ctx, now, view)
      drawOverlay(ctx, now)
    }

    return { S, resize, draw, pointer, newLevel, tryMove, get layout() { return lay }, get level() { return S.level }, get overlay() { return S.overlay }, get flights() { return S.flights } }
  }

  return Object.freeze({ create, loadArt })
})
