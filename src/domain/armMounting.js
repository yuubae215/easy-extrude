/**
 * armMounting — what a robot holds, read from a layout (ADR-275). On a real robot the hand
 * and the hand camera are each bolted to the flange, often with something between; the
 * layout says so with the one word it has for it, `parentRef`. These walk that chain, so no
 * reader has to know how many frames lie between.
 *
 * The flange stops the walk: where it stands is the arm's to say, and no layout holds it.
 *
 * Pure (no THREE). The scene's side of the same question is `resolveRobots`.
 *
 * @module domain/armMounting
 */
import { composePose } from './carriedFrames.js'
import { ROBOT_ROLE, isRobotBaseFrame, isRobotFlangeFrame, isRobotTcpFrame, isTcpMountedOn, nextRobotFlangeName, tcpBelow } from './robotFrames.js'

/** The layout names its frames by `ref`/`parentRef`; the frame predicates read the scene's words. */
export const asFrame = (/** @type {any} */ e) => (e?.type === 'CoordinateFrame' ? { ...e, parentId: e.parentRef ?? null } : null)

const IDENTITY = Object.freeze({ x: 0, y: 0, z: 0, w: 1 })
const isPlace = (/** @type {any} */ v) => !!v && ['x', 'y', 'z'].every(a => Number.isFinite(v[a]))
const refMap = (/** @type {any[]} */ entities) => new Map(entities.map(e => [e?.ref, e]))

/** The tcp of the robot with this base, or null. @param {any[]} entities @param {string} baseRef @returns {any} */
export function tcpOfRobot(entities, baseRef) {
  const tcp = tcpBelow(baseRef, ref => entities.filter(e => e?.parentRef === ref && e.type === 'CoordinateFrame').map(asFrame))
  return tcp ? entities.find(e => e?.ref === /** @type {any} */ (tcp).ref) : null
}

/**
 * The frames from `entity` up to the robot that holds it: its base, and whether the chain
 * goes over the flange. Null when it hangs from no robot's arm.
 * @param {any[]} entities
 * @param {any} entity
 * @returns {{robot: string, chain: any[]}|null}  `chain`: `entity` first, the one on the flange last
 */
function chainToFlange(entities, entity) {
  const byRef = refMap(entities)
  const chain = []
  for (let e = entity, left = byRef.size + 1; e && left > 0; e = byRef.get(e.parentRef), left--) {
    const parent = byRef.get(e.parentRef)
    chain.push(e)
    if (isRobotFlangeFrame(parent)) return { robot: parent.parentRef, chain }
    // A document from before ADR-275 that did not come through the door yet.
    if (isRobotTcpFrame(asFrame(e)) && isTcpMountedOn(e.mountedOn) && isRobotBaseFrame(asFrame(parent))) return { robot: parent.ref, chain }
  }
  return null
}

/** The base of the robot whose flange carries `entity`, or null. @param {any[]} entities @param {any} entity @returns {string|null} */
export const robotHolding = (entities, entity) => chainToFlange(entities, entity)?.robot ?? null

/**
 * Where something the arm carries sits, measured from the flange.
 * @param {any[]} entities
 * @param {any} entity
 * @returns {import('./carriedFrames.js').Pose|null}  null = not on a flange, or a place on the way is not said
 */
export function poseOnFlange(entities, entity) {
  const held = chainToFlange(entities, entity)
  if (!held || !held.chain.every(e => isPlace(e.position))) return null
  return held.chain.map(e => ({ position: e.position, rotation: e.rotation ?? IDENTITY })).reduce((inner, outer) => composePose(outer, inner))
}

/**
 * Put the flange a file from before ADR-275 does not have between a robot and its hand. The
 * hand stays where it is: its place was measured from the flange already. What hangs on the
 * hand stays on the hand. A robot without a hand gets its flange too, and a tcp that does
 * not say it is measured from the flange (before ADR-151) is left to the scene's upgrade.
 * @template {{entities?: any[]}} L
 * @param {L} layout
 * @returns {{layout: L, added: {ref: string, robot: string}[]}}  the same object when nothing is missing
 */
export function seatOnFlanges(layout) {
  const entities = Array.isArray(layout?.entities) ? layout.entities : []
  const bare = entities.filter(e => isRobotBaseFrame(asFrame(e)) && !entities.some(f => f?.parentRef === e.ref && isRobotFlangeFrame(f))
    && !entities.some(t => t?.parentRef === e.ref && isRobotTcpFrame(asFrame(t)) && !isTcpMountedOn(t.mountedOn)))
  if (bare.length === 0) return { layout, added: [] }
  const refs = new Set(entities.flatMap(e => [e?.ref, ...(e?.frames ?? []).map((/** @type {any} */ f) => f.ref)]))
  const names = [...entities]
  /** @type {Map<string, any>} */
  const flangeOf = new Map()
  for (const base of bare) {
    let ref = `${base.ref}_flange`
    for (let i = 2; refs.has(ref); i++) ref = `${base.ref}_flange_${i}`
    refs.add(ref)
    const flange = { ref, type: 'CoordinateFrame', name: nextRobotFlangeName(names), robotRole: ROBOT_ROLE.FLANGE, parentRef: base.ref }
    names.push(flange)
    flangeOf.set(base.ref, flange)
  }
  const seated = entities.flatMap(e => {
    const flange = flangeOf.get(e?.ref)
    if (flange) return [e, flange]
    const on = flangeOf.get(e?.parentRef)
    if (!on || !isRobotTcpFrame(asFrame(e))) return [e]
    const { mountedOn: _said, ...tcp } = e
    return [{ ...tcp, parentRef: on.ref }]
  })
  return { layout: { ...layout, entities: seated }, added: [...flangeOf].map(([robot, { ref }]) => ({ ref, robot })) }
}

