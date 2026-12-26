/**
 * measurement — what a measurement measures, and what it reads now (ADR-213).
 *
 * Three kinds, because they are three facts: the distance of two points, the
 * size of one edge (its length, or how big round it is), the perpendicular gap of two parallel faces. A
 * measurement keeps WHAT it measures (`MeasureLine.measures`); the number is
 * read from the measured things every time and is never kept, so it cannot
 * outlive a move.
 *
 * An element is named by its object and its place in that object's own list
 * (`vertices` / `edges` / `faces`), which survives save and load and a merge
 * that gives the objects new ids.
 *
 * Pure: no scene access (`objectOf` is passed in), no view.
 */
import { Vector3 } from 'three'

/** The three things a measurement can say. Values are the scene file's words (scene/1.5). */
export const MEASURE_KIND = Object.freeze({
  DISTANCE:    'distance',
  EDGE_LENGTH: 'edgeLength',
  FACE_GAP:    'faceGap',
})

/** What a measurement answers. Derived on every read; only `VALUE` carries a number. */
export const READING = Object.freeze({
  VALUE:        'value',
  NOT_PARALLEL: 'notParallel',
  GONE:         'gone',
})

/** What the number of a round edge is; a length says nothing. */
export const SIZE = Object.freeze({ DIAMETER: 'diameter', RADIUS: 'radius' })

export const ELEMENT_TYPE = Object.freeze({ VERTEX: 'vertex', EDGE: 'edge', FACE: 'face' })

/**
 * Two faces are parallel up to this angle. The gap a tilt hides within one
 * face is width × sin(angle): about 1.7 mm over a 1000 mm face.
 */
export const PARALLEL_TOLERANCE_DEG = 0.1

/** Facing areas below this (mm²) are an edge met by an edge, not a place to draw in. */
const MIN_FACING_AREA = 1e-6

/**
 * @typedef {{ objectId: string, type: 'vertex'|'edge'|'face', index: number }} ElementRef
 * @typedef {Readonly<{ kind: 'distance', from: ElementRef|null, to: ElementRef|null }>
 *         | Readonly<{ kind: 'edgeLength', edge: ElementRef }>
 *         | Readonly<{ kind: 'faceGap', from: ElementRef, to: ElementRef }>} Measures
 *   `null` in a distance is a point in space that follows nothing.
 * @typedef {{ state: 'value', value: number, size?: 'diameter'|'radius', p1: Vector3, p2: Vector3, reach: [Vector3, Vector3]|null }
 *         | { state: 'notParallel', angleDeg: number, p1: Vector3, p2: Vector3 }
 *         | { state: 'gone', what: 'edge'|'face', p1: Vector3, p2: Vector3 }} Reading
 *   `reach` is the thin line from the end of the gap to a face that does not lie across from it.
 */

const LIST_OF = { vertex: 'vertices', edge: 'edges', face: 'faces' }

/** The element a ref names, or null when the object or the element is not there. */
export function elementOf(ref, objectOf) {
  const obj = ref && objectOf(ref.objectId)
  if (!obj) return null
  // An imported shape has no graph: it reads the element back from its triangles (ADR-220).
  return (obj.elementAt ? obj.elementAt(ref.type, ref.index) : obj[LIST_OF[ref.type]]?.[ref.index]) ?? null
}

const mean = (points) => points.reduce((sum, p) => sum.add(p), new Vector3()).divideScalar(points.length)

/** The point a ref stands for: a vertex, the middle of an edge, the centre of a round edge or of a face. */
export function pointOf(ref, objectOf) {
  const el = elementOf(ref, objectOf)
  if (!el) return null
  if (ref.type === ELEMENT_TYPE.VERTEX) return el.position.clone()
  if (ref.type === ELEMENT_TYPE.EDGE)   return el.round ? el.round.center.clone() : mean([el.v0.position, el.v1.position])
  return el.center?.clone() ?? mean(el.corners)
}

/** Unit normal of a flat outline (for four corners, the cross of the diagonals), or null for a face of no area. */
function normalOf(outline) {
  const n = new Vector3()
  outline.forEach((p, i) => n.add(p.clone().sub(outline[0]).cross(outline[(i + 1) % outline.length].clone().sub(outline[0]))))
  return n.lengthSq() > 0 ? n.normalize() : null
}

/** The part of convex polygon `subject` inside convex polygon `clip` (2D, Sutherland–Hodgman). */
function clipConvex(subject, clip) {
  const turn = (a, b, p) => (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)
  const sign = Math.sign(areaOf(clip)) || 1
  let out = subject
  for (let i = 0; i < clip.length && out.length > 0; i++) {
    const a = clip[i], b = clip[(i + 1) % clip.length]
    const side = out.map(p => sign * turn(a, b, p))
    out = out.flatMap((p, k) => {
      const next = (k + 1) % out.length
      const kept = side[k] >= 0 ? [p] : []
      if ((side[k] >= 0) === (side[next] >= 0)) return kept
      const t = side[k] / (side[k] - side[next])
      return [...kept, { x: p.x + t * (out[next].x - p.x), y: p.y + t * (out[next].y - p.y) }]
    })
  }
  return out
}

/** Signed area of a 2D polygon. */
const areaOf = (poly) => poly.reduce((sum, p, i) => {
  const q = poly[(i + 1) % poly.length]
  return sum + (p.x * q.y - q.x * p.y) / 2
}, 0)

/** The point of a face's outline nearest to `p`. */
function nearestOnOutline(outline, p) {
  let best = null
  outline.forEach((a, i) => {
    const ab = outline[(i + 1) % outline.length].clone().sub(a)
    const t = Math.min(1, Math.max(0, p.clone().sub(a).dot(ab) / (ab.lengthSq() || 1)))
    const at = a.clone().addScaledVector(ab, t)
    if (!best || at.distanceToSquared(p) < best.distanceToSquared(p)) best = at
  })
  return best
}

/**
 * The gap of two faces, measured square to them. Sliding one along the other
 * does not change it.
 *
 * The line is drawn in the middle of where the two face each other. When they
 * do not, it starts at the middle of `a` and `reach` leads on to `b`.
 *
 * @param {Vector3[]} a  its corners, in loop order; convex
 * @param {Vector3[]} b  its corners, in loop order; convex
 * @returns {Reading}
 */
export function faceGap(a, b) {
  const ca = mean(a), cb = mean(b)
  const na = normalOf(a), nb = normalOf(b)
  // A face pressed flat has no direction: it is parallel to nothing.
  if (!na || !nb) return { state: READING.NOT_PARALLEL, angleDeg: 90, p1: ca, p2: cb }
  if (na.dot(nb) < 0) nb.negate()
  // atan2, not acos: acos cannot tell small angles apart near 1.
  const angleDeg = Math.atan2(new Vector3().crossVectors(na, nb).length(), na.dot(nb)) * 180 / Math.PI
  if (angleDeg > PARALLEL_TOLERANCE_DEG) return { state: READING.NOT_PARALLEL, angleDeg, p1: ca, p2: cb }

  // The direction between the two normals, so that picking them the other way round reads the same.
  const n = na.clone().add(nb).normalize()
  const signed = cb.clone().sub(ca).dot(n)

  const u = a[1].clone().sub(a[0]).projectOnPlane(n).normalize()
  const v = new Vector3().crossVectors(n, u)
  const flat = (p) => { const d = p.clone().sub(ca); return { x: d.dot(u), y: d.dot(v) } }
  const facing = clipConvex(a.map(flat), b.map(flat))
  const across = facing.length >= 3 && Math.abs(areaOf(facing)) > MIN_FACING_AREA

  const p1 = ca.clone()
  if (across) {
    p1.addScaledVector(u, facing.reduce((s, p) => s + p.x, 0) / facing.length)
      .addScaledVector(v, facing.reduce((s, p) => s + p.y, 0) / facing.length)
  }
  const p2 = p1.clone().addScaledVector(n, signed)
  return { state: READING.VALUE, value: Math.abs(signed), p1, p2, reach: across ? null : [p2.clone(), nearestOnOutline(b, p2)] }
}

/** @returns {Reading} the distance of two points in space */
export const distanceReading = (p1, p2) =>
  ({ state: READING.VALUE, value: p1.distanceTo(p2), p1: p1.clone(), p2: p2.clone(), reach: null })

/**
 * The size of one edge, as a drawing gives it: the length of a straight one, the
 * diameter of a whole circle, the radius of an arc. Null for any other curve.
 * @returns {Reading|null}
 */
export function edgeReading(edge) {
  const { v0, v1, round, straight = true } = edge
  if (straight) return distanceReading(v0.position, v1.position)
  if (!round) return null
  const { center, radius, full } = round
  if (!full) return { state: READING.VALUE, value: radius, size: SIZE.RADIUS, p1: center.clone(), p2: round.middle.clone(), reach: null }
  const p1 = v0.position.clone()
  return { state: READING.VALUE, value: 2 * radius, size: SIZE.DIAMETER, p1, p2: center.clone().multiplyScalar(2).sub(p1), reach: null }
}

/** A difference smaller than this (mm) is no way to go: it is what float32 leaves over. */
const NO_LEG_MM = 1e-3

/**
 * The way from `p1` to `p2` along the axes only: X, then Y, then Z. Empty when
 * one axis is enough, because the straight line is that way already.
 *
 * @param {Vector3} p1
 * @param {Vector3} p2
 * @returns {{ axis: 'x'|'y'|'z', from: Vector3, to: Vector3 }[]}
 */
export function axisLegs(p1, p2) {
  const legs = []
  let from = p1.clone()
  for (const axis of /** @type {const} */ (['x', 'y', 'z'])) {
    if (Math.abs(p2[axis] - p1[axis]) < NO_LEG_MM) continue
    const to = from.clone()
    to[axis] = p2[axis]
    legs.push({ axis, from, to })
    from = to
  }
  return legs.length > 1 ? legs : []
}

/**
 * What a measurement reads now.
 *
 * A distance whose point lost its object keeps that point where it last was
 * (ADR-028). A length or a gap says that its edge or face is gone: the number
 * was about that thing.
 *
 * @param {import('./MeasureLine.js').MeasureLine} line
 * @param {(id: string) => object|null|undefined} objectOf
 * @returns {Reading}
 */
export function readMeasurement(line, objectOf) {
  const m = line.measures
  if (m.kind === MEASURE_KIND.DISTANCE) {
    return distanceReading(pointOf(m.from, objectOf) ?? line.p1, pointOf(m.to, objectOf) ?? line.p2)
  }
  const gone = (what) => ({ state: READING.GONE, what, p1: line.p1.clone(), p2: line.p2.clone() })
  if (m.kind === MEASURE_KIND.EDGE_LENGTH) {
    const e = elementOf(m.edge, objectOf)
    return (e && edgeReading(e)) ?? gone(ELEMENT_TYPE.EDGE)
  }
  const a = elementOf(m.from, objectOf), b = elementOf(m.to, objectOf)
  return a?.corners && b?.corners ? faceGap(a.corners, b.corners) : gone(ELEMENT_TYPE.FACE)
}

/** Every element a measurement is about (0..2). */
export const measuredRefs = (measures) =>
  [measures.edge, measures.from, measures.to].filter(Boolean)

// ── The scene file ───────────────────────────────────────────────────────────

/** Before scene/1.5 an element was named by its id, which ends in its place in the list. */
const OLD_ELEMENT_ID = /_[vef](\d+)$/

/** @returns {ElementRef|null} */
function readRef(raw, types, remapId) {
  if (raw === null || raw === undefined) return null
  const { objectId, type, index } = raw
  if (typeof objectId !== 'string' || !types.includes(type) || !Number.isInteger(index) || index < 0) {
    throw new Error(`a measurement names something that is not a ${types.join(' / ')} of an object`)
  }
  return Object.freeze({ objectId: remapId(objectId), type, index })
}

/** An end from before scene/1.5. One that cannot be read is a point that follows nothing: an old file still opens. */
function readOldEnd(raw, remapId) {
  const at = OLD_ELEMENT_ID.exec(raw?.elementId ?? '')
  if (!at || typeof raw.objectId !== 'string' || !LIST_OF[raw.type]) return null
  return Object.freeze({ objectId: remapId(raw.objectId), type: raw.type, index: Number(at[1]) })
}

/**
 * What a `MeasureLine` entry of a scene file measures. An entry from before
 * scene/1.5 says nothing about it and is the distance it always was.
 *
 * @param {object} dto
 * @param {(id: string) => string} [remapId]  how this load renames objects
 * @returns {Measures}
 * @throws {Error} on an entry that names no known kind or no usable element
 */
export function measuresFromDto(dto, remapId = (id) => id) {
  const { DISTANCE, EDGE_LENGTH, FACE_GAP } = MEASURE_KIND
  if (dto.measures === undefined) {
    return Object.freeze({ kind: DISTANCE, from: readOldEnd(dto.anchorRef0, remapId), to: readOldEnd(dto.anchorRef1, remapId) })
  }
  const m = dto.measures ?? {}
  const ref = (raw, ...types) => {
    const r = readRef(raw, types, remapId)
    if (!r) throw new Error(`a measurement of kind ${m.kind} names no ${types.join(' / ')}`)
    return r
  }
  if (m.kind === DISTANCE) {
    const any = Object.values(ELEMENT_TYPE)
    return Object.freeze({ kind: DISTANCE, from: readRef(m.from, any, remapId), to: readRef(m.to, any, remapId) })
  }
  if (m.kind === EDGE_LENGTH) return Object.freeze({ kind: EDGE_LENGTH, edge: ref(m.edge, ELEMENT_TYPE.EDGE) })
  if (m.kind === FACE_GAP) {
    return Object.freeze({ kind: FACE_GAP, from: ref(m.from, ELEMENT_TYPE.FACE), to: ref(m.to, ELEMENT_TYPE.FACE) })
  }
  throw new Error(`unknown kind of measurement: ${m.kind}`)
}

/** The plain-JSON form of `measures` (scene/1.5). */
export const measuresToDto = (measures) => structuredClone(measures)
