/**
 * PlanSearch — more than one set of values that every answer says yes to (ADR-273).
 *
 * `TrialProposal` changes the fewest values, and each as little as it can: its plan stands right
 * where an answer turns to no. From that plan this goes two ways. One gives every value more
 * room, the tightest first. The other makes the cycle shorter, and is then given room too. What
 * lies between is a plan as well. Each is told when it is found.
 *
 * Two things are measured of a plan. **Room**: how far the tightest value may be off before an
 * answer turns to no, as a share of the scale it is moved on, for values have different units. The
 * end of a scale is no limit: nothing was asked behind it. **Seconds**: the cycle time, where one is measured.
 *
 * It proposes and never sets. The best of what it found need not be the best there is.
 *
 * Pure. A generator, as `TrialProposal` is, so that a caller can stop between two steps.
 */
import { valueAt } from './TrialRange.js'
import { proposalFrom } from './TrialProposal.js'

/**
 * @typedef {import('./ManyTrial.js').Values} Values
 * @typedef {{ref: string, by: number, way: 'up'|'down'}} TightEnd  how far this value may still go that way, in its own unit
 * @typedef {{values: Values, changed: string[], moved: number, room: {share: number, tight: TightEnd[]}, seconds: number|null}} Plan
 *   `moved` — the sum of the shares of their scales the values moved; `tight` — the ends that leave the least, empty where nothing was found to be one
 */

/** A shorter cycle is worth one more changed value from here on (s). */
const WORTH_S = 0.02
/** Where a value is limited on one side only, this share of its scale is room enough. */
const ENOUGH = 0.1
/** How often a plan is given more room. Each time asks for the range of every value. */
const TURNS = 5
/** Shares closer than this are the same. */
const SAME = 5e-4

const width = ({ scale }) => scale.to - scale.from
const snap = ({ scale }, value) => valueAt(scale, Math.round((value - scale.from) / scale.step))
const allYes = (asking, values, leaveOut) => asking.refusals(values, leaveOut).length === 0

/** How many steps apart the values are asked, going outward: as far as `ManyTrial.rangeOf` has its places. */
const STRIDE = 1 / 24

/**
 * The last value that way at which every answer is still yes, and whether a "no" follows it. Asked outward from a yes,
 * so that what lies behind the first "no" is never asked. A "no" narrower than one stride can be missed.
 * @param {number} way  1 or -1
 * @param {number} [upTo]  how far to ask, as a share of the scale: beyond it nobody wants to know
 * @returns {Generator<void, {last: number, no: boolean}>}
 */
function* walk(asking, values, { ref, scale }, leaveOut, way, upTo = 1) {
  const steps = Math.round((scale.to - scale.from) / scale.step), stride = Math.max(1, Math.round(steps * STRIDE))
  const at = (i) => (i <= 0 ? scale.from : valueAt(scale, i)), yes = (i) => allYes(asking, { ...values, [ref]: at(i) }, leaveOut)
  const now = (values[ref] - scale.from) / scale.step, end = way > 0 ? steps : 0, far = Math.ceil(upTo * steps) + 1
  // A value that was typed may stand between two steps: the next one that way is the first to be asked.
  let good = now, bad = null, next = way > 0 ? Math.floor(now + 1e-6) + 1 : Math.ceil(now - 1e-6) - 1
  while (way * (end - next) >= 0 && way * (next - now) <= far) {
    yield
    if (!yes(next)) { bad = next; break }
    good = next
    if (next === end) break
    next = way * (end - next) > stride ? next + way * stride : end
    if (way * (next - now) > far && way * (good - now) < far) next = good + way * Math.max(1, Math.ceil(far - way * (good - now)))
  }
  while (bad !== null && Math.abs(bad - good) > 1) {
    const middle = way > 0 ? Math.floor((good + bad) / 2) : Math.ceil((good + bad) / 2)
    yield
    if (yes(middle)) good = middle
    else bad = middle
  }
  return { last: good === now ? values[ref] : at(good), no: bad !== null }
}

/** @returns {Generator<void, Plan>} */
function* measure(asking, from, values, leaveOut, before = null) {
  let share = 1, ends = []
  // What left the least before mostly does again. Asked first, it says how far the others are worth asking.
  const first = new Set(before?.room.tight.map(e => e.ref)), place = (/** @type {{ref: string}} */ { ref }) => asking.knobs.findIndex(k => k.ref === ref)
  for (const knob of asking.knobs.toSorted((a, b) => Number(first.has(b.ref)) - Number(first.has(a.ref)))) {
    for (const way of [-1, 1]) {
      const { last, no } = yield* walk(asking, values, knob, leaveOut, way, share)
      if (!no) continue
      const by = Math.abs(last - values[knob.ref])
      share = Math.min(share, by / width(knob))
      ends.push({ ref: knob.ref, by, way: /** @type {'up'|'down'} */ (way > 0 ? 'up' : 'down'), share: by / width(knob) })
    }
  }
  const changed = asking.knobs.filter(k => values[k.ref] !== from[k.ref])
  return {
    values, changed: changed.map(k => k.ref), moved: changed.reduce((sum, k) => sum + Math.abs(values[k.ref] - from[k.ref]) / width(k), 0),
    room: { share, tight: ends.filter(e => e.share < share + SAME).sort((a, b) => place(a) - place(b)).map(({ share: _, ...end }) => end) }, seconds: asking.secondsOf(values),
  }
}

/** These values with one of them where it has the most room. The same values where it stands there already, or something says no. */
function* centred(asking, values, knob, leaveOut) {
  const { scale } = knob, now = values[knob.ref], enough = ENOUGH * width(knob)
  const low = yield* walk(asking, values, knob, leaveOut, -1), high = yield* walk(asking, values, knob, leaveOut, 1)
  const roomy = low.no && high.no ? (low.last + high.last) / 2 : low.no ? Math.min(high.last, Math.max(now, low.last + enough)) : high.no ? Math.max(low.last, Math.min(now, high.last - enough)) : now
  const value = roomy === now ? now : valueAt(scale, Math.round((roomy - scale.from) / scale.step)), next = { ...values, [knob.ref]: value }
  return value !== now && allYes(asking, next, leaveOut) ? next : values
}

/** Each plan with more room than the one before, from this one on. @returns {Generator<Plan|void, void>} */
function* withMoreRoom(asking, from, start, free, leaveOut) {
  let best = start
  const roomier = (/** @type {Plan} */ plan) => plan.room.share > best.room.share + SAME
  for (let turn = 0; turn < TURNS && best.room.tight.length; turn++) {
    const was = best
    // First only what leaves the least, one after the other: few values change.
    let values = best.values
    for (const ref of new Set(best.room.tight.map(e => e.ref))) {
      const knob = free.find(k => k.ref === ref)
      if (knob) values = yield* centred(asking, values, knob, leaveOut)
    }
    let plan = values === best.values ? best : yield* measure(asking, from, values, leaveOut, best)
    if (roomier(plan)) { yield best = plan; continue }
    // They stand in the middle already: the others have to make room for them, each in its turn.
    for (const knob of free) {
      const next = yield* centred(asking, values, knob, leaveOut)
      if (next === values) continue
      values = next
      plan = yield* measure(asking, from, values, leaveOut, plan)
      if (roomier(plan)) yield best = plan
    }
    if (best === was) return
  }
}

/** The values of a shorter cycle, each tried at both ends of its run and between them. What gains next to nothing stays where it was. */
function* faster(asking, from, start, free, leaveOut) {
  let values = start, seconds = asking.secondsOf(values)
  for (const knob of free) {
    const low = (yield* walk(asking, values, knob, leaveOut, -1)).last, high = (yield* walk(asking, values, knob, leaveOut, 1)).last
    for (const value of new Set([low, snap(knob, (low + high) / 2), high])) {
      const next = { ...values, [knob.ref]: value }, takes = allYes(asking, next, leaveOut) ? asking.secondsOf(next) : null
      yield
      if (takes !== null && takes < seconds - WORTH_S) { values = next; seconds = takes }
    }
  }
  for (const { ref } of free) {
    const back = { ...values, [ref]: from[ref] }, takes = values[ref] !== from[ref] && allYes(asking, back, leaveOut) ? asking.secondsOf(back) : null
    yield
    if (takes !== null && takes < seconds + WORTH_S) { values = back; seconds = takes }
  }
  return values
}

/** Is `a` as good as `b` in everything that is measured? */
const asGood = (/** @type {Plan} */ a, /** @type {Plan} */ b) =>
  a.changed.length <= b.changed.length && a.room.share >= b.room.share - SAME && (a.seconds ?? Infinity) <= (b.seconds ?? Infinity) + 0.005

/**
 * A plan among the others. One that is no better in anything is left out, and the ones it is as good as in everything go. The first
 * stays in any case: it is the one that is proposed by itself. So does one that is `held`: it is being looked at.
 * @param {Plan[]} plans @param {Plan} plan @param {(plan: Plan) => boolean} [held] @returns {Plan[]}  the same list where nothing came of it
 */
export function withPlan(plans, plan, held = () => false) {
  return plans.some(p => asGood(p, plan)) ? plans : [...plans.filter((p, i) => i === 0 || held(p) || !asGood(plan, p)), plan]
}

/** The two ways on from the first plan. They ask about other values, so that each can be gone by a worker of its own. */
export const WAY = Object.freeze({ ROOM: 'room', FAST: 'fast' })

/**
 * The plans for these values, each as it is found; the first is what `TrialProposal` proposes, or the values themselves where all say yes.
 * @param {import('./ManyTrial.js').Questions} asking
 * @param {Values} from
 * @param {Set<string>} leaveOut  questions no value here answers
 * @param {object[]} requirements
 * @param {{fixed?: string[], stay?: string|null, goOn?: () => boolean, ways?: string[], proposed?: Values|null, first?: Plan|null}} [how]  `fixed` — what no plan may move; `stay` — the value somebody just moved; `goOn` false = the time for the first is up;
 *   `ways` — of `WAY`, which to go; `proposed` — what `TrialProposal` has proposed for these values already; `first` — found already by whoever goes the other way: it is not told again
 * @returns {Generator<Plan|void, void>}  a plan where one is found, else nothing: a step
 */
export function* plansFrom(asking, from, leaveOut, requirements, { fixed = [], stay = null, goOn = () => true, ways = Object.values(WAY), proposed = null, first: known = null } = {}) {
  const loose = asking.knobs.filter(k => !fixed.includes(k.ref))
  let first = known
  if (!first) {
    let values = proposed ?? from
    if (!proposed && !allYes(asking, from, leaveOut)) {
      const found = yield* proposalFrom({ ...asking, knobs: loose }, from, leaveOut, requirements, fixed.includes(stay) ? null : stay, goOn)
      if (found.kind !== 'found') return
      values = found.values
    }
    first = yield* measure(asking, from, values, leaveOut)
    yield first
  }
  // Where the others do, the value somebody moved stays where it was put.
  const free = loose.filter(k => k.ref !== stay || first.changed.includes(k.ref))
  // The fastest before the roomier ones: each of the three orders then has its first early.
  const quick = ways.includes(WAY.FAST) && first.seconds !== null ? yield* faster(asking, from, first.values, free, leaveOut) : first.values
  const fastest = quick === first.values ? null : yield* measure(asking, from, quick, leaveOut)
  if (fastest) yield fastest
  if (ways.includes(WAY.ROOM)) yield* withMoreRoom(asking, from, first, free, leaveOut)
  if (fastest) yield* withMoreRoom(asking, from, fastest, free, leaveOut)
}
