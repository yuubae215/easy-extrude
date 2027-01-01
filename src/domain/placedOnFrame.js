/**
 * placedOnFrame — a body whose place is given from a coordinate frame (ADR-231): a part from
 * the floor of its tray, a tray from the top of its bench.
 *
 * The layout says it with the word a frame under a frame already has: `parentRef`. The body's
 * `position` / `rotation` are then measured from that frame, so what moves the frame moves the
 * body and nothing has to be written twice. A body names a frame, never another body: which
 * point of a tray counts is said by a frame, not guessed from the tray's middle.
 *
 * Every reader of a body's `position` means the world. `solidsInWorld` is the one place that
 * turns the one into the other, for a layout whose numbers are already read. It also puts a body
 * where the fixed joint that carries it has it, once the joint says how the two stand (`at`, ADR-239).
 *
 * Pure (no THREE / no DOM).
 * @module domain/placedOnFrame
 */

import { rotateVec3, quatMul } from './rotateVec3.js'
import { layoutWorldPose } from './lookPlace.js'
import { drivesSourcePose } from './fixedJointFollowers.js'

/** @typedef {import('./lookPlace.js').Pose} Pose */

/** True for a layout entity that is a body placed from a frame. @param {any} e */
export const isPlacedOnFrame = (e) => e?.type === 'Solid' && e.parentRef != null

/**
 * Every name a layout can hang something from: its entities, the frames written inside a body,
 * and the `<ref>_origin` every body has.
 * @param {any[]|null|undefined} entities
 * @returns {Map<string, any>}
 */
export function framesAndBodies(entities) {
  const all = new Map()
  for (const e of entities ?? []) {
    if (e?.ref == null) continue
    all.set(e.ref, e.position == null && e.translation != null ? { ...e, position: e.translation } : e)
    if (e.type !== 'Solid') continue
    const origin = `${e.ref}_origin`
    all.set(origin, { ref: origin, type: 'CoordinateFrame', parentRef: e.ref, position: { x: 0, y: 0, z: 0 } })
    for (const f of e.frames ?? []) all.set(f.ref, { ...f, type: 'CoordinateFrame', parentRef: e.ref, position: f.translation ?? { x: 0, y: 0, z: 0 } })
  }
  return all
}

/**
 * Does this joint say where its source is, so that the source goes with its target (ADR-239)? One
 * that does not leaves both where they are written.
 * @param {any} c  a constraint of the layout
 */
export const carriesSource = (c) => drivesSourcePose(c) && c.at != null

/** The body a frame belongs to, however many frames lie between, or null. @param {Map<string, any>} byRef @param {string} ref */
function bodyUnder(byRef, ref) {
  for (let e = byRef.get(ref), left = byRef.size; e && left > 0; e = byRef.get(e.parentRef), left--) if (e.type === 'Solid') return e
  return null
}

/** Everything something hangs from, itself included. @param {Map<string, any>} byRef @param {string} ref @returns {string[]} */
function chainOf(byRef, ref) {
  const chain = []
  for (let e = byRef.get(ref); e && !chain.includes(e.ref); e = byRef.get(e.parentRef)) chain.push(e.ref)
  return chain
}

/** @param {Pose} q @returns {Pose} the way back */
const undone = (q) => measuredFrom(q, { position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0, w: 1 } })

/**
 * Put every body a joint carries where its joint has it, in `byRef`. What a carried body stands on
 * goes first; bodies that carry each other in a ring stay as they are written.
 * @param {Map<string, any>} byRef @param {any[]} constraints @returns {Set<string>} the bodies put
 */
function carryBodies(byRef, constraints) {
  let left = constraints.filter(carriesSource).map(c => ({ ...c, body: bodyUnder(byRef, c.source) }))
    .filter(c => c.body && byRef.has(c.target) && !chainOf(byRef, c.target).includes(c.body.ref))
  const put = new Set()
  for (let ready = left; ready.length > 0;) {
    const waits = new Set(left.map(c => c.body.ref))
    ready = left.filter(c => !chainOf(byRef, c.target).some(ref => waits.has(ref)))
    for (const { source, target, at, body } of ready) {
      const { parentRef: _on, position: _p, rotation: _r, ...rest } = body, alone = new Map([...byRef, [body.ref, { ...rest, position: { x: 0, y: 0, z: 0 } }]])
      const from = layoutWorldPose(byRef, byRef.get(target)), inBody = layoutWorldPose(alone, byRef.get(source))
      if (!('pose' in inBody)) continue
      byRef.set(body.ref, { ...rest, ...('pose' in from ? standingOn(standingOn(from.pose, at), undone(inBody.pose)) : { position: from.stops?.robotRole == null ? from.stops?.position : undefined }) })
      put.add(body.ref)
    }
    left = left.filter(c => !ready.includes(c))
  }
  return put
}

/**
 * Where a joint has its source, measured from its target, as the two stand in this layout; null
 * where one of them has no place, or the source belongs to no body.
 * @param {{entities?: any[], constraints?: any[]}} layout  its numbers read @param {{source: string, target: string}} joint
 * @returns {Pose|null}
 */
export function standsAtJoint(layout, { source, target }) {
  const byRef = framesAndBodies(solidsInWorld(layout).entities)
  if (!byRef.has(source) || !byRef.has(target) || !bodyUnder(byRef, source)) return null
  const [a, b] = [target, source].map(ref => layoutWorldPose(byRef, byRef.get(ref)))
  return 'pose' in a && 'pose' in b ? measuredFrom(a.pose, b.pose) : null
}

/** The body a joint's end belongs to, by its ref. @param {{entities?: any[]}} layout @param {string} ref @returns {string|null} */
export const bodyRefOf = (layout, ref) => bodyUnder(framesAndBodies(layout?.entities), ref)?.ref ?? null

/**
 * The layout with every body where it stands in the world, and no body hung from a frame any
 * more. A body under something that has no place yet gets that thing's unread place, so that
 * whoever asks learns what is waited for.
 * @template {{entities?: any[], constraints?: any[]}|null|undefined} T
 * @param {T} layout  its numbers already read
 * @returns {T}
 */
export function solidsInWorld(layout) {
  const joints = (layout?.constraints ?? []).filter(carriesSource)
  if (joints.length === 0 && !layout?.entities?.some(isPlacedOnFrame)) return layout
  const byRef = framesAndBodies(layout.entities), carried = carryBodies(byRef, joints)
  return { ...layout, entities: layout.entities.map(e => {
    if (carried.has(e.ref)) return byRef.get(e.ref)
    if (!isPlacedOnFrame(e)) return e
    const { parentRef: _on, ...body } = e
    const at = layoutWorldPose(byRef, e)
    return 'pose' in at ? { ...body, ...at.pose } : { ...body, position: at.stops?.robotRole == null ? at.stops?.position : undefined }
  }) }
}

/**
 * Where a pose is, measured from a frame.
 * @param {Pose} frame  in the world
 * @param {Pose} pose   in the world
 * @returns {Pose}
 */
export function measuredFrom(frame, pose) {
  const back = { x: -frame.rotation.x, y: -frame.rotation.y, z: -frame.rotation.z, w: frame.rotation.w }
  const apart = { x: pose.position.x - frame.position.x, y: pose.position.y - frame.position.y, z: pose.position.z - frame.position.z }
  return { position: rotateVec3(apart, back), rotation: quatMul(back, pose.rotation) }
}

/** Where in the world something is that stands so in a frame. @param {Pose} frame @param {Pose} on @returns {Pose} */
export function standingOn(frame, on) {
  const p = rotateVec3(on.position, frame.rotation)
  return { position: { x: frame.position.x + p.x, y: frame.position.y + p.y, z: frame.position.z + p.z }, rotation: quatMul(frame.rotation, on.rotation) }
}

const AXES = /** @type {const} */ (['x', 'y', 'z'])
const samePose = (/** @type {Pose} */ a, /** @type {Pose} */ b) =>
  AXES.every(k => a.position[k] === b.position[k] && a.rotation[k] === b.rotation[k]) && a.rotation.w === b.rotation.w

/**
 * What to do so that a body and the frame it is placed from stay together. When the frame has
 * moved, the body goes with it. When only the body has (someone dragged or turned it), it is
 * placed from the same frame still, from somewhere else.
 * @param {{frame: Pose, body: Pose, on: Pose, seen: {frame: Pose, body: Pose}|undefined}} now
 *   `on` = where the body is said to be, from the frame; `seen` = both as they were last, undefined the first time
 * @returns {{body: Pose}|{on: Pose}|null}  where the body goes, or where it now is from the frame; null = nothing moved
 */
export function keptTogether({ frame, body, on, seen }) {
  if (!seen || !samePose(frame, seen.frame)) return { body: standingOn(frame, on) }
  return samePose(body, seen.body) ? null : { on: measuredFrom(frame, body) }
}

/**
 * Why a body cannot be placed as the layout says; empty = every one can.
 * @param {{entities?: any[], constraints?: any[]}} layout
 * @returns {string[]}
 */
export function placedOnIssues({ entities, constraints }) {
  const byRef = framesAndBodies(entities), issues = []
  for (const e of entities ?? []) {
    if (!isPlacedOnFrame(e)) continue
    const say = (/** @type {string} */ why) => issues.push(`(Solid "${e.ref}") parentRef: ${why}`)
    const frame = byRef.get(e.parentRef)
    if (!frame) { say(`"${e.parentRef}" is not in the layout`); continue }
    if (frame.type !== 'CoordinateFrame') { say(`"${e.parentRef}" is not a frame — a body is placed from a CoordinateFrame, for example one on "${e.parentRef}"`); continue }
    if (!e.position) say(`needs a "position", measured from "${e.parentRef}"`)
    const seen = new Set([e.ref])
    for (let on = frame; on; on = on.parentRef == null ? null : byRef.get(on.parentRef)) {
      if (seen.has(on.ref)) { say(`"${e.parentRef}" hangs from "${e.ref}" itself`); break }
      seen.add(on.ref)
      if (on.robotRole != null) { say(`"${on.ref}" is a robot's — what the robot holds is said by a check, not by where a body is placed`); break }
    }
    const own = new Set([`${e.ref}_origin`, ...(e.frames ?? []).map((/** @type {any} */ f) => f.ref), ...(entities ?? []).filter(f => f.parentRef === e.ref).map(f => f.ref)])
    const fixed = (constraints ?? []).find(c => drivesSourcePose(c) && own.has(c.source))
    if (fixed) say(`it is also fixed to "${fixed.target}" — one of the two says where it is`)
  }
  return issues
}

/**
 * What goes when these go: the entities placed from them, and the bodies `joints` carry on them,
 * directly or through others.
 * @param {any[]} entities @param {Iterable<string>} gone @param {any[]} [joints]  each with a `source` and a `target`
 * @returns {Set<string>}
 */
export function withWhatHangs(entities, gone, joints = []) {
  const out = new Set(gone), byRef = framesAndBodies(entities)
  const hangs = (/** @type {string} */ ref) => chainOf(byRef, ref).some(on => out.has(on))
  for (let before = -1; before < out.size;) {
    before = out.size
    for (const e of entities) if (hangs(e.ref)) out.add(e.ref)
    for (const { source, target } of joints) if (hangs(target)) { const body = bodyUnder(byRef, source); if (body) out.add(body.ref) }
  }
  return out
}
