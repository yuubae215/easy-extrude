/**
 * SettlementLine — the floor header's one-line completion readout (#483).
 *
 * Pure and THREE-free (runs in the bare `node --test` lane). Its only input is
 * a `settlementCensus()` (context/PersonaProjection.js), so the header cannot
 * re-derive "is it done?" from `resolvedBy` on its own (原則 #4 / #25).
 *
 * The three cardinalities each get their own sentence (原則 #31):
 *   total 0          → nothing to settle      ("✓ No conflicts or negotiation clusters")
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
  if (total === 0) return { settled: true, text: '✓ No conflicts or negotiation clusters' }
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
