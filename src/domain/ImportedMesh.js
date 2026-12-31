/**
 * ImportedMesh — domain entity for a shape made elsewhere: a STEP file read on the
 * device (ADR-217), or geometry streamed by the Geometry Service.
 *
 * The entity has no vertex/edge/face graph that could be edited. What can be
 * measured on it is read back from its triangles (`elements`, ADR-220).
 *
 * It is moved and turned by the 8 corners of its bounding box: `move()`, `rotate()` and
 * `restorePose()` write them, and the view follows through `updateGeometry(corners, orientation)`.
 *
 * Type identity:
 *   `instanceof ImportedMesh` → imported geometry; move and rotate OK, no Edit Mode.
 *   `instanceof Solid`        → locally-editable deformable 3D solid.
 *   `instanceof Profile`      → 2D cross-section awaiting extrusion.
 */
import * as THREE from 'three'
import { meshElements } from './meshElements.js'

export class ImportedMesh {
  /**
   * @param {string} id
   * @param {string} name
   * @param {import('../view/ImportedMeshView.js').ImportedMeshView} meshView
   */
  constructor(id, name, meshView) {
    this.id       = id
    this.name     = name
    this.meshView = meshView
    /** @type {string|null} IFC4 class name (e.g. 'IfcWall'); null = unclassified. @see ADR-025 */
    this.ifcClass = null
    /**
     * Declared intent to sit below grade (ADR-097 §Decision 6 / G3).
     * `false` = undeclared = blocked. Below the floor its zone gives — no zone,
     * no floor, no flag (ADR-170 S2). Written only through
     * `SceneService.setBelowGradeIntent()`; re-derived on import, not serialized.
     * @type {boolean}
     */
    this.belowGradeIntent = false
    /** @type {import('../types/spatial.js').WorldVector3[]} the corners of its box where it is now — set by initCorners() */
    this._corners8 = []
    /** How it is turned from the way the file has it (ADR-217 D9). */
    this.orientation = new THREE.Quaternion()
    /** The corners seen from the middle of the box, before turning. @type {import('../types/spatial.js').LocalVector3[]} */
    this.localCorners = []
    /** Its triangles, as the file had them. @type {{positions: ArrayLike<number>, indices: ArrayLike<number>}|null} */
    this._mesh = null
    /** @type {import('./meshElements.js').MeshElements|null}  read from `_mesh` when first asked for */
    this._elements = null
    /** Are they being read aside? Whoever only looks for something to pick waits for them; a saved measurement does not. */
    this.elementsOnTheWay = false
    /**
     * The STEP file it was read from, as `domain/stepImport` keeps it, and which axis of it
     * points up (ADR-246 D3); null = not kept, so it cannot go out as STEP.
     * @type {import('./stepImport.js').StepOriginal|null}
     */
    this.original = null
    /** The low corner of the triangles: where `_corners8[0]` is while nothing has moved. */
    this._low = new THREE.Vector3()
  }

  /** Returns the 8 synthetic bounding-box corners (world space).
   * @returns {import('../types/spatial.js').WorldVector3[]}
   */
  get corners() { return this._corners8 }

  /** The middle of its box: what it turns around. */
  get _position() {
    return this._corners8.reduce((sum, c) => sum.add(c), new THREE.Vector3()).divideScalar(this._corners8.length)
  }

  /**
   * Hands over the triangles the shape is made of, in the frame `initCorners` places.
   * @param {ArrayLike<number>} positions  flat triples
   * @param {ArrayLike<number>|null} indices  null = the triangles share nothing, so nothing can be told apart
   */
  setMesh(positions, indices) {
    this._mesh = indices?.length ? { positions, indices } : null
    this._elements = null
    this.elementsOnTheWay = false
    const low = [Infinity, Infinity, Infinity]
    for (let i = 0; i < positions.length; i++) if (positions[i] < low[i % 3]) low[i % 3] = positions[i]
    this._low = new THREE.Vector3(...low)
  }

  /** How many triangles it is made of; 0 when they are not known. */
  get triangleCount() { return (this._mesh?.indices?.length ?? 0) / 3 }

  /** The triangles, for a reader of `elements` that works aside; null = nothing left to read. */
  get unreadMesh() { return this._elements ? null : this._mesh }

  /**
   * Takes over what was read aside, unless the shape has got other triangles since.
   * @param {{positions: ArrayLike<number>, indices: ArrayLike<number>}} mesh  the `unreadMesh` it was read from
   * @param {import('./meshElements.js').MeshElements} elements
   */
  adoptElements(mesh, elements) {
    if (this._mesh !== mesh) return
    this.elementsOnTheWay = false
    if (!this._elements) this._elements = elements
  }

  /** The corners, edges and faces in the frame of the mesh, or null when it has none to tell. */
  get elements() {
    if (!this._elements && this._mesh) {
      this._elements = meshElements(this._mesh.positions, this._mesh.indices)
      this.elementsOnTheWay = false
    }
    return this._elements
  }

  /**
   * One of `elements` where it is now, in the words of a body made here
   * (`position`, `v0` / `v1`, `corners`), or null when there is none.
   * Read every frame for a kept measurement: what only a drawing needs is a method.
   * @param {'vertex'|'edge'|'face'} type
   * @param {number} index
   */
  elementAt(type, index) {
    const list = this.elements?.[{ vertex: 'vertices', edge: 'edges', face: 'faces' }[type]]
    const el = list?.[index]
    if (!el) return null
    const here = this._placer()
    if (type === 'vertex') return { position: here(el) }
    if (type === 'edge') {
      return {
        v0: { position: here(el.points[0]) }, v1: { position: here(el.points.at(-1)) },
        straight: el.straight,
        round: el.round && { ...el.round, center: here(el.round.center), middle: here(el.points[Math.floor(el.points.length / 2)]) },
        points: () => el.points.map(here),
      }
    }
    const { positions, indices } = this._mesh
    return {
      corners: el.corners?.map(here) ?? null,
      center: here(el.center),
      loops: () => el.loops.map(loop => loop.map(here)),
      fill: () => el.triangles.flatMap(t => [0, 1, 2].map((k) => {
        const i = indices[t * 3 + k] * 3
        return here(new THREE.Vector3(positions[i], positions[i + 1], positions[i + 2]))
      })),
    }
  }

  /** A ball that holds edge `index` where it is now: enough to say that the pointer is nowhere near it. */
  edgeReach(index) {
    const { ball } = this.elements.edges[index]
    return { center: this._placer()(ball.center), reach: ball.radius }
  }

  /** Where the frame its triangles were read in stands now: a point p of them is at rotation * p + position. */
  placement() {
    const { orientation: rotation } = this
    return { rotation, position: this._corners8[0].clone().sub(this._low.clone().applyQuaternion(rotation)) }
  }

  /** @returns {(p: THREE.Vector3) => THREE.Vector3}  from the frame of the mesh to where the shape is now */
  _placer() {
    const { rotation, position } = this.placement()
    return (p) => p.clone().applyQuaternion(rotation).add(position)
  }

  /** Renames the entity. */
  rename(name) {
    this.name = name
  }

  /**
   * Initialises the 8 corner positions from the imported geometry's bounding box.
   * Called by SceneService after updateGeometryBuffers(); a saved `orientation` is set before.
   * @param {THREE.Vector3[]} corners8
   */
  initCorners(corners8) {
    this._corners8 = /** @type {import('../types/spatial.js').WorldVector3[]} */ (corners8.map(c => c.clone()))
    const middle = this._position, back = this.orientation.clone().invert()
    this.localCorners = /** @type {import('../types/spatial.js').LocalVector3[]} */ (corners8.map(c => c.clone().sub(middle).applyQuaternion(back)))
  }

  /**
   * Translates the mesh by delta (same API as Cuboid.move).
   * Mutates _corners8 in place; AppController calls meshView.updateGeometry() afterward.
   * @param {THREE.Vector3[]} startCorners  snapshot taken at grab/drag start
   * @param {THREE.Vector3}   delta         displacement from start position
   */
  move(startCorners, delta) {
    startCorners.forEach((c, i) => { this._corners8[i].copy(c).add(delta) })
  }

  /**
   * Turns it by `quat` around `pivot`, from the pose at the start of the gesture (same API as Solid.rotate).
   * @param {THREE.Quaternion} segStartOrientation
   * @param {THREE.Vector3} segStartPos
   * @param {THREE.Vector3} pivot
   * @param {THREE.Quaternion} quat
   */
  rotate(segStartOrientation, segStartPos, pivot, quat) {
    this.restorePose(
      segStartPos.clone().sub(pivot).applyQuaternion(quat).add(pivot),
      segStartOrientation.clone().premultiply(quat),
    )
  }

  /**
   * Puts the middle of its box at `position`, turned by `orientation` (same API as Solid.restorePose).
   * @param {THREE.Vector3} position
   * @param {THREE.Quaternion} orientation
   */
  restorePose(position, orientation) {
    this.orientation.copy(orientation)
    this._corners8.forEach((c, i) => { c.copy(this.localCorners[i]).applyQuaternion(orientation).add(position) })
  }
}
