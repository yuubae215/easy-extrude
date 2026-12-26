/**
 * SceneView - manages the Three.js scene, renderer, camera, and controls
 *
 * Side effects: DOM manipulation, WebGL initialization, event listener registration.
 */
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { SceneStage } from './SceneStage.js'
import { RobotStageSet } from './RobotStageSet.js'
import { EntityLabel } from './EntityLabel.js'
import { FLANGE_REST_POSE_BY_MODEL } from './robotSkeleton.js'
import { focusPose as computeFocusPose, clipPlanesFor, frustumForDistance, BOOT_VIEW_DIRECTION, BOOT_VIEW_RADIUS } from './CameraMath.js'
import { mm } from '../domain/worldUnits.js'

/**
 * Ground-grid base geometry: a **20 mm** span in 20 cells at scale 1
 * (ADR-138 D1/D2). `_updateGridScale(radius)` multiplies this by a power of ten
 * to suit the scene, so the span is scale-derived at runtime — but the base
 * number is a world-unit length and now says so.
 */
const GRID_BASE_SPAN = mm(20)
const GRID_DIVISIONS = 20
import { orbitControlsTouches } from './CameraGestures.js'
import { COLOR, DURATION, hexNumber } from '../theme/tokens.js'
import { GRID_FADE, shadowFloorRect, shadowTier } from './StageMath.js'
import { ShadowCasterWatch } from './ShadowCasterWatch.js'
import { PictureWatch } from './PictureWatch.js'

/**
 * The projection axis (ADR-103). Two values, cardinality exactly 1 — there is no
 * "no projection". Orthogonal to camera ORIENTATION (owned by the gizmo /
 * OrbitControls) and to the top-level MODE (`SceneModel._selectionMode`): the
 * former Map Mode fused all three, which is why `edit` + top-down was
 * unreachable while `edit ∧ mapMode.active` was representable.
 */
export const PROJECTION = Object.freeze({
  PERSPECTIVE:  'perspective',
  ORTHOGRAPHIC: 'orthographic',
})

export class SceneView {
  constructor() {
    this.renderer = new THREE.WebGLRenderer({ antialias: true })
    this.renderer.setSize(innerWidth, innerHeight)
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
    // Real shadows from the one stage light (ADR-166 M6). Which meshes cast is
    // decided by their owners (bodies in MeshView, the arm in RobotStage);
    // the light and the receiving floor are SceneStage's.
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap
    // Redrawn only when a caster (or the light) moved, changed shape or was
    // shown/hidden — not every frame (ShadowCasterWatch; under software GL the
    // per-frame shadow pass cost ~40% of the frame).
    this.renderer.shadowMap.autoUpdate = false
    this._shadowWatch = new ShadowCasterWatch()
    this._shadowRedraws = 0   // read-only count for e2e (a still scene must not grow it)
    this._drawnObjects = []   // reused each frame — no per-frame allocation
    // A frame is drawn only when the picture may have changed (ADR-166 M7 —
    // PictureWatch), and at least every DURATION.staleCap ms.
    this._pictureWatch = new PictureWatch()
    this._lastDrawnAt = -Infinity
    this._framesDrawn = 0     // read-only count for e2e (a still cell draws ~2/s, not 60)
    this._frameInputs = [0, 0, 0, 0, 0]
    /** Copies a part of each drawn picture while it is open (ADR-216). @type {import('./Magnifier.js').Magnifier|null} */
    this.magnifier = null
    // Mount inside #canvas-container so the stacking order is explicit:
    // canvas (z-index:0) → gizmo (z-index:10) → React UI (z-index:100).
    const canvasContainer = document.getElementById('canvas-container') ?? document.body
    canvasContainer.appendChild(this.renderer.domElement)

    this.scene = new THREE.Scene()
    // Backdrop ownership is delegated to the ambient stage (ADR-166 M2):
    // SceneStage sets `scene.background` (radial work cell) itself; no fog.

    // Only the DIRECTION is authored here. Distance and clip planes belong to
    // framing (`fitCameraToSphere`, driven by AppController._frameScene at boot
    // — ADR-137): they are scene-scale facts, and the constructor does not know
    // the scene's scale.
    //
    // The seed clip planes are DERIVED from `BOOT_VIEW_RADIUS` through the same
    // `clipPlanesFor` the first frame-the-scene call uses (ADR-138 D1/D3). They
    // were a bare `0.1, 100` pair, declared *in prose* as "a placeholder that
    // clipPlanesFor replaces" — true, and still a metre-era literal meaning
    // 0.1mm / 100mm until that first call. Prose is not asked at the moment of
    // writing; `src/WorldUnitCensus.test.js` is, and it found this pair on its
    // first run against ADR-137's code.
    const seedPose = computeFocusPose({ x: 0, y: 0, z: 0 }, BOOT_VIEW_RADIUS, BOOT_VIEW_DIRECTION, 60)
    const seedClip = clipPlanesFor(BOOT_VIEW_RADIUS, seedPose.dist, 0)
    this.camera = new THREE.PerspectiveCamera(
      60, innerWidth / innerHeight, seedClip.near, seedClip.far)
    this.camera.up.set(0, 0, 1)           // ROS convention: +Z is up
    const d = BOOT_VIEW_DIRECTION
    this.camera.position.set(d.x, d.y, d.z)
    this.camera.lookAt(0, 0, 0)

    // The orthographic camera is a DERIVED VIEW of the perspective camera, never
    // a second pose source (原則 #24 / §1.1). It is created lazily on the first
    // switch to ortho and re-derived every frame from `camera` + `controls.target`;
    // nothing ever writes the perspective camera FROM it, so there is no cycle.
    this._orthoCamera = null
    /** @type {'perspective'|'orthographic'} — written only by `setProjection()`. */
    this._projection  = PROJECTION.PERSPECTIVE

    this.controls = new OrbitControls(this.camera, this.renderer.domElement)
    this.controls.enableDamping = false
    // Left button is reserved for object/face operations; right button orbits the camera
    this.controls.mouseButtons = { LEFT: null, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE }
    // Touch: 1-finger orbits (AppController returns early for touch to let
    // OrbitControls handle it); 2-finger pinch dollies and 2-finger drag pans.
    // The assignment is NOT written here — it is derived from the camera-DOF
    // table (ADR-114 D2), because a degree of freedom with no gesture has no
    // line of its own and so cannot be seen by reading this file. `pan` had
    // none from the first commit until ADR-114.
    this.controls.touches = orbitControlsTouches()

    // Prevent browser scroll/pan interference on the canvas
    this.renderer.domElement.style.touchAction = 'none'
    // The orbit gestures a drawing tool fully consumes, captured once so the
    // suspension below is a restore rather than a second declaration (§1.1).
    this._orbitDefaults = {
      right: this.controls.mouseButtons.RIGHT,
      touchOne: this.controls.touches.ONE,
    }
    this._drawGestureActive = false

    this._setupGrid()
    // The Studio work cell — radial backdrop, the one stage light as a floor
    // pool, and (ADR-166 M6) as the only light in the scene: the key that
    // casts the shadows plus a weak fill (persistent view owned here).
    // The shadow's device tier is read here once, at boot (ADR-166 M6b).
    this.stage = new SceneStage(this.scene, {
      shadowTier: shadowTier({ coarsePointer: !!globalThis.matchMedia?.('(pointer: coarse)').matches }),
    })
    // grasp-search verification aid: one fixed-pose robot skeleton PER ROBOT in
    // the scene (0 / 1 / N — ADR-090). The set owns each stage's lifecycle and is
    // reconciled from the roster by AppController._syncRobotStage; a robot-less
    // scene simply draws none (ADR: see RobotStage.js / RobotStageSet.js).
    // Each arm's `tcp` name is the shared screen-space label (ADR-155 D1), not
    // a world-sized sprite: text reads the same at every zoom as every other name.
    this.robotStages = new RobotStageSet(this.scene, {
      createLabel: () => new EntityLabel(this.renderer, document.body),
    })
    // The flange pose at rest, DERIVED from the same bundled URDF the skeleton is
    // drawn from (ADR-088/151). Handed to SceneService via AppController so the
    // scene composes each tcp (= its tool mount) through the drawn flange — one
    // source, no drift.
    this.robotFlangeRestPoseByModel = FLANGE_REST_POSE_BY_MODEL

    window.addEventListener('resize', () => this._onResize())
  }

  _setupGrid() {
    // GridHelper is in XZ plane by default; rotate 90deg around X to put it in XY plane (Z=0 ground)
    this._grid = new THREE.GridHelper(
      GRID_BASE_SPAN, GRID_DIVISIONS, hexNumber(COLOR.gridMajor), hexNumber(COLOR.gridMinor))
    this._grid.rotation.x = Math.PI / 2
    this._grid.material.transparent = true
    this._grid.material.opacity = 0.4
    // The grid fades into the floor away from the light (ADR-166 M2 — the
    // fog that used to swallow its edge left with the Void Grid). Radii come
    // from StageMath.GRID_FADE; `gridFade()` is the tested twin of this GLSL.
    const half = GRID_BASE_SPAN / 2
    this._grid.material.onBeforeCompile = (shader) => {
      shader.uniforms.uGridFade = { value: new THREE.Vector2(GRID_FADE.inner * half, GRID_FADE.outer * half) }
      shader.vertexShader = shader.vertexShader
        .replace('void main() {', 'varying vec2 vGridXY;\nvoid main() {\n\tvGridXY = position.xz;')
      shader.fragmentShader = shader.fragmentShader
        .replace('void main() {', 'uniform vec2 uGridFade;\nvarying vec2 vGridXY;\nvoid main() {')
        .replace('vec4 diffuseColor = vec4( diffuse, opacity );',
          'vec4 diffuseColor = vec4( diffuse, opacity );\n\tdiffuseColor.a *= 1.0 - smoothstep( uGridFade.x, uGridFade.y, length( vGridXY ) );')
    }
    this.scene.add(this._grid)
  }

  /**
   * Rescales the ground grid to stay visible at the given scene scale.
   * The 20-unit grid is sized for meter-scale scenes; in an mm-scale scene
   * (radius in the thousands) it shrinks to a sub-pixel dot (PHILOSOPHY #27).
   * Picks a power-of-10 cell size so grid lines stay on round world coordinates:
   * scale 1 for radius ≤ 10 (default look preserved), ×10 per decade above.
   * @param {number} radius  scene bounding-sphere radius (world units)
   */
  _updateGridScale(radius) {
    if (!this._grid || !(radius > 0)) return
    // 20·scale total span ≥ 2·radius  →  scale ≥ radius/10, rounded up to 10^n
    const scale = Math.pow(10, Math.max(0, Math.ceil(Math.log10(radius / 10))))
    this._grid.scale.setScalar(scale)
    // The ambient stage (the light pool) rides the same
    // power-of-10 scale so it stays proportionate in mm-scale scenes (#27).
    this.stage.setScale(scale)
  }

  /**
   * Fit the ground grid to a scene that grew without the camera being moved to frame it
   * (an import is looked at before it is in the scene — ADR-217).
   * @param {number} radius  scene bounding-sphere radius (world units)
   */
  scaleGridTo(radius) { this._updateGridScale(radius) }

  _onResize() {
    this.camera.aspect = innerWidth / innerHeight
    this.camera.updateProjectionMatrix()
    this.renderer.setSize(innerWidth, innerHeight)
    // The ortho camera needs no resize branch: `render()` re-derives it (aspect
    // included) from the perspective camera every frame while it is active.
  }

  /**
   * Computes (side-effect-free) the camera pose that frames a bounding sphere,
   * keeping the current orbital direction. The ONE framing derivation (ADR-068,
   * 核 §1.1): both the instant `fitCameraToSphere` below and the animated
   * `CameraFlight` consume this, so a "frame the scene" jump and a "frame the
   * selection" flight can never drift apart. Does NOT touch the grid scale —
   * that belongs to scene framing (`fitCameraToSphere`), not selection framing.
   * @param {THREE.Vector3} center
   * @param {number} radius
   * @returns {{position: THREE.Vector3, target: THREE.Vector3, near: number, far: number, dist: number}}
   */
  focusPose(center, radius) {
    const dir = this.camera.position.clone().sub(this.controls.target)
    const p = computeFocusPose(center, radius, dir, this.camera.fov)
    const { near, far } = clipPlanesFor(radius, p.dist, this.camera.far)
    return {
      position: new THREE.Vector3(p.position.x, p.position.y, p.position.z),
      target:   new THREE.Vector3(p.target.x, p.target.y, p.target.z),
      near,
      far,
      dist:     p.dist,
    }
  }

  /**
   * Repositions the camera to frame a bounding sphere (instant — "frame the
   * scene" entry point). Updates OrbitControls target, expands clip planes, and
   * rescales the ground grid to the scene radius (PHILOSOPHY #27). For a smooth
   * "frame the selection" journey, AppController eases to `focusPose` via
   * `CameraFlight` instead — that path deliberately does NOT rescale the grid.
   * @param {THREE.Vector3} center
   * @param {number} radius
   */
  fitCameraToSphere(center, radius) {
    const pose = this.focusPose(center, radius)
    this.camera.position.copy(pose.position)
    this.controls.target.copy(pose.target)
    this.controls.update()

    // Expand clip planes to encompass the scene
    this.camera.near = pose.near
    this.camera.far  = pose.far
    this.camera.updateProjectionMatrix()

    // Keep the ground grid visible at this scene scale (mm-scale imports/demo)
    this._updateGridScale(radius)
  }

  /** The current projection (`PROJECTION.*`). */
  get projection() { return this._projection }

  /**
   * Sets the projection — **the only writer of the projection axis** (原則 #4).
   *
   * ADR-103: projection is a VIEW SETTING orthogonal to orientation, not a mode.
   * Switching does not move the camera, does not touch OrbitControls, and does
   * not touch `SceneModel._selectionMode`; orbit / dolly / pan keep working
   * identically because the perspective camera stays the pose authority and the
   * ortho camera is re-derived from it each frame (`_syncOrthoCamera`).
   *
   * @param {'perspective'|'orthographic'} kind
   */
  setProjection(kind) {
    if (kind !== PROJECTION.PERSPECTIVE && kind !== PROJECTION.ORTHOGRAPHIC) {
      // Unknown kind throws rather than falling through to a default: a silent
      // default makes "declared" and "nobody thought about it" indistinguishable
      // (原則 #31, the same rule as PLACEMENT_BY_KIND / EXPLICIT_DEFAULTS).
      throw new Error(`[SceneView] unknown projection "${kind}"`)
    }
    if (kind === this._projection) return
    this._projection = kind
    if (kind === PROJECTION.ORTHOGRAPHIC) this._syncOrthoCamera()
  }

  /**
   * Re-derives the orthographic camera from the perspective camera. Called once
   * per rendered frame while ortho is active — the ortho camera holds NO state of
   * its own (no saved pose, no independent zoom, no pan offset), so there is
   * nothing that can drift out of sync with the perspective camera and nothing
   * to restore when switching back (原則 #24: a derived value must never feed
   * its own input — nothing writes `this.camera` from here).
   *
   * Same eye point and same orientation ⇒ toggling projection is a pure change
   * of projection, never a jump. The frustum height is the perspective camera's
   * visible world height at the orbit target (`frustumForDistance`), so apparent
   * scale at the focus point is preserved and OrbitControls' dolly keeps working
   * as "zoom" in ortho too.
   */
  _syncOrthoCamera() {
    const aspect = innerWidth / innerHeight
    if (!this._orthoCamera) this._orthoCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, -1, 1)
    const oc   = this._orthoCamera
    const dist = Math.max(this.camera.position.distanceTo(this.controls.target), 1e-3)
    const h    = frustumForDistance(dist, this.camera.fov)

    oc.left   = -h * aspect / 2
    oc.right  =  h * aspect / 2
    oc.top    =  h / 2
    oc.bottom = -h / 2
    // Symmetric depth box around the eye: an ortho frustum has linear depth, so a
    // generous range costs no precision, and clipping the scene when the user
    // merely changed projection would be a silent loss (原則 #11).
    const depth = dist * 2 + 1000
    oc.near   = -depth
    oc.far    =  depth
    oc.position.copy(this.camera.position)
    oc.quaternion.copy(this.camera.quaternion)
    oc.up.copy(this.camera.up)
    oc.updateProjectionMatrix()
    oc.updateMatrixWorld(true)
  }

  /**
   * Suspends exactly the orbit gestures a drawing tool fully consumes, and
   * nothing else (原則 #14 — disable shared controls only on a true conflict).
   * RMB completes a polyline and a one-finger drag draws, so those two are taken;
   * middle-drag dolly, wheel zoom and two-finger pinch stay with OrbitControls,
   * which is why the place tool needs no pan/zoom/pinch code of its own.
   * @param {boolean} active
   */
  setDrawGestureActive(active) {
    if (active === this._drawGestureActive) return
    this._drawGestureActive = active
    this.controls.mouseButtons.RIGHT = active ? null : this._orbitDefaults.right
    this.controls.touches.ONE        = active ? null : this._orbitDefaults.touchOne
  }

  /**
   * While a rectangle is drawn on a part's face one finger draws, so two fingers turn the view
   * as well as zoom it (ADR-210 D3): the face to draw on may be out of sight. The mouse draws
   * with its left button, which the camera never had.
   * @param {boolean} active
   */
  setFaceDrawActive(active) {
    const { ONE, TWO } = orbitControlsTouches()
    this.controls.touches.ONE = active ? null : ONE
    this.controls.touches.TWO = active ? THREE.TOUCH.DOLLY_ROTATE : TWO
  }

  /** The camera currently being used for rendering. */
  get activeCamera() {
    return (this._projection === PROJECTION.ORTHOGRAPHIC && this._orthoCamera)
      ? this._orthoCamera
      : this.camera
  }

  /** Updates controls and renders the scene (call from the animation loop) */
  /** How many times the shadow map has been redrawn (read-only — e2e). */
  get shadowRedraws() { return this._shadowRedraws }

  /** How many frames have been drawn (read-only — e2e, ADR-166 M7). */
  get framesDrawn() { return this._framesDrawn }

  /**
   * World XY bounds and top of every drawn mesh that casts, or null when none
   * does. Read only when the shadow is stale (ShadowCasterWatch).
   * @param {THREE.Object3D[]} drawn
   */
  _casterBounds(drawn) {
    const box = this._casterBox ??= new THREE.Box3()
    const part = this._casterPart ??= new THREE.Box3()
    box.makeEmpty()
    for (const o of drawn) {
      if (!o.isMesh || !o.castShadow || !o.geometry) continue
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox()
      part.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld)
      box.union(part)
    }
    if (box.isEmpty()) return null
    return { minX: box.min.x, minY: box.min.y, maxX: box.max.x, maxY: box.max.y, maxZ: box.max.z }
  }

  render() {
    this.controls.update()
    if (this._projection === PROJECTION.ORTHOGRAPHIC) this._syncOrthoCamera()
    this.scene.updateMatrixWorld()
    const drawn = this._drawnObjects
    drawn.length = 0
    this.scene.traverseVisible(o => { drawn.push(o) })
    const now = performance.now()
    const size = this.renderer.domElement, inputs = this._frameInputs
    inputs[0] = size.width; inputs[1] = size.height; inputs[2] = this.activeCamera === this.camera ? 0 : 1
    // -1 = no glass. Moving it needs a fresh picture to copy from.
    const spot = this.magnifier?.spot
    inputs[3] = spot ? spot.x : -1; inputs[4] = spot ? spot.y : -1
    const changed = this._pictureWatch.changed(this.activeCamera, drawn, inputs)
    if (!changed && now - this._lastDrawnAt < DURATION.staleCap) return
    this._lastDrawnAt = now
    this._framesDrawn++
    if (this._shadowWatch.changed(drawn)) {
      this.renderer.shadowMap.needsUpdate = true
      this.stage.fitShadowFloor(shadowFloorRect(this._casterBounds(drawn)))
      this._shadowRedraws++
    }
    this.renderer.render(this.scene, this.activeCamera)
    this.magnifier?.copy(this.renderer.domElement)
  }
}
