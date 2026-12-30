/**
 * SettlementLine — the floor header's one-line completion readout (#483).
 *
 * Pure and THREE-free (runs in the bare `node --test` lane). Its only input is
 * a `settlementCensus()` (context/PersonaProjection.js), so the header cannot
 * re-derive "is it done?" from `resolvedBy` on its own (原則 #4 / #25).
 *
 * The three cardinalities each get their own sentence (原則 #31):
 *   total 0          → nothing to settle      ("✓ No conflicts to resolve")
 *   open 0, total N  → all approved           ("✓ All N resolution steps approved")
 *   open k > 0       → how many remain, split by reading
 *                      ("2 of 3 resolution steps open · 1 unresolved · 1 awaiting approval")
 *
 * The noun is the Cluster tab's: a *resolution step* is one R6 conflict or one
 * R7 negotiation cluster — the set the Cluster badge counts. A bare "conflicts"
 * would sit next to the Matrix badge, which counts variables, and read as a
 * mismatch (原則 #33, #483 review). The 0 sentence is the Cluster tab's own
 * empty text, so the two never disagree.
 */
import { variablesToDecideWords } from './VariableStanding.js'
import { CHECKS_KIND } from '../context/DiscoverySummary.js'
import { FLOOR_TAB } from './FloorTabs.js'

/** Said wherever there is nothing to resolve (this line and the Cluster tab). */
export const NOTHING_TO_RESOLVE = '✓ No conflicts to resolve'

/**
 * The line names its noun (resolution steps), and when variables are still to
 * decide it adds that count in the Document tab's own words — the two numbers
 * on screen then say what each counts, and the variable count agrees with the
 * Document tab and the Matrix badge (PR #517 review). A cluster belongs to no
 * single variable, so the two counts differ by design.
 *
 * @param {{ total: number, unresolved: number, proposed: number, open: number }} census
 * @param {number} [openVariables]  `openVariableCount()`; omitted = not stated
 * @returns {{ settled: boolean, text: string }}
 */
export function settlementLine(census, openVariables) {
  const line = stepsLine(census)
  if (line.settled || !(openVariables > 0)) return line
  return { settled: false, text: `${line.text} · ${variablesToDecideWords(openVariables)}` }
}

function stepsLine(census) {
  const { total, unresolved, proposed, open } = census
  const noun = n => (n === 1 ? 'resolution step' : 'resolution steps')
  if (total === 0) return { settled: true, text: NOTHING_TO_RESOLVE }
  if (open === 0) {
    return { settled: true, text: total === 1 ? '✓ The resolution step is approved' : `✓ All ${total} resolution steps approved` }
  }
  // Only one reading remains → name it in the head ("1 of 3 resolution steps awaiting approval").
  if (unresolved === 0) return { settled: false, text: `${open} of ${total} ${noun(total)} awaiting approval` }
  if (proposed === 0)   return { settled: false, text: `${open} of ${total} ${noun(total)} unresolved` }
  return {
    settled: false,
    text: `${open} of ${total} ${noun(total)} open · ${unresolved} unresolved · ${proposed} awaiting approval`,
  }
}

/**
 * The way on from this line. While proposals wait, to where they are approved: the words alone
 * looked like something to press (#622). What to do once every step is approved (#483: the panel said "done" and
 * stopped). One step, the most useful first: questions still open, checks that
 * do not pass, then saving. `null` while something is left to propose, or when
 * there was nothing to resolve — the panel then has its own line.
 *
 * @param {{ total: number, open: number, proposed: number }} census
 * @param {{ questions: number, checks: {kind: string, failed?: number, blocked?: number} }} rest
 * @returns {{ text: string, callback: string, args: string[], stays: boolean }|null}  `stays` — on a phone it does not scroll away
 */
export function nextStepAfterApproval(census, { questions, checks }) {
  if (census.total === 0) return null
  if (census.open > 0) return census.proposed > 0 ? { text: 'Go to Approve', callback: 'onShowApprovalSteps', args: [], stays: false } : null
  if (questions > 0) {
    return { text: `Next: answer ${questions === 1 ? 'the open question' : `the ${questions} open questions`}`, callback: 'onOpenRequirementsTab', args: [FLOOR_TAB.QUESTIONS], stays: true }
  }
  if (checks?.kind === CHECKS_KIND.FAILING) {
    const n = checks.failed + checks.blocked
    return { text: `Next: see the ${n === 1 ? 'check that does' : `${n} checks that do`} not pass`, callback: 'onShowFailingChecks', args: [], stays: true }
  }
  return { text: 'Next: save the project with these decisions', callback: 'onExportCtxJson', args: [], stays: true }
}
