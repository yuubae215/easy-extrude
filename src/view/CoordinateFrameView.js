// @ts-nocheck — pre-existing Three.js object-access patterns; not yet fully annotated.
/**
 * CoordinateFrameView - Three.js representation of a CoordinateFrame entity.
 *
 * Renders three colour-coded axis lines at the frame origin:
 *   X → red    (+X forward in ROS world frame)
 *   Y → green  (+Y left)
 *   Z → blue   (+Z up)
 *
 * A small white sphere marks the origin point.
 * Arrow heads and text labels have been removed — the TC gizmo (TransformControls)
 * serves as the interactive representation when a frame is selected on mobile.
 *
 * Visibility (ADR-096 — ONE entry, `applyVisibility({visible, dimmed})`):
 *   This view does not decide whether it is drawn. Visibility is composed from
 *   two orthogonal axes — `explicit` (the Outliner eye, persistent) and
 *   `contextual` (selection, transient) — by `SceneService.applyEntityVisibility()`,
 *   the single writer (原則 #4). The former `showFull()` / `showDimmed()` /
 *   `hide()` / `setParentSelected()` quartet WAS that second writer: four public
 *   doors into the same pixels, each reachable without reading the eye, which is
 *   how an entity could be "eye open, nothing drawn". They are gone; `setVisible`
 *   survives only as the lifecycle primitive every mesh view shares (原則 #17),
 *   used when an entity is detached from the scene and the composition can no
 *   longer reach it.
 *
 * setObjectSelected(bool) is layered ON TOP of the visibility state:
 *   true  → origin sphere turns `accent` + scales up (marks the active frame)
 *   false → origin sphere white + normal scale
 * Both the dimming and the sphere FOLLOW their targets in tick(t) (ADR-166
 * M4a — `CueFollowMath`): the switch has a shape instead of a swap.
 *
 * Interface contract:
 *   - No `cuboid` property (returns null) → not raycast-able.
 *   - All methods called via AppController's `_meshView` that don't apply
 *     are implemented as no-ops so that code paths active for MeasureLine /
 *     ImportedMesh still work without a type-guard.
 *
 * @see MENTAL_MODEL.md §1 "CoordinateFrame Depth Rendering and Visibility Policy"
 * @see ADR-018
 */
import * as THREE from 'three'
import { EntityLabel } from './EntityLabel.js'
import { COLOR, hexNumber } from '../theme/tokens.js'
import { frustumCorners } from '../domain/visionCamera.js'
import { prefersReducedMotion, onReducedMotionChange } from '../theme/motion.js'
import { CUE_REST, DIM_CUE, SELECTION_CUE, settledCue, cueLevel, retargetCue } from './CueFollowMath.js'

const AXIS_LENGTH   = 0.5
const AXIS_RADIUS   = 0.015   // ~3% of axis length; matches TC shaft visual weight
const ORIGIN_RADIUS = 0.04

// Opacity levels for chain-visibility modes
const OPACITY_FULL   = 1.0
const OPACITY_DIMMED = 0.30   // context frames (visible but de-emphasised)
const OPACITY_LINE_FULL   = 0.80  // connection line — full
const OPACITY_LINE_DIMMED = 0.28  // connection line — dimmed
const SELECTED_SPHERE_SCALE = 1.6 // origin sphere of the active frame

const WHITE  = new THREE.Color(0xffffff)
const ACCENT = new THREE.Color(hexNumber(COLOR.accent))

// Parent axes ghost constants (ADR-034 §7)
const GHOST_OPACITY   = 0.35
const GHOST_DASH_SIZE = 0.08
const GHOST_GAP_SIZE  = 0.05

// ── Helpers ────────────────────────────────────────────────────────────────

function makeAxisMesh(direction, color) {
  const geo = new THREE.CylinderGeometry(AXIS_RADIUS, AXIS_RADIUS, AXIS_LENGTH, 6, 1, false)
  geo.translate(0, AXIS_LENGTH / 2, 0)   // base at origin, tip at +Y
  const mat = new THREE.MeshBasicMaterial({ color, depthTest: true })
  const mesh = new THREE.Mesh(geo, mat)
  if      (direction === 'x') mesh.rotation.z = -Math.PI / 2
  else if (direction === 'z') mesh.rotation.x =  Math.PI / 2
  return mesh
}

function makeGhostAxisLine(x, y, z, color) {
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, x, y, z], 3))
  const mat = new THREE.LineDashedMaterial({
    color,
    dashSize:    GHOST_DASH_SIZE,
    gapSize:     GHOST_GAP_SIZE,
    depthTest:   false,
    transparent: true,
    opacity:     GHOST_OPACITY,
  })
  const line = new THREE.Line(geo, mat)
  line.renderOrder = 1
  line.computeLineDistances()
  return line
}

/**
 * The line segments of a vision camera's field of view, camera-local in mm: the
 * rectangle the solver judges (`frustumCorners`) and a tick on the image-up edge.
 * One drawing for a camera in the scene and one being tried (`TrialView`).
 * @param {{horizontal: number, vertical: number}} fov  rad
 * @returns {THREE.BufferGeometry|null}  null for a malformed declaration
 */
export function frustumGeometry(fov) {
  const c = frustumCorners(fov)
  if (!c) return null
  const pts = []
  const seg = (a, b) => pts.push(a.x, a.y, a.z, b.x, b.y, b.z)
  const apex = { x: 0, y: 0, z: 0 }
  for (let i = 0; i < 4; i++) { seg(apex, c[i]); seg(c[i], c[(i + 1) % 4]) }
  // Image-up tick: a small triangle standing on the top edge (c[0]–c[1], y = −h).
  const h = Math.abs(c[0].y), z = c[0].z
  const t = Math.min(h, Math.abs(c[0].x)) * 0.3
  seg({ x: -t, y: -h, z }, { x: 0, y: -h - t, z })
  seg({ x: 0, y: -h - t, z }, { x: t, y: -h, z })
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3))
  return geo
}

// ── Class ──────────────────────────────────────────────────────────────────

export class CoordinateFrameView {
  /**
   * @param {THREE.Scene} scene
   * @param {THREE.Camera|null}          [camera]    Required for floating label projection.
   * @param {THREE.WebGLRenderer|null}   [renderer]  Required for floating label projection.
   * @param {HTMLElement|null}           [container] DOM parent for the label element.
   */
  constructor(scene, camera = null, renderer = null, container = null) {
    this._scene    = scene
    // State cues (ADR-166 M4a): `applyVisibility` / `setObjectSelected` set the
    // TARGETS; tick(t) moves what is on screen toward them. Context dimming
    // fades both ways; the active frame's sphere lands like every selection.
    this._dimTarget    = false
    this._dimCue       = CUE_REST
    this._dimLevel     = 0          // the dimming on screen — the connection line reads it
    this._sphereLit    = false
    this._sphereCue    = CUE_REST
    this._xrayOpacity  = null   // last opacity written by _applyXray (skip no-op writes)
    this._reduced      = prefersReducedMotion()
    this._unsubReduced = onReducedMotionChange(r => { this._reduced = r })
    this._camera   = camera
    this._renderer = renderer

    // ── Origin sphere ──────────────────────────────────────────────────────
    const sphereGeo = new THREE.SphereGeometry(ORIGIN_RADIUS, 8, 8)
    const sphereMat = new THREE.MeshBasicMaterial({ color: 0xffffff })
    this._originSphere = new THREE.Mesh(sphereGeo, sphereMat)

    // ── Axis cylinders (RGB, TC-like shaft thickness) ──────────────────────
    this._lineX = makeAxisMesh('x', 0xff4444)
    this._lineY = makeAxisMesh('y', 0x44cc44)
    this._lineZ = makeAxisMesh('z', 0x4488ff)

    // ── Group ──────────────────────────────────────────────────────────────
    this._group = new THREE.Group()
    this._group.add(
      this._originSphere,
      this._lineX, this._lineY, this._lineZ,
    )

    this._group.visible = false  // hidden until explicitly shown

    /**
     * Dashed line from parent CoordinateFrame origin to this frame's origin.
     * Null until showConnection() is called for the first time.
     * @type {THREE.Line|null}
     */
    this._connectionLine = null

    scene.add(this._group)

    /**
     * Lazily created parent axes ghost group (ADR-034 §7).
     * Shows world-aligned dashed axes at the geometry ancestor centroid.
     * Created on first showParentAxesGhost() call; reused on subsequent calls.
     * @type {THREE.Group|null}
     */
    this._ghostGroup = null

    // ── Floating HTML label (shared EntityLabel helper, ADR-070) ──────────
    /** @type {EntityLabel|null} */
    this._label = (camera && renderer && container)
      ? new EntityLabel(renderer, container)
      : null
    this._labelVisible = false   // tracks desired visibility (showFull/showDimmed/hide)

    // Label content inputs — composed by the single owner _syncLabelText()
    // (ADR-070 決定1: name + role glyph + RPY readout when selected).
    this._name        = ''
    this._cfSelected  = false
    /** @type {{r:number,p:number,y:number}|null} last RPY shown (degrees, ZYX) */
    this._rpy         = null
    this._eulerTmp    = new THREE.Euler()
  }

  // ── Required interface ─────────────────────────────────────────────────────

  /** No raycasting surface via cuboid; use group for tap selection instead. */
  get cuboid() { return null }

  /** Exposes the Three.js Group for mobile tap raycasting (_hitAnyCoordinateFrame). */
  get group() { return this._group }

  /** @param {THREE.Vector3} position */
  updatePosition(position) {
    this._group.position.copy(position)
    this._frustum?.position.copy(position)
  }

  /** @param {import('three').Quaternion} quaternion */
  updateRotation(quaternion) {
    this._group.quaternion.copy(quaternion)
    this._frustum?.quaternion.copy(quaternion)
    // Informational label (ADR-070 決定1): keep the RPY readout current while
    // this frame is the active selection. ZYX order = ROS RPY (CODE_CONTRACTS
    // "Euler Angle Convention"); whole degrees — a pose readout, not a caliper.
    if (this._cfSelected && this._label) {
      this._eulerTmp.setFromQuaternion(quaternion, 'ZYX')
      const d = THREE.MathUtils.radToDeg
      const rpy = {
        r: Math.round(d(this._eulerTmp.x)),
        p: Math.round(d(this._eulerTmp.y)),
        y: Math.round(d(this._eulerTmp.z)),
      }
      if (!this._rpy || rpy.r !== this._rpy.r || rpy.p !== this._rpy.p || rpy.y !== this._rpy.y) {
        this._rpy = rpy
        this._syncLabelText()
      }
    }
  }

  /**
   * Lifecycle primitive — the shape every mesh view shares (原則 #17), used
   * when an entity leaves the scene (detach before undo) and the visibility
   * composition can no longer reach it. NOT the eye's route: the eye writes the
   * `explicit` axis and the composition calls `applyVisibility()`.
   * @param {boolean} visible
   */
  setVisible(visible) {
    this.applyVisibility({ visible, dimmed: false })
  }

  // ── Visibility (ADR-096: one entry, called by the composition alone) ───────

  /**
   * Applies the composed visibility. The ONLY method that decides whether these
   * axes are on screen and at what opacity — its single caller is
   * `SceneService.applyEntityVisibility()`, which owns the composition of the
   * `explicit` × `contextual` axes (原則 #4).
   *
   * `dimmed` de-emphasises a frame that is only on screen as context for another
   * frame's selection; it also resets the origin sphere, because a frame that
   * lost the selection must not keep the gold marker of the one that has it.
   *
   * @param {{visible: boolean, dimmed?: boolean}} composed
   */
  applyVisibility({ visible, dimmed = false }) {
    const appearing = visible && !this._group.visible
    this._group.visible = visible
    if (this._frustum) this._frustum.visible = visible
    this._labelVisible  = visible
    this._dimTarget = dimmed
    if (dimmed) {
      // A frame that lost the selection must not keep the marker of the one
      // that has it — the marker leaves at once, not on a fade.
      this._sphereLit = false
      this._sphereCue = CUE_REST
    }
    if (!visible) {
      this._setLabelDisplay(false)
      return
    }
    if (appearing) {
      // A frame coming onto the screen starts AT its level — it does not fade
      // from whatever it was the last time it was drawn. Every other change of
      // target is left to tick(t), which gives it its shape.
      this._dimCue    = settledCue(dimmed ? 1 : 0)
      this._sphereCue = settledCue(this._sphereLit ? 1 : 0)
      this._writeCues(NaN)
    }
  }

  /**
   * Per-frame motion (ADR-166 M4a) — called once per frame by AppController's
   * loop. Moves the context dimming and the active frame's sphere toward their
   * targets.
   * @param {number} t loop clock (seconds)
   */
  tick(t) {
    if (!this._group.visible) return
    this._writeCues(t)
  }

  /**
   * Sole writer of the axes' opacity, the frustum's opacity and the origin
   * sphere's colour and size (原則 #4). A NaN clock lands every cue on its
   * target (`cueLevel`'s malformed-clock rule) — the settled write, used only
   * when a frame appears with its cues already settled.
   * @param {number} t loop clock (seconds)
   */
  _writeCues(t) {
    const r = this._reduced
    this._dimCue    = retargetCue(t, this._dimCue, this._dimTarget, DIM_CUE, r)
    this._sphereCue = retargetCue(t, this._sphereCue, this._sphereLit, SELECTION_CUE, r)
    const d = cueLevel(t, this._dimCue, DIM_CUE, r)
    const s = cueLevel(t, this._sphereCue, SELECTION_CUE, r)
    if (this._frustum) {
      this._frustum.material.opacity = OPACITY_LINE_FULL + (OPACITY_LINE_DIMMED - OPACITY_LINE_FULL) * d
    }
    this._applyXray(OPACITY_FULL + (OPACITY_DIMMED - OPACITY_FULL) * d)
    this._dimLevel = d
    this._writeConnection(d)
    this._originSphere.material.color.lerpColors(WHITE, ACCENT, s)
    this._originSphere.scale.setScalar(1 + (SELECTED_SPHERE_SCALE - 1) * s)
  }

  /**
   * Sole writer of the connection line's opacity (ADR-166 M4d2, 原則 #4) — the
   * same dimming level as the axes.
   * @param {number} d dimming level ∈ [0,1]
   */
  _writeConnection(d) {
    if (!this._connectionLine) return
    this._connectionLine.material.opacity = OPACITY_LINE_FULL + (OPACITY_LINE_DIMMED - OPACITY_LINE_FULL) * d
  }

  // ── Vision camera frustum (ADR-164 D3) ─────────────────────────────────────

  /**
   * Draw (or remove) this frame's vision-camera frustum, frame-local in WORLD
   * units (mm) — a separate object from the axes group, because the axes are
   * scaled to a screen size and the frustum is a fact about the scene. The
   * rectangle the solver judges (`frustumCorners` — ADR-171), with a tick on
   * the image-up edge (optical −Y) so the camera's roll is visible. `null`
   * (not a camera, or no declared fov) removes it — a frustum nobody declared
   * is not drawn.
   *
   * @param {{horizontal: number, vertical: number}|null} fov  rad
   */
  setCameraFrustum(fov) {
    if (this._frustum) {
      this._scene.remove(this._frustum)
      this._frustum.geometry.dispose()
      this._frustum.material.dispose()
      this._frustum = null
    }
    const geo = fov == null ? null : frustumGeometry(fov)
    if (!geo) return
    const mat = new THREE.LineBasicMaterial({ color: hexNumber(COLOR.revealTone), transparent: true, opacity: OPACITY_LINE_FULL })
    this._frustum = new THREE.LineSegments(geo, mat)
    this._frustum.position.copy(this._group.position)
    this._frustum.quaternion.copy(this._group.quaternion)
    this._frustum.visible = this._group.visible
    this._scene.add(this._frustum)
  }

  // ── Floating label ─────────────────────────────────────────────────────────

  /**
   * Updates the label name (e.g. after rename).
   * @param {string} name
   */
  setLabelText(name) {
    this._name = name
    this._syncLabelText()
  }

  /**
   * Highlights the label to signal minimap-node hover sync.
   * @param {boolean} highlighted
   */
  setLabelHighlighted(highlighted) {
    this._label?.setHighlighted(highlighted)
  }

  /**
   * Projects the frame origin to screen space and repositions the HTML label.
   * Must be called once per frame from AppController while the CF is visible.
   * @param {THREE.Camera} camera  Pass `SceneView.activeCamera` (supports ortho mode).
   */
  updateLabelPosition(camera) {
    if (!this._label) return
    this._label.setWanted(this._labelVisible)
    if (this._labelVisible) this._label.updatePosition(camera, this._group.position)
  }

  /** @param {boolean} show */
  _setLabelDisplay(show) {
    this._label?.setWanted(show)
  }

  /**
   * Sole writer of the label content (PHILOSOPHY #4): composes the frame
   * glyph + name, plus the RPY readout while selected (ADR-070 決定1).
   */
  _syncLabelText() {
    if (!this._label) return
    let text = `⌖ ${this._name}`
    if (this._cfSelected && this._rpy) {
      text += `  R${this._rpy.r}° P${this._rpy.p}° Y${this._rpy.y}°`
    }
    this._label.setText(text)
  }

  // ── Selection highlight ────────────────────────────────────────────────────

  /**
   * Highlights the origin sphere to mark this frame as the active selection.
   * Layered on top of the current visibility mode (showFull / showDimmed).
   *   selected = true  → `accent` sphere + scale 1.6×
   *   selected = false → white sphere + scale 1.0
   * The sphere used to be gold (#ffcc00) — a fourth colour for one meaning.
   * ADR-100 G2 put every selection painter on `accent`.
   * Does NOT change visibility or depthTest — those are managed by the
   * visibility methods above.
   * @param {boolean} selected
   */
  setObjectSelected(selected) {
    this._sphereLit = selected   // tick(t) lands the sphere (`SELECTION_CUE`)
    // Label enrichment (ADR-070): the RPY readout appears only while selected —
    // staged disclosure keeps the default label short.
    this._cfSelected = selected
    if (!selected) this._rpy = null
    this._syncLabelText()
  }

  // ── Parent axes ghost (ADR-034 §7) ────────────────────────────────────────

  /**
   * Shows world-aligned dashed axes at the geometry ancestor centroid.
   * Gives orientation context when a CoordinateFrame is the active selection.
   * Lazily creates the ghost group on first call; reuses it on subsequent calls.
   * @param {THREE.Vector3} worldPos  World position of the geometry ancestor centroid.
   */
  showParentAxesGhost(worldPos) {
    if (!this._ghostGroup) {
      this._ghostGroup = new THREE.Group()
      this._ghostGroup.add(
        makeGhostAxisLine(AXIS_LENGTH, 0, 0, 0xff4444),
        makeGhostAxisLine(0, AXIS_LENGTH, 0, 0x44cc44),
        makeGhostAxisLine(0, 0, AXIS_LENGTH, 0x4488ff),
      )
      this._scene.add(this._ghostGroup)
    }
    this._ghostGroup.position.copy(worldPos)
    this._ghostGroup.quaternion.set(0, 0, 0, 1)  // identity — world-aligned always
    this._ghostGroup.visible = true
  }

  /** Hides the parent axes ghost without disposing it. */
  hideParentAxesGhost() {
    if (this._ghostGroup) this._ghostGroup.visible = false
  }

  // ── Parent-child connection line ───────────────────────────────────────────

  /**
   * Shows the dashed connection line from the parent CoordinateFrame origin to
   * this frame's origin.  Lazily creates the Three.js Line on first call.
   *
   * The line's opacity is NOT passed in (ADR-166 M4d2): it reads the frame's own
   * dimming level in `_writeCues`, so it dims with the axes on `DIM_CUE` instead
   * of swapping — the dimming already arrived through `applyVisibility`, and a
   * second argument carrying the same fact was a second source of it (§1.1).
   */
  showConnection() {
    if (!this._connectionLine) this._createConnectionLine()
    this._connectionLine.visible = true
    this._writeConnection(this._dimLevel)   // the level on screen right now
  }

  /** Hides the connection line without disposing it. */
  hideConnection() {
    if (this._connectionLine) this._connectionLine.visible = false
  }

  /**
   * Updates both endpoints of the connection line.
   * Called every animation frame when the parent is also a CoordinateFrame.
   * Safe to call even when the line is invisible.
   * @param {THREE.Vector3} parentWorldPos
   */
  updateConnectionLine(parentWorldPos) {
    if (!this._connectionLine) return
    const attr = this._connectionLine.geometry.attributes.position
    attr.setXYZ(0, parentWorldPos.x, parentWorldPos.y, parentWorldPos.z)
    const p = this._group.position
    attr.setXYZ(1, p.x, p.y, p.z)
    attr.needsUpdate = true
    this._connectionLine.computeLineDistances()
  }

  // ── Lifecycle ──────────────────────────────────────────────────────────────

  /**
   * Releases all Three.js resources and removes the group from the scene.
   * @param {THREE.Scene} scene
   */
  dispose(scene) {
    this._unsubReduced?.()
    this._unsubReduced = null
    this.setCameraFrustum(null)
    scene.remove(this._group)
    this._group.traverse(obj => {
      if (obj.geometry) obj.geometry.dispose()
      if (obj.material) {
        if (Array.isArray(obj.material)) {
          obj.material.forEach(m => m.dispose())
        } else {
          obj.material.dispose()
        }
      }
    })
    if (this._connectionLine) {
      scene.remove(this._connectionLine)
      this._connectionLine.geometry.dispose()
      this._connectionLine.material.dispose()
      this._connectionLine = null
    }
    if (this._ghostGroup) {
      scene.remove(this._ghostGroup)
      this._ghostGroup.traverse(obj => {
        if (obj.geometry) obj.geometry.dispose()
        if (obj.material) obj.material.dispose()
      })
      this._ghostGroup = null
    }
    if (this._label) {
      this._label.dispose()
      this._label = null
    }
  }

  /**
   * Scales the entire frame so the axis length appears at a constant screen
   * pixel size regardless of camera distance.  Call every animation frame.
   * Uses the same perspective-correction formula as MeasureLineView._scaleDots().
   *
   * @param {THREE.PerspectiveCamera} camera
   * @param {THREE.WebGLRenderer} renderer
   * @param {number} [maxWorldSize=Infinity]  Upper bound for the axis world length.
   *   Pass the parent object's bounding radius (× some factor) so the frame never
   *   grows larger than the parent when the user zooms far out.
   */
  updateScale(camera, renderer, maxWorldSize = Infinity) {
    if (!camera.isPerspectiveCamera) return
    const tanHalfFov = Math.tan((camera.fov * Math.PI) / 360)
    const screenH    = renderer.domElement.clientHeight || 1
    const targetPx   = 50   // axis length in screen pixels

    if (this._group.visible) {
      const d       = camera.position.distanceTo(this._group.position)
      let worldSize = (targetPx / screenH) * 2 * d * tanHalfFov
      if (maxWorldSize < Infinity) worldSize = Math.min(worldSize, maxWorldSize)
      this._group.scale.setScalar(worldSize / AXIS_LENGTH)
    }

    // Scale ghost independently from camera distance to ghost position (ADR-034 §7)
    if (this._ghostGroup?.visible) {
      const dg      = camera.position.distanceTo(this._ghostGroup.position)
      const wsGhost = (targetPx / screenH) * 2 * dg * tanHalfFov
      this._ghostGroup.scale.setScalar(wsGhost / AXIS_LENGTH)
    }
  }

  // ── No-op interface (MENTAL_MODEL §1) ────────────────────────────────────
  setFaceHighlight()      {}
  clearExtrusionDisplay() {}
  clearSketchRect()       {}
  clearVertexHover()      {}
  clearEdgeHover()        {}
  clearEditSelection()    {}
  setPickable()           {}
  clearPivotDisplay()     {}
  clearSnapDisplay()      {}
  showSnapCandidates()    {}
  showSnapNearest()       {}
  clearSnapNearest()      {}
  showSnapLocked()        {}
  clearSnapLocked()       {}
  updateGeometry()        {}
  updateBoxHelper()       {}

  // ── Private helpers ───────────────────────────────────────────────────────

  /**
   * Applies X-ray rendering (depthTest: false, renderOrder: 1) and the given
   * opacity to all line and sphere materials.
   * @param {number} opacity  0–1
   */
  _applyXray(opacity) {
    if (opacity === this._xrayOpacity) return
    this._xrayOpacity = opacity
    // Runs every frame while a dim cue is moving: recompile (needsUpdate) only
    // when the program actually changes — the transparent/depthTest flags.
    const transparent = opacity < 1.0
    for (const mat of [this._lineX.material, this._lineY.material, this._lineZ.material, this._originSphere.material]) {
      if (mat.transparent !== transparent || mat.depthTest !== false) mat.needsUpdate = true
      mat.depthTest   = false
      mat.transparent = transparent
      mat.opacity     = opacity
    }
    for (const obj of [this._lineX, this._lineY, this._lineZ, this._originSphere]) obj.renderOrder = 1
  }

  /** Lazily creates the dashed connection line Three.js object. */
  _createConnectionLine() {
    const positions = new Float32Array(6)  // 2 points × 3 coords
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    const mat = new THREE.LineDashedMaterial({
      color:     0xcccccc,
      dashSize:  0.06,
      gapSize:   0.04,
      depthTest: false,
      transparent: true,   // both levels are < 1; `_writeConnection` moves between them
    })
    this._connectionLine = new THREE.Line(geo, mat)
    this._connectionLine.renderOrder = 1
    this._connectionLine.visible     = false
    this._scene.add(this._connectionLine)
  }
}
