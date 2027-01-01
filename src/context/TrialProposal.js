/**
 * TrialProposal — what to change when the values tried together do not all get a "yes"
 * (ADR-215 D5). Without it the person searches blindly: which of five values, and which way.
 *
 * The fewest changed values win; among those, the least moved ones. One value alone is read off
 * its green range, so the proposal never overlooks what the slider shows. For more, every value is tried at
 * `PLACES` + 1 places of its scale, and where a question that reads no other value begins and ends to say yes (ADR-262 D5),
 * in every combination, one more changed value at a time. The
 * first combination with every "yes" is the answer; each changed value is then walked back
 * towards where it was for as long as every "yes" stays. When no combination has it, the number
 * of a requirement that alone stands in the way, and how little it has to give, is said.
 *
 * The value somebody just moved stays where they put it, if changing one or two of the others is
 * enough (ADR-227 D2). Only then is a set proposed that moves it too.
 *
 * It proposes and never sets. A combination between the places can be missed.
 *
 * Pure. Generators, one step per combination asked, so that a caller can stop between two.
 */

import { placesOn, rangeOf, rangeOfOne } from './ManyTrial.js'
import { valueAt } from './TrialRange.js'

export const PLACES = 8

/** For the sake of the one that stays, up to two others at half as many places: this is asked before the whole search, and often in vain. */
const AROUND = Object.freeze({ most: 2, places: 4 })
const EVERY = Object.freeze({ most: Infinity, places: PLACES })

/**
 * @typedef {{kind: 'found', values: import('./ManyTrial.js').Values, changed: string[], stay: string|null}} Found
 *   `stay` — the value somebody just moved; it is among the `changed` where the others alone did not do
 * @typedef {{kind: 'none', tried: number, concession: {requirement: string, kpi: number, values: import('./ManyTrial.js').Values, changed: string[]}|null, stopped: boolean}} None
 *   `stopped` — the time was up before all of them were tried
 *   `concession` — the one requirement whose number would have to give, how far, and with which values
 */

/** Every way to choose `k` of a list. */
function* choose(list, k, from = 0) {
  if (k === 0) { yield []; return }
  for (let i = from; i <= list.length - k; i++) for (const rest of choose(list, k - 1, i + 1)) yield [list[i], ...rest]
}

/**
 * Per knob, the first and the last yes of every question that reads it alone. The right place can be narrower than
 * the step between two places, and such an edge stays where it is whatever the others are.
 * @returns {Generator<void, Map<string, number[]>>}
 */
function* edgesOf(asking, knobs, values, leaveOut) {
  const edges = new Map(knobs.map(k => [k.ref, /** @type {number[]} */ ([])]))
  for (const { id, reads } of asking.questions) {
    const knob = reads.length === 1 && !leaveOut.has(id) && knobs.find(k => k.ref === reads[0])
    if (knob) for (const { from, to } of yield* rangeOfOne(asking, values, knob, id)) edges.get(knob.ref).push(from, to)
  }
  return edges
}

/** The combinations that change exactly `k` values, least moved first. */
function combinations(knobs, values, k, places, edges) {
  const movesOf = ({ ref, scale }) => [...new Set([...placesOn(scale, places, values[ref]), ...edges.get(ref)])].filter(v => v !== values[ref])
    .map(value => ({ ref, value, moved: Math.abs(value - values[ref]) / (scale.to - scale.from) }))
  const all = [...choose(knobs, k)].flatMap(some => some.map(movesOf)
    .reduce((sofar, moves) => sofar.flatMap(c => moves.map(m => ({ moves: [...c.moves, m], moved: c.moved + m.moved }))), [{ moves: [], moved: 0 }]))
  return all.sort((a, b) => a.moved - b.moved)
}

/** The one value that gets there by moving least, from the ranges the sliders show; null when none does. */
function* byOneAlone(asking, knobs, values, leaveOut) {
  let least = null
  for (const knob of knobs) {
    const { ref, scale } = knob, now = values[ref]
    for (const { from, to } of yield* rangeOf(asking, values, knob, leaveOut)) {
      const value = now < from ? from : to   // it is not in between: then every answer would be yes already
      const moved = Math.abs(value - now) / (scale.to - scale.from)
      if (!least || moved < least.moved) least = { ref, value, moved }
    }
  }
  return least
}

const setTo = (values, moves) => ({ ...values, ...Object.fromEntries(moves.map(m => [m.ref, m.value])) })

/**
 * The fewest of these knobs, at most `most` and each at `places` + 1 places, that turn every answer to yes.
 * @param {(at: import('./ManyTrial.js').Values, changed: string[], no: string) => void} [refused]  told of every combination that did not
 * @param {() => boolean} goOn  false = the time is up
 * @returns {Generator<void, {values: import('./ManyTrial.js').Values, changed: string[]}|null>}
 */
function* fewest(asking, knobs, values, leaveOut, { most, places }, goOn, refused = () => {}) {
  const alone = yield* byOneAlone(asking, knobs, values, leaveOut)
  if (alone) return { values: { ...values, [alone.ref]: alone.value }, changed: [alone.ref] }
  const edges = yield* edgesOf(asking, knobs, values, leaveOut)
  for (let k = 1; k <= Math.min(most, knobs.length); k++) {
    for (const { moves } of combinations(knobs, values, k, places, edges)) {
      if (!goOn()) return null
      const at = setTo(values, moves), changed = moves.map(m => m.ref)
      const [no] = asking.refusals(at, leaveOut)
      yield
      if (no === undefined) return yield* nearer(asking, values, at, changed, leaveOut)
      refused(at, changed, no)
    }
  }
  return null
}

/**
 * @param {import('./ManyTrial.js').Questions} asking
 * @param {import('./ManyTrial.js').Values} values  where the search starts; not all "yes"
 * @param {Set<string>} leaveOut  questions no value here answers
 * @param {object[]} requirements  the document's, for what could give
 * @param {string|null} [stay]  the knob somebody just moved
 * @param {() => boolean} [goOn]  false = the time is up: it says what it has
 * @returns {Generator<void, Found|None>}
 */
export function* proposalFrom(asking, values, leaveOut, requirements, stay = null, goOn = () => true) {
  const { knobs } = asking
  const around = stay && (yield* fewest(asking, knobs.filter(k => k.ref !== stay), values, leaveOut, AROUND, goOn))
  if (around) return { kind: 'found', ...around, stay }
  const canGive = new Map(requirements.filter(r => Number.isFinite(r.criterion?.value) && r.criterion.value !== 0).map(r => [r.ref, r.criterion.value]))
  /** What a requirement alone might stand in the way of. Asked only when nothing is found: it costs the arm's checks. */
  const near = []
  let tried = 0
  const found = yield* fewest(asking, knobs, values, leaveOut, EVERY, goOn, (at, changed, no) => {
    tried++
    const kpi = canGive.has(no) ? asking.answerOf(no, at).kpi : null
    if (kpi !== null) near.push({ requirement: no, kpi, values: at, changed, gives: Math.abs(kpi / canGive.get(no) - 1) })
  })
  if (found) return { kind: 'found', ...found, stay }
  for (const { gives, ...concession } of near.sort((a, b) => a.gives - b.gives)) {
    const others = asking.refusals(concession.values, new Set([...leaveOut, concession.requirement]))
    yield
    if (others.length === 0) return { kind: 'none', tried, concession, stopped: !goOn() }
    if (!goOn()) break
  }
  return { kind: 'none', tried, concession: null, stopped: !goOn() }
}

/** Each changed value as near to where it was as every "yes" allows, one after the other, and again for as long as one of them makes room for another. */
function* nearer(asking, was, found, changed, leaveOut) {
  let at = found
  for (let before = null; before !== at;) {
    before = at
    for (const ref of changed) {
      const { scale } = asking.knobs.find(k => k.ref === ref)
      const stepOf = v => Math.round((v - scale.from) / scale.step)
      let yes = stepOf(at[ref]), no = stepOf(was[ref])
      while (Math.abs(yes - no) > 1) {
        const m = Math.trunc((yes + no) / 2), next = { ...at, [ref]: valueAt(scale, m) }
        if (asking.refusals(next, leaveOut).length === 0) { yes = m; at = next } else no = m
        yield
      }
    }
  }
  return { values: at, changed: changed.filter(ref => at[ref] !== was[ref]) }
}
