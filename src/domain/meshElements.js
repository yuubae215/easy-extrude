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
  const parent = new Int32Array(vertexCount)
  for (let i = 0; i < vertexCount; i++) parent[i] = i
  const root = (i) => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]]
    return i
  }
  for (let t = 0; t < indices.length; t += 3) {
    const a = root(indices[t])
    parent[root(indices[t + 1])] = a
    parent[root(indices[t + 2])] = a
  }
  const numberOf = new Int32Array(vertexCount).fill(-1), faceOf = new Int32Array(indices.length / 3)
  for (let t = 0, count = 0; t < faceOf.length; t++) {
    const r = root(indices[t * 3])
    if (numberOf[r] < 0) numberOf[r] = count++
    faceOf[t] = numberOf[r]
  }
  return faceOf
}

/**
 * Numbers what it is asked about, in the order of first asking: the same numbers in,
 * the same number out. A plain `Map` over text keys took seconds for a big shape (#624).
 * @param {number} most  how many different ones there can be
 * @returns {(a: number, b: number, c?: number) => number}
 */
function numbering(most) {
  const size = 2 ** Math.ceil(Math.log2(most * 2 + 2))
  const slots = new Int32Array(size), keys = new Float64Array(most * 3)   // a slot holds its number + 1; 0 = free
  let count = 0
  return (a, b, c = 0) => {
    let h = Math.imul(a, 0x9E3779B1) ^ Math.imul(b, 0x85EBCA6B) ^ Math.imul(c, 0xC2B2AE35)
    h = Math.imul(h ^ (h >>> 15), 0x2C1B3C6D)
    for (let slot = (h ^ (h >>> 13)) & (size - 1); ; slot = (slot + 1) & (size - 1)) {
      const n = slots[slot] - 1
      if (n < 0) {
        slots[slot] = count + 1
        keys[count * 3] = a; keys[count * 3 + 1] = b; keys[count * 3 + 2] = c
        return count++
      }
      if (keys[n * 3] === a && keys[n * 3 + 1] === b && keys[n * 3 + 2] === c) return n
    }
  }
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
  const next = (i) => i % 3 === 2 ? i - 2 : i + 1
  const sideOf = numbering(indices.length)
  const firstAt = new Int32Array(indices.length), alone = new Uint8Array(indices.length)
  for (let i = 0, told = 0; i < indices.length; i++) {
    const a = indices[i], b = indices[next(i)]
    const side = sideOf(Math.min(a, b), Math.max(a, b))
    if (side === told) { firstAt[side] = i; alone[i] = 1; told++ } else alone[firstAt[side]] = 0
  }

  // The same point has a vertex in every face that meets there.
  const placeOf = numbering(vertexCount), places = []
  const welded = (at) => Math.round(positions[at] / WELD_MM)
  const nodeOfVertex = new Int32Array(vertexCount).fill(-1)
  const nodeOf = (i) => {
    if (nodeOfVertex[i] >= 0) return nodeOfVertex[i]
    const node = placeOf(welded(i * 3), welded(i * 3 + 1), welded(i * 3 + 2))
    if (node === places.length) places.push(place(i))
    return nodeOfVertex[i] = node
  }
  const segmentsOf = Array.from({ length: faceCount }, () => [])
  const lineOf = numbering(indices.length), facesAt = []
  for (let i = 0; i < indices.length; i++) {
    if (!alone[i]) continue
    const a = nodeOf(indices[i]), b = nodeOf(indices[next(i)])
    if (a === b) continue
    const key = lineOf(Math.min(a, b), Math.max(a, b)), face = faceOfTriangle[Math.floor(i / 3)]
    segmentsOf[face].push({ a, b, key })
    if (key === facesAt.length) facesAt.push([])
    facesAt[key].push(face)
  }

  // The outline of each face. Where a face meets itself (the seam of a cylinder) there is no edge.
  const outlines = segmentsOf.map((segments, face) => chains(segments.flatMap((s) => {
    const at = facesAt[s.key], others = at.filter(f => f !== face)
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
      const a = indices[t * 3] * 3, b = indices[t * 3 + 1] * 3, c = indices[t * 3 + 2] * 3
      const ux = positions[b] - positions[a], uy = positions[b + 1] - positions[a + 1], uz = positions[b + 2] - positions[a + 2]
      const vx = positions[c] - positions[a], vy = positions[c + 1] - positions[a + 1], vz = positions[c + 2] - positions[a + 2]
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

/**
 * The same lists after a trip between threads, where a `Vector3` arrives as plain data.
 * A point that several of them share is shared again.
 * @param {MeshElements} plain  @returns {MeshElements}
 */
export function revivedElements(plain) {
  /** @type {Map<object, Vector3>} */
  const made = new Map()
  const point = (p) => {
    if (!made.has(p)) made.set(p, new Vector3(p.x, p.y, p.z))
    return made.get(p)
  }
  const points = (list) => list.map(point)
  return {
    ...plain,
    vertices: points(plain.vertices),
    edges: plain.edges.map(e => ({
      ...e, points: points(e.points), round: e.round && { ...e.round, center: point(e.round.center) },
      ball: new Sphere(point(e.ball.center), e.ball.radius),
    })),
    faces: plain.faces.map(f => ({ ...f, corners: f.corners && points(f.corners), center: point(f.center), loops: f.loops.map(points) })),
  }
}
