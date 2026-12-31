/**
 * AlikeOutcomes — which earlier results had people who cared about the same (ADR-257). Pure.
 *
 * How far two QCD + S ratios are apart is how many of the 100 points have to move to make one the
 * other. It compares four numbers people said, and nothing else: no value, no verdict and no
 * advice comes out of it, only an order to read the results in. A ratio with a blank has no
 * distance to anything, so its result is never called alike and never called different.
 */
import { CRITERIA_CATEGORIES, MIX_ARCHETYPES } from './CriteriaCatalog.js'
import { decisionsStand } from './Outcomes.js'

/** @typedef {import('./Outcomes.js').Outcome} Outcome */
/** @typedef {import('./Outcomes.js').OutcomeNumber} OutcomeNumber */
/** @typedef {{D?: number, Q?: number, C?: number, S?: number}|undefined|null} Mix */
/** @typedef {{people: Outcome['people'], values: Outcome['values'], numbers: OutcomeNumber[]}} Standing  the open project, as an outcome of it would stand now */

/** Up to this many points apart, two ratios are alike. The named types are at least twice as far from each other, so nothing is alike to two of them unless it lies right between. */
export const ALIKE_WITHIN = 10

/** The ratio as points out of 100, or null while any of the four is blank. */
function points(/** @type {Mix} */ mix) {
  const said = CRITERIA_CATEGORIES.map(c => mix?.[c]), whole = said.reduce((a, b) => a + b, 0)
  return said.every(n => Number.isFinite(n)) && whole > 0 ? said.map(n => n / whole * 100) : null
}

/** @param {Mix} a @param {Mix} b @returns {number|null} 0 = the same priorities, 100 = nothing in common */
export function pointsApart(a, b) {
  const p = points(a), q = points(b)
  return p && q ? p.reduce((sum, n, i) => sum + Math.abs(n - q[i]), 0) / 2 : null
}

/** The named type a ratio is, or leans to. @param {Mix} mix @returns {{key: string, label: string, exact: boolean}|null} null = none is near */
export function typeOfRatio(mix) {
  const [near] = MIX_ARCHETYPES.flatMap(t => { const apart = pointsApart(mix, t.mix); return apart === null ? [] : [{ t, apart }] }).sort((a, b) => a.apart - b.apart)
  return near && near.apart <= ALIKE_WITHIN ? { key: near.t.key, label: near.t.label, exact: near.apart < 0.5 } : null
}

/** From the nearest of its people to the nearest of these ratios. */
const apartFrom = (/** @type {Outcome} */ outcome, /** @type {Mix[]} */ mixes) => {
  const all = outcome.people.flatMap(p => mixes.flatMap(m => pointsApart(p.mix, m) ?? []))
  return all.length ? Math.min(...all) : null
}

/**
 * The results in the order to read them: those of the open project, the alike ones with the nearest
 * first, and the rest as they came.
 * @param {Outcome[]} outcomes @param {Mix[]} mixes  whose priorities they are held to @param {string[]} [own]  the refs of the open project's
 */
export function byLikeness(outcomes, mixes, own = []) {
  const mine = outcomes.filter(o => own.includes(o.ref)), others = outcomes.filter(o => !own.includes(o.ref))
  const alike = others.flatMap(o => { const apart = apartFrom(o, mixes); return apart !== null && apart <= ALIKE_WITHIN ? [{ o, apart }] : [] }).sort((a, b) => a.apart - b.apart).map(x => x.o)
  return { mine, alike, rest: others.filter(o => !alike.includes(o)) }
}

/** One project recorded when decided and after running is one project. */
export const projectsIn = (/** @type {Outcome[]} */ outcomes) => new Set(outcomes.map(o => o.project)).size

const sameNumber = (/** @type {OutcomeNumber} */ a, /** @type {OutcomeNumber} */ b) => a.unit === b.unit && (a.element ? a.element === b.element : !b.element && a.name === b.name)

/**
 * The open project as it stands now. What only a person could tell comes from its newest result,
 * as long as the decided values are still the ones that result was about.
 * @param {Outcome} now  what recording it this moment would keep @param {Outcome[]} recorded  its results, the newest first
 * @returns {Standing}
 */
export function standingOf(now, recorded) {
  const still = recorded.find(o => decisionsStand(o.values, now.values))
  const kept = still?.numbers ?? []
  const known = now.numbers.map(n => { const actual = n.actual ?? kept.find(k => sameNumber(k, n))?.actual; return actual ? { ...n, actual } : n })
  return { people: now.people, values: now.values, numbers: [...known, ...kept.filter(k => k.actual && !known.some(n => sameNumber(n, k)))] }
}

/**
 * An earlier result beside the open project. Two values are the same question only where name and
 * unit are the same; the others are named and not compared.
 * @param {Outcome} that @param {Standing} here
 */
export function sideBySide(that, here) {
  const values = that.values.map(v => ({ that: v, here: here.values.find(h => h.variable === v.variable && h.unit === v.unit) ?? null }))
  return {
    values: values.filter(v => v.here !== null),
    onlyThere: values.filter(v => v.here === null).map(v => v.that),
    numbers: that.numbers.map(n => ({ that: n, here: here.numbers.find(h => sameNumber(h, n)) ?? null })),
  }
}
