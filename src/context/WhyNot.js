/**
 * WhyNot: why one part in the tray cannot be taken (ADR-232). The overview names the first reason it meets.
 * Here every way to hold that part is counted under what stops it, a "no" of the fingers, the clock or a joint
 * gets its two numbers, and what would do is looked for: one neighbour taken away first, or one value moved alone.
 *
 * It answers with the judges of the overview (`askAt`) and has no judgement of its own. Nothing is moved.
 *
 * Pure. Generators, one step per question to the arm, so that a caller can stop between two.
 *
 * @module context/WhyNot
 */

import { AT, judgeHolds, readHold } from './GripPreconditions.js'
import { askAt, TAKEN } from './SupplySurvey.js'
import { isNextPart, lyingPlaces, NEXT_PART } from './LyingPlaces.js'
import { IN_PICTURE } from './PartsInPicture.js'
import { asideFor } from './PartsOnFloor.js'
import { placesOn } from './ManyTrial.js'
import { valueAt } from './TrialRange.js'
import { withoutLoads } from './LayoutReferences.js'
import { RESTS } from '../robotics/restsOn.js'
import { strokeTakes } from '../domain/robotHand.js'
import { GRIPPER_KIND } from './GraspDeclarationCatalog.js'

/** What a way to hold a part comes to. `far`: no pose of the arm holds it so; `line`: the straight way in or out cannot be followed; `full`: something stands where the part is put down. */
export const STOPS = Object.freeze({ FAR: 'far', TOUCHES: 'touches', LINE: 'line', FULL: 'full' })
/** Kind of an `Unseen`: the check's own picture cannot be taken, and there is no other. */
export const NO_PICTURE = 'no_picture'
/** At how many places of its scale each value is asked, before the nearest that does is walked back. */
const PLACES = 8

/**
 * @typedef {{is: string, by: string|null, part: string|null, ways: number, others: number[], stuck?: import('../robotics/cannotMove.js').Stuck}} StopRow
 *   `ways`: how many ways to hold it end so; `part`: what touches most often; `others`: which parts of `Supply.places` are touched, where it is they;
 *   `stuck`: why the arm cannot (`far`, `line`)
 * @typedef {{kind: 'force', has: number, needs: number, phase: string, safety: number, cup: boolean, peels: boolean}|{kind: 'time', has: number, needs: number, longest: string|null}|{kind: 'turn', has: number, needs: number}|{kind: 'slides', has: number, needs: number, slope: number}|{kind: 'topples', has: number, needs: number}} Short  what is there and what is asked
 * @typedef {{index: number, how: string, at: 'pick'|'put'|'way', ways: number, alone: number|null, rows: StopRow[], without: {by: string, ways: number}[], tooWide: number[], opens: number|null, shared: {pick: number, put: number}|null,
 *   unseen: import('./PartsInPicture.js').Unseen|null, way: {by: string, part: string, phase: string}|null, short: Short|null, aside: import('./PartsOnFloor.js').AsideTold|null, gone: number[]|null}} Why
 *   `aside`: what the hand would do to the others if it came in all the same (ADR-236); null = they are not what stops it;
 *   `alone`: how many of the `ways` take it with no other part there; where there are some, `rows` count those only, for the rest fail anyway. null = not asked: it can be taken hold of;
 *   `without`: the things of the cell without which, and without the others, there would be ways; `tooWide`: sizes of the part the open jaw does not go round, mm; `opens`: how far it opens;
 *   `unseen`: what keeps it out of every picture, told beside what stops the arm; `shared`: how many ways hold it at each end, none at both; `gone`: neighbours of which one, taken away, is enough; null = without all of them it is a no as well
 * @typedef {{ref: string, value: number, how: string, no: string[]}} Change
 *   `value`: the nearest found that does; `how`: what becomes of the part then, `yes` where that was found; `no`: the answers that say yes now and no then
 */

/**
 * @param {import('./SupplySurvey.js').SupplyAsked} o @param {number} index  into `Supply.places`
 * @returns {Generator<void, Why|null>}  null = there is no such part, or it can be taken
 */
export function* whyNot(o, index) {
  const lying = lyingPlaces(o.layout, o.carry.target)
  const lies = lying && 'places' in lying ? lying.places[index] : null
  if (!lies) return null
  const { place, layout, carried, held, time, rests } = askAt(o, lying, lies)
  if (place.how === TAKEN.YES) return null
  yield
  const failed = carried.violations?.[0]
  /** @type {Why} */
  const why = { index, how: place.how, at: place.at ?? AT.PICK, ways: 0, alone: null, rows: [], without: [], tooWide: [], opens: null, shared: null, unseen: !rests && place.seen?.is === IN_PICTURE.NONE ? place.seen.why ?? { kind: NO_PICTURE, by: null, other: null, part: null, has: null, needs: null } : null, way: null, short: rests ? shortOfRest(rests) : shortOf(o, place, carried, held, time), aside: null, gone: null }
  if (failed?.kind === 'touches_on_the_way') why.way = { by: failed.by, part: failed.part, phase: failed.phase }
  else if (!why.short && place.how !== TAKEN.UNSEEN && place.how !== TAKEN.TURNS_OVER) yield* countHolds(o, lying, layout, index, why)
  if (why.short && why.short.kind !== 'turn') return why   // the others are not what makes it slow or weak
  const others = lying.places.filter(p => p !== lies)
  const free = (/** @type {object[]} */ there) => { const { how } = askAt(o, { ...lying, places: [lies, ...there] }, lies).place; return how === TAKEN.YES || how === TAKEN.SLOW }
  if (!others.length || !free([])) return why
  why.gone = []
  for (const other of others) {
    yield
    if (free(others.filter(p => p !== other))) why.gone.push(lying.places.indexOf(other))
  }
  return why
}

/** Fill in how the ways to hold it end. */
function* countHolds(o, lying, layout, index, why) {
  const { r: { hand }, target: { size } } = /** @type {any} */ (readHold(o.carry, layout, o.armOf, { enclosed: o.enclosed }))
  if (hand.kind !== GRIPPER_KIND.SUCTION) Object.assign(why, { opens: hand.maxOpening, tooWide: [...new Set([size.x, size.y, size.z])].filter(w => !strokeTakes(hand, w) && w > (hand.minOpening ?? 0)) })
  const { place: _place, picture: _picture, maxTurn: _maxTurn, ...pick } = o.carry
  const holds = (/** @type {object} */ p, /** @type {object[]} */ entities, /** @type {number[]} */ only) => /** @type {any} */ (judgeHolds(p, { ...layout, entities }, o.armOf, { enclosed: o.enclosed, holds: only })).detail
  const taking = { ...pick, kind: 'can_grip' }, there = holds(taking, layout.entities)
  if (there.ways === 0) return   // the hand itself takes it by no side
  /** The others are named by their order round this one. */
  const numberOf = (/** @type {string} */ by) => { const n = Number(by.slice(NEXT_PART.length + 1)) - 1; return n < index ? n : n + 1 }
  if (there.ok > 0) {   // it is taken hold of, and not put down
    const { violations, detail } = /** @type {any} */ (judgeHolds(o.carry, layout, o.armOf, { enclosed: o.enclosed })), shared = violations.find(v => v.kind === 'no_shared_grip'), full = violations.filter(v => v.kind === 'no_room_to_put_down')
    Object.assign(why, { at: AT.PUT, ways: detail.gripped, rows: full.length ? full.map(v => ({ is: STOPS.FULL, by: v.by, part: null, ways: detail.gripped, others: [] })) : rowsOf(detail, numberOf), shared: shared ? { pick: shared.atPick, put: shared.atPlace } : null })
    return
  }
  yield
  const cell = layout.entities.filter(e => !isNextPart(e.ref)), alone = holds(taking, cell)
  Object.assign(why, { at: AT.PICK, ways: there.ways, alone: alone.ok })
  if (alone.ok > 0) { why.rows = rowsOf(holds(taking, layout.entities, alone.okAt), numberOf); why.aside = yield* asideFor(o, lying, index, alone.okAt); return }
  why.rows = rowsOf(alone, numberOf)
  for (const by of why.rows.flatMap(row => (cell.some(e => e.ref === row.by) ? [row.by] : []))) {
    yield
    const { ok } = holds(taking, cell.filter(e => e.ref !== by))
    if (ok > 0) why.without.push({ by, ways: ok })
  }
}

/** The ways to hold it, under what they touch, or that no pose of the arm holds it so; the most frequent first. */
function rowsOf({ stopped, unreached }, numberOf) {
  const rows = new Map()
  for (const { by, part, directions, stuck } of stopped) {   // the most frequent first: that part names the row
    const other = by !== null && isNextPart(by), name = other ? NEXT_PART : by, key = stuck ? `${STOPS.LINE} ${stuck.why}` : name
    const row = rows.get(key) ?? { is: stuck ? STOPS.LINE : STOPS.TOUCHES, by: name, part, ways: 0, others: [], ...(stuck ? { stuck } : {}) }
    row.ways += directions
    if (other) row.others = [...new Set([...row.others, numberOf(by)])].sort((a, b) => a - b)
    rows.set(key, row)
  }
  return [...rows.values(), ...unreached.map((/** @type {{directions: number, stuck: object}} */ { directions, stuck }) => ({ is: STOPS.FAR, by: null, part: null, ways: directions, others: [], stuck }))].sort((a, b) => b.ways - a.ways)
}

/** Of a part that does not stay: the friction, or the slope. @returns {Short} */
const shortOfRest = ({ is, slope, has, needs }) => (is === RESTS.SLIDES ? { kind: 'slides', has, needs, slope } : { kind: 'topples', has, needs })

/** The two numbers of a "no" that is one of numbers. @returns {Short|null} */
function shortOf(o, { how, seconds }, carried, held, time) {
  if (how === TAKEN.SLIPS || how === TAKEN.PEELS) { const { given, wanted, phase, safety, cup, peels } = held.detail.held; return { kind: 'force', has: given, needs: wanted, phase, safety, cup, peels } }
  if (how === TAKEN.SLOW) {
    const lasts = (time?.legs ?? []).map(l => l.seconds)
    return { kind: 'time', has: seconds, needs: o.time.limit, longest: carried.detail.carry.cycle.legs[lasts.indexOf(Math.max(...lasts))]?.phase ?? null }
  }
  if (how === TAKEN.TURNS) { const { turn, maxTurn } = carried.violations[0]; return { kind: 'turn', has: turn, needs: maxTurn } }
  return null
}

/**
 * Each value alone, moved as little as is found to be enough, for this one part. All the others stay as they are.
 * @param {{knobs: import('./ManyTrial.js').Knob[], supplyOf: (values: import('./ManyTrial.js').Values) => import('./SupplySurvey.js').SupplyAsked|null, refusals: (values: import('./ManyTrial.js').Values, leaveOut: Set<string>, upTo: number) => string[]}} asking
 * @param {Set<string>} open  the answers no value can give
 * @param {import('./ManyTrial.js').Values} values @param {number} index
 * @returns {Generator<void, Change[]>}  the least moved first; empty = none of them does it alone, at the places asked
 */
export function* whatWouldDo({ knobs, supplyOf, refusals }, open, values, index) {
  const noes = (/** @type {import('./ManyTrial.js').Values} */ v) => refusals(v, open, Infinity)
  const howAt = (ref, value) => {
    const o = supplyOf({ ...values, [ref]: value }), lying = o && lyingPlaces(o.layout, o.carry.target)
    return lying && 'places' in lying && lying.places[index] ? askAt(o, lying, lying.places[index]).place.how : null
  }
  const before = new Set(noes(values)), now = howAt(knobs[0]?.ref, values[knobs[0]?.ref]), found = []
  // A speed or a force changes no pose: where there is no way at all, it is not asked.
  const posesOf = (/** @type {import('./ManyTrial.js').Values} */ v) => { const o = supplyOf(v); return JSON.stringify([o?.layout.entities.map(withoutLoads), o?.carry]) }
  const ofLoads = /** @type {string[]} */ ([TAKEN.SLOW, TAKEN.SLIPS, TAKEN.PEELS]).includes(now), here = posesOf(values)
  for (const { ref, scale } of knobs) {
    if (!ofLoads && [scale.from, scale.to].every(v => posesOf({ ...values, [ref]: v }) === here)) continue
    const was = values[ref], far = (/** @type {number} */ v) => Math.abs(v - was)
    let best = null
    for (const value of placesOn(scale, PLACES, was).filter(v => v !== was).sort((a, b) => far(a) - far(b))) {
      yield
      const how = howAt(ref, value)
      if (how === TAKEN.YES) { best = { value, how }; break }
      if (how === TAKEN.SLOW && now !== TAKEN.SLOW) best ??= { value, how }   // it can be taken, only not in time
    }
    if (!best) continue
    // Back towards where it was, on the slider's own steps.
    const stepOf = (/** @type {number} */ v) => Math.round((v - scale.from) / scale.step)
    for (let good = stepOf(best.value), bad = stepOf(was); Math.abs(good - bad) > 1;) {
      yield
      const middle = Math.trunc((good + bad) / 2), value = valueAt(scale, middle)
      if (howAt(ref, value) === best.how) { good = middle; best = { ...best, value } } else bad = middle
    }
    yield
    found.push({ ref, ...best, no: noes({ ...values, [ref]: best.value }).filter(id => !before.has(id)), moved: far(best.value) / (scale.to - scale.from) })
  }
  return found.sort((a, b) => Number(b.how === TAKEN.YES) - Number(a.how === TAKEN.YES) || a.moved - b.moved).map(({ moved: _moved, ...change }) => change)
}
