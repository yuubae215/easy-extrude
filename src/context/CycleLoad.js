/**
 * CycleLoad: what the move that carries a part takes, in time and in grip (ADR-228).
 *
 * `can_carry` finds the way: which poses, which moves between them. This reads the same way
 * again with how fast the arm goes and how the hand closes, and answers two things:
 *
 *   `cycleTimeOf`      how long one whole cycle lasts: what a requirement on the cycle time measures
 *                      when its number says `measuredBy` that check;
 *   `judgeStaysHeld`   whether the part stays where the fingers have it (`stays_held`).
 *
 * They hang together: a stronger grip is reached sooner, a faster move needs a stronger one.
 * The fingers are waited for until they press as hard as the whole way needs.
 *
 * What the arm, the hand or the part does not say is asked for by name; nothing is filled in.
 *
 * Pure. As in `ArmPreconditions`, the arm's shape is handed in.
 *
 * @module context/CycleLoad
 */

import { MalformedSensingPredicate } from './SensingPreconditions.js'
import { readHold } from './GripPreconditions.js'
import { GRIPPER_KIND } from './GraspDeclarationCatalog.js'
import { readMotion } from '../domain/robotMotion.js'
import { cupsReach } from '../domain/robotHand.js'
import { tcpOfRobot } from '../domain/armMounting.js'
import { handOn } from './ArmPreconditions.js'
import { MASS_DECLARATION_STATE, resolveMassProperties } from '../domain/targetMass.js'
import { LEG, TURNS, turnOf } from '../robotics/cyclePath.js'
import { letGoTime, paceOf, pressTime, travelTime } from '../robotics/cycleTiming.js'
import { gripNeeded, leastFriction, leastToLift, loadsOnTheWay, slipOn } from '../robotics/gripLoad.js'

const DEG = Math.PI / 180
/** @type {readonly string[]} */
const LINES = Object.freeze([LEG.DOWN, LEG.LIFT, LEG.LOWER, LEG.LEAVE])
/** @type {readonly string[]} */
const HAND = Object.freeze([LEG.TAKE, LEG.LET_GO])
/** Which of `TimeParts` the time of a leg goes into. @param {string} phase @returns {keyof TimeParts} */
export function timePartOf(phase) {
  if (/** @type {readonly string[]} */ (TURNS).includes(phase)) return 'turns'
  if (LINES.includes(phase)) return 'lines'
  if (HAND.includes(phase)) return 'hand'
  if (phase === LEG.PICTURE) return 'picture'
  throw new Error(`CycleLoad: undeclared leg "${phase}": say what its time goes into`)
}
/** What each answer needs of the arm's motion. */
export const FOR_GRIP = Object.freeze(['jointSpeed', 'jointAcceleration', 'lineAcceleration'])
export const FOR_TIME = Object.freeze(['jointSpeed', 'jointAcceleration', 'lineSpeed', 'lineAcceleration', 'pictureTime'])
export const FOR_JOINTS = Object.freeze(['jointSpeed', 'jointAcceleration', 'lineSpeed', 'lineAcceleration', 'jointAccelerationLimit'])

/**
 * What of the layout an answer about a carrying is read from besides its poses, as it is written there.
 * @param {object} carry  a `can_carry` predicate
 * @param {readonly string[]} needs  `FOR_GRIP` or `FOR_TIME`
 */
export function loadsRead({ robot, target }, layout, needs) {
  const part = entityOf(layout, target)
  const hand = tcpOfRobot(layout?.entities ?? [], robot)?.hand
  return [...motionRead({ robot }, layout, needs), hand?.hold, ...(needs === FOR_GRIP ? [part?.mass, part?.centerOfMass] : [hand?.drive])]
}

/** Of those, what the arm's own motion says. @param {object} carry  a `can_carry` predicate @param {readonly string[]} needs */
export const motionRead = ({ robot }, layout, needs) => { const motion = entityOf(layout, robot)?.motion ?? {}; return needs.map(k => motion[k]) }

const entityOf = (layout, ref) => layout?.entities?.find(e => e?.ref === ref)
export const motionFor = (layout, robot, needs) => {
  const { motion, missing } = readMotion(entityOf(layout, robot)?.motion)
  return { motion, gaps: needs.filter(k => missing[k]).map(k => `${missing[k]}, on robot "${robot}"`) }
}

/**
 * The cycle an answer to `can_carry` is about, or why there is none. `waitsForYes`: another check
 * says no with these values, so with others this can be told.
 */
export const cycleOf = (/** @type {import('./ManyTrial.js').Answer|null} */ carried) => {
  const cycle = carried?.detail?.carry?.cycle ?? null
  return cycle ? { cycle } : { blockedBy: ['a way to carry the part: “can carry” has to find one first'], waitsForYes: carried?.status === 'fail' }
}

/**
 * What the ways of a carrying ask of the fingers, ready to be asked for any cycle of it.
 * @param {object} carry  the `can_carry` predicate
 * @param {object|null|undefined} layout
 * @param {((modelId: string) => import('./ArmPreconditions.js').Arm)|null} armOf
 * @param {object[]} [enclosed]  as in `judgeArmPredicate`
 * @returns {import('../types/one-of').OneOf<{blockedBy: string[]}|{read: any, hold: {force: number, friction: number}, momentsOf: (cycle: object, more?: object) => import('../robotics/gripLoad.js').LoadMoment[]}>}
 *   `more`: what differs from how the part is meant to be held
 */
export function readLoads(carry, layout, armOf, enclosed = []) {
  const read = /** @type {any} */ (readHold(carry, layout, armOf, { enclosed }))
  if (read.blockedBy) return read
  const { r, arm } = read, { mass, centerOfMass } = resolveMassProperties(entityOf(layout, carry.target))
  const { motion, gaps } = motionFor(layout, carry.robot, FOR_GRIP)
  const declared = MASS_DECLARATION_STATE.DECLARED, cup = r.hand.kind === GRIPPER_KIND.SUCTION
  const blockedBy = [
    ...(r.hand.hold ? [] : [cup ? `how hard the cup of "${r.tcpRef}" sucks (N) and the friction on the part` : `how hard each finger of "${r.tcpRef}" presses (N) and the friction on the part`]),
    ...(mass.state === declared ? [] : [`the mass of "${carry.target}" (kg)`]),
    ...(centerOfMass.state === declared ? [] : [`where the centre of mass of "${carry.target}" is`]),
    ...gaps,
  ]
  if (blockedBy.length) return { blockedBy }
  const momentsOf = (/** @type {any} */ cycle, more = {}) => loadsOnTheWay({
    cycle, dh: arm.dh, baseRotation: r.base.rotation, middle: centerOfMass.local, mass: mass.kg,
    handLength: handOn(r, cycle.width).handLength, gripDepth: carry.gripDepth ?? null, fingerWidth: cup ? null : r.hand.fingers.width, cupDiameter: cup ? r.hand.cupDiameter : null, cups: cup ? cupsReach(r.hand) : null, motion: /** @type {any} */ (motion), ...more,
  })
  return { read, hold: r.hand.hold, momentsOf }
}

/**
 * How hard each finger has to press on the way of this cycle, with no margin.
 * @returns {import('../types/one-of').OneOf<{blockedBy: string[]}|{needed: import('../robotics/gripLoad.js').GripNeed, moments: import('../robotics/gripLoad.js').LoadMoment[], hold: {force: number, friction: number}}>}
 */
function needOf(carry, cycle, layout, armOf) {
  const loads = readLoads(carry, layout, armOf)
  if ('blockedBy' in loads) return /** @type {any} */ (loads)
  const { hold, momentsOf } = loads, moments = momentsOf(cycle)
  return { needed: gripNeeded(moments, hold.friction), moments, hold }
}

/**
 * `stays_held`: the fingers press `safety` times as hard as the way needs. `detail.held` also says where the part
 * leaves them (`slip`, null = it only lacks the margin, or nothing) and how little friction would still do (ADR-228 D6).
 * @param {object} p  `{kind, robot, target, place, safety, carry}`; `carry` is put there by `predicateForChecks`
 * @param {object|null|undefined} layout
 * @param {((modelId: string) => import('./ArmPreconditions.js').Arm)|null} armOf
 * @param {import('./ManyTrial.js').Answer|null} carried  the answer to `carry`
 * @returns {import('../types/one-of').OneOf<{blockedBy: string[], waitsForYes?: boolean}|{pass: boolean, violations: object[], detail: object}>}
 * @throws {MalformedSensingPredicate}
 */
export function judgeStaysHeld(p, layout, armOf, carried) {
  if (p.safety != null && !(Number.isFinite(p.safety) && p.safety >= 1)) throw new MalformedSensingPredicate(`stays_held: safety must be a number ≥ 1 (times the force that is needed); got ${JSON.stringify(p.safety)}`)
  if (!p.carry) return { blockedBy: ['the way the part goes: add “can carry” for the same part and place'] }
  const way = cycleOf(carried)
  if (way.blockedBy) return /** @type {any} */ (way)
  const need = needOf(p.carry, way.cycle, layout, armOf)
  if (need.blockedBy) return /** @type {any} */ (need)
  if (p.safety == null) return { blockedBy: ['how many times the needed force the fingers must press with'] }
  const { needed, moments, hold } = need, { force } = hold, wanted = needed.force * p.safety
  const slip = slipOn(moments, hold), keeps = leastFriction(moments, force)
  const friction = { given: hold.friction, safe: leastFriction(moments, force / p.safety).friction, keeps: keeps.friction, phase: keeps.phase, lifts: leastToLift(moments, force) }
  const pass = force >= wanted, peels = needed.tip * hold.friction > Math.hypot(needed.slide, needed.twist)
  return { pass, violations: pass ? [] : [{ kind: 'slips', robot: p.robot, target: p.target, place: p.place, force, wanted, phase: needed.phase, ...(peels ? { peels } : {}) }], detail: { held: { ...needed, cup: moments[0].still.length === 1, peels, given: force, wanted, safety: p.safety, slip, friction } } }
}

/**
 * @typedef {{turns: number, lines: number, hand: number, picture: number}} TimeParts  s: between the places, straight in and out, the fingers, standing for the picture
 * How long one whole cycle lasts, leg by leg.
 * @param {object} carry  a `can_carry` predicate as `predicateForChecks` gives it
 * @param {object|null} heldCheck  the `stays_held` predicate about the same, null = none: the fingers are then waited for until their force has settled
 * @param {object|null|undefined} layout
 * @param {((modelId: string) => import('./ArmPreconditions.js').Arm)|null} armOf
 * @param {import('./ManyTrial.js').Answer|null} carried
 * @returns {import('../types/one-of').OneOf<{blockedBy: string[], waitsForYes?: boolean}|{seconds: number, parts: TimeParts, legs: import('../robotics/cycleTiming.js').Pace[]}>}
 *   `legs`: one for each leg of the cycle
 */
export function cycleTimeOf(carry, heldCheck, layout, armOf, carried) {
  const way = cycleOf(carried)
  if (way.blockedBy) return /** @type {any} */ (way)
  const { cycle } = way
  if (!cycle.legs.some(l => l.phase === LEG.PICTURE)) return { blockedBy: ['where the cycle begins and ends: a camera on the robot\'s wrist that can take its picture'], waitsForYes: !!carry.picture }
  const read = /** @type {any} */ (readHold(carry, layout, armOf, { enclosed: [] }))
  if (read.blockedBy) return read
  const { motion, gaps } = motionFor(layout, carry.robot, FOR_TIME)
  const { hand, tcpRef } = read.r, { drive } = hand
  if (!drive) gaps.push(hand.kind === GRIPPER_KIND.SUCTION ? `how the vacuum of "${tcpRef}" comes: its time constant and delay` : `how the hand on "${tcpRef}" closes: its drive, time constant, delay and speed`)
  if (gaps.length) return { blockedBy: gaps }

  // A cup has no fingers to bring together.
  const travel = hand.kind === GRIPPER_KIND.PARALLEL_JAW ? (hand.maxOpening - cycle.width) / 2 : 0
  const need = heldCheck?.safety ? needOf(carry, cycle, layout, armOf) : null
  const until = need && 'needed' in need ? need.needed.force * heldCheck.safety : Infinity
  const m = /** @type {import('../domain/robotMotion.js').RobotMotion} */ (motion)
  const still = (/** @type {number} */ seconds) => ({ seconds, ramp: 0 })
  const paceOfLeg = ({ phase, points }) => {
    if (/** @type {readonly string[]} */ (TURNS).includes(phase)) return paceOf(turnOf(points[0], points[1]) / DEG, m.jointSpeed, m.jointAcceleration)
    if (LINES.includes(phase)) return paceOf(cycle.straight, m.lineSpeed, m.lineAcceleration)
    switch (phase) {
      case LEG.PICTURE: return still(m.pictureTime)
      case LEG.TAKE: return still(travelTime(drive, travel) + pressTime(drive, hand.hold?.force ?? 1, until))
      case LEG.LET_GO: return still(letGoTime(drive, travel))
      default: throw new Error(`CycleLoad: undeclared leg "${phase}": say how long it takes`)
    }
  }
  const legs = cycle.legs.map(paceOfLeg)
  const parts = { turns: 0, lines: 0, hand: 0, picture: 0 }
  legs.forEach((l, i) => { parts[timePartOf(cycle.legs[i].phase)] += l.seconds })
  return { seconds: legs.reduce((sum, l) => sum + l.seconds, 0), parts, legs }
}
