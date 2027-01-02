/**
 * SizeValue — a size of a body becomes a value to decide (ADR-240).
 *
 * A layout measures a body from its middle, so a size alone would sink a bench into the floor as
 * it grows. Whoever ties the size says what stays where it is: a side, or the middle. What sits on
 * the side that moves goes with it; what is elsewhere on the body keeps its distance from what
 * stays. The walls and the floor of a tray keep their thickness.
 *
 * Pure: every writer returns a new document.
 */
import { markerOf, valuesForChecks } from './LayoutReferences.js'
import { NUMBER_UNIT, decidedOf, dropStoodProposals, goingWith, linkableValues, moved, notGoingWith, numberOf, readsValue, sumOf, takeValue, tidy, whyNotLink } from './NumberValue.js'
import { AXES, entityOf, followsSize } from './PositionValue.js'
import { keepFastened, whyNotMoved } from './FastenedWith.js'
import { bodyRefOf, carriesSource } from '../domain/placedOnFrame.js'
import { rotateVec3 } from '../domain/rotateVec3.js'
import { isTurned, quatOfTurns } from '../domain/turnedRotation.js'
import { hollowBodyGap, trayNormalFormGap } from '../domain/hollowBody.js'

/** @typedef {import('./PositionValue.js').Axis} Axis */
/** @typedef {import('./NumberValue.js').Link & {stays: 'low'|'middle'|'high'}} SizeLink */
/** What stays where it is while the size changes: the side towards minus, the middle, or the side towards plus. */
export const STAYS = Object.freeze({ LOW: 'low', MIDDLE: 'middle', HIGH: 'high' })
const KIND = Object.freeze({ unit: NUMBER_UNIT.LENGTH, above: 0 })
const SAME = 1e-6
const IDENTITY = Object.freeze({ x: 0, y: 0, z: 0, w: 1 })

/** The sizes of a body a value decides. @param {ContextDoc|null} doc @param {string|null} ref @returns {{axis: Axis, variables: string[], says: string}[]} */
export const readSizes = (doc, ref) => AXES.flatMap(axis => {
  const read = readsValue(doc, entityOf(doc, ref)?.dimensions?.[axis])
  return read ? [{ axis, ...read }] : []
})

const carrying = (/** @type {object|null} */ doc, /** @type {string|null} */ ref) => (ref === null ? null
  : (doc?.specification?.layout?.constraints ?? []).find(c => carriesSource(c) && bodyRefOf(doc.specification.layout, c.source) === ref) ?? null)
/** Is this body placed by a joint (ADR-239)? @param {ContextDoc|null} doc @param {string|null} ref */
export const isCarried = (doc, ref) => carrying(doc, ref) !== null
const isOwnOrigin = (/** @type {string} */ end, /** @type {string} */ ref) => end === `${ref}_origin` || end === ref

/** Is it held by a frame on it? Then that point stays, whatever its size. @param {ContextDoc|null} doc @param {string|null} ref */
export function staysAtJoint(doc, ref) {
  const joint = carrying(doc, ref)
  return joint !== null && !isOwnOrigin(joint.source, ref)
}

/** Everything said to be somewhere on this body: its own frames, what is placed from it or its origin, and what is fastened there. @param {object} layout @param {object} body @returns {{place: object, name: string}[]} */
export const onBody = (layout, body) => [
  ...(body.frames ?? []).filter(f => f.translation).map(f => ({ place: f.translation, name: f.name ?? f.ref })),
  ...layout.entities.filter(e => (e.parentRef === body.ref || e.parentRef === `${body.ref}_origin`) && (e.position ?? e.translation)).map(e => ({ place: e.position ?? e.translation, name: e.name ?? e.ref })),
  ...(layout.constraints ?? []).filter(c => carriesSource(c) && isOwnOrigin(c.target, body.ref)).map(c => ({ place: c.at.position, name: layout.entities.find(e => e.ref === bodyRefOf(layout, c.source))?.name ?? c.source })),
]

/** How far a point of the body goes, per mm the body grows, measured from its middle. @param {number} at @param {number} size @param {string} stays */
function shiftOf(at, size, stays) {
  if (Math.abs(at) < SAME) return 0
  if (Math.abs(at) > size / 2 - SAME) return Math.sign(at) / 2   // on a side, or beyond it
  return stays === STAYS.LOW ? -0.5 : stays === STAYS.HIGH ? 0.5 : 0
}

/** What the size takes along: numbers of the document, each with how far it goes per mm. @returns {{holder: object, key: string, times: number, name: string}[]} */
function goesAlong(/** @type {ContextDoc} */ doc, layout, body, axis, size, stays) {
  const numberIn = (/** @type {any} */ node) => { const n = valuesForChecks(node ?? 0, doc); return typeof n === 'number' ? n : 0 }
  const joint = carrying(/** @type {any} */ ({ specification: { layout } }), body.ref), place = joint?.at ?? body
  const rotation = isTurned(place.rotation) ? place.rotation.from : place.rotation ?? IDENTITY
  const way = rotateVec3({ x: 0, y: 0, z: 0, [axis]: stays === STAYS.LOW ? 0.5 : -0.5 }, rotation)
  const itself = stays === STAYS.MIDDLE || staysAtJoint(/** @type {any} */ ({ specification: { layout } }), body.ref) ? [] : AXES.map(key => ({ holder: place.position, key, times: way[key], name: '' }))
  const others = onBody(layout, body).map(({ place, name }) => ({ holder: place, key: axis, times: shiftOf(numberIn(place[axis]), size, stays), name }))
  const inner = body.innerDimensions ? [{ holder: body.innerDimensions, key: axis, times: 1, name: 'its inside' }] : []
  return [...itself, ...others, ...inner].filter(g => !(Math.abs(g.times) < SAME))
}

/**
 * What stands in the way of tying this size, in words, or null.
 * @param {ContextDoc|null} doc @param {string|null} ref  null = the document does not hold the body yet
 * @param {Axis} axis @param {number} now @param {SizeLink} link
 * @returns {string|null}
 */
export function whyNotSize(doc, ref, axis, now, link) {
  const refusal = whyNotLink(doc, now, link, KIND), body = entityOf(doc, ref)
  if (refusal || !body) return refusal
  const { layout } = doc.specification, stays = staysAtJoint(doc, ref) ? STAYS.MIDDLE : link.stays
  const own = whyNotMoved(doc, ref)
  if (own && !isCarried(doc, ref)) return own   // that it is carried itself is no hindrance
  if (stays !== STAYS.MIDDLE && !body.position) return 'It has no position written. Move it once first.'
  if (stays !== STAYS.MIDDLE && isTurned(body.rotation) && body.rotation.turns.some(t => t.about !== axis)) return 'A value turns it. Let its middle stay.'
  for (const { holder, key, name } of goesAlong(doc, layout, body, axis, now, stays)) {
    const sum = sumOf(holder[key] ?? 0)
    if (sum && !sum.terms.has(link.variable)) continue
    const says = readsValue(doc, holder[key])?.says
    return name ? `${name} is placed by ${says}. Let go of that first.` : `${key.toUpperCase()} of its position is decided by ${says}. Let its middle stay, or let go of that first.`
  }
  if (!body.innerDimensions) return null
  if (body.tray) return 'Its sizes are measured, or its stops are said. Clear those first: what is measured is not decided.'
  const sizes = valuesForChecks(body.dimensions, doc), inner = valuesForChecks(body.innerDimensions, doc)
  const { domain } = link.isNew ? link : linkableValues(doc, KIND.unit).find(v => v.ref === link.variable)
  for (const end of domain.map(v => v + link.zeroAt)) {
    const outer = { ...sizes, [axis]: end }
    const gap = hollowBodyGap(outer, { ...inner, [axis]: inner[axis] + end - now }) ?? trayNormalFormGap(otherEnd(doc, body, outer, axis))
    if (gap) return `At ${tidy(end)}: ${gap}`
  }
  return null
}

/** A tray is at least as long as it is deep, for every value of the other side too. */
function otherEnd(/** @type {ContextDoc} */ doc, body, outer, axis) {
  const other = axis === 'x' ? 'y' : 'x', read = axis === 'z' ? null : readsValue(doc, body.dimensions[other])
  const v = read && (doc.variables ?? []).find(x => x.ref === read.variables[0])
  if (!v?.domain) return outer
  const ends = v.domain.map(value => outer[other] + value - decidedOf(doc, v.ref))
  return { ...outer, [other]: axis === 'x' ? Math.max(...ends) : Math.min(...ends) }
}

/**
 * Have a size of a body read a value.
 * @param {ContextDoc} doc @param {string} ref @param {Axis} axis @param {SizeLink} link
 * @throws {Error} what `whyNotSize` says
 */
export function linkSize(doc, ref, axis, link) {
  const now = entityOf(doc, ref)?.dimensions?.[axis]
  if (typeof now !== 'number') throw new Error(now ? 'A value decides this size already' : `"${ref}" has no size in the document`)
  const refusal = whyNotSize(doc, ref, axis, now, link)
  if (refusal) throw new Error(refusal)
  // What is fastened to it is told where it is first: it may be on the side that moves.
  const clone = structuredClone(keepFastened(doc, [ref])), body = entityOf(clone, ref), stays = staysAtJoint(doc, ref) ? STAYS.MIDDLE : link.stays
  const along = goesAlong(doc, clone.specification.layout, body, axis, now, stays)
  body.dimensions[axis] = takeValue(clone, now, link, KIND)
  for (const { holder, key, times } of along) holder[key] = goingWith(holder[key] ?? 0, link.variable, times, times * (link.zeroAt - now))
  return keepFastened(clone)
}

/**
 * Write the size it has again, and where it and what is on it stand with it.
 * @param {ContextDoc} doc @param {string} ref @param {Axis} axis
 */
export function unlinkSize(doc, ref, axis) {
  const clone = structuredClone(doc), body = entityOf(clone, ref), read = readsValue(doc, body?.dimensions?.[axis])
  if (!read) return clone
  body.dimensions[axis] = numberOf(body.dimensions[axis], doc)
  const gone = (/** @type {string} */ v, /** @type {number} */ times) => followsSize(times) && read.variables.includes(v)
  const release = (/** @type {object} */ holder, /** @type {string[]} */ keys) => { for (const key of keys) if ([...sumOf(holder?.[key])?.terms ?? []].some(t => gone(...t))) holder[key] = notGoingWith(holder[key], gone, doc) }
  release(body.position, [...AXES])
  if (isCarried(clone, ref)) release(carrying(clone, ref).at.position, [...AXES])
  for (const { place } of onBody(clone.specification.layout, body)) release(place, [axis])
  if (markerOf(body.innerDimensions?.[axis])) body.innerDimensions[axis] = numberOf(body.innerDimensions[axis], doc)
  dropStoodProposals(clone, read.variables)
  return clone
}


/**
 * A body somebody pulled a side of: its new size, and where its middle went. What is said to be on
 * the body stays where it was, and so does what is fastened to it. A size a value decides is not
 * written: it is changed by its value only.
 * @param {ContextDoc} doc @param {string} ref
 * @param {{size: import('../domain/hollowBody.js').Vec3, middle: import('../domain/hollowBody.js').Vec3, inner?: import('../domain/hollowBody.js').Vec3|null}} pulled
 *   `middle` — from where it was, along the body's own axes; `inner` — the inside of a tray
 * @returns {ContextDoc} new doc
 */
export function setPulledSize(doc, ref, { size, middle, inner = null }) {
  const clone = structuredClone(doc), body = entityOf(clone, ref)
  if (!body || AXES.some(a => markerOf(body.dimensions?.[a]) && Math.abs(numberOf(body.dimensions[a], doc) - size[a]) > SAME)) return clone
  for (const a of AXES) if (!markerOf(body.dimensions?.[a])) body.dimensions = { ...body.dimensions, [a]: tidy(size[a]) }
  if (inner && body.innerDimensions) for (const a of AXES) if (!markerOf(body.innerDimensions[a])) body.innerDimensions = { ...body.innerDimensions, [a]: tidy(inner[a]) }
  const { layout } = clone.specification, went = rotateVec3(middle, valuesForChecks({ rotation: body.rotation ?? IDENTITY }, doc).rotation)
  const shift = (/** @type {object} */ at, /** @type {object} */ by) => { for (const a of AXES) if (Math.abs(by[a]) > SAME) at[a] = moved(at[a], by[a]) }
  if (body.position) shift(body.position, went)
  const back = { x: -middle.x, y: -middle.y, z: -middle.z }
  for (const { place } of onBody(layout, body)) shift(place, back)
  const joint = carrying(clone, ref)
  if (joint && isOwnOrigin(joint.source, ref)) shift(joint.at.position, rotateVec3(middle, joint.at.rotation))
  return clone
}

/** @typedef {import('../types/context-file').ContextDoc} ContextDoc */
