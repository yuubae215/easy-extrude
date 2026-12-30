/**
 * FastenedWith — what a fixed joint fastens to a thing goes with it when a value moves the thing
 * (ADR-239).
 *
 * A layout writes where each body stands, and a joint only says that two are fixed. As long as
 * people move things, the screen carries what is fastened and both new places are written. A
 * value moves one number, and nobody is there to write the other. So the day something below a
 * joint first reads a value, the joint is told how the two stand (`at`); from then on the body on
 * it is placed by the joint, everywhere (`domain/placedOnFrame.solidsInWorld`).
 *
 * Pure: every writer returns a new document.
 */
import { layoutForChecks, markerOf } from './LayoutReferences.js'
import { bodyRefOf, carriesSource, standsAtJoint, withWhatHangs } from '../domain/placedOnFrame.js'
import { drivesSourcePose } from '../domain/fixedJointFollowers.js'
import { isTurned } from '../domain/turnedRotation.js'

const tidyPose = ({ position: p, rotation: q }) => {
  const at = (/** @type {number} */ v) => Math.round(v * 1e9) / 1e9 + 0
  return { position: { x: at(p.x), y: at(p.y), z: at(p.z) }, rotation: { x: q.x + 0, y: q.y + 0, z: q.z + 0, w: q.w } }
}
const jointsOf = (layout) => (layout?.constraints ?? []).filter(drivesSourcePose)
const readsIn = (vec) => Object.values(vec ?? {}).some(v => markerOf(v) !== null)
/** Does a value say where this stands or which way it faces? @param {any} e */
const isMovedByValue = (e) => readsIn(e.position ?? e.translation) || readsIn(e.rotation) || isTurned(e.rotation) || (e.frames ?? []).some(f => readsIn(f.translation))
const called = (layout, ref) => `"${layout.entities.find(e => e.ref === ref)?.name ?? ref}"`

/**
 * The document with every joint that has something moved by a value under it told how its two
 * ends stand. One that knows already, or whose body has a value of its own, stays as it is.
 * @param {ContextDoc} doc @param {string[]} [changing]  bodies a value is about to change
 * @returns {ContextDoc} the same document when no joint had to be told
 */
export function keepFastened(doc, changing = []) {
  const layout = doc.specification?.layout, joints = jointsOf(layout)
  if (!joints.some(c => c.at == null)) return doc
  const byRef = new Map(layout.entities.map(e => [e.ref, e]))
  const moved = withWhatHangs(layout.entities, layout.entities.filter(e => changing.includes(e.ref) || isMovedByValue(e)).flatMap(e => [e.ref, ...(e.frames ?? []).map(f => f.ref)]), joints)
  const stands = layoutForChecks(doc)
  const told = layout.constraints.map(c => {
    if (!drivesSourcePose(c) || c.at != null) return c
    const body = byRef.get(bodyRefOf(layout, c.source)), under = bodyRefOf(layout, c.target) ?? c.target
    if (!body || body.ref === under || isMovedByValue(body) || !(moved.has(under) || moved.has(c.target))) return c
    const at = standsAtJoint(stands, c)
    return at ? { ...c, at: tidyPose(at) } : c
  })
  return told.every((c, i) => c === layout.constraints[i]) ? doc : { ...doc, specification: { ...doc.specification, layout: { ...layout, constraints: told } } }
}

/**
 * Why no value can be given a say in where this stands, or null: something else says it, or what
 * is fastened to it has a value of its own and would not come along.
 * @param {ContextDoc|null} doc @param {string|null} ref
 * @returns {string|null}
 */
export function whyNotMoved(doc, ref) {
  const layout = doc?.specification?.layout, joints = jointsOf(layout)
  if (ref === null || joints.length === 0) return null
  const carrying = joints.find(c => carriesSource(c) && bodyRefOf(layout, c.source) === ref)
  if (carrying) return `It is fastened to ${called(layout, bodyRefOf(layout, carrying.target) ?? carrying.target)}, which a value moves, and goes where that goes.`
  const along = withWhatHangs(layout.entities, [ref], joints), bodies = new Set(joints.map(c => bodyRefOf(layout, c.source)))
  const own = layout.entities.find(e => e.ref !== ref && bodies.has(e.ref) && along.has(e.ref) && isMovedByValue(e))
  return own ? `${called(layout, own.ref)} is fastened to it and has a value of its own. Let go of that first.` : null
}

/**
 * Before a joint is taken off: the body it carried is written where it stands.
 * @param {object} clone  written to @param {ContextDoc} doc  with the joint still in it @param {any[]} joints  the ones that go
 */
export function letStand(clone, doc, joints) {
  if (!joints.some(carriesSource)) return
  const stands = new Map(layoutForChecks(doc).entities.map(e => [e.ref, e]))
  for (const joint of joints.filter(carriesSource)) {
    const ref = bodyRefOf(doc.specification.layout, joint.source), body = clone.specification.layout.entities.find(e => e.ref === ref), at = stands.get(ref)
    if (!body || !at || !Number.isFinite(at.position?.x)) continue
    const { position, rotation } = tidyPose({ position: at.position, rotation: at.rotation ?? { x: 0, y: 0, z: 0, w: 1 } })
    Object.assign(body, { position }, rotation.w === 1 && body.rotation == null ? {} : { rotation })
  }
}

/** @typedef {import('../types/context-file').ContextDoc} ContextDoc */
