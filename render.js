/* render.js — рисует дом и Тео на canvas из картинок Codex и кадров механики.
 *
 * Первая сборка экрана: Claude собрал, чтобы всё заработало. Дальше этот файл и CSS — территория Codex:
 * можно менять вид, порядок слоёв, HUD, значки. Логику не трогаем: кадр Тео приходит готовым (TeoActor.frame).
 * Места, помеченные «ЗАГЛУШКА», рисуются кодом и заменяются картинками Codex, когда они будут (ART.md, раздел 7).
 *
 *   const assets = await TeoRender.load('art/manifest.json')
 *   const hits = TeoRender.draw(ctx, W, H, { cam, frame, scene, hud, now, view })
 */
(function (root, factory) {
  const api = factory()
  if (typeof module === 'object' && module.exports) module.exports = api
  else root.TeoRender = api
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict'

  const ROOMS = ['kitchen', 'main', 'bath']
  const ROOM_W = 1080
  let ROOM_H = 1620 // 2160, когда в манифесте есть комнаты cozy (T02)
  const LENGTH = { newborn: 180, baby: 240, puppy: 300, teen: 360, young: 400, adult: 420, senior: 420 }
  // Тео крупнее, чем «в натуральную величину», пока он маленький: чем младше, тем больше добавка.
  // Нужно, чтобы малыш на телефоне не терялся. Подбирается по картинке, одно число на возраст.
  const FRAME = { newborn: 0.5, baby: 0.58, puppy: 0.66, teen: 0.74, young: 0.8, adult: 0.84, senior: 0.84 } // доля ширины экрана
  const BOOST = { newborn: 1.6, baby: 1.4, puppy: 1.2, teen: 1.08, young: 1.03, adult: 1.0, senior: 1.0 }
  const BUBBLE_ICON = { food: '🍖', water: '💧', fun: '🎾', clean: '🫧', teeth: '🦷', energy: '💤', medicine: '💊', elixir: '🧪' } // ЗАГЛУШКА

  const lerp = (a, b, t) => a + (b - a) * t
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v))

  function loadImage(src) {
    return new Promise((res, rej) => {
      const im = new Image()
      im.onload = () => res(im)
      im.onerror = () => rej(new Error('Не загрузилась картинка: ' + src))
      im.src = src
    })
  }

  async function load(manifestUrl) {
    const base = manifestUrl.replace(/[^/]*$/, '')
    const manifest = await (await fetch(manifestUrl)).json()
    const jobs = []
    const img = {}
    const add = (key, file) => { if (file && !img[key]) { img[key] = null; jobs.push(loadImage(base + file).then(im => { img[key] = im })) } }
    const cozy = ROOMS.every(r => manifest.rooms[r] && manifest.rooms[r].cozy && manifest.rooms[r].cozy.day && manifest.rooms[r].cozy.floor)
    ROOM_H = cozy ? 2160 : 1620
    for (const r of ROOMS) {
      const m = manifest.rooms[r]
      if (!m) continue
      if (cozy) { add('room:' + r + ':day', m.cozy.day); if (m.cozy.night) add('room:' + r + ':night', m.cozy.night) } else add('room:' + r + ':day', m.day)
    }
    for (const [id, p] of Object.entries(manifest.props || {})) add('prop:' + id, p.file)
    for (const [stage, kit] of Object.entries(manifest.teo || {})) {
      if (!kit.body) continue
      add(stage + ':body', kit.body.file)
      add(stage + ':core', kit.headsCore.file)
      add(stage + ':extra', kit.headsExtra.file)
      if (kit.headsBlink && !kit.headsBlink.unused) add(stage + ':blink', kit.headsBlink.file)
      for (const [name, a] of Object.entries(kit.acts || {})) add(stage + ':act:' + name, a.file)
    }
    await Promise.all(jobs)
    return { manifest, img }
  }

  function kitFor(assets, stage) {
    const kits = assets.manifest.teo
    const has = s => kits[s] && kits[s].body
    if (has(stage)) return { kit: kits[stage], kitStage: stage }
    const order = ['newborn', 'baby', 'puppy', 'teen', 'young', 'adult', 'senior'].filter(has)
    // ближайший готовый возраст: пока рисуем его в нужном размере (ЗАГЛУШКА, пока нет комплекта возраста)
    const idx = order.indexOf(stage)
    const pick = order.length ? order[0] : null
    return pick ? { kit: kits[pick], kitStage: pick } : null
  }

  // y (доля высоты картинки комнаты) и масштаб по глубине d
  function floorAt(floor, d) {
    const t = clamp((d - 0.58) / (0.94 - 0.58), 0, 1)
    return { y: lerp(floor.farY, floor.nearY, t), scale: lerp(floor.farScale, floor.nearScale, t) }
  }

  // ---------- Тео ----------
  function partRect(kit, name) { return kit.body.parts[name] }

  // Размеры сборки в «пикселях тела»: где пол и центр
  function rigLayout(kit, parts) {
    const T = partRect(kit, parts.torso)
    const at = T.attach
    let bottom = T.rect[3]
    for (const [leg, key] of [[parts.legFN, 'legFN'], [parts.legFF, 'legFF'], [parts.legBN, 'legBN'], [parts.legBF, 'legBF']]) {
      const p = partRect(kit, leg)
      bottom = Math.max(bottom, at[key][1] + (p.rect[3] - p.pivot[1]))
    }
    return { T, at, ox: -T.rect[2] / 2, oy: -bottom }
  }

  function drawPart(ctx, bodyImg, kit, name, ax, ay, sc) { // sc здесь уже с учётом pixelRatio тела
    const p = partRect(kit, name)
    if (!p) return
    const [rx, ry, rw, rh] = p.rect
    ctx.drawImage(bodyImg, rx, ry, rw, rh, (ax - p.pivot[0]) * sc, (ay - p.pivot[1]) * sc, rw * sc, rh * sc)
  }

  function drawHead(ctx, assets, stageKey, kit, f, ax, ay, sc, scB, blink) { // ax, ay в пикселях тела (умножаем на scB), размер головы по sc
    const sheetKey = f.parts.head.sheet === 'heads-core' ? 'headsCore' : 'headsExtra'
    let m = kit[sheetKey]
    let img = assets.img[stageKey + (sheetKey === 'headsCore' ? ':core' : ':extra')]
    if (blink && kit.headsBlink && !kit.headsBlink.unused && kit.headsBlink.order.includes(f.parts.head.cell)) {
      m = kit.headsBlink
      img = assets.img[stageKey + ':blink']
    }
    const idx = m.order.indexOf(f.parts.head.cell)
    if (idx < 0 || !img) return
    const [cw, ch] = m.cell
    const cols = m.grid[0]
    const hs = m.scale * sc // экранный размер одного пикселя головы
    const [nx, ny] = m.neck[idx]
    ctx.drawImage(img, (idx % cols) * cw, Math.floor(idx / cols) * ch, cw, ch, ax * scB - nx * hs, ay * scB - ny * hs, cw * hs, ch * hs)
  }

  // Рисует Тео. px, py — точка пола под центром. sc — полный масштаб (экран / исходные пиксели).
  function drawTeo(ctx, assets, stage, f, px, py, sc, now) {
    const found = kitFor(assets, stage)
    if (!found) return null
    const { kit, kitStage } = found
    // у возраста нет листа этой цельной анимации: играем запасную сборку из деталей
    if (f.parts.source === 'act' && !(kit.acts && kit.acts[f.parts.act]) && f.parts.fallback) f = Object.assign({}, f, { parts: f.parts.fallback })
    const k = LENGTH[stage] / LENGTH[kitStage]
    sc *= k // sc: экран / логический (1x) пиксель
    const br = (kit.body && kit.body.pixelRatio) || 1 // тело нарисовано в br раз крупнее: rect/pivot/attach в пикселях файла
    const scB = sc / br
    ctx.save()
    ctx.translate(px, py)
    if (f.facing === 'left') ctx.scale(-1, 1)
    const breath = 1 + 0.012 * f.breath
    ctx.scale(1, breath)
    if (f.wet) ctx.filter = 'brightness(0.88) saturate(1.1) contrast(1.05)'
    let box = { w: 200 * sc, h: 180 * sc }
    if (f.parts.source === 'act') {
      const a = kit.acts[f.parts.act]
      const img = assets.img[kitStage + ':act:' + f.parts.act]
      if (a && img) {
        const fr = TeoPose.actFrame(a, f.parts.act, f.t, f.dur, now)
        const cols = a.grid[0]
        const [cw, ch] = a.cell
        const ar = a.pixelRatio || 1 // клетка/пол/центр в пикселях файла (@2x = 2)
        const sa = sc / ar
        ctx.drawImage(img, (fr % cols) * cw, Math.floor(fr / cols) * ch, cw, ch, -(a.cx != null ? a.cx : 300 * ar) * sa, -a.floor * sa, cw * sa, ch * sa)
        box = { w: 220 * sc, h: 200 * sc }
      }
    } else {
      const bodyImg = assets.img[kitStage + ':body']
      const L = rigLayout(kit, f.parts)
      const { T, at } = L
      ctx.translate(L.ox * scB, L.oy * scB)
      const legAt = (name, key) => drawPart(ctx, bodyImg, kit, name, at[key][0], at[key][1], scB)
      legAt(f.parts.legBF, 'legBF'); legAt(f.parts.legFF, 'legFF')
      // торс: левый верхний угол прямоугольника в начале координат
      ctx.drawImage(bodyImg, T.rect[0], T.rect[1], T.rect[2], T.rect[3], 0, 0, T.rect[2] * scB, T.rect[3] * scB)
      drawPart(ctx, bodyImg, kit, f.parts.tail, at.tail[0], at.tail[1], scB)
      legAt(f.parts.legBN, 'legBN'); legAt(f.parts.legFN, 'legFN')
      if (f.parts.neckwear && kit.body.parts[f.parts.neckwear]) drawPart(ctx, bodyImg, kit, f.parts.neckwear, at.ribbon[0], at.ribbon[1], scB)
      drawHead(ctx, assets, kitStage, kit, f, at.head[0], at.head[1], sc, scB, f.blink)
      box = { w: T.rect[2] * 1.6 * scB, h: -L.oy * 1.7 * scB }
    }
    ctx.restore()
    return box
  }

  // ---------- сцена ----------
  // Камера «на весь экран по высоте»: комната растянута так, чтобы пол и Тео были крупно, а по бокам камера плавно
  // следует за Тео внутри комнаты. Верх комнаты слегка обрезан (потолок), низ уходит под кнопки.
  // Камера «чуть ближе, чем вся комната»: ширина экрана показывает ~85% комнаты, камера следует за Тео.
  // Пустые поля сверху и снизу (высокие телефоны) зарисованы продолжением картинки. ЗАГЛУШКА: нужны более высокие фоны от Codex.
  const ZOOM = 1.18
  const pan = {}
  // Плавная смена позы: при смене листа или позы старый кадр 180 мс растворяется в новый (чтобы Тео не «щёлкал» между позами)
  const FADE_MS = 180
  let fade = null // { key, t0, prev: {frame, now} | null }, last: {frame, now}
  let lastTeo = null
  const poseKey = f => (f.parts && f.parts.source === 'act' ? 'act:' + f.parts.act : 'rig:' + f.action + ':' + (f.emotion || ''))
  function layout(W, H) {
    const k = Math.max(W / ROOM_W * ZOOM, H / ROOM_H)
    const roomH = ROOM_H * k
    const u = W / 390
    const bottomGap = Math.max(0, H - roomH - 60 * u) // пол заканчивается выше кнопок
    return { k, roomH, wR: ROOM_W * k, oy: roomH >= H ? H - roomH : H - roomH - 60 * u, bottomGap }
  }

  function draw(ctx, W, H, s) {
    const assets = s.assets
    const man = assets.manifest
    const { k, roomH, wR, oy } = layout(W, H)
    const u = W / 390
    const hits = []
    ctx.clearRect(0, 0, W, H)
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'

    // Камера внутри комнаты стоит по центру и не следит за Тео. Двигается только при свайпе (s.cam) между комнатами.
    // Целые пиксели: без дробной части картинка не дрожит ни при ходьбе, ни при смене размера окна.
    const maxPan = Math.max(0, wR - W)
    for (let ri = 0; ri < ROOMS.length; ri++) pan[ri] = Math.round(maxPan / 2)
    const leftOf = ri => ri * wR + pan[ri]
    const lo = Math.max(0, Math.min(2, Math.floor(s.cam)))
    const hi = Math.min(2, lo + 1)
    let camLeft
    if (s.cam < 0) camLeft = leftOf(0) + s.cam * wR
    else if (s.cam > 2) camLeft = leftOf(2) + (s.cam - 2) * wR
    else camLeft = leftOf(lo) + (leftOf(hi) - leftOf(lo)) * (s.cam - lo)

    for (let ri = 0; ri < ROOMS.length; ri++) {
      const X = Math.round(ri * wR - camLeft)
      if (X > W || X + wR < 0) continue
      const room = ROOMS[ri]
      const cz = man.rooms[room].cozy
      const useCozy = ROOM_H === 2160 && cz
      const night = !!(s.scene && (s.scene.night || s.scene.room === 'dim'))
      const bg = (night && assets.img['room:' + room + ':night']) || assets.img['room:' + room + ':day']
      if (!bg) continue
      ctx.drawImage(bg, X, oy, wR + 1, roomH)
      // продолжение картинки сверху (стена) и снизу (пол): зеркало, к краю темнее
      const edge = (dstY, dstH, top) => {
        if (dstH <= 0) return
        const sh = Math.min(ROOM_H * 0.4, dstH / k)
        ctx.save()
        ctx.beginPath(); ctx.rect(X, dstY, wR + 1, dstH); ctx.clip()
        if (top) { ctx.translate(0, oy); ctx.scale(1, -1); ctx.drawImage(bg, 0, 0, ROOM_W, sh, X, 0, wR + 1, sh * k) }
        else { ctx.translate(0, oy + roomH); ctx.scale(1, -1); ctx.drawImage(bg, 0, ROOM_H - sh, ROOM_W, sh, X, 0, wR + 1, sh * k) }
        ctx.restore()
        const g = ctx.createLinearGradient(0, top ? oy : oy + roomH, 0, top ? dstY : dstY + dstH)
        g.addColorStop(0, 'rgba(60,30,10,0)'); g.addColorStop(1, 'rgba(60,30,10,0.5)')
        ctx.fillStyle = g; ctx.fillRect(X, dstY, wR + 1, dstH)
      }
      if (oy > 0) edge(0, oy, true)
      if (oy + roomH < H) edge(oy + roomH, H - oy - roomH, false)
      const floor = useCozy ? cz.floor : man.rooms[room].floor
      const oldFloor = man.rooms[room].floor
      // положение предмета на старом полу (1620) переносим на пол cozy по глубине
      const propY = y0 => useCozy ? lerp(floor.farY, floor.nearY, (y0 - oldFloor.farY) / (oldFloor.nearY - oldFloor.farY)) : y0
      const layers = []
      let bedGeo = null
      let tubGeo = null
      const seenProps = new Set()

      // предметы комнаты
      for (const [id, p] of Object.entries(man.props)) {
        if (p.room !== room || !p.pos) continue
        const img = assets.img['prop:' + id]
        if (!img) continue
        const wid = p.worldId
        if (wid === 'bed') continue // лежанка рисуется ниже двумя слоями
        const dupKey = p.file + '|' + p.pos.join(',')
        if (seenProps.has(dupKey)) continue
        seenProps.add(dupKey)
        if (/^bowl-food-/.test(id) && id !== 'bowl-food-' + (s.frame.props['food-bowl'] || 'empty')) continue
        if (/^bowl-water-/.test(id) && id !== 'bowl-water-' + (s.frame.props['water-bowl'] || 'empty')) continue
        if (/^tub-(front|back)-/.test(id) && !id.endsWith('-' + (s.frame.props.tub || 'empty'))) continue
        const ppr = p.pixelRatio || 1 // картинка предмета @2x: pixelRatio 2 в манифесте у предмета
        // wFrac: ширина предмета как доля ширины экрана (держит пропорцию с Тео на любом телефоне); иначе scale от размера картинки
        const w = p.wFrac ? p.wFrac * W : (img.width / ppr) * p.scale * k
        const h = p.wFrac ? w * img.height / img.width : (img.height / ppr) * p.scale * k
        const x = X + p.pos[0] * wR
        const py1 = propY(p.pos[1])
        const y = oy + py1 * roomH
        let sortY = py1
        if (/^tub-back/.test(id)) sortY -= 0.0002 // обе половины ванны сортируются вместе с Тео, пока он не в воде
        let drawFn = () => ctx.drawImage(img, x - w / 2, y - h, w, h)
        if (wid === 'phone' && s.scene.phone === 'glow') {
          const inner = drawFn
          drawFn = () => { ctx.save(); ctx.shadowColor = 'rgba(255,230,150,0.9)'; ctx.shadowBlur = 24 * k; inner(); ctx.restore() }
        }
        if (/^tub-front/.test(id)) tubGeo = { x, y, w, h }
        layers.push({ y: sortY, tubBack: /^tub-back/.test(id), tubFront: /^tub-front/.test(id), draw: drawFn })
        if (wid && !/^tub-back/.test(id) && wid !== 'window' && wid !== 'towel' && wid !== 'shampoo') hits.push({ id: wid, kind: 'prop', room: ri, x: x - w / 2, y: y - h, w, h })
      }
      // лежанка: слой back до Тео, слой front после (Тео «лежит внутри»)
      const bedProp = room === 'main' && (man.props['bed-basket'] || man.props['bed-basket-cozy'])
      if (bedProp && bedProp.pos) {
        const kind = s.scene && s.scene.bed === 'basket' ? 'basket' : 'dog'
        const imB = assets.img['prop:bed-' + kind + '-back'], imF = assets.img['prop:bed-' + kind + '-front']
        const whole = assets.img['prop:bed-basket']
        const ref = imB || whole
        if (ref) {
          const ppr = bedProp.pixelRatio || 1
          // лежанка по размеру Тео: корзина для малыша, лежанка побольше для взрослых
          const w = (kind === 'basket' ? 0.6 : 0.85) * W, h = w * ref.height / ref.width
          const x = X + bedProp.pos[0] * wR
          const by = propY(bedProp.pos[1])
          const y = oy + by * roomH
          bedGeo = { x, y, w, h, by }
          if (imB && imF) {
            layers.push({ y: by - 0.0002, bedBack: true, draw: () => ctx.drawImage(imB, x - w / 2, y - h, w, h) })
            layers.push({ y: by + 0.0002, bedFront: true, draw: () => ctx.drawImage(imF, x - w / 2, y - h, w, h) })
          } else if (whole) layers.push({ y: by, bed: true, draw: () => ctx.drawImage(whole, x - w / 2, y - h, w, h) })
          hits.push({ id: 'bed', kind: 'prop', room: ri, x: x - w / 2, y: y - h, w, h })
        }
      }
      const win = man.world.props.window
      if (win && win.room === room) hits.push({ id: 'window', kind: 'prop', room: ri, x: X + (win.x - 0.2) * wR, y: oy + 0.15 * roomH, w: 0.4 * wR, h: 0.3 * roomH })

      // Тео в этой комнате
      if (s.frame.room === room) {
        const fl = floorAt(floor, s.frame.d)
        const px = X + s.frame.x * wR
        const py0 = oy + fl.y * roomH
        // Вход в лежанку и в ванну только если Тео пришёл в своё место и занят делом, а не просто близко.
        // inB / inT от 0 до 1: плавно растёт, пока Тео подходит к месту и обратно, пока уходит.
        const near = (spot, kx, kd) => {
          if (!spot) return 0
          const e = Math.hypot((s.frame.x - spot.x) / kx, (s.frame.d - spot.d) / kd)
          return clamp(1.6 - e * 1.6, 0, 1) // 1 в самом месте, 0 на расстоянии kx
        }
        const BED_ACT = { sleep: 1, lie: 1, 'lie-sick': 1, spin: 1, yawn: 1, 'sleep-curl': 1 }
        const bs = man.world.spots.main && man.world.spots.main.bed
        const ts = man.world.spots.bath && man.world.spots.bath.tub
        let inB = room === 'main' && bedGeo ? near(bs, 0.16, 0.09) : 0
        let inT = room === 'bath' ? near(ts, 0.16, 0.09) : 0
        // стоит просто рядом (не спит, не купается) — не внутри: рисуем снаружи по глубине
        if (!s.frame.moving && inB > 0 && !BED_ACT[s.frame.action]) inB = 0
        if (!s.frame.moving && inT > 0 && s.frame.action !== 'bath') inT = 0
        inB = inB * inB * (3 - 2 * inB); inT = inT * inT * (3 - 2 * inT)
        // «Перепрыгивает» борт: пока вход или выход идёт (0<вход<1), добавляем дугу вверх
        const hop = (g, v) => (g ? g.h * 0.22 * 4 * v * (1 - v) : 0)
        const lift = bedGeo ? bedGeo.h * 0.14 * inB + hop(bedGeo, inB) : hop(tubGeo, inT)
        const py = py0 - lift
        layers.push({
          y: fl.y,
          teo: true,
          draw: () => {
            // Тео на главном плане: длина тела на ближней линии = доля ширины экрана. Глубина меняет размер слабо (0.85..1)
            const tdepth = (fl.scale - floor.farScale) / (floor.nearScale - floor.farScale)
            const sc = (FRAME[s.stage] * W / LENGTH[s.stage]) * (0.85 + 0.15 * tdepth)
            const key = poseKey(s.frame)
            if (!fade || fade.key !== key) {
              // новая поза: запоминаем прошлую, если она была совсем недавно
              const recent = lastTeo && s.now - lastTeo.now < 400
              fade = { key, t0: s.now, prev: recent && lastTeo.key !== key ? lastTeo : null }
            }
            lastTeo = { key, frame: s.frame, now: s.now }
            const fk = fade.prev ? clamp((s.now - fade.t0) / FADE_MS, 0, 1) : 1
            if (fade.prev && fk < 1) drawTeo(ctx, assets, s.stage, fade.prev.frame, px, py, sc, fade.prev.now)
            if (fk < 1) ctx.globalAlpha = 0.25 + 0.75 * fk
            const box = drawTeo(ctx, assets, s.stage, s.frame, px, py, sc, s.now)
            ctx.globalAlpha = 1
            if (box) {
              hits.push({ id: 'teo', kind: 'teo', room: ri, x: px - box.w / 2, y: py - box.h, w: box.w, h: box.h })
              if (s.frame.bubble) drawBubble(ctx, px, py - box.h - 10 * k, s.frame.bubble, k)
            }
          }
        })
        if (inB > 0.5 && bedGeo) {
          // Тео в лежанке: задний слой под ним, передний борт поверх
          for (const l of layers) { if (l.bedBack || l.bed) l.y = -1; if (l.bedFront) l.y = 5 }
        }
        if (inT > 0.5) {
          // Тео в ванне: задняя стенка под ним, передняя поверх
          for (const l of layers) { if (l.tubBack) l.y = -1; if (l.tubFront) l.y = 5 }
        }
      }
      layers.sort((a, b) => a.y - b.y)
      for (const l of layers) l.draw()

      // касание пола: вся нижняя часть комнаты
      hits.unshift({ id: 'floor', kind: 'floor', room: ri, x: X, y: oy + 0.58 * roomH, w: wR, h: 0.42 * roomH, floor, roomH, oy })
    }

    drawHud(ctx, W, H, s, hits, k)
    return hits
  }

  // ЗАГЛУШКА: облачко-мысль над Тео (заменить на art/ui/bubble.webp и значки)
  function drawBubble(ctx, x, y, icon, k) {
    const r = 34 * k * 1.1
    ctx.save()
    ctx.fillStyle = 'rgba(255,255,255,0.92)'
    ctx.strokeStyle = 'rgba(160,120,80,0.5)'
    ctx.lineWidth = 2 * k
    ctx.beginPath(); ctx.arc(x, y - r, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke()
    ctx.beginPath(); ctx.arc(x - r * 0.35, y + r * 0.12, r * 0.16, 0, Math.PI * 2); ctx.fill()
    ctx.font = (r * 1.15) + 'px system-ui, sans-serif'
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
    ctx.fillText(BUBBLE_ICON[icon] || '❔', x, y - r + 2)
    ctx.restore()
  }

  // ЗАГЛУШКА: HUD по эскизу (плашка с монетой и возрастом, две кнопки). Заменить на hud-pill, btn-shop, btn-play.
  function drawHud(ctx, W, H, s, hits, k) {
    const h = s.hud
    ctx.save()
    const u = W / 390
    const pw = W * 0.8, ph = 46 * u, px = (W - pw) / 2, py = Math.max(10, s.safeTop || 0) + 12 * u
    ctx.fillStyle = 'rgba(255,248,232,0.94)'
    ctx.shadowColor = 'rgba(80,40,10,0.25)'; ctx.shadowBlur = 8 * u
    roundRect(ctx, px, py, pw, ph, ph / 2); ctx.fill()
    ctx.shadowBlur = 0
    ctx.fillStyle = '#F2B33D'
    ctx.beginPath(); ctx.arc(px + ph * 0.55, py + ph / 2, ph * 0.3, 0, Math.PI * 2); ctx.fill()
    ctx.fillStyle = '#5b3a1a'
    ctx.font = `bold ${ph * 0.4}px system-ui, sans-serif`
    ctx.textBaseline = 'middle'
    ctx.textAlign = 'left'
    ctx.fillText(String(h.coins), px + ph * 1.0, py + ph / 2 + 2)
    ctx.textAlign = 'right'
    ctx.font = `600 ${ph * 0.3}px system-ui, sans-serif`
    const life = h.life
    if (life) {
      // счётчик жизни: сколько осталось и, если уход плохой, сколько останется при такой жизни
      const lt = lifeText(life.leftMs, h.faded)
      ctx.fillText(lt, px + pw - ph * 0.45, py + ph / 2 + 2)
      const bw = pw - ph * 1.2, bx = px + ph * 0.6, by0 = py + ph - 7 * u
      ctx.fillStyle = 'rgba(91,58,26,0.15)'; roundRect(ctx, bx, by0, bw, 4 * u, 2 * u); ctx.fill()
      ctx.fillStyle = { joy: '#6CC24A', calm: '#C9C240', tired: '#E49A3A', weak: '#D8603A', faded: '#8A7AA8' }[life.phase] || '#6CC24A'
      if (life.fraction > 0) { roundRect(ctx, bx, by0, bw * life.fraction, 4 * u, 2 * u); ctx.fill() }
      if (!h.faded && life.burn > 1.05) {
        ctx.font = `600 ${ph * 0.26}px system-ui, sans-serif`
        ctx.fillStyle = '#C0392B'; ctx.textAlign = 'center'
        ctx.fillText('при такой жизни: ' + lifeText(life.projectedMs, false), W / 2, py + ph + 36 * u)
      }
    }
    // точки комнат
    ctx.fillStyle = 'rgba(255,255,255,0.5)'
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = i === Math.round(s.cam) ? 'rgba(255,255,255,0.95)' : 'rgba(255,255,255,0.45)'
      ctx.beginPath(); ctx.arc(W / 2 + (i - 1) * 16 * u, py + ph + 14 * u, 4.5 * u, 0, Math.PI * 2); ctx.fill()
    }
    // две кнопки
    const bs = 68 * u
    const by = H - bs - 28 * u
    const gap = 18 * u
    const bx1 = W / 2 - bs - gap / 2
    const bx2 = W / 2 + gap / 2
    ctx.shadowColor = 'rgba(0,0,0,0.3)'; ctx.shadowBlur = 10 * u
    ctx.fillStyle = '#5CB85C'; roundRect(ctx, bx1, by, bs, bs, bs * 0.28); ctx.fill()
    ctx.fillStyle = '#4aa8e8'; roundRect(ctx, bx2, by, bs, bs, bs * 0.28); ctx.fill()
    ctx.shadowBlur = 0
    ctx.font = `${bs * 0.5}px system-ui, sans-serif`
    ctx.textAlign = 'center'; ctx.fillStyle = '#fff'
    ctx.fillText('🛍', bx1 + bs / 2, by + bs / 2 + 3)
    ctx.fillText('📱', bx2 + bs / 2, by + bs / 2 + 3)
    hits.push({ id: 'btn-shop', kind: 'button', room: -1, x: bx1, y: by, w: bs, h: bs })
    hits.push({ id: 'btn-play', kind: 'button', room: -1, x: bx2, y: by, w: bs, h: bs })
    ctx.restore()
  }

  function lifeText(ms, faded) {
    if (faded || ms <= 0) return 'спит · нужно зелье'
    const h = Math.ceil(ms / 3600000)
    const d = Math.floor(h / 24), hh = h % 24
    return d > 0 ? d + ' д ' + hh + ' ч' : hh + ' ч'
  }

  function dayWord(n) {
    const a = n % 10, b = n % 100
    return b >= 11 && b <= 14 ? 'дней' : a === 1 ? 'день' : a >= 2 && a <= 4 ? 'дня' : 'дней'
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath()
    ctx.moveTo(x + r, y)
    ctx.arcTo(x + w, y, x + w, y + h, r)
    ctx.arcTo(x + w, y + h, x, y + h, r)
    ctx.arcTo(x, y + h, x, y, r)
    ctx.arcTo(x, y, x + w, y, r)
    ctx.closePath()
  }

  // Экранные координаты → (x, d) по полу выбранной комнаты. Нужно для касания пола.
  function floorPoint(hit, px, py) {
    const yy = (py - hit.oy) / hit.roomH
    const f = hit.floor
    const t = (yy - f.farY) / (f.nearY - f.farY)
    return { x: clamp((px - hit.x) / hit.w, 0, 1), d: clamp(0.58 + t * 0.36, 0.58, 0.94) }
  }

  const hasNightArt = assets => ROOMS.every(r => assets.img['room:' + r + ':night'])
  return Object.freeze({ ROOMS, ROOM_W, get ROOM_H() { return ROOM_H }, hasNightArt, BOOST, LENGTH, load, draw, layout, drawTeo, floorAt, floorPoint })
})
