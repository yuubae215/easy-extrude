/**
 * EquipmentSwap: what a press on a row of the list does to the project (ADR-274).
 *
 * A hand is its length and its opening, so a project that takes another hand takes those too, where it decides them
 * itself: by the same rule as a copy an AI makes (`copyWith`, ADR-267 D4). For an arm or a camera it is still
 * `planTake`: what the project decides stays (ADR-258 D4).
 *
 * Pure: new documents, sharing what did not change.
 *
 * @typedef {import('./Equipment.js').EquipmentRow} EquipmentRow
 * @typedef {import('./Equipment.js').TakeLine} TakeLine
 * @typedef {import('../types/context-file').ContextDoc} ContextDoc
 */
import { EQUIPMENT_KIND, linesOfDevice, planTake } from './Equipment.js'
import { copyWith, standIn } from './EquipmentTrial.js'
import { layoutForChecks, predicateForChecks } from './LayoutReferences.js'
import { answerCheck } from './PoseChecks.js'
import { MalformedSensingPredicate } from './SensingPreconditions.js'

/**
 * @param {ContextDoc} doc @param {string} ref @param {EquipmentRow} row
 * @returns {{lines: TakeLine[], doc: ContextDoc|null, widened: string[], reopened: string[], formulaOfBefore: string[], refusal: string|null}}
 *   `doc`: null where it is refused; the rest as `copyWith` says it
 */
export function planSwap(doc, ref, row) {
  const { lines, ...plan } = planTake(doc, ref, row)
  if (row.kind !== EQUIPMENT_KIND.HAND) return { lines, doc: plan.refusal ? null : plan.doc, widened: [], reopened: [], formulaOfBefore: [], refusal: plan.refusal }
  const { doc: after, widened, reopened, formulaOfBefore, refusal } = copyWith(doc, ref, row, 'Changed with the hand: ')
  return { lines: refusal ? lines : linesOfDevice(row.kind, lines), doc: after, widened, reopened, formulaOfBefore, refusal }
}

/**
 * @typedef {object} HoldsAnswer
 * @property {'pass'|'fail'|'blocked'} status
 * @property {any|null} check  the check that says so, answered, for whoever puts it in words; null where the hand cannot stand here
 * @property {string|null} why  why it cannot stand here
 */
/**
 * Does this hand hold the parts it is asked to hold? The project's own checks say it (`hand_fits`), with the hand standing in.
 * @param {ContextDoc} doc @param {string} ref @param {EquipmentRow} row
 * @returns {HoldsAnswer|null}  null = no check of the project asks it
 */
export function holdsWith(doc, ref, row) {
  const checks = (doc.acceptance ?? []).filter(c => c.predicate?.kind === 'hand_fits' && c.predicate.hand === ref)
  if (row.kind !== EQUIPMENT_KIND.HAND || checks.length === 0) return null
  const { doc: tried, refusal } = standIn(doc, ref, row)
  if (refusal) return { status: 'blocked', check: null, why: refusal }
  const layout = layoutForChecks(tried), answers = checks.map(c => {
    const predicate = predicateForChecks(c.predicate, tried)
    try { return { ref: c.ref, predicate, needs: [], ...answerCheck(predicate, layout, null) } } catch (e) {
      if (e instanceof MalformedSensingPredicate) return { ref: c.ref, predicate, status: 'blocked', needs: [e.message] }
      throw e
    }
  })
  const check = answers.find(a => a.status === 'fail') ?? answers.find(a => a.status === 'blocked') ?? answers[0]
  return { status: /** @type {HoldsAnswer['status']} */ (check.status), check, why: null }
}
