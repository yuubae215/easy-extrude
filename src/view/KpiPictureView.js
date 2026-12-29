// @ts-nocheck — Three.js object access, as the sibling views.
/**
 * KpiPictureView — a KPI's picture on the 3D view (ADR-226): the camera's rays, what it sees at the
 * part with its width and the width that is needed; or one millimetre of the part magnified, with the
 * camera's pixels in it; or an outline around the things the KPI's values place.
 *
 * It is drawn on the page over the canvas, from points of the world: a line of the 3D view is one pixel
 * wide, which is lost on a phone, and a measure has to be read through what stands in front of it.
 *
 * Tier: Fact (原則 #30) — it stands still. Sole owner: `KpiPictureController` (原則 #4 / #9).
 */
import * as THREE from 'three'
import { COLOR, rgba } from '../theme/tokens.js'
import { pictureLabels } from './KpiPictureWords.js'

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

/** How much of the cell is shown around things that are pointed at, mm: a frame alone has no size, and close up the view stands inside the bench. */
const AROUND_THINGS = 450

const vec = (p) => new THREE.Vector3(p.x, p.y, p.z)
const BOX_EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]]

/** The corners of a thing, or null where it is only a point. */
const cornersOf = ({ position, rotation, size }) => size && [-1, 1].flatMap(x => [-1, 1].flatMap(y => [-1, 1].map(z =>
  new THREE.Vector3(x * size.x / 2, y * size.y / 2, z * size.z / 2).applyQuaternion(new THREE.Quaternion(rotation.x, rotation.y, rotation.z, rotation.w)).add(vec(position)))))

export class KpiPictureView {
  /** @param {HTMLElement} container */
  constructor(container) {
    this._svg = document.createElementNS(SVG, 'svg')
    Object.assign(this._svg.style, { position: 'fixed', inset: '0', width: '100%', height: '100%', pointerEvents: 'none', zIndex: '49', display: 'none' })
    container.appendChild(this._svg)
    /** @type {{node: SVGElement, points: THREE.Vector3[]|(() => THREE.Vector3[]), place: (node: SVGElement, at: {x: number, y: number}[], rect: object) => void}[]} what follows the world, each frame */
    this._following = []
    /** @type {THREE.Vector3[]} */
    this._points = []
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
    else if (picture.kind !== 'none') this._camera(picture)
  }

  /** What has to be on screen for the picture to be read. */
  points() { return this._points }

  /** And how much around it at least, mm. */
  around() { return this._svg.dataset.kpiPicture === 'things' ? AROUND_THINGS : 0 }

  _things(things, standsOnScreen) {
    for (const thing of things) {
      const corners = thing.position && cornersOf(thing)
      if (corners) {
        this._points.push(...corners)
        for (const [a, b] of BOX_EDGES) this._line([corners[a], corners[b]], { width: 2.5 })
        continue
      }
      const stands = () => [thing.position ?? standsOnScreen(thing.ref)].filter(Boolean).map(vec)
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
    const leader = this._el('path', { fill: 'none', stroke: TONE, 'stroke-width': 1.5 })
    const spot = this._el('circle', { r: 7, fill: 'none', stroke: TONE, 'stroke-width': 3 })
    const inset = this._el('g', {})
    const squares = [[measured, has, TONE], ...(needed ? [[needed.value, needs, neededTone({ status })]] : [])]
    const pad = 10, step = Math.max(MM_PX, ...squares.map(([, words]) => words.length * LETTER)) + 14, width = squares.length * step - 14 + 2 * pad, height = MM_PX + 52
    this._el('rect', { width, height, rx: 6, fill: rgba(COLOR.surface, 0.92), stroke: TONE, 'stroke-width': 1.5 }, inset)
    this._text('1 mm of the part', pad, 16, COLOR.textPrimary, inset)
    squares.forEach(([cells, words, color], i) => {
      const x = pad + i * step, y = 24, lines = [`M${x},${y}h${MM_PX}v${MM_PX}h${-MM_PX}z`]
      if (cells <= MOST_CELLS) for (let k = 1; k < cells - 1e-6; k++) lines.push(`M${x + k * MM_PX / cells},${y}v${MM_PX}M${x},${y + k * MM_PX / cells}h${MM_PX}`)
      this._el('path', { d: lines.join(''), fill: 'none', stroke: color, 'stroke-width': 1 }, inset)
      this._text(words, x, y + MM_PX + 16, color, inset)
    })
    // Top left in what no panel covers, and under the checks' card where that stands there.
    const corner = (rect) => ({ x: Math.max(4, rect.left - 16), y: Math.max(rect.top - 16, (document.querySelector('[data-checks-hud]')?.getBoundingClientRect().bottom ?? 0) + 6) })
    this._follow(leader, [at], (node, [p], rect) => { const { x, y } = corner(rect); put(node, { d: `M${x + width / 2},${y + height}L${p.x},${p.y}` }) })
    this._follow(spot, [at], (node, [p]) => put(node, { cx: p.x, cy: p.y }))
    this._follow(inset, [at], (node, _, rect) => { const { x, y } = corner(rect); put(node, { transform: `translate(${x},${y})` }) })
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
        return { x: (ndc.x + 1) / 2 * canvas.width + canvas.left, y: (1 - ndc.y) / 2 * canvas.height + canvas.top, hidden: ndc.z > 1 }
      })
      const hidden = at.length === 0 || at.some(p => p.hidden)
      node.style.display = hidden ? 'none' : ''
      if (!hidden) place(node, at, rect)
    }
  }

  _clear() {
    this._svg.replaceChildren()
    this._following = []
    this._points = []
  }

  dispose() {
    this._clear()
    this._svg.remove()
  }
}

const put = (node, attributes) => { for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value)) }
const clamp = (x, least, most) => Math.min(Math.max(x, least), Math.max(least, most))
