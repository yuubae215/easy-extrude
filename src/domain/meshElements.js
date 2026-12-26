/**
 * meshElements — the corners, edges and faces of a shape made elsewhere, read
 * back from its triangles (ADR-220).
 *
 * The STEP reader gives every face of the CAD model vertices of its own. So the
 * triangles that hang together through their indices are one face, and where two
 * faces have the same points there is an edge. Nothing about it is saved: the
 * same triangles give the same lists in the same order, and that order is what a
 * saved measurement names (`ElementRef.index`).
 *
 * Pure. Lengths in mm, in the frame of the mesh.
 */
import { Sphere, Vector3 } from 'three'
import { convexHullXY } from './planar.js'

/** Points nearer than this are one point. The two faces of an edge are given the very same ones. */
const WELD_MM = 1e-4
/** How far a point may lie off a line, a circle or a plane that is said to go through it. */
const OFF_MM = 2e-3
/** An arc flatter than this has no radius worth telling: its size would be read out of rounding. */
const MIN_RISE_MM = 0.02
/** Three points always lie on a circle; one more has to agree. */
const MIN_CIRCLE_POINTS = 4
/** A turn sharper than this is a corner. The reader turns a round edge by 0.5 rad (29°) at most. */
const CORNER_COS = Math.cos(35 * Math.PI / 180)

/**
 * @typedef {{ center: Vector3, radius: number, full: boolean }} Round  `full` = all the way round
 * @typedef {{ points: Vector3[], round: Round|null, straight: boolean, ball: Sphere }} MeshEdge
 *   neither straight nor round: some other curve, or an arc too flat to tell. `ball` holds all of it
 * @typedef {{ corners: Vector3[]|null, center: Vector3, triangles: number[], loops: Vector3[][] }} MeshFace
 *   `corners` is the hull of a flat face, in loop order; null = the face is not flat.
 *   `triangles` are places in the mesh's list of triangles. `loops` are the outlines, closed ones ending where they began.
 * @typedef {{ vertices: Vector3[], seamEnds: Set<number>, edges: MeshEdge[], faces: MeshFace[], faceOfTriangle: Int32Array }} MeshElements
 *   `seamEnds`: the places in `vertices` that lie on a whole circle. Two halves of a wall meet there; it is no corner of the part.
 */

/** Which face each triangle belongs to; faces are numbered as they first appear. */
function facesOfTriangles(indices, vertexCount) {
  const parent = Int32Array.from({ length: vertexCount }, (_, i) => i)
  const root = (i) => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]]
    return i
  }
  for (let t = 0; t < indices.length; t += 3) {
    const a = root(indices[t])
    parent[root(indices[t + 1])] = a
    parent[root(indices[t + 2])] = a
  }
  const numberOf = new Map()
  return Int32Array.from({ length: indices.length / 3 }, (_, t) => {
    const r = root(indices[t * 3])
    if (!numberOf.has(r)) numberOf.set(r, numberOf.size)
    return numberOf.get(r)
  })
}

/** The circle through all `points`, or null. */
function circleThrough(points, closed) {
  const n = points.length
  if (n < MIN_CIRCLE_POINTS) return null
  const [a, b, c] = closed
    ? [points[0], points[Math.floor(n / 3)], points[Math.floor(2 * n / 3)]]
    : [points[0], points[Math.floor(n / 2)], points[n - 1]]
  const ab = b.clone().sub(a), ac = c.clone().sub(a)
  const normal = new Vector3().crossVectors(ab, ac)
  const size = normal.lengthSq()
  if (size === 0) return null
  const center = new Vector3().crossVectors(normal, ab).multiplyScalar(ac.lengthSq())
    .add(new Vector3().crossVectors(ac, normal).multiplyScalar(ab.lengthSq()))
    .divideScalar(2 * size).add(a)
  const radius = center.distanceTo(a)
  normal.normalize()
  const fits = points.every(p => Math.abs(p.distanceTo(center) - radius) <= OFF_MM && Math.abs(p.clone().sub(a).dot(normal)) <= OFF_MM)
  return fits ? { center, radius, full: closed } : null
}

/** How far the points rise from the straight line between the first and the last. */
function riseOf(points) {
  const from = points[0], along = points.at(-1).clone().sub(from).normalize()
  return points.reduce((most, p) => Math.max(most, new Vector3().crossVectors(along, p.clone().sub(from)).length()), 0)
}

/** @returns {MeshEdge} */
function edgeOf(points, closed) {
  const rise = closed ? Infinity : riseOf(points)
  const ball = new Sphere().setFromPoints(points)
  if (rise <= OFF_MM) return { points, round: null, straight: true, ball }
  return { points, round: rise >= MIN_RISE_MM ? circleThrough(points, closed) : null, straight: false, ball }
}

/**
 * Lays segments end to end.
 * @returns {{ nodes: number[], segments: object[], closed: boolean }[]}  `nodes` has one more entry than `segments`
 */
function chains(segments) {
  /** @type {Map<number, any[]>} */
  const at = new Map()
  for (const s of segments) for (const node of [s.a, s.b]) {
    if (!at.has(node)) at.set(node, [])
    at.get(node).push(s)
  }
  const used = new Set()
  const walk = (node) => {
    const nodes = [], found = []
    for (;;) {
      const next = at.get(node).find(s => !used.has(s))
      if (!next) return { nodes, found }
      used.add(next)
      node = next.a === node ? next.b : next.a
      nodes.push(node)
      found.push(next)
    }
  }
  const out = []
  for (const start of segments) {
    if (used.has(start)) continue
    const ahead = walk(start.a)
    const behind = walk(start.a)   // an open chain that was entered in its middle
    const nodes = [...behind.nodes.reverse(), start.a, ...ahead.nodes]
    out.push({ nodes, segments: [...behind.found.reverse(), ...ahead.found], closed: nodes[0] === nodes[nodes.length - 1] })
  }
  return out
}

const shared = (a, b) => a.filter(f => b.includes(f))

/** Whether the outline turns sharply where segment `i` ends and `j` begins. */
function turnsAt({ nodes }, places, i, j) {
  const directionOf = (k) => places[nodes[k + 1]].clone().sub(places[nodes[k]]).normalize()
  return directionOf(i).dot(directionOf(j)) < CORNER_COS
}

/**
 * Whether a closed outline runs round without a corner. The corners of a square
 * lie on a circle too; so do those of a prism with many sides, which has another
 * face at each of them.
 */
function runsRound(chain, places) {
  const { segments } = chain, n = segments.length
  return segments.every((_, i) => !turnsAt(chain, places, i, (i + 1) % n))
    && segments.some((s, i) => shared(s.others, segments[(i + 1) % n].others).length > 0)
}

/** Cuts a chain where the face on its other side changes, and at corners. */
function cut(chain, places) {
  let { nodes, segments } = chain
  const n = segments.length
  if (chain.closed) {
    const first = segments.findIndex((s, i) => {
      const before = (i + n - 1) % n
      return turnsAt(chain, places, before, i) || shared(segments[before].others, s.others).length === 0
    })
    if (first < 0) return [chain]
    nodes = [...nodes.slice(first, n), ...nodes.slice(0, first + 1)]
    segments = [...segments.slice(first), ...segments.slice(0, first)]
  }
  const parts = []
  let from = 0, others = segments[0].others
  for (let i = 1; i <= n; i++) {
    // Solids that touch give a stretch of an edge more faces: it is one edge as long as one face goes along.
    const still = i < n ? shared(others, segments[i].others) : []
    if (still.length > 0 && !turnsAt({ nodes }, places, i - 1, i)) { others = still; continue }
    parts.push({ nodes: nodes.slice(from, i + 1), segments: segments.slice(from, i), closed: false })
    from = i
    others = segments[i]?.others
  }
  return parts
}

/** The convex hull of points of the plane through `origin` square to `normal`, in loop order. */
function hullOf(points, origin, normal) {
  const u = new Vector3(Math.abs(normal.x) < 0.9 ? 1 : 0, Math.abs(normal.x) < 0.9 ? 0 : 1, 0).projectOnPlane(normal).normalize()
  const v = new Vector3().crossVectors(normal, u)
  const flat = points.map((p) => { const d = p.clone().sub(origin); return { x: d.dot(u), y: d.dot(v) } })
  return convexHullXY(flat).map(({ x, y }) => origin.clone().addScaledVector(u, x).addScaledVector(v, y))
}

/**
 * @param {ArrayLike<number>} positions  flat triples
 * @param {ArrayLike<number>} indices    three for each triangle
 * @returns {MeshElements}
 */
export function meshElements(positions, indices) {
  const vertexCount = positions.length / 3
  const place = (i) => new Vector3(positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2])
  const faceOfTriangle = facesOfTriangles(indices, vertexCount)
  const faceCount = faceOfTriangle.reduce((most, f) => Math.max(most, f + 1), 0)

  // A side of only one triangle is on the outline of its face.
  const sides = new Map()
  for (let i = 0; i < indices.length; i++) {
    const a = indices[i], b = indices[i % 3 === 2 ? i - 2 : i + 1]
    const key = Math.min(a, b) * vertexCount + Math.max(a, b)
    sides.set(key, sides.has(key) ? null : { a, b, face: faceOfTriangle[Math.floor(i / 3)] })
  }

  // The same point has a vertex in every face that meets there.
  const nodeAt = new Map(), places = []
  const nodeOf = (i) => {
    const p = place(i)
    const key = p.toArray().map(c => Math.round(c / WELD_MM)).join()
    if (!nodeAt.has(key)) { nodeAt.set(key, places.length); places.push(p) }
    return nodeAt.get(key)
  }
  const segmentsOf = Array.from({ length: faceCount }, () => [])
  const facesAt = new Map()
  for (const side of sides.values()) {
    if (!side) continue
    const a = nodeOf(side.a), b = nodeOf(side.b)
    if (a === b) continue
    const key = `${Math.min(a, b)}_${Math.max(a, b)}`
    segmentsOf[side.face].push({ a, b, key })
    if (!facesAt.has(key)) facesAt.set(key, [])
    facesAt.get(key).push(side.face)
  }

  // The outline of each face. Where a face meets itself (the seam of a cylinder) there is no edge.
  const outlines = segmentsOf.map((segments, face) => chains(segments.flatMap((s) => {
    const at = facesAt.get(s.key), others = at.filter(f => f !== face)
    if (at.length > 1 && others.length === 0) return []
    return [{ ...s, others: others.length ? others : [-1] }]
  })))
  const pointsOf = (nodes) => nodes.map(i => places[i])

  // A hole whose wall is made of two halves is still one circle, so whole circles are taken first.
  const told = new Set()
  const edges = [], cornerNodes = new Set(), circleNodes = new Set()
  const take = (edge, part) => {
    if (part.segments.every(s => told.has(s.key))) return
    part.segments.forEach(s => told.add(s.key))
    edges.push(edge)
    if (!part.closed) for (const node of [part.nodes[0], part.nodes.at(-1)]) cornerNodes.add(node)
  }
  const rest = outlines.flat().filter((chain) => {
    const edge = chain.closed && runsRound(chain, places) ? edgeOf(pointsOf(chain.nodes.slice(0, -1)), true) : null
    if (!edge?.round) return true
    edge.points.push(edge.points[0])
    take(edge, chain)
    for (const node of chain.nodes) circleNodes.add(node)
    return false
  })
  for (const part of rest.flatMap(chain => cut(chain, places))) take(edgeOf(pointsOf(part.nodes), part.closed), part)

  const trianglesOf = Array.from({ length: faceCount }, () => [])
  faceOfTriangle.forEach((f, t) => trianglesOf[f].push(t))
  const faces = trianglesOf.map((triangles, f) => {
    // Plain numbers: this runs over every triangle, and vectors here cost most of the time.
    const sum = [0, 0, 0], middle = [0, 0, 0]
    let area = 0
    for (const t of triangles) {
      const [a, b, c] = [indices[t * 3] * 3, indices[t * 3 + 1] * 3, indices[t * 3 + 2] * 3]
      const [ux, uy, uz] = [positions[b] - positions[a], positions[b + 1] - positions[a + 1], positions[b + 2] - positions[a + 2]]
      const [vx, vy, vz] = [positions[c] - positions[a], positions[c + 1] - positions[a + 1], positions[c + 2] - positions[a + 2]]
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx
      const size = Math.hypot(nx, ny, nz)
      sum[0] += nx; sum[1] += ny; sum[2] += nz
      area += size
      for (let k = 0; k < 3; k++) middle[k] += (positions[a + k] + positions[b + k] + positions[c + k]) * size / 3
    }
    const center = area > 0 ? new Vector3(...middle).divideScalar(area) : place(indices[triangles[0] * 3])
    const normal = new Vector3(...sum).normalize()
    const offPlane = (i) => Math.abs((positions[i] - center.x) * normal.x + (positions[i + 1] - center.y) * normal.y + (positions[i + 2] - center.z) * normal.z)
    const flat = normal.lengthSq() > 0
      && triangles.every(t => offPlane(indices[t * 3] * 3) <= OFF_MM && offPlane(indices[t * 3 + 1] * 3) <= OFF_MM && offPlane(indices[t * 3 + 2] * 3) <= OFF_MM)
    const loops = outlines[f].map(chain => pointsOf(chain.nodes))
    const hull = flat ? hullOf(loops.flat(), center, normal) : []
    return { corners: hull.length >= 3 ? hull : null, center, triangles, loops }
  })

  const corners = [...cornerNodes]
  const seamEnds = new Set(corners.flatMap((node, i) => circleNodes.has(node) ? [i] : []))
  return { vertices: corners.map(node => places[node]), seamEnds, edges, faces, faceOfTriangle }
}
