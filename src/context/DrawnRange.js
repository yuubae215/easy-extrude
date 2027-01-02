/**
 * DrawnRange — where a thing may stand, drawn as a box on what it stands on (ADR-270): its middle
 * may be anywhere in a rectangle, and what it stands on may be so high.
 *
 * The box is no new fact of a document. Its sides are the ranges of two or three values (ADR-238,
 * ADR-240), so whoever looks for a combination of values, a person or an AI, stays inside it.
 *
 * Pure: every writer returns a new document.
 */
import { decisionOnVariable, layoutForChecks, markerOf, variableRefsOf } from './LayoutReferences.js'
import { decidedOf, freeValueName, sumOf, tidy, zeroFor } from './NumberValue.js'
import { entityOf, isScreenMadeRef, linkPosition, unlinkPosition, whyNotPosition } from './PositionValue.js'
import { STAYS, linkSize, unlinkSize, whyNotSize } from './SizeValue.js'
import { withValues } from './ManyTrial.js'
import { bodyRefOf } from '../domain/placedOnFrame.js'
import { quatMul, rotateVec3 } from '../domain/rotateVec3.js'

/** @typedef {[number, number]} Side  from, to (mm) */
/**
 * How far places are ahead of the robot and to its left, mm, where it looks squarely at them: an axis has no name on the screen.
 * @param {{x: number, y: number}} foot @param {{x: number, y: number}[]} places
 * @returns {{ahead: [number, number], left: [number, number]}}
 */
export function seenFromRobot(foot, places) {
  const off = places.map(p => ({ x: p.x - foot.x, y: p.y - foot.y })), sum = (/** @type {'x'|'y'} */ a) => off.reduce((n, p) => n + p[a], 0)
  const [fx, fy] = Math.abs(sum('x')) >= Math.abs(sum('y')) ? [sum('x') < 0 ? -1 : 1, 0] : [0, sum('y') < 0 ? -1 : 1]
  const ends = (/** @type {number[]} */ all) => /** @type {[number, number]} */ ([Math.min(...all), Math.max(...all)].map(n => Math.round(n) + 0))
  return { ahead: ends(off.map(p => p.x * fx + p.y * fy)), left: ends(off.map(p => p.y * fx - p.x * fy)) }
}

/** @typedef {{x: Side, y: Side, height: Side|null}} Box  `x`, `y` — of the thing's middle, as its position is written; `height` — of what it stands on, null = as it is */
/** @typedef {{x: number, y: number, z: number}} Vec3 */
/** @typedef {{position: Vec3, rotation: {x: number, y: number, z: number, w: number}}} Pose */

const IDENTITY = Object.freeze({ x: 0, y: 0, z: 0, w: 1 })
const SAME = 1e-3
const FLAT = /** @type {const} */ (['x', 'y'])
const isNumber = (/** @type {any} */ v) => typeof v === 'number' && Number.isFinite(v)
const hasBody = (/** @type {any} */ e) => e?.type === 'Solid' && [e.dimensions, e.position].every(v => v && isNumber(v.x) && isNumber(v.y) && isNumber(v.z))
const upright = (/** @type {Pose['rotation']} */ q) => rotateVec3({ x: 0, y: 0, z: 1 }, q).z > 1 - 1e-6
const plus = (/** @type {Vec3} */ a, /** @type {Vec3} */ b, times = 1) => ({ x: a.x + times * b.x, y: a.y + times * b.y, z: a.z + times * b.z })
const back = (/** @type {Pose['rotation']} */ q) => ({ x: -q.x, y: -q.y, z: -q.z, w: q.w })
const top = (/** @type {any} */ e) => e.position.z + e.dimensions.z / 2

/** Does a body without a parent stand on this one: its bottom on the top, its middle over it? @param {any} body @param {any} on */
function restsOn(body, on) {
  if (on.ref === body.ref || !upright(on.rotation ?? IDENTITY) || Math.abs(body.position.z - body.dimensions.z / 2 - top(on)) > 1) return false
  const at = rotateVec3(plus(body.position, on.position, -1), back(on.rotation ?? IDENTITY))
  return Math.abs(at.x) <= on.dimensions.x / 2 && Math.abs(at.y) <= on.dimensions.y / 2
}

/**
 * A thing and what it stands on, in the world, with these values.
 * @param {ContextDoc|null} doc @param {string|null} ref @param {import('./ManyTrial.js').Values} [values]
 * @returns {{on: {ref: string, name: string, size: Vec3, pose: Pose}, frame: Pose, size: Vec3, at: Vec3}|null}
 *   `frame` — what its position is measured from; `at` — its middle
 */
export function standingOf(doc, ref, values = {}) {
  const written = entityOf(doc, ref)
  if (written?.type !== 'Solid') return null
  const tried = Object.keys(values).length ? withValues(doc, values) : doc, layout = layoutForChecks(tried), bodies = (layout?.entities ?? []).filter(hasBody)
  const body = bodies.find(e => e.ref === ref)
  if (!body) return null
  const under = written.parentRef != null ? bodyRefOf(doc.specification.layout, written.parentRef) : null
  const on = written.parentRef != null ? bodies.find(e => e.ref === under) : bodies.find(e => restsOn(body, e))
  if (!on) return null
  const place = placeOf(tried, written), turn = body.rotation ?? IDENTITY
  const rotation = quatMul(turn, back(place.rotation))
  return {
    on: { ref: on.ref, name: on.name ?? on.ref, size: on.dimensions, pose: { position: on.position, rotation: on.rotation ?? IDENTITY } },
    frame: { rotation, position: plus(body.position, rotateVec3(place.position, rotation), -1) },
    size: body.dimensions, at: body.position,
  }
}
/** Its own pose as the document has it, the numbers read. */
function placeOf(/** @type {any} */ doc, /** @type {any} */ written) {
  const alone = layoutForChecks({ ...doc, specification: { layout: { entities: [{ ref: written.ref, type: written.type, position: written.position, rotation: written.rotation, dimensions: written.dimensions }] } } })
  const { position, rotation = IDENTITY } = alone.entities[0]
  return { position, rotation }
}

/** The one value a number reads alone, with a fixed number beside it. @param {any} node @returns {{ref: string, base: number}|null} */
function ownValue(node) {
  const sum = markerOf(node) ? sumOf(node) : null, [term, ...more] = sum?.terms ?? []
  return term && more.length === 0 && term[1] === 1 ? { ref: term[0], base: sum.base } : null
}

/** How many numbers of the document read a value. @param {any} doc @param {string} ref */
function readersOf(doc, ref) {
  const known = new Map([[ref, true]]), walk = (/** @type {any} */ node) => (node === null || typeof node !== 'object' ? 0
    : markerOf(node) ? Number(variableRefsOf(node, known).length > 0) : Object.values(node).reduce((n, v) => n + walk(v), 0))
  return walk(doc.specification?.layout) + walk(doc.acceptance) + (doc.requirements ?? []).filter((/** @type {any} */ r) => r.constrains?.includes(ref)).length
}

/** @param {ContextDoc} doc @param {any} written @param {any} body  what it stands on */
function valuesOfBox(doc, written, body) {
  const [x, y] = FLAT.map(a => ownValue(written.position?.[a])), height = ownValue(body?.dimensions?.z)
  return { x, y, height }
}

/**
 * The box somebody drew for this thing, as its values have it; null where its place has no range both ways.
 * @param {ContextDoc|null} doc @param {string|null} ref
 * @returns {(Box & {values: {x: string, y: string, height: string|null}})|null}
 */
export function boxOf(doc, ref) {
  const standing = standingOf(doc, ref)
  if (!standing) return null
  const { x, y, height } = valuesOfBox(doc, entityOf(doc, ref), entityOf(doc, standing.on.ref))
  const side = (/** @type {{ref: string, base: number}|null} */ v) => {
    const domain = v && (doc.variables ?? []).find(d => d.ref === v.ref)?.domain
    return Array.isArray(domain) && domain.every(isNumber) ? /** @type {Side} */ (domain.map(n => tidy(n + v.base))) : null
  }
  const [sx, sy, sh] = [x, y, height].map(side)
  return sx && sy ? { x: sx, y: sy, height: sh, values: { x: x.ref, y: y.ref, height: sh ? height.ref : null } } : null
}

/** The things of the document a box is drawn for, in its order. @param {ContextDoc|null} doc @returns {string[]} */
export const boxedThings = (doc) => (doc?.specification?.layout?.entities ?? []).filter(e => e.type === 'Solid' && boxOf(doc, e.ref)).map(e => e.ref)

/**
 * Why no range can be drawn for where this stands, in words, or null.
 * @param {ContextDoc|null} doc @param {string|null} ref
 * @returns {string|null}
 */
export function whyNotDrawn(doc, ref) {
  const standing = standingOf(doc, ref)
  if (!standing) return 'It stands on nothing that can be drawn on.'
  const { on, frame } = standing, written = entityOf(doc, ref), body = entityOf(doc, on.ref)
  if (body.innerDimensions) return `It lies in ${on.name}. A range is drawn on a flat top.`
  if (!upright(on.pose.rotation) || !upright(frame.rotation)) return `${on.name} is turned over or leans. A range is drawn on its top.`
  const way = rotateVec3({ x: 1, y: 0, z: 0 }, quatMul(back(frame.rotation), on.pose.rotation))
  if (Math.min(Math.abs(way.x), Math.abs(way.y)) > 1e-4) return `It is measured at an angle to ${on.name}.`
  for (const a of FLAT) {
    const node = written.position?.[a]
    if (!markerOf(node)) continue
    const own = ownValue(node)
    if (!own || readersOf(doc, own.ref) > 1) return `${a.toUpperCase()} of its position is decided by ${node.$variable ?? node.$expr}, which something else reads too. Let go of it first.`
  }
  return null
}

/** Why what it stands on can have no range of heights, in words, or null. @param {ContextDoc|null} doc @param {string|null} ref @returns {string|null} */
export function whyNotHigher(doc, ref) {
  const standing = standingOf(doc, ref)
  if (!standing) return 'It stands on nothing that has a height.'
  const { ref: on, name } = standing.on, body = entityOf(doc, on), node = body.dimensions.z
  if (markerOf(node)) {
    const own = ownValue(node), others = own && (doc.specification.layout.entities.some(e => e.ref !== on && Object.values(e.dimensions ?? {}).some(n => markerOf(n) && variableRefsOf(n, new Map([[own.ref, true]])).length))
      || (doc.acceptance ?? []).some(c => readersOf({ acceptance: [c] }, own.ref)))
    return !own || others ? `The height of ${name} is decided by ${node.$variable ?? node.$expr}, which something else reads too. Let go of it first.` : null
  }
  const now = Number(node)
  return whyNotSize(doc, on, 'z', now, { variable: 'v_height_asked', isNew: true, zeroAt: 0, domain: [now - Math.min(1, now / 2), now + 1], stays: STAYS.LOW })
}

/**
 * A rectangle drawn on top of what a thing stands on, as the box of its middle.
 * @param {ContextDoc} doc @param {string} ref
 * @param {{center: {x: number, y: number}, size: number[]}} drawn  in the frame of the body drawn on, its origin the middle of it
 * @returns {Box}
 */
export function boxDrawn(doc, ref, { center, size: [w, d] }) {
  const { on, frame } = standingOf(doc, ref), { height } = boxOf(doc, ref) ?? { height: null }
  const corners = [[-1, -1], [1, 1]].map(([i, j]) => {
    const world = plus(on.pose.position, rotateVec3({ x: center.x + i * w / 2, y: center.y + j * d / 2, z: 0 }, on.pose.rotation))
    return rotateVec3(plus(world, frame.position, -1), back(frame.rotation))
  })
  const side = (/** @type {'x'|'y'} */ a) => /** @type {Side} */ (corners.map(c => Math.round(c[a])).sort((p, q) => p - q))
  return { x: side('x'), y: side('y'), height }
}

/** Where the middle of the thing stands in the world. @param {{on: {size: Vec3, pose: Pose}, frame: Pose}} standing @param {number} x @param {number} y @param {number} height  of what it stands on @returns {Vec3}  on its top */
export function worldPlace({ on, frame }, x, y, height) {
  const p = plus(frame.position, rotateVec3({ x, y, z: 0 }, frame.rotation))
  return { x: p.x, y: p.y, z: on.pose.position.z - on.size.z / 2 + height }
}

const within = (/** @type {number} */ v, /** @type {Side} */ [lo, hi]) => Math.max(lo, Math.min(hi, v))

/**
 * What changes when the thing has to come into the box: each side it is outside of, as it is now and at the nearest place inside.
 * @param {any} doc @param {string} ref @param {Box} box @returns {{side: 'x'|'y'|'height', from: number, to: number}[]}  empty = it stands inside
 */
export function movesInto(doc, ref, box) {
  const standing = standingOf(doc, ref), { position } = placeOf(doc, entityOf(doc, ref))
  return /** @type {const} */ (['x', 'y', 'height']).flatMap(side => {
    const range = box[side], from = side === 'height' ? standing.on.size.z : position[side]
    return range === null || Math.abs(within(from, range) - from) <= SAME ? [] : [{ side, from: tidy(from), to: tidy(within(from, range)) }]
  })
}

/** Give a value this range, and where nobody else decided it, a number in it. */
function narrow(/** @type {any} */ clone, /** @type {string} */ ref, /** @type {Side} */ domain) {
  const variable = clone.variables.find((/** @type {any} */ v) => v.ref === ref), now = decidedOf(clone, ref)
  variable.domain = domain.map(tidy)
  if (now === null || within(now, domain) === now) return
  const d = /** @type {any} */ (decisionOnVariable(clone.decisions, ref))
  if (d.status !== 'proposed') throw new Error(`${ref} is decided to be ${now}, which is outside. Draw the range around it`)
  if (d.nominals) d.nominals[ref] = tidy(within(now, domain))
  else d.nominal = tidy(within(now, domain))
}

/**
 * Write a box: its sides become the ranges of the values the thing and what it stands on are
 * placed by; those that read no value yet get one. Outside the box, it goes to the nearest place in it.
 * @param {ContextDoc} doc @param {string} ref @param {Box} box
 * @returns {ContextDoc}
 * @throws {Error} in words, when it cannot be
 */
export function writeBox(doc, ref, box) {
  const refusal = whyNotDrawn(doc, ref) ?? (box.height ? whyNotHigher(doc, ref) : null)
  if (refusal) throw new Error(refusal)
  for (const side of [box.x, box.y, ...(box.height ? [box.height] : [])]) if (!(side[1] - side[0] > SAME)) throw new Error('The range needs some width both ways')
  const { on } = standingOf(doc, ref)
  const nameOf = (/** @type {string} */ r) => { const { name } = entityOf(doc, r); return /^[\w ]+$/.test(name ?? '') ? name.trim().toLowerCase() : isScreenMadeRef(r) ? 'thing' : r }
  /** @param {ContextDoc} d @param {number} now @param {Side} side */
  const fresh = (d, of, what, now, side, says) => ({ variable: freeValueName(d, nameOf(of), what), isNew: true, zeroAt: 0, domain: /** @type {Side} */ ([Math.min(now, side[0]), Math.max(now, side[1])]), description: `${entityOf(doc, of).name ?? of}, ${says}` })
  const given = (/** @type {ContextDoc} */ d, /** @type {any} */ node, /** @type {Side} */ side) => {
    const own = ownValue(node), clone = structuredClone(d)
    narrow(clone, own.ref, /** @type {Side} */ (side.map(n => n - own.base)))
    return clone
  }
  let out = doc
  for (const a of FLAT) {
    const node = entityOf(out, ref).position[a]
    if (!markerOf(node)) {
      const link = fresh(out, ref, a, node, box[a], `${a.toUpperCase()} of its position`), said = whyNotPosition(out, ref, node, link)
      if (said) throw new Error(said)
      out = linkPosition(out, ref, a, link)
    }
    out = given(out, entityOf(out, ref).position[a], box[a])
  }
  const tall = () => entityOf(out, on.ref).dimensions.z, loose = entityOf(out, ref).parentRef == null
  if (box.height) {
    if (!markerOf(tall())) out = linkSize(out, on.ref, 'z', { ...fresh(out, on.ref, 'height', tall(), box.height, 'its height'), stays: STAYS.LOW })
    // One that only stands there, placed from the world, goes up and down with it by the same value.
    const { z } = entityOf(out, ref).position, { ref: value } = ownValue(tall())
    if (loose && !markerOf(z)) out = linkPosition(out, ref, 'z', { variable: value, isNew: false, zeroAt: zeroFor(z, decidedOf(out, value)) })
    out = given(out, tall(), box.height)
  } else if (markerOf(tall()) && boxOf(doc, ref)?.height) {
    out = unlinkSize(loose ? unlinkPosition(out, ref, 'z') : out, on.ref, 'z')
  }
  return out
}

/** @typedef {import('../types/context-file').ContextDoc} ContextDoc */
