/**
 * EquipmentTrial: a project as it would be with one row of the list in the place of what it has (ADR-267).
 *
 * `planTake` never writes over what the project decides. For a trial that is the question: a hand that is 221 mm
 * long makes `v_hand_length` 221, and nobody can choose it any more. So the values that stand where the row states a
 * number take the row's, and are held there. What is worked out in another way and does not come to the
 * row's number is a refusal: nobody is told an answer about a hand that does not exist.
 *
 * Pure: new documents, sharing what did not change.
 *
 * @typedef {import('./Equipment.js').EquipmentRow} EquipmentRow
 * @typedef {import('./ManyTrial.js').Values} Values
 */
import { fieldsFor, planTake, valuesIn } from './Equipment.js'
import { decisionOnVariable, markerOf, navigate, variablesDecidedBy, variablesReadIn } from './LayoutReferences.js'
import { withValues } from './ManyTrial.js'
import { APPROVED_DECISION_STATUS } from './PersonaProjection.js'

const isNear = (/** @type {any} */ a, /** @type {any} */ b) => a === b || Math.abs(a - b) < 1e-6
const at = (/** @type {any} */ node, /** @type {string} */ path) => navigate(node, path.split('.'))

/** The values that are the device's own number: each stands alone where the row states one. @returns {Values} */
function heldBy(/** @type {ContextDoc} */ doc, /** @type {string} */ ref, /** @type {EquipmentRow} */ row) {
  const entity = doc.specification.layout.entities.find(e => e.ref === ref)
  return Object.fromEntries(planTake(doc, ref, row).lines.flatMap(({ what, path, then }) => {
    const raw = at(entity, path), read = [...variablesReadIn(raw, doc)]
    return what === 'decided' && typeof then === 'number' && markerOf(raw) !== '$expr' && read.length === 1 ? [[read[0], then]] : []
  }))
}

/**
 * @param {ContextDoc} doc @param {string} ref  the arm, hand or camera @param {EquipmentRow} row
 * @returns {{doc: ContextDoc, held: Values, notStated: string[], refusal: string|null}}
 *   `doc`: to be judged, never to be saved; `held`: the values that are the device's now;
 *   `notStated`: what the row does not say, so that it is still the number of the device before
 */
export function standIn(doc, ref, row) {
  const held = heldBy(doc, ref, row), plan = planTake(withValues(doc, held), ref, row)
  const off = plan.lines.find(l => l.what === 'decided' && l.then !== undefined && !isNear(l.now, l.then))
  const unit = off?.unit ? ` ${off.unit}` : '', values = valuesIn(plan.doc, ref)
  return {
    doc: plan.doc, held,
    notStated: fieldsFor(row.kind, values).filter(f => at(row.values, f.path) === undefined && at(values, f.path) !== undefined).map(f => f.label),
    refusal: off ? `${off.label} is worked out in this project${typeof off.now === 'number' ? ` and comes to ${off.now}${unit}` : ''}; ${row.model} has ${off.then}${unit}.` : plan.refusal,
  }
}

/**
 * The project with that row taken, for a copy that somebody will look at. A decision on one of the held values gets the
 * device's number and is open again: whoever agreed to the number before did not agree to this one.
 * @param {ContextDoc} doc @param {string} ref @param {EquipmentRow} row
 * @param {string} by  what marks whose words the reason is
 * @returns {{doc: ContextDoc|null, held: Values, widened: string[], reopened: string[], refusal: string|null}}
 *   `widened`: values whose range left the device's number out; `reopened`: decisions that were approved
 */
export function copyWith(doc, ref, row, by) {
  const { held, refusal } = standIn(doc, ref, row), no = (/** @type {string} */ why) => ({ doc: null, held, widened: [], reopened: [], refusal: why })
  if (refusal) return no(refusal)
  const decisions = doc.decisions ?? [], numbers = Object.fromEntries(Object.entries(held).filter(([v]) => decisionOnVariable(decisions, v)))
  const moved = decisions.flatMap((d, i) => {
    const mine = variablesDecidedBy(d).filter(v => v in numbers && (d.nominals?.[v] ?? d.nominal) !== numbers[v])
    return mine.length ? [{ i, d, mine }] : []
  })
  const signed = moved.find(m => m.d.status === 'signed')
  if (signed) return no(`${signed.d.ref} is signed: ${signed.mine.join(', ')} cannot be changed.`)
  const open = withValues(doc, numbers).decisions.map((d, i) => {
    const m = moved.find(x => x.i === i)
    return m ? { ...d, status: /** @type {const} */ ('proposed'), decidedBy: [], rationale: `${d.rationale ? `${d.rationale} ` : ''}${by}${m.mine.map(v => `${v} ${numbers[v]}`).join(', ')}: ${row.model}.` } : decisions[i]
  })
  // A range that leaves the device's number out would leave the value where no slider reaches.
  const isOut = (/** @type {any} */ { ref: v, domain }) => v in held && Array.isArray(domain) && (held[v] < domain[0] || held[v] > domain[1])
  const widened = (doc.variables ?? []).filter(isOut).map(v => v.ref)
  const variables = doc.variables?.map(v => (isOut(v) ? { ...v, domain: [Math.min(v.domain[0], held[v.ref]), Math.max(v.domain[1], held[v.ref])] } : v))
  const ready = /** @type {ContextDoc} */ ({ ...doc, ...(moved.length ? { decisions: open } : {}), ...(widened.length ? { variables } : {}) })
  return { doc: planTake(ready, ref, row).doc, held, widened, reopened: moved.filter(m => APPROVED_DECISION_STATUS.has(m.d.status)).map(m => m.d.ref), refusal: null }
}

/** @typedef {import('../types/context-file').ContextDoc} ContextDoc */
