// @ts-nocheck — Three.js object access, as the sibling views.
/**
 * KpiPictureView — a KPI's picture on the 3D view (ADR-226): the camera's rays, what it sees at the
 * part with its width and the width that is needed; or one millimetre of the part magnified, with the
 * camera's pixels in it; or one finger of the hand with its bend enlarged; or the way
 * the hand goes in a cycle with the time each part of it takes; or the sides of the part between the open jaws; or how much each joint is asked for and where the most; or how the ways to hold a part end and where the arm cannot go on; or an outline around the things the KPI's values place.
 *
 * It is drawn on the page over the canvas, from points of the world: a line of the 3D view is one pixel
 * wide, which is lost on a phone, and a measure has to be read through what stands in front of it.
 *
 * Tier: Fact (原則 #30) — it stands still. Each has one owner: `KpiPictureController`, and `TrayStopsController` for the lines a tray is measured along (原則 #4 / #9).
 */
import * as THREE from 'three'
import { COLOR, rgba, Z } from '../theme/tokens.js'
import { handWords, holdWords, jointWords, MOVE_WORDS, mostWords, pictureLabels, secondsWords } from './KpiPictureWords.js'
import { panelNumber } from './PanelNumbers.js'
import { labelBeside } from './PictureLabelMath.js'

const SVG = 'http://www.w3.org/2000/svg'
const TONE = COLOR.measure
/** Beside the measure the number that is asked for: quiet while it is met, the colour of a "no" while it is not. */
const neededTone = ({ status }) => (status === 'fail' ? COLOR.cautionTone : COLOR.textPrimary)
/** One millimetre of the part, on the screen. */
const MM_PX = 64
/** How wide one letter of a label is. */
const LETTER = 7.3
/** Closer lines than this run together. */
const MOST_CELLS = 32
/** A finger: pixels for a millimetre of its length, the most it takes, where the bend asked for stands, and the most a bend takes. */
const FINGER = { scale: 0.6, long: 96, asked: 24, bent: 38 }

/** How much of the cell is shown around things that are pointed at, mm: a frame alone has no size, and close up the view stands inside the bench. */
const AROUND_THINGS = 450
/** Around the part whose sides are numbered: near enough that the numbers stand apart, and the arm of the next answer is still seen. */
const AROUND_PART = 140

const vec = (p) => new THREE.Vector3(p.x, p.y, p.z)
const BOX_EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]]

/** The corners of a thing, or null where it is only a point. */
const cornersOf = ({ position, rotation, size }) => size && [-1, 1].flatMap(x => [-1, 1].flatMap(y => [-1, 1].map(z =>
  new THREE.Vector3(x * size.x / 2, y * size.y / 2, z * size.z / 2).applyQuaternion(new THREE.Quaternion(rotation.x, rotation.y, rotation.z, rotation.w)).add(vec(position)))))

/** The parts of a cycle: a line each, with a bar as long as its time and the longest this wide. */
const CYCLE = { row: 17, bar: 56, name: 11 }
/** How the arm moves, by colour: the same on the way and in the list. The picture has a line of its own there, so the key leaves it out. */
const MOVE_TONE = { lines: TONE, turns: COLOR.snapTone, hand: COLOR.textPrimary, picture: COLOR.textSecondary }
const KEYED = ['lines', 'turns', 'hand']

/** The open hand: a line for each side of the part, how much room the longest leaves in it, how wide that is drawn, and the least that stands out past a jaw to be seen. */
const HAND = { row: 24, across: 112, spare: 1.3, jaw: 6, seen: 3 }
/** What each joint is asked for: a line each, how wide all it can do is drawn, and how much past that at most; the longest words under the list, so that the plate keeps its size. */
const LOAD = { row: 17, all: 84, past: 34, letters: 24 }
/** How the ways to hold end: a line each, and how wide all of them are drawn; the longest title, so that the plate keeps its size. */
const HOLDS = { row: 17, all: 72, name: 12, count: 3, ring: 18, letters: 27 }
/** The corner of `cornersOf` at the other end of the edge along x, y, z. */
const OTHER_END = { x: 4, y: 2, z: 1 }

/** Where a thing stands, asked each frame: what the document does not place hangs on the arm. */
const standsNow = (thing, standsOnScreen) => () => [thing.position ?? standsOnScreen(thing.ref)].filter(Boolean).map(vec)

export class KpiPictureView {
  /** @param {HTMLElement} container */
  constructor(container) {
    this._svg = document.createElementNS(SVG, 'svg')
    Object.assign(this._svg.style, { position: 'fixed', inset: '0', width: '100%', height: '100%', pointerEvents: 'none', zIndex: String(Z.sceneLabel + 1), display: 'none' })
    container.appendChild(this._svg)
    /** @type {{node: SVGElement, points: THREE.Vector3[]|(() => THREE.Vector3[]), place: (node: SVGElement, at: {x: number, y: number}[], rect: object) => void}[]} what follows the world, each frame */
    this._following = []
    /** @type {THREE.Vector3[]} */
    this._points = []
    /** @type {{width: number, height: number}|null} */
    this._plate = null
  }

  /**
   * Draw this picture in place of the one drawn before.
   * @param {import('../context/KpiPicture.js').KpiPicture} picture
   * @param {(ref: string) => {x: number, y: number, z: number}|null} standsOnScreen  for a thing whose place the document does not say
   */
  show(picture, standsOnScreen) {
    this._clear()
    this._svg.dataset.kpiPicture = picture.kind
    this._svg.dataset.kpiRef = picture.ref
    if (picture.kind === 'things') this._things(picture.things, standsOnScreen)
    else if (picture.kind === 'finger_bend') this._finger(picture, standsOnScreen)
    else if (picture.kind === 'cycle_path') this._cycle(picture)
    else if (picture.kind === 'hand_opens') this._hand(picture)
    else if (picture.kind === 'joint_load') this._joints(picture)
    else if (picture.kind === 'ways_to_hold') this._holds(picture)
    else if (picture.kind !== 'none') this._camera(picture)
  }

  /**
   * Draw the lines a size of a tray is measured along (ADR-271), numbered as the fields of the panel are.
   * @param {{from: object, to: object, isAsked: boolean}[]} lines  in the world, mm
   */
  showMeasured(lines) {
    this._clear()
    this._svg.dataset.trayLines = String(lines.length)
    for (const { from, to, isAsked } of lines) this._line([vec(from), vec(to)], { width: isAsked ? 5 : 2.5 })
    lines.forEach(({ from, to }, i) => this._follow(this._number(i + 1), [vec(from), vec(to)], (node, [a, b]) => put(node, { transform: `translate(${(a.x + b.x) / 2},${(a.y + b.y) / 2})` })))
  }

  /** What has to be on screen for the picture to be read. */
  points() { return this._points }

  /** And how much around it at least, mm. */
  around() {
    const kind = this._svg.dataset.kpiPicture
    return kind === 'hand_opens' ? AROUND_PART : ['things', 'finger_bend', 'ways_to_hold'].includes(kind) ? AROUND_THINGS : 0
  }

  /** How far off, in framing distances, it can still be read; undefined = as any thing. */
  farOff() { return this._svg.dataset.kpiPicture === 'hand_opens' ? 1.2 : undefined }

  /** The list its points have to stand clear of, px, or null: the other plates have a line to their place. @returns {{width: number, height: number}|null} */
  plate() { return this._plate }

  _things(things, standsOnScreen) {
    for (const thing of things) {
      const corners = thing.position && cornersOf(thing)
      if (corners) {
        this._points.push(...corners)
        for (const [a, b] of BOX_EDGES) this._line([corners[a], corners[b]], { width: 2.5 })
        continue
      }
      const stands = standsNow(thing, standsOnScreen)
      this._points.push(...stands())
      this._follow(this._el('circle', { r: 9, fill: 'none', stroke: TONE, 'stroke-width': 3 }), stands, (node, [p]) => put(node, { cx: p.x, cy: p.y }))
    }
  }

  _camera(picture) {
    const frame = picture.frame.map(vec), eye = vec(picture.eye), at = vec(picture.at)
    this._points = [...frame, eye]
    for (const corner of frame) this._line([eye, corner], { width: 1.5, opacity: 0.6 })
    this._line([...frame, frame[0]], { width: 2.5 })
    const { has, needs } = pictureLabels(picture)
    if (picture.kind === 'pixels_per_mm') { this._millimetre(picture, at, has, needs); return }
    const [from, to] = picture.span.map(vec)
    this._follow(this._el('path', { fill: 'none', stroke: TONE, 'stroke-width': 4 }), [from, to], (node, [a, b]) => {
      // Ticks across the ends, as on a drawing.
      const long = Math.hypot(b.x - a.x, b.y - a.y) || 1, x = -(b.y - a.y) / long * 8, y = (b.x - a.x) / long * 8
      put(node, { d: `M${a.x - x},${a.y - y}L${a.x + x},${a.y + y}M${a.x},${a.y}L${b.x},${b.y}M${b.x - x},${b.y - y}L${b.x + x},${b.y + y}` })
    })
    for (const line of picture.neededLines) this._line(line.map(vec), { width: 2.5, dash: '7 5', color: neededTone(picture) })
    // The two labels stand one under the other beside the frame, so that they cover neither the measure nor what
    // lies at the edge below; where neither side has room, under it.
    const label = this._labels([[has, TONE], ...(needs ? [[needs, neededTone(picture)]] : [])])
    this._follow(label.node, frame, (node, corners, rect) => {
      const xs = corners.map(c => c.x), ys = corners.map(c => c.y), least = Math.min(...xs), most = Math.max(...xs), low = Math.max(...ys)
      const left = least - 12 - label.width, right = most + 12, beside = left >= 4 ? left : right + label.width <= rect.right ? right : null
      const x = beside ?? clamp((least + most - label.width) / 2, 4, rect.right - label.width)
      const y = clamp(beside === null ? low + 12 : (low + Math.min(...ys) - label.height) / 2, rect.top, rect.bottom - label.height)
      put(node, { transform: `translate(${x},${y})` })
    })
  }

  /** One square millimetre as it is and as it has to be, side by side, magnified; a line leads to the part. */
  _millimetre({ measured, needed, status }, at, has, needs) {
    const squares = [[measured, has, TONE], ...(needed ? [[needed.value, needs, neededTone({ status })]] : [])]
    const pad = 10, step = Math.max(MM_PX, ...squares.map(([, words]) => words.length * LETTER)) + 14, width = squares.length * step - 14 + 2 * pad, height = MM_PX + 52
    const inset = this._inset('1 mm of the part', width, height, [at])
    squares.forEach(([cells, words, color], i) => {
      const x = pad + i * step, y = 24, lines = [`M${x},${y}h${MM_PX}v${MM_PX}h${-MM_PX}z`]
      if (cells <= MOST_CELLS) for (let k = 1; k < cells - 1e-6; k++) lines.push(`M${x + k * MM_PX / cells},${y}v${MM_PX}M${x},${y + k * MM_PX / cells}h${MM_PX}`)
      this._el('path', { d: lines.join(''), fill: 'none', stroke: color, 'stroke-width': 1 }, inset)
      this._text(words, x, y + MM_PX + 16, color, inset)
    })
  }

  /**
   * One finger from its root to its tip, as long as it is, with the bend enlarged beside the bend that is asked for:
   * a tenth of a millimetre at the hand itself is nothing to be seen.
   */
  _finger(picture, standsOnScreen) {
    const { bend, length, needed } = picture, { has, needs } = pictureLabels(picture), stands = standsNow(picture.hand, standsOnScreen)
    this._points = stands()
    const words = `${panelNumber(length)} mm`, root = 26 + Math.max(words.length, 6) * LETTER + 14, top = 30, long = Math.min(length * FINGER.scale, FINGER.long), tip = top + long
    const beside = root + FINGER.bent + 10, width = beside + Math.max(has.length, needs?.length ?? 0) * LETTER + 8
    const inset = this._inset('one finger, bend enlarged', width, top + FINGER.long + 18, stands)
    const across = needed?.value > 0 ? FINGER.asked / needed.value : FINGER.asked / (Math.abs(bend) || 1), bent = clamp(bend * across, -FINGER.asked, FINGER.bent)
    this._el('path', { d: `M12,${top}h10M17,${top}V${tip}M12,${tip}h10`, fill: 'none', stroke: TONE, 'stroke-width': 2 }, inset)
    this._text(words, 26, top + long / 2 + 4, TONE, inset)
    this._el('path', { d: `M${root - 16},${top - 2}h32`, stroke: COLOR.textPrimary, 'stroke-width': 5 }, inset)
    this._el('path', { d: `M${root},${top}V${tip}`, stroke: COLOR.textPrimary, 'stroke-width': 1, 'stroke-dasharray': '4 4' }, inset)
    this._el('path', { d: `M${root},${top}Q${root},${top + long / 2} ${root + bent},${tip}`, fill: 'none', stroke: TONE, 'stroke-width': 6, 'stroke-linecap': 'round' }, inset)
    this._text(has, beside, top + 26, TONE, inset)
    if (!needs) return
    this._el('path', { d: `M${root + FINGER.asked},${tip - 16}V${tip + 10}`, stroke: neededTone(picture), 'stroke-width': 2, 'stroke-dasharray': '5 4' }, inset)
    this._text(needs, beside, top + 44, neededTone(picture), inset)
  }

  /** The way of the hand, a number on each part of it, and what each takes in a list with the same numbers: how the arm moves by colour, and below what takes most. */
  _cycle(picture) {
    const { parts, ways, most, needed } = picture, { has, needs } = pictureLabels(picture), top = 28, under = top + parts.length * CYCLE.row, words = mostWords(most)
    this._points = ways.flatMap(w => w.points).map(vec)
    for (const { move, points } of ways) this._line(points.map(vec), { width: 3, color: MOVE_TONE[move] })
    parts.forEach(({ at }, i) => this._follow(this._number(i + 1), [vec(at)], (node, [p]) => put(node, { transform: `translate(${p.x},${p.y})` })))
    const bars = 26 + CYCLE.name * LETTER + 6, width = Math.max(bars + CYCLE.bar + 6 + 6 * LETTER + 6, 10 + (has.length + 1 + (needs?.length ?? 0)) * LETTER + 8, ...words.map(w => 18 + w.length * LETTER))
    this._plate = { width, height: under + 3 * CYCLE.row + 6 }
    const inset = this._inset(has, width, this._plate.height, null)
    if (needed) this._text(needs, 10 + (has.length + 1) * LETTER, 16, neededTone(picture), inset)
    const longest = Math.max(...parts.map(p => p.seconds))
    parts.forEach(({ name, seconds, moves }, i) => {
      const y = top + i * CYCLE.row
      put(this._number(i + 1, inset), { transform: `translate(14,${y + 7})` })
      this._text(name, 26, y + 11, COLOR.textPrimary, inset)
      let x = bars
      for (const m of moves) {
        const long = m.seconds / longest * CYCLE.bar
        this._el('rect', { x, y: y + 3, width: Math.max(1, long), height: 8, fill: MOVE_TONE[m.move], 'data-move': m.move }, inset)
        x += long
      }
      this._text(secondsWords(seconds), bars + CYCLE.bar + 6, y + 11, COLOR.textPrimary, inset)
    })
    let x = 10
    for (const move of KEYED) {
      this._el('rect', { x, y: under + 5, width: 9, height: 8, fill: MOVE_TONE[move] }, inset)
      this._text(MOVE_WORDS[move], x + 13, under + 13, COLOR.textSecondary, inset)
      x += 13 + MOVE_WORDS[move].length * LETTER + 12
    }
    words.forEach((line, i) => this._text(line, 10, under + 13 + (i + 1) * CYCLE.row, COLOR.textPrimary, inset))
  }

  /**
   * Each side of the part, to one scale, between the open jaws: what stands out past them does not go in. The same
   * numbers stand on the part, at the three edges next to the eye.
   */
  _hand(picture) {
    const { opening, least, clearance, sides, depth, part, status } = picture, words = handWords(picture), corners = cornersOf(part)
    this._points = corners
    // Whole, for the wall of a tray may hide the part.
    for (const [a, b] of BOX_EDGES) this._line([corners[a], corners[b]], { width: 1.5, opacity: 0.55 })
    sides.forEach(({ axis }, i) => {
      const edge = (at) => { const near = at.reduce((best, p, k) => (p.away < at[best].away ? k : best), 0); return [at[near], at[near ^ OTHER_END[axis]]] }
      this._follow(this._el('path', { fill: 'none', stroke: TONE, 'stroke-width': 3 }), corners, (node, at) => { const [a, b] = edge(at); put(node, { d: `M${a.x},${a.y}L${b.x},${b.y}` }) })
      this._follow(this._number(i + 1), corners, (node, at) => { const [a, b] = edge(at); put(node, { transform: `translate(${(a.x + b.x) / 2},${(a.y + b.y) / 2})` }) })
    })
    const left = 30 + HAND.jaw, right = left + HAND.across, middle = (left + right) / 2, top = 28, under = top + sides.length * HAND.row
    const width = Math.max(right + HAND.jaw + 8 + Math.max(...words.sides.map(w => w.length)) * LETTER + 6, ...[words.title, words.fit, words.deep].map(w => 18 + w.length * LETTER))
    this._plate = { width, height: under + 2 * CYCLE.row + 8 }
    const inset = this._inset(words.title, width, this._plate.height, null)
    // The scale is the part's, so that a wider hand is seen to open.
    const scale = HAND.across / (HAND.spare * (Math.max(...sides.map(s => s.width)) + clearance)), jaws = Math.min(opening * scale, HAND.across)
    const bar = (wide, y, attributes) => this._el('rect', { x: middle - wide / 2, y: y + 4, width: wide, height: 12, ...attributes }, inset)
    /** @type {number[][]} */
    const tooWide = []
    sides.forEach(({ width: mm, fits }, i) => {
      const y = top + i * HAND.row, asked = (mm + clearance) * scale, over = Math.max(0, asked - jaws) / 2
      put(this._number(i + 1, inset), { transform: `translate(14,${y + 10})` })
      bar(asked, y, { fill: TONE, opacity: 0.35 })
      bar(mm * scale, y, { fill: TONE })
      if (over) tooWide.push([y + 4, Math.max(over, HAND.seen)])
      this._text(words.sides[i], right + HAND.jaw + 8, y + 14, fits ? COLOR.textPrimary : COLOR.cautionTone, inset)
    })
    for (const x of [middle - jaws / 2 - HAND.jaw, middle + jaws / 2]) this._el('rect', { x, y: top - 2, width: HAND.jaw, height: sides.length * HAND.row, fill: COLOR.textPrimary, 'data-jaw': '' }, inset)
    // Over the jaws: a millimetre too much would be lost under them.
    for (const [y, over] of tooWide) for (const x of [middle - jaws / 2 - over, middle + jaws / 2]) this._el('rect', { x, y, width: over, height: 12, fill: COLOR.cautionTone, 'data-too-wide': '' }, inset)
    if (least) this._el('path', { d: [-1, 1].map(s => `M${middle + s * least * scale / 2},${top - 2}v${sides.length * HAND.row}`).join(''), stroke: COLOR.textPrimary, 'stroke-width': 1, 'stroke-dasharray': '3 3' }, inset)
    const none = !sides.some(s => s.fits), tone = (no) => (no ? COLOR.cautionTone : COLOR.textPrimary)
    this._text(words.fit, 10, under + 13, tone(none), inset)
    this._text(words.deep, 10, under + 13 + CYCLE.row, tone(status === 'fail' && !none && depth), inset)
  }

  /** How much of its limit each joint is asked for, against one line that is all of it; on the way of the hand, where it is the most. */
  _joints(picture) {
    const { joints, tightest, ways, status } = picture, words = jointWords(picture), over = status === 'fail', tone = over ? COLOR.cautionTone : TONE
    this._points = ways.flatMap(w => w.points).map(vec)
    for (const { points, tight } of [...ways].sort((a, b) => Number(a.tight) - Number(b.tight))) this._line(points.map(vec), tight ? { width: 4, color: tone } : { width: 2, opacity: 0.55 })
    this._mark(vec(tightest.at), words.spot, tone, over ? COLOR.cautionTone : COLOR.textPrimary, { 'data-tightest': '' })
    const left = 32, top = 28, under = top + joints.length * LOAD.row, width = Math.max(left + LOAD.all + LOAD.past + 6 + 6 * LETTER + 4, 18 + LOAD.letters * LETTER, 18 + words.title.length * LETTER)
    this._plate = { width, height: under + 2 * LOAD.row + 8 }
    const inset = this._inset(words.title, width, this._plate.height, null)
    joints.forEach(({ share }, i) => {
      const y = top + i * LOAD.row, no = share > 1 + 1e-9, long = share * LOAD.all
      this._text(`J${i + 1}`, 10, y + 11, COLOR.textPrimary, inset)
      this._el('rect', { x: left, y: y + 2, width: Math.max(1, Math.min(long, LOAD.all)), height: 10, fill: TONE }, inset)
      if (no) this._el('rect', { x: left + LOAD.all, y: y + 2, width: clamp(long - LOAD.all, HAND.seen, LOAD.past), height: 10, fill: COLOR.cautionTone, 'data-over': `J${i + 1}` }, inset)
      this._text(words.joints[i], left + LOAD.all + LOAD.past + 6, y + 11, no ? COLOR.cautionTone : COLOR.textPrimary, inset)
    })
    this._el('path', { d: `M${left + LOAD.all},${top - 3}V${under}`, stroke: COLOR.textPrimary, 'stroke-width': 1.5, 'stroke-dasharray': '4 3' }, inset)
    this._text(words.most, 10, under + 14, over ? COLOR.cautionTone : COLOR.textPrimary, inset)
    this._text(words.why, 10, under + 14 + LOAD.row, over && tightest.near ? COLOR.cautionTone : COLOR.textPrimary, inset)
  }

  /** How many ways to hold the part end how, and one the arm cannot do: as far as it gets drawn whole, the rest of the straight way dashed. */
  _holds(picture) {
    const { ways, ends, stuck, touch, shown, part } = picture, words = holdWords(picture)
    this._points = part.position ? cornersOf(part) ?? [vec(part.position)] : []
    if (stuck) {
      const tip = vec(stuck.tip), on = (/** @type {number} */ far) => tip.clone().addScaledVector(vec(stuck.away), far), stop = on(stuck.along ?? 0)
      if (stuck.along) this._line([tip, stop], { width: 4 })
      if (stuck.of) this._line([stop, on(stuck.of)], { width: 3, dash: '7 5', color: COLOR.cautionTone })
      this._points = [...this._points, tip, on(stuck.of ?? 0)]
      this._mark(stop, words.spot, COLOR.cautionTone, COLOR.cautionTone, { 'data-stuck': stuck.why })
    }
    if (touch) {
      const place = vec(touch.place)
      this._points = [...this._points, place]
      this._mark(place, words.spot, COLOR.cautionTone, COLOR.cautionTone, { 'data-touch': '' })
    }
    const left = 10 + HOLDS.name * LETTER + 6, top = 28, width = Math.max(left + HOLDS.all + 6 + HOLDS.count * LETTER + HOLDS.ring + 4, 18 + HOLDS.letters * LETTER)
    this._plate = { width, height: top + (ends.length + 1) * HOLDS.row + 10 }
    const inset = this._inset(words.title, width, this._plate.height, null)
    ends.forEach(({ end, ways: n }, i) => {
      const y = top + i * HOLDS.row, no = end !== 'works'
      this._text(words.ends[i], 10, y + 11, n ? COLOR.textPrimary : COLOR.textSecondary, inset)
      if (n) this._el('rect', { x: left, y: y + 2, width: Math.max(2, n / ways * HOLDS.all), height: 10, fill: no ? COLOR.cautionTone : TONE, 'data-end': end }, inset)
      this._text(String(n), left + HOLDS.all + 6, y + 11, n ? COLOR.textPrimary : COLOR.textSecondary, inset)
      if (end === shown) this._ring(left + HOLDS.all + 6 + HOLDS.count * LETTER + 10, y + 7, inset, { 'data-shown': end })
    })
    // Under the list the same ring says what the one in the 3D view is.
    const y = top + ends.length * HOLDS.row + 4
    if (shown) this._ring(15, y + 7, inset)
    this._text(words.under, shown ? 26 : 10, y + 11, COLOR.textPrimary, inset)
  }

  /** The ring of a place in the 3D view, beside the words that are about it. */
  _ring(cx, cy, parent, attributes = {}) { this._el('circle', { cx, cy, r: 5, fill: COLOR.surface, stroke: COLOR.cautionTone, 'stroke-width': 2.5, ...attributes }, parent) }

  /** A ring at a place of the way, with its words beside it where there is room, and never on it. */
  _mark(place, words, tone, color, attributes) {
    const spot = [place], label = this._labels([[words, color]])
    this._follow(this._el('circle', { r: 7, fill: COLOR.surface, stroke: tone, 'stroke-width': 3, ...attributes }), spot, (node, [p]) => put(node, { cx: p.x, cy: p.y }))
    this._follow(label.node, spot, (node, [p], rect) => {
      const { x, y } = labelBeside(p, label, { ...rect, left: 0, top: Math.max(rect.top, plateCorner(rect).y + (this._plate?.height ?? 0)) })
      put(node, { transform: `translate(${x},${y})` })
    })
  }

  /** A number in a circle, about its middle. */
  _number(n, parent = this._svg) {
    const node = this._el('g', {}, parent)
    this._el('circle', { r: 8, fill: COLOR.surface, stroke: TONE, 'stroke-width': 1.5 }, node)
    this._text(String(n), -LETTER / 2, 4, COLOR.textPrimary, node)
    return node
  }

  /** A plate for what is drawn larger than it is, with a line to where it is (`at`), or for a list about more than one place (null). Draw into what it returns. */
  _inset(title, width, height, at) {
    const leader = at && this._el('path', { fill: 'none', stroke: TONE, 'stroke-width': 1.5 })
    const spot = at && this._el('circle', { r: 7, fill: 'none', stroke: TONE, 'stroke-width': 3 })
    const inset = this._el('g', {})
    this._el('rect', { width, height, rx: 6, fill: rgba(COLOR.surface, 0.92), stroke: TONE, 'stroke-width': 1.5 }, inset)
    this._text(title, 10, 16, COLOR.textPrimary, inset)
    if (at) this._follow(leader, at, (node, [p], rect) => { const { x, y } = plateCorner(rect); put(node, { d: `M${x + width / 2},${y + height}L${p.x},${p.y}` }) })
    if (at) this._follow(spot, at, (node, [p]) => put(node, { cx: p.x, cy: p.y }))
    this._follow(inset, at ?? [], (node, _, rect) => { const { x, y } = plateCorner(rect); put(node, { transform: `translate(${x},${y})` }) })
    return inset
  }

  _line(points, { width, opacity = 1, dash = null, color = TONE }) {
    this._follow(this._el('path', { fill: 'none', stroke: color, 'stroke-width': width, opacity, 'stroke-linejoin': 'round', ...(dash ? { 'stroke-dasharray': dash } : {}) }), points,
      (node, at) => put(node, { d: `M${at.map(p => `${p.x},${p.y}`).join('L')}` }))
  }

  /** Lines of words on one plate. */
  _labels(rows) {
    const node = this._el('g', {}), height = rows.length * 18 + 6, width = Math.max(...rows.map(([words]) => words.length)) * LETTER + 14
    this._el('rect', { width, height, rx: 4, fill: rgba(COLOR.surface, 0.88), stroke: TONE }, node)
    rows.forEach(([words, color], i) => this._text(words, 7, 17 + i * 18, color, node))
    return { node, width, height }
  }

  _text(words, x, y, color, parent) {
    this._el('text', { x, y, fill: color, 'font-size': 12, 'font-family': 'monospace' }, parent).textContent = words
  }

  _el(name, attributes, parent = this._svg) {
    const node = document.createElementNS(SVG, name)
    put(node, attributes)
    parent.appendChild(node)
    return node
  }

  _follow(node, points, place) { this._following.push({ node, points, place }) }

  /**
   * Keeps it on the world; call once per frame.
   * @param {THREE.Camera} camera
   * @param {THREE.WebGLRenderer} renderer
   * @param {{left: number, top: number, right: number, bottom: number}} rect  the part of the canvas no panel covers
   */
  tick(camera, renderer, rect) {
    const canvas = renderer.domElement.getBoundingClientRect()
    this._svg.style.display = 'block'
    for (const { node, points, place } of this._following) {
      const at = (typeof points === 'function' ? points() : points).map(p => {
        const ndc = p.clone().project(camera)
        return { x: (ndc.x + 1) / 2 * canvas.width + canvas.left, y: (1 - ndc.y) / 2 * canvas.height + canvas.top, hidden: ndc.z > 1, away: ndc.z }
      })
      const hidden = (at.length === 0 && typeof points === 'function') || at.some(p => p.hidden)
      node.style.display = hidden ? 'none' : ''
      if (!hidden) place(node, at, rect)
    }
  }

  _clear() {
    this._svg.replaceChildren()
    this._following = []
    this._points = []
    this._plate = null
  }

  dispose() {
    this._clear()
    this._svg.remove()
  }
}

/** Where a plate stands: top left in what no panel covers, and under the checks' card where that stands there. */
const plateCorner = (rect) => ({ x: Math.max(4, rect.left - 16), y: Math.max(rect.top - 16, (document.querySelector('[data-checks-hud]')?.getBoundingClientRect().bottom ?? 0) + 6) })
const put = (node, attributes) => { for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value)) }
const clamp = (x, least, most) => Math.min(Math.max(x, least), Math.max(least, most))
