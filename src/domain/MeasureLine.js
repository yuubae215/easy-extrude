/**
 * MeasureLine — domain entity for a 1D measurement line.
 *
 * Graph model (ADR-021):
 *   Implements the LocalGeometry interface: vertices: Vertex[2], edges: Edge[1].
 *   `p1` / `p2` are retained as @deprecated backward-compatible
 *   getters to avoid breaking existing call sites at once.
 *
 * What it measures — a distance, an edge's length, a gap of two faces — is
 * `measures`, set once at birth (ADR-213). The endpoints are where the line is
 * drawn; `readMeasurement()` says what it reads.
 *
 * The line can be moved as a whole via Grab (G key) or repositioned endpoint-
 * by-endpoint via Edit Mode (Tab key → drag endpoint).
 *
 * Type identity:
 *   `instanceof MeasureLine` → 1D measurement; move OK, Edit Mode (endpoint drag).
 *   `instanceof Solid`       → locally-editable deformable 3D solid.
 *   `instanceof Profile`     → 2D cross-section awaiting extrusion.
 *   `instanceof ImportedMesh`→ server-side geometry; move OK, no Edit Mode.
 *
 * @see ADR-021, ADR-012
 */
import { Vertex } from '../graph/Vertex.js'
import { Edge }   from '../graph/Edge.js'
import { MEASURE_KIND } from './measurement.js'

const FREE_DISTANCE = Object.freeze({ kind: MEASURE_KIND.DISTANCE, from: null, to: null })

export class MeasureLine {
  /**
   * @param {string}        id
   * @param {string}        name
   * @param {import('../graph/Vertex.js').Vertex[]} vertices  [v0, v1] — two endpoints
   * @param {import('../graph/Edge.js').Edge[]}     edges     [e0] — single edge
   * @param {import('../view/MeasureLineView.js').MeasureLineView} meshView
   * @param {import('./measurement.js').Measures} [measures]  default: two points that follow nothing
   */
  constructor(id, name, vertices, edges, meshView, measures = FREE_DISTANCE) {
    this.id       = id
    this.name     = name
    /** @type {import('../graph/Vertex.js').Vertex[]}  2 endpoint vertices */
    this.vertices = vertices
    /** @type {import('../graph/Edge.js').Edge[]}  1 edge connecting the endpoints */
    this.edges    = edges
    /** @type {[]}  always empty — MeasureLine is 1D (no faces) */
    this.faces    = []
    this.meshView = meshView
    this.measures = measures
  }

  // ── Backward-compatible getters (@deprecated — use vertices[i].position directly) ──

  /** @deprecated Use `vertices[0].position` */
  get p1() { return this.vertices[0].position }
  /** @deprecated Use `vertices[1].position` */
  get p2() { return this.vertices[1].position }

  // ── LocalGeometry interface ────────────────────────────────────────────────

  /**
   * Returns [p1, p2] as the canonical "corners" used by the grab/drag system.
   * The Vector3 instances are the Vertex positions directly (not copies), so the
   * cancel-grab restore path (`corners[i].copy(saved)`) works correctly.
   * @returns {import('three').Vector3[]}
   */
  get corners() { return this.vertices.map(v => v.position) }

  /** Renames the entity. */
  rename(name) {
    this.name = name
  }

  /**
   * Translates both endpoints by delta (same API as Solid.move).
   * AppController calls meshView.updateGeometry() separately after this.
   * @param {import('three').Vector3[]} startCorners  [p1_snap, p2_snap] taken at drag start
   * @param {import('three').Vector3}   delta         displacement from start
   */
  move(startCorners, delta) {
    this.vertices.forEach((v, i) => { v.position.copy(startCorners[i]).add(delta) })
  }
}
