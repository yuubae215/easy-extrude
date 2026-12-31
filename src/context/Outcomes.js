/**
 * Outcomes — how a project turned out (ADR-254): `outcomes[]` of the document.
 *
 * One outcome is a picture of one day: the values that were decided, who wanted what (job,
 * QCD + S ratio, expectations), and what it came to. Everything in it is copied on purpose. It
 * says what was so then, so nothing changed later in the document may change it, and it can be
 * read beside those of other projects without their files.
 *
 * A number that nobody gave stays away and is counted as blank; none is filled with a default.
 *
 * Pure: a new document each time. The id and the date are handed in.
 */

import { CRITERION_OPS } from './IntakeVocabulary.js'
import { CRITERIA_CATEGORIES, CRITERIA_ELEMENTS, criteriaElementOf } from './CriteriaCatalog.js'
import { isEndUser, jobFunctionOf } from './ActorStance.js'
import { decisionOnVariable } from './LayoutReferences.js'
import { meetsCriterion } from './AdmissiblePromotion.js'
import { isRespondentFrozen } from './CriteriaHearing.js'
import { applyQuestionAnswer } from './FormApplication.js'

/** When the numbers were true: on paper, or on the real machine. */
export const OUTCOME_STAGE = Object.freeze({ DECIDED: 'decided', RAN: 'ran' })

/** Where a number comes from: worked out by a check, said by a person, or read off the running cell. */
export const OUTCOME_BASIS = Object.freeze({ DERIVED: 'derived', DECLARED: 'declared', MEASURED: 'measured' })

/** @typedef {import('../types/context-doc').Outcome} Outcome */
/** @typedef {import('../types/context-doc').OutcomeNumber} OutcomeNumber */
/** @typedef {import('../types/context-doc').OutcomePerson} OutcomePerson */
/** @typedef {{key: string, label: string, category: string|null, number: OutcomeNumber, calculated: number|null}} DraftRow */
/** @typedef {{actor: string, blank: string[], joins: boolean}} Unrated  whose QCD + S ratio has blanks; `joins` = is no end user yet */
/** @typedef {{people: OutcomePerson[], unrated: Unrated[], values: {variable: string, value: number, unit?: string}[], undecided: string[], rows: DraftRow[]}} OutcomeDraft */

const REF = /^out_[A-Za-z0-9-]+$/, DAY = /^\d{4}-\d{2}-\d{2}$/
const ELEMENT = new Map(CRITERIA_ELEMENTS.map(e => [e.key, e]))
const isNumber = (/** @type {unknown} */ v) => typeof v === 'number' && Number.isFinite(v)

/** The criteria element a requirement is about: the one it names, or the takt where it is measured on a cycle. */
const elementOf = (requirement) => criteriaElementOf(requirement) ?? (requirement.kpi?.measuredBy ? ELEMENT.get('takt') : null)

/** Of several numbers for one line, the one that is hardest to live with. */
const worst = (/** @type {string} */ op, /** @type {number[]} */ numbers) => (numbers.length === 0 ? null : op.startsWith('>') ? Math.min(...numbers) : Math.max(...numbers))

/**
 * What an outcome of this document would say, before anybody adds to it.
 * @param {ContextDoc} doc
 * @param {{numbers: Record<string, number>, seconds: number[], holds: number[]}|null} told  `ManyTrial.now`, null = not told yet
 * @returns {OutcomeDraft}
 */
export function draftOutcome(doc, told) {
  const actors = doc.actors ?? [], requirements = doc.requirements ?? []
  const wanted = (/** @type {any[]} */ asked) => asked.flatMap(r => {
    if (!CRITERION_OPS.includes(r.criterion?.op) || !isNumber(r.criterion.value)) return []
    return [{ ...(actors.some(a => a.ref === r.owner) ? { by: r.owner } : {}), op: r.criterion.op, value: r.criterion.value, ...(isNumber(r.weight) ? { weight: r.weight } : {}) }]
  })
  const toldOf = (/** @type {any[]} */ asked) => asked.flatMap(r => (isNumber(told?.numbers[r.ref]) ? [told.numbers[r.ref]] : []))

  const elements = CRITERIA_ELEMENTS.map(e => {
    const asked = requirements.filter(r => elementOf(r)?.key === e.key), expected = wanted(asked)
    const more = e.key === 'takt' ? told?.seconds ?? [] : e.key === 'holdMargin' ? told?.holds ?? [] : []
    return { key: e.key, label: e.label, category: e.category, number: { element: e.key, unit: e.unit, ...(expected.length ? { expected } : {}) }, calculated: worst(e.op, [...toldOf(asked), ...more]) }
  })
  const others = requirements.filter(r => r.kpi?.name && !elementOf(r)).map(r => {
    const expected = wanted([r])
    return { key: r.ref, label: r.kpi.name, category: null, number: { name: r.kpi.name, ...(r.kpi.unit ? { unit: r.kpi.unit } : {}), ...(expected.length ? { expected } : {}) }, calculated: toldOf([r])[0] ?? null }
  })

  const asking = new Set(elements.flatMap(r => r.number.expected ?? []).map(e => e.by))
  const people = actors.filter(a => isEndUser(a) || a.mix || asking.has(a.ref)).map(a => {
    const role = jobFunctionOf(a), mix = Object.fromEntries(CRITERIA_CATEGORIES.filter(c => isNumber(a.mix?.[c])).map(c => [c, a.mix[c]]))
    return { actor: a.ref, ...(role ? { role } : {}), ...(Object.keys(mix).length ? { mix } : {}) }
  })

  /** @type {OutcomeDraft['values']} */
  const values = [], undecided = []
  for (const v of doc.variables ?? []) {
    const value = decidedValue(doc, v.ref)
    if (value === null) undecided.push(v.ref)
    else values.push({ variable: v.ref, value, ...(v.unit ? { unit: v.unit } : {}) })
  }
  // An agreed line changes by a proposal only, so its blanks are not asked for here.
  const unrated = people.flatMap(({ actor, mix }) => {
    const blank = CRITERIA_CATEGORIES.filter(c => mix?.[c] === undefined)
    return blank.length && !isRespondentFrozen(doc, actor) ? [{ actor, blank, joins: !isEndUser(actors.find(a => a.ref === actor)) }] : []
  })
  return { people, unrated, values, undecided, rows: /** @type {DraftRow[]} */ ([...elements, ...others]) }
}

/** @returns {number|null} the number the document decides for a variable */
export function decidedValue(/** @type {ContextDoc} */ doc, /** @type {string} */ variable) {
  const decision = decisionOnVariable(doc.decisions ?? [], variable), value = decision?.nominals?.[variable] ?? decision?.nominal
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

/**
 * The number a row would be saved with. Once the cell runs, what was worked out before is no
 * answer any more: only what somebody read off it is.
 * @param {DraftRow} row @param {string} stage @param {number|undefined} entered
 * @returns {{value: number, basis: string}|null}
 */
export function actualOf(row, stage, entered) {
  if (isNumber(entered)) return { value: /** @type {number} */ (entered), basis: stage === OUTCOME_STAGE.RAN ? OUTCOME_BASIS.MEASURED : OUTCOME_BASIS.DECLARED }
  return stage === OUTCOME_STAGE.DECIDED && row.calculated !== null ? { value: row.calculated, basis: OUTCOME_BASIS.DERIVED } : null
}

/** Are these the same decided values? What was said about one set holds for the other only then. */
export const decisionsStand = (/** @type {OutcomeDraft['values']} */ a, /** @type {OutcomeDraft['values']} */ b) =>
  a.length === b.length && a.every(v => b.some(w => w.variable === v.variable && w.value === v.value && w.unit === v.unit))

/** Why this cannot be saved yet, or null. */
export function whyNotSave(/** @type {OutcomeDraft} */ draft, { stage, project, entered, ratios = {} }) {
  if (!project.trim()) return 'Give the project a name first: it is how you find this result again.'
  for (const { actor, mix } of ratedPeople(draft, ratios)) {
    if (CRITERIA_CATEGORIES.some(c => (mix?.[c] ?? 0) < 0)) return `The ratio of ${actor} cannot go below 0.`
    if (mix && CRITERIA_CATEGORIES.every(c => mix[c] === 0)) return `The ratio of ${actor} needs at least one number above 0.`
  }
  if (draft.rows.some(r => actualOf(r, stage, entered[r.key]))) return null
  if (stage === OUTCOME_STAGE.RAN) return 'Enter at least one number read off the running cell.'
  return draft.values.length ? null : 'Nothing is decided yet, and there is no number to keep.'
}

/** The people of the draft with the ratios said just now in their blanks. @param {OutcomeDraft} draft @param {Record<string, Record<string, number>>} ratios */
export const ratedPeople = (draft, ratios) => draft.people.map(p => {
  const blank = draft.unrated.find(u => u.actor === p.actor)?.blank ?? [], said = Object.entries(ratios[p.actor] ?? {}).filter(([c]) => blank.includes(c))
  return said.length ? { ...p, mix: { ...p.mix, ...Object.fromEntries(said) } } : p
})

/**
 * The same ratios as answers of those people in the document: a ratio is theirs, not the result's.
 * Whoever has one is an end user (R12), so somebody who was none yet becomes one.
 * @param {ContextDoc} doc @param {OutcomeDraft} draft @param {Record<string, Record<string, number>>} ratios @returns {ContextDoc}
 */
export const withRatios = (doc, draft, ratios) => ratedPeople(draft, ratios).reduce((now, p, i) => {
  if (p === draft.people[i]) return now
  const joined = draft.unrated.some(u => u.actor === p.actor && u.joins) ? applyQuestionAnswer(now, { ref: '', target: '', answerKind: 'endUserStance' }, { actorRef: p.actor }) : now
  return applyQuestionAnswer(joined, { ref: '', target: p.actor, answerKind: 'criteria' }, { mix: p.mix })
}, doc)

/**
 * @param {OutcomeDraft} draft
 * @param {{ref: string, on: string, project: string, stage: string, entered: Record<string, number>, why: string, ratios?: Record<string, Record<string, number>>}} said
 * @returns {Outcome}
 */
export function outcomeFrom(draft, { ref, on, project, stage, entered, why, ratios = {} }) {
  const numbers = draft.rows.flatMap(row => {
    const actual = actualOf(row, stage, entered[row.key])
    return actual || row.number.expected ? [{ ...row.number, ...(actual ? { actual } : {}) }] : []
  })
  return /** @type {Outcome} */ ({ ref, on, stage, project: project.trim(), people: ratedPeople(draft, ratios), values: draft.values, numbers, ...(why.trim() ? { why: why.trim() } : {}) })
}

/** @param {ContextDoc} doc @param {Outcome} outcome @returns {ContextDoc} */
export const withOutcome = (doc, outcome) => ({ ...doc, outcomes: [...(doc.outcomes ?? []), outcome] })

/** @param {ContextDoc} doc @param {string} ref @returns {ContextDoc} */
export function withoutOutcome(doc, ref) {
  const { outcomes, ...rest } = doc, left = (outcomes ?? []).filter(o => o.ref !== ref)
  return left.length ? { ...rest, outcomes: left } : rest
}

/**
 * How the numbers of an outcome stand to what one person expected; without a person, to what everybody did.
 * `blank` — expected, and nobody said what it came to.
 * @param {Outcome} outcome @param {string|null} [actor]
 */
export function metIn(outcome, actor = null) {
  const count = { met: 0, missed: 0, blank: 0 }
  for (const n of outcome.numbers) for (const e of n.expected ?? []) {
    if (actor !== null && e.by !== actor) continue
    count[!n.actual ? 'blank' : meetsCriterion(e, n.actual.value) ? 'met' : 'missed']++
  }
  return count
}

/** What a number is called. */
export const nameOfNumber = (/** @type {OutcomeNumber} */ n) => (n.element ? ELEMENT.get(n.element)?.label ?? n.element : n.name ?? '')

/**
 * R18 — is each outcome whole and readable by itself? It refers to nothing in the document, so
 * nothing removed there can break it.
 * @param {{outcomes?: any[]}} ctx
 * @returns {string[]}
 */
export function outcomeIssues(ctx) {
  const seen = new Set(), errors = []
  for (const o of ctx.outcomes ?? []) {
    const where = `outcomes: "${o?.ref}"`
    if (!REF.test(o?.ref)) errors.push(`${where}: ref must be "out_" and an id`)
    if (seen.has(o?.ref)) errors.push(`${where} is there more than once`)
    seen.add(o?.ref)
    if (!DAY.test(o?.on)) errors.push(`${where}: on "${o?.on}" is not a day such as 2026-12-31`)
    if (!Object.values(OUTCOME_STAGE).includes(o?.stage)) errors.push(`${where}: stage "${o?.stage}" is not one of ${Object.values(OUTCOME_STAGE).join(', ')}`)
    if (typeof o?.project !== 'string' || !o.project) errors.push(`${where}: project is missing`)
    for (const list of ['people', 'values', 'numbers']) if (!Array.isArray(o?.[list])) errors.push(`${where}: ${list} must be a list`)
    for (const n of Array.isArray(o?.numbers) ? o.numbers : []) {
      if (n?.element !== undefined ? !ELEMENT.has(n.element) || n.name !== undefined : !n?.name) errors.push(`${where}: a number is either one of the criteria elements or has a name of its own`)
      if (n?.actual && (!isNumber(n.actual.value) || !Object.values(OUTCOME_BASIS).includes(n.actual.basis))) errors.push(`${where}: "${n.element ?? n.name}" needs a number and where it comes from (${Object.values(OUTCOME_BASIS).join(', ')})`)
      for (const e of n?.expected ?? []) if (!CRITERION_OPS.includes(e?.op) || !isNumber(e?.value)) errors.push(`${where}: what is expected of "${n.element ?? n.name}" needs a comparison and a number`)
    }
  }
  return errors
}

/** @typedef {import('../types/context-file').ContextDoc} ContextDoc */
