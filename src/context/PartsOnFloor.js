/**
 * PartsOnFloor: what the parts in the tray do by friction alone (ADR-235, ADR-236). Two questions the checks do not ask, for to them
 * every thing stands as it is drawn:
 *
 *   restsIn    in a tray that leans, does each part stay where it lies, or does it slide or fall over;
 *   asideFor   where only the others are in the way of the hand: does it push them aside, and is the part then still where it was.
 *
 * Both read the friction on the tray, `flowNode.friction`, and neither fills it in. Neither is asked of a heap: there a part
 * lies on others at a few points that `partPile` only stands in for, and an ellipsoid of a flat foot says nothing.
 *
 * Being pushed is no yes. The check asks that nothing is touched, and that is the person's word: this says only what would
 * come of it if it were allowed.
 *
 * Pure. As in `ArmPreconditions`, the arm's shape is handed in.
 *
 * @module context/PartsOnFloor
 */

import { readHold } from './GripPreconditions.js'
import { isNextPart, layoutLyingAt } from './LyingPlaces.js'
import { FLOW_NODE_ARRANGEMENT } from '../domain/flowNode.js'
import { handTipZ } from '../domain/robotHand.js'
import { handOn } from './ArmPreconditions.js'
import { MASS_DECLARATION_STATE, resolveMassProperties } from '../domain/targetMass.js'
import { quatMul, rotateVec3 } from '../domain/rotateVec3.js'
import { quaternionFromBasis } from '../domain/visionCamera.js'
import { mToMM } from '../domain/worldUnits.js'
import { axesOf, posedParts, touches } from '../robotics/armBody.js'
import { holdsAt, waysToHold } from '../robotics/gripSurvey.js'
import { ASIDE, pushAside } from '../robotics/pushAside.js'
import { restsOn } from '../robotics/restsOn.js'

const IDENTITY = Object.freeze({ x: 0, y: 0, z: 0, w: 1 })
/** A tray that leans less is level, degrees. */
const LEVEL = 0.05
/** Said in place of an answer where they lie in a heap. */
export const IN_A_HEAP = 'heap'

const conj = (q) => ({ x: -q.x, y: -q.y, z: -q.z, w: q.w })
const less = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z })
const plus = (a, b) => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z })
const arr = ({ x, y, z }) => [x, y, z]
const crossOf = (a, b) => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x })

const holderIn = (o, { holder }) => o.layout.entities.find(e => e.ref === holder)
const onTheTray = ({ name, ref }) => `the friction of the parts on “${name ?? ref}”`
/** From the world into the tray: Z up out of its floor, its middle at 0. */
function intoTray(holder) {
  const back = conj(holder.rotation ?? IDENTITY)
  return { turn: (/** @type {object} */ q) => quatMul(back, q), way: (/** @type {object} */ v) => rotateVec3(v, back), point: (/** @type {object} */ p) => rotateVec3(less(p, holder.position), back) }
}

/**
 * @param {import('./SupplySurvey.js').SupplyAsked} o @param {{holder: string, arrangement: string, places: import('./LyingPlaces.js').LyingPlace[]}} lying
 * @returns {import('../types/one-of').OneOf<{blockedBy: string[]}|{slope: number, is: typeof IN_A_HEAP}|{slope: number, each: (import('../robotics/restsOn.js').Rests|null)[]}|null>}  null = the tray is level: nothing moves
 */
export function restsIn(o, lying) {
  const holder = holderIn(o, lying), { way, turn, point } = intoTray(holder), down = way({ x: 0, y: 0, z: -1 }), slope = Math.acos(Math.min(1, -down.z)) * 180 / Math.PI
  if (slope < LEVEL) return null
  if (lying.arrangement === FLOW_NODE_ARRANGEMENT.BULK) return { slope, is: IN_A_HEAP }
  const part = o.layout.entities.find(e => e.ref === o.carry.target), { centerOfMass } = resolveMassProperties(part), { friction } = holder.flowNode
  const blockedBy = [...(friction == null ? [onTheTray(holder)] : []), ...(centerOfMass.state === MASS_DECLARATION_STATE.DECLARED ? [] : [`where the centre of mass of "${part.ref}" is`])]
  if (blockedBy.length) return { blockedBy }
  const lies = lying.places.map(({ stand }) => ({ position: point(stand.position), rotation: turn(stand.rotation) }))
  return { slope, each: restsOn({ lies, size: part.dimensions, middle: centerOfMass.local, room: holder.innerDimensions, down, friction }) }
}

/**
 * @typedef {import('../types/one-of').OneOf<{blockedBy: string[]}|{is: typeof IN_A_HEAP}|{ways: Record<string, number>, best: import('../robotics/pushAside.js').Aside & {lean: number}}>} AsideTold
 *   `ways`: how many ways to hold it come to each of `ASIDE`; `best`: the best of them, the one that moves least, `lean` how far the hand leans there, degrees
 */

/**
 * Of the ways that would hold the part if it lay there alone: what becomes of the others when the hand comes in all the same.
 * @param {import('./SupplySurvey.js').SupplyAsked} o @param {{holder: string, arrangement: string, places: import('./LyingPlaces.js').LyingPlace[]}} lying
 * @param {number} index  into the places @param {number[]} holds  into `waysToHold`
 * @returns {Generator<void, AsideTold|null>}  null = there is none
 */
export function* asideFor(o, lying, index, holds) {
  if (lying.arrangement === FLOW_NODE_ARRANGEMENT.BULK) return { is: IN_A_HEAP }
  const holder = holderIn(o, lying), lies = lying.places[index], around = layoutLyingAt(o.layout, o.carry.target, lying, lies)
  const { place: _place, picture: _picture, maxTurn: _maxTurn, ...pick } = o.carry
  const { r, arm, target, obstacles } = /** @type {any} */ (readHold({ ...pick, kind: 'can_grip' }, { ...around, entities: around.entities.filter(e => !isNextPart(e.ref)) }, o.armOf, { enclosed: o.enclosed }))
  const { friction } = holder.flowNode, rubbing = r.hand.hold?.friction
  const blockedBy = [...(friction == null ? [onTheTray(holder)] : []), ...(rubbing == null ? [`the friction of the hand on “${o.carry.target}”`] : [])]
  if (blockedBy.length) return { blockedBy }

  const { point, turn, way } = intoTray(holder), { rotation } = lies.stand, { size } = target, half = [size.x / 2, size.y / 2, size.z / 2]
  const boxAt = ({ position, rotation: q }) => ({ center: arr(point(position)), axes: axesOf(turn(q)), half })
  const others = lying.places.flatMap((p, other) => (other === index ? [] : [{ other, box: boxAt(p.stand) }])), part = boxAt(lies.stand)
  const inWorld = lying.places.filter(p => p !== lies).map(p => ({ center: arr(p.stand.position), axes: axesOf(p.stand.rotation), half }))
  const ways = waysToHold(r.hand, size, pick.gripDepth ?? 0)
  const attempts = holdsAt({ arm, base: r.base, tool: r.tool, handLength: handTipZ(r.hand), closedOn: r.closedOn, part: { ref: o.carry.target, center: target.center, rotation, size }, obstacles, clearance: pick.clearance ?? 0, straight: pick.preGraspDistance })
  /** The links of the arm push nothing: they are to stay clear. */
  const armClear = (grip) => {
    for (const { line } of attempts(grip)) {
      if (line && !line.some(q => { const { fixed, turning } = posedParts(arm.body, r.tool, r.base, q); return [...fixed, ...turning(0).arm].some(p => inWorld.some(b => touches(p, b))) })) return true
    }
    return false
  }
  const count = Object.fromEntries(Object.values(ASIDE).map(is => [is, 0])), order = /** @type {string[]} */ (Object.values(ASIDE)), far = (a) => a.moved.reduce((sum, m) => sum + m.far, 0)
  let best = null
  for (const i of holds) {
    yield
    const grip = ways[i]
    if (!armClear(grip)) continue
    const z = rotateVec3(grip.approach, rotation), x = rotateVec3(grip.closing, rotation), stands = quaternionFromBasis(x, crossOf(z, x), z), tip = plus(target.center, rotateVec3(grip.tip, rotation))
    const { handLength } = handOn(r, grip.width), hand = r.tool.map(b => {
      const at = rotateVec3({ x: mToMM(b.center[0]), y: mToMM(b.center[1]), z: mToMM(b.center[2]) - handLength }, stands)
      return { part: b.part, round: b.round, center: arr(point(plus(tip, at))), axes: axesOf(turn(quatMul(stands, b.rotation))), half: b.half.map(mToMM) }
    })
    const told = { ...pushAside({ hand, approach: arr(way(z)), straight: pick.preGraspDistance, part, others, room: holder.innerDimensions, friction, rubbing }), lean: Math.acos(Math.min(1, Math.max(-1, -way(z).z))) * 180 / Math.PI }
    count[told.is]++
    if (!best || order.indexOf(told.is) < order.indexOf(best.is) || (told.is === best.is && far(told) < far(best) - 1e-6)) best = told
  }
  return best && { ways: count, best }
}
