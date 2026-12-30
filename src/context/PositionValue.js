/**
 * PositionValue — a number of a thing's position becomes a value to decide, from the screen (ADR-238).
 * What is fastened to the thing goes where the value takes it (ADR-239).
 *
 * Pure: every writer returns a new document.
 */
import { markerOf, valuesForChecks } from './LayoutReferences.js'
import { NUMBER_UNIT, dropStoodProposals, goingWith, notGoingWith, readsValue, sumOf, takeValue, whyNotLink } from './NumberValue.js'
import { keepFastened, whyNotMoved } from './FastenedWith.js'
import { isTurned } from '../domain/turnedRotation.js'
import { rotateVec3 } from '../domain/rotateVec3.js'

/** @typedef {'x'|'y'|'z'} Axis */
/** @typedef {import('./NumberValue.js').Link} Link */
/** @type {readonly Axis[]} */
export const AXES = Object.freeze(['x', 'y', 'z'])
const KIND = Object.freeze({ unit: NUMBER_UNIT.LENGTH })

/** A ref the screen made up when a thing was put on it: it says nothing to a reader, the thing's name does. */
export const isScreenMadeRef = (/** @type {string} */ ref) => /^[a-z]+_\d+_\d{10,}$/.test(ref)

export const entityOf = (/** @type {object|null} */ doc, /** @type {string|null} */ ref) => doc?.specification?.layout?.entities?.find(e => e.ref === ref) ?? null
/** A frame may say its place under either name; the compiler reads both. */
const placeOf = (entity) => entity?.position ?? entity?.translation ?? null

/**
 * What decides each number of a thing's position instead of a typed one.
 * @param {ContextDoc|null} doc @param {string|null} ref
 * @returns {{axis: Axis, variables: string[], says: string, bySize: boolean}[]}  only the axes that read something;
 *   `says` — as it is written; `bySize` — it only keeps a side of the thing where it is while the size changes (ADR-240)
 */
export function readAxes(doc, ref) {
  const entity = entityOf(doc, ref), place = placeOf(entity), sizes = AXES.flatMap(a => readsValue(doc, entity?.dimensions?.[a])?.variables ?? [])
  return AXES.flatMap(axis => {
    const read = readsValue(doc, place?.[axis]), terms = [...sumOf(place?.[axis])?.terms ?? []]
    return read ? [{ axis, ...read, bySize: terms.length > 0 && terms.every(([v, times]) => followsSize(times) && sizes.includes(v)) }] : []
  })
}
/** A place that goes with a value itself does so once; one that keeps a side of a body still goes with part of it. */
export const followsSize = (/** @type {number} */ times) => Math.abs(times) !== 1

/** Does the place of a body keep one of its sides where it is while a value changes this size? @param {any} entity @param {Axis} axis */
export function keepsSide(entity, axis) {
  const size = [...sumOf(entity?.dimensions?.[axis])?.terms.keys() ?? []]
  return AXES.some(a => [...sumOf(placeOf(entity)?.[a])?.terms ?? []].some(([v, times]) => followsSize(times) && size.includes(v)))
}

/**
 * May somebody turn a thing to face this way? Not where a value turns it (ADR-241), and not where
 * it would no longer stand on the side it keeps (ADR-240). @param {any} entity  as written @param {{x: number, y: number, z: number, w: number}} rotation
 * @returns {boolean}
 */
export function mayFace(entity, rotation) {
  if (isTurned(entity.rotation)) return false
  return AXES.every(axis => {
    if (!keepsSide(entity, axis)) return true
    const way = { x: 0, y: 0, z: 0, [axis]: 1 }, [a, b] = [entity.rotation ?? { x: 0, y: 0, z: 0, w: 1 }, rotation].map(q => rotateVec3(way, q))
    return AXES.every(k => Math.abs(a[k] - b[k]) < 1e-6)
  })
}

/** What stands in the way of tying this axis, in words, or null. @param {ContextDoc|null} doc @param {string|null} ref @param {number} now @param {Link} link */
export const whyNotPosition = (doc, ref, now, link) => whyNotMoved(doc, ref) ?? whyNotLink(doc, now, link, KIND)

/**
 * Have one number of a thing's position read a value.
 * @param {ContextDoc} doc @param {string} ref @param {Axis} axis @param {Link} link
 * @throws {Error} what `whyNotPosition` says
 */
export function linkPosition(doc, ref, axis, link) {
  const clone = structuredClone(doc), place = placeOf(entityOf(clone, ref))
  if (!place) throw new Error(`"${ref}" has no position in the document`)
  const read = readAxes(doc, ref).find(a => a.axis === axis), now = valuesForChecks(place[axis], doc)
  if (read && !read.bySize) throw new Error(`${axis.toUpperCase()} is decided by "${read.says}" already`)
  const refusal = whyNotPosition(doc, ref, now, link)
  if (refusal) throw new Error(refusal)
  const taken = takeValue(clone, now, link, KIND)
  // One that keeps a side of the body where it is (ADR-240) goes on doing so.
  place[axis] = read ? goingWith(place[axis], link.variable, 1, link.zeroAt - now) : taken
  return keepFastened(clone)
}

/**
 * Write the number the thing stands at again.
 * @param {ContextDoc} doc @param {string} ref @param {Axis} axis
 */
export function unlinkPosition(doc, ref, axis) {
  const clone = structuredClone(doc), place = placeOf(entityOf(clone, ref)), read = readsValue(doc, place?.[axis])
  if (!read) return clone
  place[axis] = notGoingWith(place[axis], (_v, times) => !followsSize(times), doc)
  dropStoodProposals(clone, read.variables)
  return clone
}

/**
 * A place somebody put the thing at, without the numbers a value decides: those are moved by their value only.
 * @param {any} was  the position as written @param {{x: number, y: number, z: number}} now
 */
export const keepRead = (was, now) => Object.fromEntries(AXES.map(a => [a, markerOf(was?.[a]) ? was[a] : now[a]]))

/**
 * The decided numbers a move would have changed, by what decides them; `turn` stands for the way it faces (ADR-241).
 * @param {ContextDoc} doc @param {string} ref @param {{position?: {x: number, y: number, z: number}, rotation?: {x: number, y: number, z: number, w: number}}} pose
 * @returns {{axis: Axis|'turn', says: string}[]}
 */
export function heldBack(doc, ref, { position, rotation }) {
  const entity = entityOf(doc, ref), place = placeOf(entity)
  const held = position ? readAxes(doc, ref).filter(({ axis }) => {
    const stands = valuesForChecks(place[axis], doc)
    return typeof stands === 'number' && Math.abs(stands - position[axis]) > 1e-3
  }) : []
  if (!rotation || !entity || mayFace(entity, rotation)) return held
  const q = valuesForChecks({ rotation: entity.rotation ?? { x: 0, y: 0, z: 0, w: 1 } }, doc).rotation
  const same = Math.abs(q.x * rotation.x + q.y * rotation.y + q.z * rotation.z + q.w * rotation.w) > 1 - 1e-7
  const by = isTurned(entity.rotation) ? entity.rotation.turns.map(t => t.by) : AXES.filter(a => keepsSide(entity, a)).map(a => entity.dimensions[a])
  return same ? held : [...held, { axis: 'turn', says: by.flatMap(node => readsValue(doc, node)?.says ?? []).join(' and ') }]
}

/** @typedef {import('../types/context-file').ContextDoc} ContextDoc */
