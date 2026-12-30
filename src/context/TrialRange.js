/**
 * TrialRange — which values of an undecided variable get a "yes" from the checks that wait
 * for it (ADR-209 D4). Trying one value answers "no" without saying where "yes" begins;
 * this asks every value on the slider's scale.
 *
 * Each value is judged the way a trial judges it: in the document with one more decision
 * (`withTrial`). Only checks that are arithmetic on the layout are asked, the camera's (one that
 * stands still) and the hand's. An arm's check searches poses, too much to repeat for a whole scale, so the
 * caller says it is not part of the range.
 *
 * Pure (PHILOSOPHY #3).
 */

import { layoutForChecks, predicateForChecks } from './LayoutReferences.js'
import { withTrial } from './ValueTrial.js'
import { SENSING_PREDICATE_KINDS } from './SensingPreconditions.js'
import { answerCheck } from './PoseChecks.js'
import { asksWristCamera } from './WristCamera.js'

/** About how many places the slider has. */
const STEPS = 1000

/** The smallest of 1, 2, 5 × 10ⁿ that is not below `x`, so that every value reads as a round number. */
function roundStep(x) {
  const ten = 10 ** Math.floor(Math.log10(x))
  return [1, 2, 5, 10].map(m => m * ten).find(step => step >= x * (1 - 1e-9))
}

/** The scale's own numbers, without the tail a float sum leaves. */
export const tidy = (x) => Number(x.toPrecision(12))

/**
 * @typedef {{from: number, to: number, step: number}} TrialScale
 */

/**
 * The scale a value is tried on: the variable's declared domain, or else what the
 * requirements allow with half as much room beyond. Null when neither says a number.
 * @param {ContextDoc} doc
 * @param {object} variable  a `variables[]` entry
 * @param {number} [steps]  about how many places it has
 * @returns {TrialScale|null}
 */
export function trialScale(doc, variable, steps = STEPS) {
  const stated = (doc.requirements ?? []).filter(r => r.constrains?.includes(variable.ref))
    .flatMap(r => r.admissible?.interval ?? []).filter(Number.isFinite)
  const allowed = Array.isArray(variable.domain) && variable.domain.every(Number.isFinite) ? variable.domain
    : stated.length ? [Math.min(0, ...stated), Math.max(...stated) * 1.5] : null
  if (!allowed || !(allowed[1] > allowed[0])) return null
  const step = roundStep((allowed[1] - allowed[0]) / steps)
  return { from: allowed[0], to: allowed[1], step }
}

/** The value `i` steps up a scale; never beyond its end. @param {TrialScale} scale @param {number} i */
export const valueAt = ({ from, to, step }, i) => Math.min(to, tidy(from + i * step))

/** The value in the middle of a scale. @param {TrialScale} scale */
export const middleOf = ({ from, to, step }) => tidy(from + Math.round((to - from) / 2 / step) * step)

/** Every value of a scale; its end is one of them even when the step does not land there. */
export function valuesOn({ from, to, step }) {
  const n = Math.floor((to - from) / step + 1e-9)
  const values = Array.from({ length: n + 1 }, (_, i) => tidy(from + i * step))
  return values.at(-1) < to ? [...values, to] : values
}

/**
 * @param {ContextDoc} doc
 * @param {{ref: string}} conflict  the variable's conflict
 * @param {object[]} predicates  of the checks that wait for the variable
 * @param {TrialScale} scale
 * @returns {{ranges: {from: number, to: number}[], asked: number, notAsked: number, answered: boolean}}
 *   `ranges` — the runs of values where every asked check says yes; `answered` — false when some
 *   check lacks more than the value, so that no value can be a "yes" and none is a "no" either
 */
export function yesRanges(doc, conflict, predicates, scale) {
  const asked = predicates.filter(p => SENSING_PREDICATE_KINDS.includes(p.kind) && !asksWristCamera(p, doc.specification?.layout))
  const ranges = []
  let answered = asked.length > 0
  let open = null
  for (const value of answered ? valuesOn(scale) : []) {
    const tried = withTrial(doc, conflict, value)
    const layout = layoutForChecks(tried)
    const answers = asked.map(p => answerCheck(predicateForChecks(p, tried), layout, null).status)
    if (answers.includes('blocked')) { answered = false; break }
    if (!answers.every(a => a === 'pass')) { open = null; continue }
    if (open) open.to = value
    else ranges.push(open = { from: value, to: value })
  }
  return { ranges: answered ? ranges : [], asked: asked.length, notAsked: predicates.length - asked.length, answered }
}

/** @typedef {import('../types/context-file').ContextDoc} ContextDoc */
