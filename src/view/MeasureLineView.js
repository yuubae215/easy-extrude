// @ts-nocheck — pre-existing Three.js object-access patterns; not yet fully annotated.
/**
 * MeasureLineView — 1D measurement line renderer (Phase D).
 *
 * Renders:
 *  - A dashed Three.js Line from p1 to p2
 *  - An HTML label at the midpoint showing what the measurement reads (`MeasureWords`)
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
import { axisDifferenceText, axisDifferences, manhattanText, readingText } from './MeasureWords.js'

/** Kept free around what is drawn, so that an end can be seen and taken hold of. */
const CLEAR_PX = 16
/** The header is above this. */
const TOP_PX = 48

/**
 * Where the label goes: beside the middle of the line, at the first place that
 * covers nothing drawn; above or below everything when there is none.
 * @param {{x:number,y:number}[][]} lines  what is drawn, on the screen; the measured line comes first
 * @param {{w:number,h:number}} size       of the label
 * @param {number} width                   of the screen
 * @returns {{x:number,y:number}} its top left corner
 */
export function labelPlace(lines, { w, h }, width) {
  const [[a, b]] = lines
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
  const inside = (x) => Math.max(4, Math.min(width - w - 4, x))
  // Of the line itself only the ends matter: the label may lie on its middle.
  const points = [a, b, ...lines.slice(1).flatMap(([p, q]) => [0, 0.25, 0.5, 0.75, 1].map(t => ({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t })))]
  const ys = points.map(p => p.y)
  const rows = [mid.y - 10, mid.y - h - 8, mid.y + 8]
  const above = { x: inside(mid.x - w / 2), y: Math.min(...ys) - h - CLEAR_PX }
  const below = { x: above.x, y: Math.max(...ys) + CLEAR_PX }
  const covers = ({ x, y }, p) =>
    p.x > x - CLEAR_PX && p.x < x + w + CLEAR_PX && p.y > y - CLEAR_PX && p.y < y + h + CLEAR_PX
  return [
    ...rows.map(y => ({ x: inside(mid.x + 8), y })),
    ...rows.map(y => ({ x: inside(mid.x - w - 8), y })),
    above,
  ].find(place => place.y >= TOP_PX && !points.some(p => covers(place, p))) ?? below
}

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

    // ── Internal state ─────────────────────────────────────────────────────
    /** @type {THREE.Vector3} */
    this._p1 = new THREE.Vector3()
    /** @type {THREE.Vector3} */
    this._p2 = new THREE.Vector3()
    /** @type {import('../domain/measurement.js').Reading|null}  what is shown */
    this._reading  = null
    this._selected = false
    /** How the measuring tool shows its own line; a kept line has the defaults. */
    this._style = { ends: true, details: false, label: true }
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
   * Projects midpoint to screen and updates label position + text.
   * Must be called once per frame (from AppController._animate) while the
   * measure line is visible, so the label tracks camera movement.
   */
  updateLabelPosition() {
    if (!this._line.visible) return
    this._updateLabel(this._p1, this._p2)
    this._scaleDots()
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
    if (!this._reading || !this._line.visible || !this._style.label) { this._label.style.display = 'none'; return }
    const mid  = p1.clone().add(p2).multiplyScalar(0.5)

    // Project to NDC then to screen pixels
    const ndc = mid.clone().project(this._camera)
    const canvas = this._renderer.domElement
    const rect   = canvas.getBoundingClientRect()
    const onScreen = (p) => {
      const q = p.clone().project(this._camera)
      return { x: (q.x + 1) / 2 * rect.width + rect.left, y: (1 - q.y) / 2 * rect.height + rect.top }
    }

    // Hide label if behind camera
    if (ndc.z > 1) {
      this._label.style.display = 'none'
      return
    }

    const text = this._labelText()
    this._label.style.display = 'block'
    if (this._label.textContent !== text) {
      this._writeLabel(text)
      this._labelSize = null
    }
    // Measured only when the words change: asking every frame would lay the page out every frame.
    this._labelSize ??= { w: this._label.offsetWidth, h: this._label.offsetHeight }
    const drawn = [[p1, p2], ...(this._detailed ? axisLegs(p1, p2).map(({ from, to }) => [from, to]) : [])]
    const { x, y } = labelPlace(drawn.map(ends => ends.map(onScreen)), this._labelSize, rect.right)
    this._label.style.left = `${Math.round(x)}px`
    this._label.style.top  = `${Math.round(y)}px`
  }

  /** The answer; a selected distance also says how far along each axis, and their sum. */
  _labelText() {
    const text = readingText(this._reading)
    if (!this._detailed) return text
    return [text, axisDifferenceText(this._p1, this._p2), manhattanText(this._p1, this._p2)].join('\n')
  }

  /** Whether the axes are told too: a distance that is being measured, or a kept one that is selected. */
  get _detailed() { return this._style.details || (this._selected && this._saysAxes) }

  /** Writes the label; each axis is in the colour of its leg. */
  _writeLabel(text) {
    if (!this._detailed) { this._label.textContent = text; return }
    const [first, , last] = text.split('\n')
    const axes = axisDifferences(this._p1, this._p2).flatMap(({ axis, text: words }, i) => {
      const span = document.createElement('span')
      span.textContent = words
      // Lifted towards white: the axis blue alone is too dark to read at this size.
      span.style.color = `color-mix(in srgb, ${AXIS_COLOR[axis]} 60%, ${COLOR.textPrimary})`
      return i === 0 ? [span] : [' · ', span]
    })
    this._label.replaceChildren(`${first}\n`, ...axes, `\n${last}`)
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
    this._label.style.display = visible ? 'block' : 'none'
    this._syncPath()
  }

  /**
   * @param {{ ends: boolean, details: boolean, label: boolean }} style
   *   `ends`: the balls at the ends · `details`: the lines a selected distance has · `label`: any words at all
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
    this._label.remove()
  }
}
