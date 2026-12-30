/**
 * DecideTogether — the values in the bar become the decided ones, all at once (ADR-219).
 *
 * What is written gives the same document to judge as the one that was tried (`withValues`):
 * every decision that holds one of the values takes the new number under its own ref, because
 * a marker may read a decision by name.
 *
 * Pure: a new document, sharing what did not change.
 */
import { APPROVAL_OF, withApprovals } from './Approvals.js'
import { CONFLICT_REF_PREFIX } from './ContextDslSchema.js'
import { decisionOnVariable, variablesDecidedBy } from './LayoutReferences.js'
import { APPROVED_DECISION_STATUS } from './PersonaProjection.js'
import { keepValues, sameValues } from './ValueSets.js'

/** What the set of the values before says of itself. */
export const BEFORE_NOTE = 'Before deciding'

/** @typedef {import('./ManyTrial.js').Values} Values */

const valueIn = (d, ref) => d.nominals?.[ref] ?? d.nominal
/** The decisions that hold one of these values, and whether each says the same number. */
const holders = (/** @type {ContextDoc} */ doc, values) => (doc.decisions ?? []).flatMap(decision => {
  const mine = variablesDecidedBy(decision).filter(v => v in values)
  return mine.length ? [{ decision, mine, same: mine.every(v => valueIn(decision, v) === values[v]) }] : []
})
const isApproved = (/** @type {import('../types/context-doc').Decision} */ { status }) => APPROVED_DECISION_STATUS.has(status)

/** Are these the decided values already, every one of them approved? */
export const isDecided = (/** @type {ContextDoc} */ doc, values) => Object.keys(values).every(v => decisionOnVariable(doc.decisions ?? [], v))
  && holders(doc, values).every(h => h.same && isApproved(h.decision))

/**
 * What stands in the way of deciding on these values, or null.
 * @param {ContextDoc} doc @param {Values} values
 */
export function whyNotDecide(doc, values) {
  const signed = holders(doc, values).find(h => h.decision.status === 'signed' && !h.same)
  return signed ? `${signed.decision.ref} is signed: ${signed.mine.join(', ')} cannot be changed.` : null
}

/**
 * The values that are decided along with these, because one decision holds both.
 * @param {ContextDoc} doc @param {Values} values
 * @returns {string[]}
 */
export const decidedAlong = (doc, values) => [...new Set(holders(doc, values).filter(h => !(h.same && isApproved(h.decision)))
  .flatMap(h => variablesDecidedBy(h.decision)).filter(v => !(v in values)))]

/**
 * Decide on these values. The ones that held until now are kept as a set, to look back at.
 * Only who pressed is recorded: whoever agreed to the numbers before did not agree to these.
 * @param {ContextDoc} doc
 * @param {Values} values
 * @param {{rationale: string, by: string|null, keys: number, conflicts: string[], at: string, condition?: string}} said
 *   `conflicts` — the refs of the document's conflicts (R6): a value nobody decided settles its own
 */
export function decideTogether(doc, values, { rationale, by, keys, conflicts, at, condition }) {
  const refusal = whyNotDecide(doc, values)
  if (refusal) throw new Error(refusal)
  if (!rationale?.trim()) throw new Error('A decision needs its reason')
  const receipt = { status: /** @type {const} */ ('agreed'), rationale: rationale.trim(), decidedBy: by ? [by] : [], keyCardinalityAtDecision: keys }
  const held = new Map(holders(doc, values).map(h => [h.decision, h]))
  const before = Object.fromEntries(Object.keys(values).flatMap(v => {
    const d = decisionOnVariable(doc.decisions ?? [], v)
    return d ? [[v, valueIn(d, v)]] : []
  }))

  const decisions = (doc.decisions ?? []).map(d => {
    const h = held.get(d)
    if (!h || (h.same && isApproved(d))) return d   // decided so already, for its own reason
    const numbers = d.nominals ? { nominals: { ...d.nominals, ...Object.fromEntries(h.mine.map(v => [v, values[v]])) } } : { nominal: values[h.mine[0]] }
    return { ...d, ...numbers, ...receipt }
  })
  const taken = new Set(decisions.map(d => d.ref))
  const freeRef = (stem) => { let ref = stem; for (let n = 2; taken.has(ref); n++) ref = `${stem}_${n}`; taken.add(ref); return ref }
  const undecided = Object.keys(values).filter(v => !(v in before))
  const disputed = undecided.filter(v => conflicts.includes(`${CONFLICT_REF_PREFIX}${v}`)), rest = undecided.filter(v => !disputed.includes(v))
  for (const v of disputed) decisions.push({ ref: freeRef(`d_${v}`), resolves: `${CONFLICT_REF_PREFIX}${v}`, nominal: values[v], ...receipt })
  if (rest.length) decisions.push({ ref: freeRef('d_together'), resolves: rest, nominals: Object.fromEntries(rest.map(v => [v, values[v]])), ...receipt })

  const asItWas = new Set(doc.decisions ?? [])
  const decided = decisions.filter(d => !asItWas.has(d)).reduce((next, { ref }) => withApprovals(next, { kind: APPROVAL_OF.DECISION, ref }, [by], { at, condition }),
    /** @type {ContextDoc} */ ({ ...doc, decisions }))
  const worthKeeping = Object.keys(before).some(v => before[v] !== values[v]) && !(doc.valueSets ?? []).some(s => sameValues(s.values, before))
  return worthKeeping ? keepValues(decided, before, null, BEFORE_NOTE) : decided
}

/** @typedef {import('../types/context-file').ContextDoc} ContextDoc */
