/**
 * SupplySurvey: is the part taken and brought away wherever and however it may lie (ADR-229)?
 *
 * The checks ask about the one part that is drawn, alone. Here the same carrying is asked for each part
 * of `lyingPlaces` with all the others lying round it, by the same judges: is there a way to hold it with nothing touched, a way across, does it
 * stay in the hand, and is the time within what the requirement gives one cycle. And is it in a picture at all (`PartsInPicture`, ADR-233):
 * in the one that is taken for the drawn part, or in one of its own, with which its cycle then begins and ends.
 *
 * Where it is said how much one pick differs from the next (`hand.spread`), each part that can be taken is also
 * picked again and again a little beside, and it is told how often that works (`pickSpread`, ADR-230).
 *
 * It is an overview and no check of its own: how many of the parts have to work is nobody's
 * word yet. It asks the arm for up to `MOST_PARTS` parts, so it runs beside the answers and not in them,
 * and no range and no proposal is looked for over it.
 *
 * Pure. As in `ArmPreconditions`, the arm's shape is handed in.
 *
 * @module context/SupplySurvey
 */

import { readHold } from './GripPreconditions.js'
import { judgeCarry } from './CarryPreconditions.js'
import { cycleTimeOf, judgeStaysHeld, readLoads } from './CycleLoad.js'
import { liesOn } from '../robotics/partPile.js'
import { pickAgain } from '../robotics/pickSpread.js'
import { handOn } from './ArmPreconditions.js'
import { fallenFrom } from './CycleTrial.js'
import { isNextPart, holderOf, layoutLyingAt, lyingPlaces, NEXT_PART, seedOf, sideOf } from './LyingPlaces.js'
import { meetsCriterion } from './AdmissiblePromotion.js'
import { IN_PICTURE, picturesOf } from './PartsInPicture.js'
import { restsIn } from './PartsOnFloor.js'
import { RESTS } from '../robotics/restsOn.js'

/** What became of one part, the worst first. `slides` / `topples`: in a tray that leans it does not stay where it lies, so nothing else is asked of it; `no_fit`: the hand itself takes it by no side; `not_put`: there are ways to take it, and none of them also puts it down the way it has to stand; `turns_over`: every way changes the arm's form (ADR-224); `under`: another lies on it, told only while the tray is emptied; `unseen`: the arm could, but no picture has it; `slips` and `peels`: held with less than is asked, so that it slides, or the edge of the cup comes off. */
export const TAKEN = Object.freeze({ UNDER: 'under', SLIDES: 'slides', TOPPLES: 'topples', TOUCHES: 'touches', NO_WAY: 'no_way', NO_FIT: 'no_fit', NOT_PUT: 'not_put', TURNS: 'turns', TURNS_OVER: 'turns_over', UNSEEN: 'unseen', SLIPS: 'slips', PEELS: 'peels', SLOW: 'slow', YES: 'yes' })

/**
 * @typedef {import('./LyingPlaces.js').LyingPlace & {how: string, seconds: number|null, by: string|null, part: string|null, at: 'pick'|'put'|'way'|null, again: Again|null, seen: import('./PartsInPicture.js').Seen|null}} AskedPlace
 *   `seen`: in which picture it is, told whatever else stops it; null = no camera is asked, or it cannot be told
 *   `again`: picked over and over, null = it cannot be taken even as it is meant, or nobody said how the picks differ
 *   `how`: one of `TAKEN`; `by` / `part`: what is touched and with what; `at`: where that is
 * @typedef {{picks: number, ok: number, crooked: number, most: number, lost: Record<string, number>}} Again  as in `pickAgain`
 * @typedef {{holder: string, arrangement: string, wanted: number|null, seed: number, spreadMissing: string[]|null, size: object, tray: {x: number, y: number}, sides: {robot: import('./LyingPlaces.js').Side, place: import('./LyingPlaces.js').Side}, limit: number|null, picture: {outline: {x: number, y: number}[]|null}|{blockedBy: string[]}|null, rests: ReturnType<typeof restsIn>, places: AskedPlace[]}} Supply
 *   `rests`: how far the tray leans and what that does, as in `restsIn`; null = it is level
 *   `picture`: what the one picture covers, in the frame of the tray, or what is missing to tell; null = no camera is asked
 *   `wanted`: as in `lyingPlaces`; `seed`: what is drawn by chance is drawn from it; `spreadMissing`: what is not said to tell how often a pick works, null = nothing, empty = it is a cup, for which that is not worked out; `size`: of one part; `tray`: its size inside, mm; `sides`: where the robot and the place to put down are, round the tray; `limit`: the seconds asked of one cycle, null = nobody asks
 * @typedef {{layout: object, carry: object, held: object|null, time: {requirement: object, limit: number|null}|null, poses: number[][]|null, picture: object|null, armOf: (modelId: string) => import('./ArmPreconditions.js').Arm, enclosed: {name: string, corners: object[]}[]}} SupplyAsked
 *   `carry` / `held`: the predicates, their numbers in them; `poses`: that take the picture, null = none; `picture`: the `camera_sees` that is asked about the part, null = none
 * @typedef {{kind: 'none', why: 'emptied', checks: string[], left: (AskedPlace & {index: number})[]}|{kind: 'none', why: 'not_said', checks: string[], blockedBy: string[]}} EmptiedPlan  no more can be taken, and why each of those left cannot
 */

/** What is told of one lay of the tray at once, for every part of it is asked about in turn. */
const taken = new WeakMap(), rested = new WeakMap()
function restsFor(o, lying) {
  if (!rested.has(lying)) rested.set(lying, restsIn(o, lying))
  return rested.get(lying)
}
export function picturesFor(o, lying) {
  if (!taken.has(lying)) taken.set(lying, picturesOf(o, lying))
  return taken.get(lying)
}

/** @returns {{place: AskedPlace, layout: object, carried: object, held: object|null, time: object|null, rests?: import('../robotics/restsOn.js').Rests}} */
export function askAt(o, lying, lies) {
  const { carry, held, time, armOf, enclosed } = o, pictures = picturesFor(o, lying), seen = pictures && 'of' in pictures ? pictures.of(lies) : null
  const poses = seen === null || seen.is === IN_PICTURE.ONE ? o.poses : seen.poses
  const layout = layoutLyingAt(o.layout, carry.target, lying, lies)
  const is = (/** @type {string} */ how, more = {}) => ({ ...lies, how, seconds: null, by: null, part: null, at: null, again: null, seen, ...more })
  const rests = restsFor(o, lying), lean = rests && 'each' in rests ? rests.each[lying.places.indexOf(lies)] : null
  if (lean && lean.is !== RESTS.STAYS) return { place: is(lean.is === RESTS.SLIDES ? TAKEN.SLIDES : TAKEN.TOPPLES), layout, carried: { detail: null }, held: null, time: null, rests: lean }
  const told = judgeCarry(carry, layout, armOf, { enclosed, poses })
  if (!told.pass) {
    // Is it only the others that leave no room? The first reason named may then be of a way round them.
    const beside = lying.places.length > 1 && judgeCarry(carry, { ...layout, entities: layout.entities.filter(e => !isNextPart(e.ref)) }, armOf, { enclosed, poses }).pass
    const v = beside ? told.violations?.find(x => isNextPart(x.by)) ?? { by: NEXT_PART } : told.violations?.[0], by = isNextPart(v?.by) ? NEXT_PART : v?.by ?? null
    const how = v?.kind === 'turns_too_far' ? TAKEN.TURNS : v?.kind === 'changes_form' ? TAKEN.TURNS_OVER : v?.kind === 'no_shared_grip' ? TAKEN.NOT_PUT : by ? TAKEN.TOUCHES : told.detail.ways === 0 ? TAKEN.NO_FIT : TAKEN.NO_WAY
    return { place: is(how, { by, part: v?.part ?? null, at: v?.kind === 'no_shared_grip' || v?.kind === 'no_room_to_put_down' ? 'put' : v?.kind === 'touches_on_the_way' ? 'way' : v?.at ?? null }), layout, carried: told, held: null, time: null }
  }
  const carried = /** @type {import('./ManyTrial.js').Answer} */ ({ status: 'pass', detail: told.detail })
  const stays = held && judgeStaysHeld({ ...held, carry }, layout, armOf, carried)
  const lasts = cycleTimeOf(carry, held, layout, armOf, carried), seconds = 'seconds' in lasts ? lasts.seconds : null
  if (seen?.is === IN_PICTURE.NONE) return { place: is(TAKEN.UNSEEN, { by: seen.why?.by ?? null }), layout, carried: told, held: null, time: null }
  const how = stays?.pass === false ? stays.detail.held.peels ? TAKEN.PEELS : TAKEN.SLIPS : time && seconds !== null && !meetsCriterion(time.requirement.criterion, seconds) ? TAKEN.SLOW : TAKEN.YES
  return { place: is(how, { seconds }), layout, carried: told, held: stays, time: 'legs' in lasts ? lasts : null }
}

/**
 * Every place, one step each.
 * @param {SupplyAsked} o
 * @returns {Generator<void, Supply|{blockedBy: string[]}|null>}  null = nobody has said how the parts lie
 */
export function* surveySupply(o) {
  const lying = lyingPlaces(o.layout, o.carry.target)
  if (!lying || 'blockedBy' in lying) return /** @type {any} */ (lying)
  const read = readHold(o.carry, o.layout, o.armOf, { enclosed: o.enclosed })
  if ('blockedBy' in read) return { blockedBy: read.blockedBy }
  const places = [], holder = holderOf(o.layout, o.carry.target), seed = seedOf(holder.flowNode), loads = readLoads(o.carry, o.layout, o.armOf)
  const spreadMissing = read.isCup ? [] : 'blockedBy' in loads ? loads.blockedBy : loads.read.r.hand.spread ? null : ['how far the hand comes beside the part from pick to pick, how much the friction differs, and how far a finger gives way']
  for (const lies of lying.places) {
    const told = askAt(o, lying, lies)
    yield
    places.push(spreadMissing ? told.place : { ...told.place, again: yield* pickedAgain(o, told, seed) })
  }
  const { x, y } = holder.innerDimensions, pictures = picturesFor(o, lying)
  return { ...lying, seed, spreadMissing, size: read.target.size, tray: { x, y }, sides: { robot: sideOf(holder, read.r.base.position), place: sideOf(holder, read.put.pose.position) }, limit: o.time?.limit ?? null, picture: pictures && ('blockedBy' in pictures ? pictures : { outline: pictures.outline }), rests: restsFor(o, lying), places }
}

/** How often it works a little beside. Every part is tried with the same misses, whatever the values: a change in the share is then not the luck's. @returns {Generator<void, Again|null>} */
function* pickedAgain(o, { place, layout, carried }, seed) {
  const cycle = carried.detail?.carry?.cycle
  if (place.how !== TAKEN.YES && place.how !== TAKEN.SLOW) return null
  const loads = /** @type {any} */ (readLoads(o.carry, layout, o.armOf, o.enclosed)), { read: { r, obstacles }, hold, momentsOf } = loads, taking = handOn(r, cycle.width)
  return yield* pickAgain({
    cycle, tool: r.tool, closing: taking.tool, handLength: taking.handLength, gripDepth: o.carry.gripDepth, fingerWidth: r.hand.fingers.width, hold, spread: r.hand.spread, obstacles, seed,
    loadsOf: (held, across, depth) => momentsOf({ ...cycle, held }, { gripDepth: depth, fingerWidth: across }),
  })
}

/**
 * What the arm does for the part that lies there: its cycle, played up to what it touches or drops, or the pose it is stopped in.
 * @param {SupplyAsked} o @param {number} index  into `Supply.places`
 * @returns {import('./CycleTrial.js').CyclePlan|null}  null = there is no such place
 */
export function planAt(o, index) {
  const lying = lyingPlaces(o.layout, o.carry.target)
  const lies = lying && 'places' in lying ? lying.places[index] : null
  if (!lies) return null
  return planOf(o, askAt(o, lying, lies), index)
}

/** What the arm does for a part that has been asked about. @returns {import('./CycleTrial.js').CyclePlan|null} */
function planOf(o, told, index) {
  const read = /** @type {any} */ (readHold(o.carry, told.layout, o.armOf, { enclosed: o.enclosed }))
  if (read.blockedBy) return null
  const { detail } = told.carried, cycle = told.place.how === TAKEN.UNSEEN ? null : detail?.carry?.cycle ?? null, about = { robot: o.carry.robot, tcp: read.r.tcpRef, target: o.carry.target, index }
  if (cycle) {
    return { kind: 'way', ...about, width: read.isCup ? null : cycle.width, seconds: told.place.seconds, paces: told.time?.legs ?? null,
      slip: cycle.touch ? null : fallenFrom(cycle, told.held?.detail?.held?.slip, read), cycle }
  }
  return { kind: 'none', why: 'cannot_take', checks: [], ...about, width: null, place: told.place, joints: told.place.at === 'put' || detail === null || told.place.how === TAKEN.UNSEEN ? null : (detail?.stopped?.find(s => told.place.by === NEXT_PART && isNextPart(s.by)) ?? detail?.stopped?.[0])?.joints ?? detail?.example?.joints ?? null,
    cycle: { size: read.target.size, pick: { center: read.target.center, rotation: read.target.rotation } } }
}

/**
 * The next part while the tray is emptied from the top: the highest that can be taken and on which no other lies, so that nothing comes down with it.
 * Too slow is no reason to leave it. What was taken is gone, from the tray and from where it was put down.
 * @param {SupplyAsked} o @param {number[]} gone  into `Supply.places`
 * @param {Map<number, AskedPlace>} never  those found shut whatever else lies there; kept from one part to the next by the caller
 * @returns {Generator<void, import('./CycleTrial.js').CyclePlan|EmptiedPlan|null>}
 */
export function* nextFromTop(o, gone, never) {
  const lying = lyingPlaces(o.layout, o.carry.target)
  if (!lying) return null
  if ('blockedBy' in lying) return { kind: 'none', why: 'not_said', checks: [], blockedBy: lying.blockedBy }
  const { places } = lying, size = o.layout.entities.find(e => e.ref === o.carry.target).dimensions
  const left = places.map((_, i) => i).filter(i => !gone.includes(i)), there = { ...lying, places: left.map(i => places[i]) }
  const free = left.filter(i => !left.some(j => j !== i && liesOn(places[j].stand, places[i].stand, size)))
  const said = new Map()
  for (const i of free.sort((a, b) => places[b].top - places[a].top || a - b)) {
    if (never.has(i)) { said.set(i, never.get(i)); continue }
    const told = askAt(o, there, places[i]), { how, by } = told.place
    if (how === TAKEN.YES || how === TAKEN.SLOW) return planOf(o, told, i)
    said.set(i, told.place)
    if (how !== TAKEN.SLIPS && how !== TAKEN.PEELS && by !== NEXT_PART) never.set(i, told.place)
    yield
  }
  return { kind: 'none', why: 'emptied', checks: [], left: left.map(i => ({ index: i, ...(said.get(i) ?? { ...places[i], how: TAKEN.UNDER, seconds: null, by: null, part: null, at: null, again: null, seen: null }) })) }
}
