// @ts-nocheck — pre-existing Three.js object-access patterns; not yet fully annotated.
/**
 * MeasureLineView — 1D measurement line renderer (Phase D).
 *
 * Renders:
 *  - A dashed Three.js Line from p1 to p2
 *  - An HTML label at the midpoint showing what the measurement reads (`MeasureWords`)
 *  - The way along the axes with its number on each leg, for a distance shown with its details
 *  - What each end is on (`setPoints`), beside it: a corner, the centre of a circle
 *  - A thin line on to a measured face that does not lie across from the other
 *  - A BoxHelper for selection highlight (reuses BoxHelper convention from MeshView)
 *
 * Exposes the minimal interface expected by AppController / SceneService:
 *   setVisible(v), setObjectSelected(v), dispose(scene)
 *   + edit-mode no-ops to keep setMode() safe.
 *
 * Note: the `cuboid` property alias is intentionally absent — MeasureLine
 * objects are excluded from raycasting in AppController._hitAnyObject().
 */
import * as THREE from 'three'
import { COLOR, hexNumber } from '../theme/tokens.js'
import { axisLegs, distanceReading } from '../domain/measurement.js'
import { AXIS_COLOR, AxisPathView } from './AxisPathView.js'
import { axisDifferences, manhattanText, pointText, readingText } from './MeasureWords.js'

/** Kept free around what is drawn, so that an end can be seen and taken hold of. */
const CLEAR_PX = 16
/** The header is above this. */
const TOP_PX = 48
/** A leg must show at least this much, or its number would seem to belong to nothing. */
const MIN_LEG_PX = 16
/** Half the size of an end's dot, with its rim. */
const END_PX = 8

/** @typedef {{x:number,y:number,w:number,h:number}} Box  top left corner and size, in screen pixels */
/** @typedef {{ at: THREE.Vector3 } & import('../domain/measuredPoint.js').PointOn} MeasuredPoint */
const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

/**
 * Where the label goes: beside the middle of the line, at the first place that
 * covers nothing drawn; above or below everything when there is none.
 * @param {{x:number,y:number}[][]} lines  what is drawn, on the screen; the measured line comes first
 * @param {{w:number,h:number}} size       of the label
 * @param {number} width                   of the screen
 * @param {Box[]} taken                    where the numbers of the legs are already
 * @returns {{x:number,y:number}} its top left corner
 */
export function labelPlace(lines, { w, h }, width, taken = []) {
  const [[a, b]] = lines
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
  const inside = (x) => Math.max(4, Math.min(width - w - 4, x))
  // Of the line itself only the ends matter: the label may lie on its middle.
  const points = [a, b, ...lines.slice(1).flatMap(([p, q]) => [0, 0.25, 0.5, 0.75, 1].map(t => ({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t })))]
  const ys = [...points.map(p => p.y), ...taken.flatMap(t => [t.y, t.y + t.h])]
  const rows = [mid.y - 10, mid.y - h - 8, mid.y + 8]
  const above = { x: inside(mid.x - w / 2), y: Math.min(...ys) - h - CLEAR_PX }
  const below = { x: above.x, y: Math.max(...ys) + CLEAR_PX }
  const covers = ({ x, y }, p) =>
    p.x > x - CLEAR_PX && p.x < x + w + CLEAR_PX && p.y > y - CLEAR_PX && p.y < y + h + CLEAR_PX
  return [
    ...rows.map(y => ({ x: inside(mid.x + 8), y })),
    ...rows.map(y => ({ x: inside(mid.x - w - 8), y })),
    above,
  ].find(place => place.y >= TOP_PX && !points.some(p => covers(place, p)) && !taken.some(t => overlap({ ...place, w, h }, t))) ?? below
}

/**
 * Where the number of each leg goes, as on a drawing: on the middle of its leg,
 * or beside it when the leg is too short on the screen to show on both sides of
 * the number. `null` when there is no room at all; the main label says it then.
 * @param {{x:number,y:number}[][]} legs   from, to on the screen
 * @param {{w:number,h:number}[]} sizes    of the numbers, in the order of the legs
 * @param {{x:number,y:number}[]} ends     of the measured line, never covered
 * @param {number} width                   of the screen
 * @param {Box[]} tags                     where the tags of the ends are already
 * @returns {(Box|null)[]}
 */
export function legPlaces(legs, sizes, ends, width, tags = []) {
  const taken = [...tags]
  const inner = { x: (ends[0].x + ends[1].x) / 2, y: (ends[0].y + ends[1].y) / 2 }
  return legs.map(([a, b], i) => {
    const { w, h } = sizes[i]
    const d = { x: b.x - a.x, y: b.y - a.y }, long = Math.hypot(d.x, d.y)
    // Seen end on, a leg has no place that is its own.
    if (long < MIN_LEG_PX) return null
    const u = { x: d.x / long, y: d.y / long }
    const along  = Math.min(w / Math.max(Math.abs(u.x), 1e-6), h / Math.max(Math.abs(u.y), 1e-6))
    const beside = (Math.abs(u.y) * w + Math.abs(u.x) * h) / 2 + 5
    const at = (t, off) => ({ x: a.x + d.x * t - u.y * off - w / 2, y: a.y + d.y * t + u.x * off - h / 2, w, h })
    const on = long >= along + 2 * MIN_LEG_PX ? [at(0.5, 0), at(0.35, 0), at(0.65, 0)] : []
    // Away from the measured line first, where the number is not on it.
    const outer = d.x * (inner.y - a.y) - d.y * (inner.x - a.x) > 0 ? -beside : beside
    const place = [...on, at(0.5, outer), at(0.5, -outer)].find(box =>
      box.x >= 4 && box.x + w <= width - 4 && box.y >= TOP_PX
      && !ends.some(p => overlap(box, { x: p.x - END_PX, y: p.y - END_PX, w: 2 * END_PX, h: 2 * END_PX }))
      && !taken.some(t => overlap(box, t)))
    if (place) taken.push(place)
    return place ?? null
  })
}

/** The directions a tag is tried in, from straight away from the line and round to both sides. */
const TAG_TURNS = [0, 45, -45, 90, -90, 135, -135, 180].map(d => d * Math.PI / 180)
/** From the middle of the point's dot to the nearest side of its tag. */
const TAG_GAP_PX = 12

/**
 * Where the tag of each measured point goes: beside its point, on the side away
 * from what is drawn, covering no point, no line and no other tag. Where every
 * place covers something, the place away from the line is taken.
 * @param {{x:number,y:number}[]} points
 * @param {{w:number,h:number}[]} sizes
 * @param {{x:number,y:number}[][]} lines  what is drawn, on the screen
 * @param {number} width                   of the screen
 * @returns {Box[]}
 */
export function tagPlaces(points, sizes, lines, width) {
  const drawn = lines.flatMap(([p, q]) => {
    const steps = Math.max(1, Math.ceil(Math.hypot(q.x - p.x, q.y - p.y) / 6))
    return Array.from({ length: steps + 1 }, (_, i) => ({ x: p.x + (q.x - p.x) * i / steps, y: p.y + (q.y - p.y) * i / steps }))
  })
  const middle = { x: points.reduce((s, p) => s + p.x, 0) / points.length, y: points.reduce((s, p) => s + p.y, 0) / points.length }
  const taken = []
  return points.map((p, i) => {
    const { w, h } = sizes[i]
    const away = Math.atan2(p.y - middle.y, p.x - middle.x || (p.y === middle.y ? 1 : 0))
    const places = TAG_TURNS.map((turn) => {
      const u = { x: Math.cos(away + turn), y: Math.sin(away + turn) }
      const box = { x: p.x + u.x * (TAG_GAP_PX + w / 2) - w / 2, y: p.y + u.y * (TAG_GAP_PX + h / 2) - h / 2, w, h }
      return { ...box, x: Math.max(4, Math.min(width - w - 4, box.x)), y: Math.max(TOP_PX, box.y) }
    })
    const covers = (box, q, room) => q.x > box.x - room && q.x < box.x + w + room && q.y > box.y - room && q.y < box.y + h + room
    const clear = places.filter(box => !points.some(q => covers(box, q, END_PX)) && !taken.some(t => overlap(box, t)))
    const place = clear.find(box => !drawn.some(q => covers(box, q, 2))) ?? clear[0] ?? places[0]
    taken.push(place)
    return place
  })
}

/** An axis colour lifted towards white: the blue alone is too dark to read at this size. */
const onDark = (color) => `color-mix(in srgb, ${color} 60%, ${COLOR.textPrimary})`

export class MeasureLineView {
  /**
   * @param {THREE.Scene}   scene       Three.js scene to add objects to
   * @param {HTMLElement}   container   DOM element to append the label to (typically document.body)
   * @param {THREE.Camera}  camera      Camera used to project world→screen for label placement
   * @param {HTMLElement}   renderer    renderer.domElement — used to get canvas bounds
   * @param {boolean}       [saysAxes]  whether a selected line also says X / Y / Z (a distance does)
   */
  constructor(scene, container, camera, renderer, saysAxes = true) {
    this._scene    = scene
    this._container = container
    this._camera   = camera
    this._renderer = renderer
    this._saysAxes = saysAxes

    // ── Line geometry ──────────────────────────────────────────────────────
    this._geo = new THREE.BufferGeometry()
    this._mat = new THREE.LineDashedMaterial({
      color:       hexNumber(COLOR.measure),   // amber — clearly distinct from grid / wireframe
      dashSize:    0.15,
      gapSize:     0.08,
      linewidth:   1,          // only 1 is guaranteed cross-browser
      depthTest:   false,
    })
    this._line = new THREE.Line(this._geo, this._mat)
    this._line.renderOrder = 1
    scene.add(this._line)

    // From the end of a gap on to the face it was measured to (ADR-213).
    this._reachGeo = new THREE.BufferGeometry()
    this._reachMat = new THREE.LineBasicMaterial({
      color: hexNumber(COLOR.measure), transparent: true, opacity: 0.45, depthTest: false,
    })
    this._reach = new THREE.Line(this._reachGeo, this._reachMat)
    this._reach.renderOrder = 1
    this._reach.visible = false
    scene.add(this._reach)

    /** The way along the axes, shown with the details of a distance (ADR-216 D7). */
    this._path = new AxisPathView(scene)

    // ── End-point markers (small spheres) ──────────────────────────────────
    const dotGeo = new THREE.SphereGeometry(0.05, 8, 8)
    // Separate materials per dot so hover colour can be changed independently.
    this._dotMats = [
      new THREE.MeshBasicMaterial({ color: hexNumber(COLOR.measure), depthTest: false }),
      new THREE.MeshBasicMaterial({ color: hexNumber(COLOR.measure), depthTest: false }),
    ]
    this._dot1 = new THREE.Mesh(dotGeo, this._dotMats[0])
    this._dot2 = new THREE.Mesh(dotGeo, this._dotMats[1])
    this._dot1.renderOrder = 1
    this._dot2.renderOrder = 1
    scene.add(this._dot1)
    scene.add(this._dot2)
    this._dotGeo = dotGeo

    // ── BoxHelper for object-selected highlight ────────────────────────────
    // We attach to an invisible helper object whose bounding-box wraps the line.
    this._helperObj = new THREE.Object3D()
    scene.add(this._helperObj)
    this.boxHelper = new THREE.BoxHelper(this._helperObj, hexNumber(COLOR.measure))
    this.boxHelper.visible = false
    scene.add(this.boxHelper)

    // ── HTML distance label ────────────────────────────────────────────────
    this._label = document.createElement('div')
    Object.assign(this._label.style, {
      position:      'fixed',
      pointerEvents: 'none',
      userSelect:    'none',
      background:    'rgba(30, 30, 30, 0.94)',
      color:         COLOR.measure,
      fontSize:      '12px',
      fontFamily:    'monospace',
      padding:       '2px 6px',
      borderRadius:  '3px',
      border:        `1px solid ${COLOR.measure}`,
      whiteSpace:    'pre',
      display:       'none',
      zIndex:        '50',
    })
    container.appendChild(this._label)

    /** The number of each axis, on its leg. */
    this._legLabels = Object.fromEntries(Object.entries(AXIS_COLOR).map(([axis, color]) => {
      const el = document.createElement('div')
      el.dataset.testid = `measure-leg-${axis}`
      Object.assign(el.style, {
        position: 'fixed', pointerEvents: 'none', userSelect: 'none', display: 'none', zIndex: '50', left: '0', top: '0',
        background: 'rgba(30, 30, 30, 0.94)', color: onDark(color),
        fontSize: '12px', lineHeight: '16px', fontFamily: 'monospace', padding: '0 4px', borderRadius: '3px', whiteSpace: 'pre',
      })
      container.appendChild(el)
      return [axis, el]
    }))

    /** What the measured points are on, beside them: two ends, and the one the mouse is on. */
    this._tags = [0, 1, 2].map(() => {
      const el = document.createElement('div')
      el.dataset.testid = 'measure-point'
      Object.assign(el.style, {
        position: 'fixed', pointerEvents: 'none', userSelect: 'none', display: 'none', zIndex: '50', left: '0', top: '0',
        background: 'rgba(30, 30, 30, 0.94)', color: COLOR.textPrimary,
        fontSize: '12px', lineHeight: '16px', fontFamily: 'system-ui, sans-serif', padding: '0 6px', borderRadius: '8px', whiteSpace: 'pre',
      })
      container.appendChild(el)
      return el
    })
    /** @type {MeasuredPoint[]} */
    this._points = []

    // ── Internal state ─────────────────────────────────────────────────────
    /** @type {THREE.Vector3} */
    this._p1 = new THREE.Vector3()
    /** @type {THREE.Vector3} */
    this._p2 = new THREE.Vector3()
    /** @type {import('../domain/measurement.js').Reading|null}  what is shown */
    this._reading  = null
    this._selected = false
    /** How the measuring tool shows its own line; a kept line has the defaults. */
    this._style = { ends: true, details: false, label: true, points: false }
  }

  // ── Geometry update ────────────────────────────────────────────────────────

  /**
   * Shows the distance of two points (an endpoint being dragged, a line being moved).
   * @param {THREE.Vector3} p1
   * @param {THREE.Vector3} p2
   */
  update(p1, p2) { this.show(distanceReading(p1, p2)) }

  /**
   * Shows what a measurement reads: the line, and the answer on its label.
   * @param {import('../domain/measurement.js').Reading} reading
   */
  show(reading) {
    const { p1, p2, reach = null } = reading
    this._reading = reading
    this._p1.copy(p1)
    this._p2.copy(p2)

    const pts = [p1.x, p1.y, p1.z, p2.x, p2.y, p2.z]
    this._geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3))
    this._geo.attributes.position.needsUpdate = true
    this._line.computeLineDistances()     // required for LineDashedMaterial

    this._reach.visible = !!reach && this._line.visible
    if (reach) this._reachGeo.setFromPoints(reach)

    this._dot1.position.copy(p1)
    this._dot2.position.copy(p2)
    this._syncPath()

    // Reposition helper object so BoxHelper wraps the line
    const mid = p1.clone().add(p2).multiplyScalar(0.5)
    this._helperObj.position.copy(mid)
    if (this.boxHelper.visible) this.boxHelper.update()

    this._updateLabel(p1, p2)
  }

  /**
   * Says what the measured points are on. A kept line shows it while it is selected.
   * @param {MeasuredPoint[]} points
   */
  setPoints(points) { this._points = points }

  /**
   * Projects midpoint to screen and updates label position + text.
   * Must be called once per frame (from AppController._animate) while the
   * measure line is visible, so the label tracks camera movement.
   */
  updateLabelPosition() {
    this._updateLabel(this._p1, this._p2)
    if (this._line.visible) this._scaleDots()
  }

  /**
   * Scales endpoint spheres so they appear at a constant screen size (~8 px)
   * regardless of camera distance.  Called every frame from updateLabelPosition().
   */
  _scaleDots() {
    const cam = this._camera
    if (!cam.isPerspectiveCamera) return
    const tanHalfFov = Math.tan((cam.fov * Math.PI) / 360)
    const screenH    = this._renderer.domElement.clientHeight || 1
    const targetPx   = 8   // desired diameter in screen pixels
    for (const dot of [this._dot1, this._dot2]) {
      const d = cam.position.distanceTo(dot.position)
      // world size that covers targetPx pixels at distance d
      const worldSize = (targetPx / screenH) * 2 * d * tanHalfFov
      // base sphere radius is 0.05; scale factor = worldSize / 0.05
      const s = worldSize / 0.05
      dot.scale.setScalar(s)
    }
  }

  _updateLabel(p1, p2) {
    const lined = !!this._reading && this._line.visible
    const points = this._style.points || (lined && this._detailed) ? this._points : []
    if (!this._style.label || !(lined || points.length)) { this._hideWords(); return }
    const canvas = this._renderer.domElement
    const rect   = canvas.getBoundingClientRect()
    const onScreen = (p) => {
      const q = p.clone().project(this._camera)
      return { x: (q.x + 1) / 2 * rect.width + rect.left, y: (1 - q.y) / 2 * rect.height + rect.top }
    }

    // Nothing is written about what is behind the camera.
    const mid = lined ? p1.clone().add(p2).multiplyScalar(0.5) : points[0].at.clone()
    if (mid.project(this._camera).z > 1) {
      this._hideWords()
      return
    }

    const ends = lined ? [p1, p2].map(onScreen) : []
    const legs = lined && this._detailed ? axisLegs(p1, p2) : []
    const legLines = legs.map(({ from, to }) => [from, to].map(onScreen))
    const tags = this._placeTags(points, lined ? [ends, ...legLines] : [], onScreen, rect.right)
    if (!lined) { this._hideWords(this._tags); return }
    const places = this._placeLegLabels(legs, legLines, ends, rect.right, tags)
    const text = this._labelText(legs, legs.filter((_, i) => places[i]).map(l => l.axis))
    this._label.style.display = 'block'
    if (this._label.textContent !== text) {
      this._writeLabel(text)
      this._labelSize = null
    }
    // Measured only when the words change: asking every frame would lay the page out every frame.
    this._labelSize ??= { w: this._label.offsetWidth, h: this._label.offsetHeight }
    const { x, y } = labelPlace([ends, ...legLines], this._labelSize, rect.right, [...tags, ...places.filter(Boolean)])
    this._label.style.left = `${Math.round(x)}px`
    this._label.style.top  = `${Math.round(y)}px`
  }

  /** @param {HTMLElement[]} [but]  what stays */
  _hideWords(but = []) {
    for (const el of [this._label, ...this._tags, ...Object.values(this._legLabels)]) if (!but.includes(el)) el.style.display = 'none'
  }

  /** Puts what each point is on beside it, and returns where. */
  _placeTags(points, lines, onScreen, width) {
    const sizes = this._tags.map((el, i) => {
      el.style.display = points[i] ? 'block' : 'none'
      if (!points[i]) return null
      const text = pointText(points[i])
      if (el.textContent !== text) { el.textContent = text; el._size = null }
      return el._size ??= { w: el.offsetWidth, h: el.offsetHeight }
    })
    if (points.length === 0) return []
    const places = tagPlaces(points.map(p => onScreen(p.at)), sizes, lines, width)
    places.forEach(({ x, y }, i) => { this._tags[i].style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)` })
    return places
  }

  /** Puts each leg's number on it, and returns where; null where there was no room. */
  _placeLegLabels(legs, lines, ends, width, tags) {
    const words = Object.fromEntries(axisDifferences(this._p1, this._p2).map(d => [d.axis, d.text]))
    const sizes = legs.map(({ axis }) => {
      const el = this._legLabels[axis]
      if (el.textContent !== words[axis]) { el.textContent = words[axis]; el._size = null }
      el.style.display = 'block'
      return el._size ??= { w: el.offsetWidth, h: el.offsetHeight }
    })
    const places = legPlaces(lines, sizes, ends, width, tags)
    for (const [axis, el] of Object.entries(this._legLabels)) {
      const place = places[legs.findIndex(l => l.axis === axis)]
      el.style.display = place ? 'block' : 'none'
      if (place) el.style.transform = `translate(${Math.round(place.x)}px, ${Math.round(place.y)}px)`
    }
    return places
  }

  /**
   * The answer. With the details also the axes whose number has no leg to stand
   * on, and the sum when more than one axis makes it.
   */
  _labelText(legs, told) {
    const text = readingText(this._reading)
    if (!this._detailed) return text
    const rest = axisDifferences(this._p1, this._p2).filter(d => d.differs && !told.includes(d.axis)).map(d => d.text).join(' · ')
    return [text, rest, legs.length ? manhattanText(this._p1, this._p2) : ''].filter(Boolean).join('\n')
  }

  /** Whether the axes are told too: a distance that is being measured, or a kept one that is selected. */
  get _detailed() { return this._style.details || (this._selected && this._saysAxes) }

  /** Writes the label: the answer first, what goes with it quieter. */
  _writeLabel(text) {
    const [first, ...rest] = text.split('\n')
    const more = document.createElement('span')
    more.style.color = COLOR.textSecondary
    more.textContent = rest.map(line => `\n${line}`).join('')
    this._label.replaceChildren(first, more)
  }

  _syncPath() {
    if (this._detailed && this._line.visible) this._path.show(this._p1, this._p2)
    else this._path.hide()
  }

  // ── Visual state ───────────────────────────────────────────────────────────

  setVisible(visible) {
    this._line.visible = visible
    this._dot1.visible = visible
    this._dot2.visible = visible
    this._reach.visible = visible && !!this._reading?.reach
    this._hideWords()
    if (visible && this._reading) this._updateLabel(this._p1, this._p2)
    this._syncPath()
  }

  /**
   * @param {{ ends: boolean, details: boolean, label: boolean }} style
   *   `ends`: the balls at the ends · `details`: the lines a selected distance has · `label`: any words at all ·
   *   `points`: what the points are on, also before there is a line
   */
  setStyle(style) {
    this._style = style
    this._dot1.visible = this._dot2.visible = style.ends && this._line.visible
    this._syncPath()
  }

  setObjectSelected(sel) {
    this._selected = sel
    this.boxHelper.visible = sel
    if (sel) this.boxHelper.update()
    this._syncPath()
  }

  // ── Move support ───────────────────────────────────────────────────────────

  /**
   * Called by AppController after move() to refresh the line and label.
   * corners = [p1, p2] — exactly two Vector3s.
   * @param {THREE.Vector3[]} corners
   */
  updateGeometry(corners) {
    if (!corners || corners.length < 2) return
    this.update(corners[0], corners[1])
  }

  /** Refreshes the BoxHelper outline (called by AppController after confirm/cancel grab). */
  updateBoxHelper() {
    if (this.boxHelper.visible) this.boxHelper.update()
  }

  // ── Endpoint hover (1D Edit Mode) ─────────────────────────────────────────

  /**
   * Highlights the endpoint sphere at `index` (0 or 1) to indicate hover.
   * @param {0|1} index
   */
  setEndpointHover(index) {
    this._dotMats[index].color.set(0x69f0ae)   // green — matches 3D vertex hover
  }

  /** Restores both endpoint spheres to the default amber colour. */
  clearEndpointHover() {
    this._dotMats[0].color.set(hexNumber(COLOR.measure))
    this._dotMats[1].color.set(hexNumber(COLOR.measure))
  }

  // ── Edit-mode no-ops (keeps AppController.setMode() safe) ─────────────────

  setFaceHighlight()     {}
  clearExtrusionDisplay() {}
  clearSketchRect()      {}
  clearVertexHover()     {}
  clearEdgeHover()       {}
  clearEditSelection()   {}
  setPickable()          {}
  clearPivotDisplay()    {}
  clearSnapDisplay()     {}
  showSnapCandidates()   {}
  showSnapNearest()      {}
  clearSnapNearest()     {}
  showSnapLocked()       {}
  clearSnapLocked()      {}

  // ── Lifecycle ──────────────────────────────────────────────────────────────

  /**
   * Removes all Three.js objects from the scene and the label from the DOM.
   * @param {THREE.Scene} scene
   */
  dispose(scene) {
    scene.remove(this._line)
    scene.remove(this._reach)
    this._path.dispose()
    this._reachGeo.dispose()
    this._reachMat.dispose()
    scene.remove(this._dot1)
    scene.remove(this._dot2)
    scene.remove(this._helperObj)
    scene.remove(this.boxHelper)
    this._geo.dispose()
    this._mat.dispose()
    this._dotGeo.dispose()
    this._dotMats[0].dispose()
    this._dotMats[1].dispose()
    for (const el of [this._label, ...this._tags, ...Object.values(this._legLabels)]) el.remove()
  }
}
