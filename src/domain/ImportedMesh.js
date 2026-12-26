/**
 * ImportedMesh — domain entity for a shape made elsewhere: a STEP file read on the
 * device (ADR-217), or geometry streamed by the Geometry Service.
 *
 * The entity has no vertex/edge/face graph that could be edited. What can be
 * measured on it is read back from its triangles (`elements`, ADR-220).
 *
 * Movement is supported via a synthetic 8-corner AABB (initialised from the
 * imported geometry's bounding box). The corners are updated by move() and
 * reflected to the view via AppController's standard updateGeometry() call.
 *
 * Type identity:
 *   `instanceof ImportedMesh` → imported geometry; move OK, no Edit Mode.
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
    /** @type {import('../types/spatial.js').WorldVector3[]} synthetic 8 AABB corners for grab/drag — set by initCorners() */
    this._corners8 = []
    /** Its triangles, as the file had them. @type {{positions: ArrayLike<number>, indices: ArrayLike<number>}|null} */
    this._mesh = null
    /** @type {import('./meshElements.js').MeshElements|null}  read from `_mesh` when first asked for */
    this._elements = null
    /** The low corner of the triangles: where `_corners8[0]` is while nothing has moved. */
    this._low = new THREE.Vector3()
  }

  /** Returns the 8 synthetic bounding-box corners (world space).
   * @returns {import('../types/spatial.js').WorldVector3[]}
   */
  get corners() { return this._corners8 }

  /**
   * Hands over the triangles the shape is made of, in the frame `initCorners` places.
   * @param {ArrayLike<number>} positions  flat triples
   * @param {ArrayLike<number>|null} indices  null = the triangles share nothing, so nothing can be told apart
   */
  setMesh(positions, indices) {
    this._mesh = indices?.length ? { positions, indices } : null
    this._elements = null
    this._low = new THREE.Vector3(Infinity, Infinity, Infinity)
    for (let i = 0; i < positions.length; i += 3) this._low.min(new THREE.Vector3(positions[i], positions[i + 1], positions[i + 2]))
  }

  /** The corners, edges and faces in the frame of the mesh, or null when it has none to tell. */
  get elements() {
    if (!this._elements && this._mesh) this._elements = meshElements(this._mesh.positions, this._mesh.indices)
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
    const by = this._corners8[0].clone().sub(this._low)
    const here = (p) => p.clone().add(by)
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
    return { center: ball.center.clone().add(this._corners8[0]).sub(this._low), reach: ball.radius }
  }

  /** Renames the entity. */
  rename(name) {
    this.name = name
  }

  /**
   * Initialises the 8 corner positions from the imported geometry's bounding box.
   * Called by SceneService after updateGeometryBuffers().
   * @param {THREE.Vector3[]} corners8
   */
  initCorners(corners8) {
    this._corners8 = /** @type {import('../types/spatial.js').WorldVector3[]} */ (corners8.map(c => c.clone()))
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
}
