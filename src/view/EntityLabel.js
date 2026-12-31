// @ts-nocheck — Three.js / DOM access patterns; not yet fully annotated.
/**
 * EntityLabel — shared floating HTML label for 3D entities (ADR-070 決定1).
 *
 * Extracted from CoordinateFrameView's label mechanism (div creation, NDC
 * projection, per-frame update, jitter-suppression caches) so that MeshView
 * and ImportedMeshView can carry the same name/class label without a second
 * implementation (核 §1.1 — one label mechanism, three consumers).
 *
 * Ownership contract (PHILOSOPHY #4 — every visual flag has one owner):
 *   - textContent is written ONLY through setText()
 *   - the accent bar colour ONLY through setAccent()
 *   - desired visibility ONLY through setWanted()
 *   - the screen transform ONLY through `_writeTransform()`, which composes
 *     the position (updatePosition), the shift that keeps it clear of the others
 *     (placeEntityLabels) and the highlight scale (setHighlighted).
 *     Before ADR-166 M3b, setHighlighted wrote `transform: scale(…)` itself and
 *     erased the position: a highlighted label jumped to the screen corner and
 *     stayed there while the camera was still (the dead-zone filter skips the
 *     rewrite). Two writers of one property — PHILOSOPHY #4.
 * Consumers compose these from their own single owner method (e.g.
 * MeshView._syncLabel) — never poke the DOM element directly.
 *
 * Sizing (PHILOSOPHY #27): the label is a screen-space DOM element (constant
 * pixel size) anchored to a projected world point — there is no world-unit
 * constant to collapse at mm scale or balloon when zooming out.
 *
 * HTML overlay rule (CODE_CONTRACTS §1): callers pass `SceneView.activeCamera`
 * to updatePosition() so ortho mode projects correctly.
 */
import { Z, COLOR, DURATION, EASING, rgba } from '../theme/tokens.js'
import { placeNames } from './LabelPlaces.js'

const BG_DEFAULT     = 'rgba(18,22,36,0.82)'
const FG_DEFAULT     = '#b8c4d8'
const ACCENT_DEFAULT = COLOR.accent
const BG_HIGHLIGHT   = rgba(COLOR.accent, 0.88)
const ACCENT_HL      = COLOR.accent
const HIGHLIGHT_SCALE = 1.18
/** Where a label stands from the point it names, on the screen. */
const FROM_POINT = { x: 6, y: -16 }

/** Every label there is, in the order they were made. @type {Set<EntityLabel>} */
const labels = new Set()

/**
 * Keep the labels on the screen clear of each other and of what stands on it.
 * Call once per frame, after every `updatePosition()`.
 * @param {import('./LabelPlaces.js').Box[]} fixed
 * @param {{left:number, top:number, right:number, bottom:number}} view  the part of the screen no panel covers
 */
export function placeEntityLabels(fixed, view) {
  const shown = [...labels].filter(l => l._shown && l._lblX !== null)
  const places = placeNames(shown.map(l => l._asName()), fixed, view)
  shown.forEach((l, i) => l._setPlace(places[i]))
}

export class EntityLabel {
  /**
   * @param {import('three').WebGLRenderer} renderer  Canvas bounds source.
   * @param {HTMLElement} container                   DOM parent for the label.
   * @param {{ accent?: string }} [opts]
   */
  constructor(renderer, container, { accent = ACCENT_DEFAULT } = {}) {
    this._renderer = renderer
    this._accent   = accent
    this._wanted   = false

    // Position cache: avoid redundant style writes and prevent mobile jitter
    // caused by per-frame getBoundingClientRect() variation during viewport
    // animations (moved verbatim from CoordinateFrameView).
    this._lblX        = null   // last rendered pixel X (integer)
    this._lblY        = null   // last rendered pixel Y (integer)
    this._lastRawX    = 0      // raw screen X at last write (pre-rounding)
    this._lastRawY    = 0      // raw screen Y at last write (pre-rounding)
    this._cachedRect  = null   // cached canvas bounding rect
    this._cachedRectW = 0      // canvas clientWidth at cache time
    this._cachedRectH = 0      // canvas clientHeight at cache time
    this._scale       = 1      // highlight scale — composed into the transform, never written alone
    this._shown       = false  // on the screen now
    this._slot        = 0      // which spot it stands on (LabelPlaces); 0 = its own
    this._shift       = { x: 0, y: 0 }   // from its own spot to that one, in pixels
    /** @type {{w:number, h:number}|null} measured only when the text changes: asking every frame would lay the page out every frame */
    this._size        = null

    this._el = document.createElement('div')
    this._el.className = 'ee-entity-label'   // semantic hook (styling/debug); content stays owner-written
    Object.assign(this._el.style, {
      position:        'fixed',
      left:            '0',
      top:             '0',
      pointerEvents:   'none',
      userSelect:      'none',
      fontFamily:      'monospace',
      fontSize:        '10px',
      lineHeight:      '1',
      padding:         '2px 6px',
      borderRadius:    '3px',
      background:      BG_DEFAULT,
      color:           FG_DEFAULT,
      borderLeft:      `2px solid ${accent}`,
      whiteSpace:      'nowrap',
      zIndex:          String(Z.sceneLabel),
      display:         'none',
      transition:      `background ${DURATION.hover}ms ${EASING.fade}, border-color ${DURATION.hover}ms ${EASING.fade}`,
      transformOrigin: 'left center',
      willChange:      'transform',
    })
    container.appendChild(this._el)
    labels.add(this)
  }

  /** Sole writer of the label text. Cheap no-op when unchanged. */
  setText(text) {
    if (!this._el || this._el.textContent === text) return
    this._el.textContent = text
    this._size = null
  }

  /** Sole writer of the accent bar colour (e.g. IFC class colour, ADR-070 決定2-A). */
  setAccent(cssColor) {
    if (!this._el || this._accent === cssColor) return
    this._accent = cssColor
    this._el.style.borderLeftColor = cssColor
  }

  /**
   * Highlight styling for minimap-node hover sync (CoordinateFrameView lineage).
   * @param {boolean} highlighted
   */
  setHighlighted(highlighted) {
    if (!this._el) return
    if (highlighted) {
      Object.assign(this._el.style, {
        background:  BG_HIGHLIGHT,
        borderColor: ACCENT_HL,
        color:       '#fff',
      })
    } else {
      Object.assign(this._el.style, {
        background:  BG_DEFAULT,
        borderColor: this._accent,
        color:       FG_DEFAULT,
      })
    }
    this._scale = highlighted ? HIGHLIGHT_SCALE : 1
    this._writeTransform()
  }

  /**
   * Sole writer of `style.transform`: the last projected position composed
   * with the shift and the highlight scale. Nothing to write before the first projection.
   */
  _writeTransform() {
    if (!this._el || this._lblX === null) return
    const at = `translate3d(${this._lblX + this._shift.x}px,${this._lblY + this._shift.y}px,0)`
    this._el.style.transform = this._scale === 1 ? at : `${at} scale(${this._scale})`
  }

  /** What `placeNames` asks of a label: the box it is drawn in on its own spot (it grows from its left middle). */
  _asName() {
    this._size ??= { w: this._el.offsetWidth, h: this._el.offsetHeight }
    const w = this._size.w * this._scale, h = this._size.h * this._scale
    return {
      box:   { x: this._lblX, y: this._lblY - (h - this._size.h) / 2, w, h },
      point: { x: this._lblX - FROM_POINT.x, y: this._lblY - FROM_POINT.y },
      first: this._scale !== 1,
      slot:  this._slot,
    }
  }

  /** Sole writer of the shift. @param {{slot:number, shift:{x:number, y:number}}} place */
  _setPlace({ slot, shift }) {
    this._slot = slot
    if (shift.x === this._shift.x && shift.y === this._shift.y) return
    this._shift = shift
    this._writeTransform()
  }

  /**
   * Sole writer of the DESIRED visibility. The label may still hide itself
   * when the anchor projects behind the camera (updatePosition).
   * @param {boolean} wanted
   */
  setWanted(wanted) {
    this._wanted = wanted
    if (!wanted) this._setDisplay(false)
  }

  get wanted() { return this._wanted }

  /**
   * Projects `worldPos` to screen space and repositions the label.
   * Call once per animation frame while the owning view is visible.
   * @param {import('three').Camera} camera   Pass `SceneView.activeCamera`.
   * @param {import('three').Vector3} worldPos
   */
  updatePosition(camera, worldPos) {
    if (!this._el || !this._wanted) return

    const ndc = worldPos.clone().project(camera)
    if (ndc.z > 1) { this._setDisplay(false); return }

    // Cache getBoundingClientRect keyed on canvas client size so mobile
    // viewport animations (address-bar show/hide) cannot introduce per-frame
    // rect variation that pushes the rounded position across a 0.5-px boundary.
    const canvas = this._renderer.domElement
    const cw = canvas.clientWidth
    const ch = canvas.clientHeight
    if (!this._cachedRect || cw !== this._cachedRectW || ch !== this._cachedRectH) {
      this._cachedRect  = canvas.getBoundingClientRect()
      this._cachedRectW = cw
      this._cachedRectH = ch
    }
    const rect = this._cachedRect

    const sx = (ndc.x  + 1) / 2 * rect.width  + rect.left
    const sy = (-ndc.y + 1) / 2 * rect.height + rect.top

    // Dead-zone filter: suppress writes when camera drifts < 0.5 px in screen
    // space — OrbitControls inertia straddles rounding boundaries otherwise.
    if (this._lblX !== null &&
        Math.hypot(sx - this._lastRawX, sy - this._lastRawY) < 0.5) {
      this._setDisplay(true)
      return
    }
    this._lastRawX = sx
    this._lastRawY = sy

    const rx = Math.round(sx + FROM_POINT.x)
    const ry = Math.round(sy + FROM_POINT.y)
    this._lblX = rx
    this._lblY = ry
    this._writeTransform()
    this._setDisplay(true)
  }

  /** @param {boolean} show */
  _setDisplay(show) {
    this._shown = show
    if (this._el) this._el.style.display = show ? 'block' : 'none'
  }

  /** Removes the DOM element. Safe to call twice. */
  dispose() {
    labels.delete(this)
    this._el?.remove()
    this._el = null
  }
}
