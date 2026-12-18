/**
 * SettlementLine — the floor header's one-line completion readout (#483).
 *
 * Pure and THREE-free (runs in the bare `node --test` lane). Its only input is
 * a `settlementCensus()` (context/PersonaProjection.js), so the header cannot
 * re-derive "is it done?" from `resolvedBy` on its own (原則 #4 / #25).
 *
 * The three cardinalities each get their own sentence (原則 #31):
 *   total 0          → nothing to settle      ("✓ No conflicts")
 *   open 0, total N  → all approved           ("✓ All N conflicts resolved")
 *   open k > 0       → how many remain, split by reading
 *                      ("2 of 3 conflicts open · 1 unresolved · 1 awaiting approval")
 *
 * "Conflicts" here counts resolution steps: R6 conflicts and R7 negotiation
 * clusters, the same set the Cluster tab badge counts.
 */

/**
 * @param {{ total: number, unresolved: number, proposed: number, open: number }} census
 * @returns {{ settled: boolean, text: string }}
 */
export function settlementLine(census) {
  const { total, unresolved, proposed, open } = census
  const noun = n => (n === 1 ? 'conflict' : 'conflicts')
  if (total === 0) return { settled: true, text: '✓ No conflicts' }
  if (open === 0) {
    return { settled: true, text: total === 1 ? '✓ The conflict is resolved' : `✓ All ${total} conflicts resolved` }
  }
  // Only one reading remains → name it in the head ("1 of 3 conflicts awaiting approval").
  if (unresolved === 0) return { settled: false, text: `${open} of ${total} ${noun(total)} awaiting approval` }
  if (proposed === 0)   return { settled: false, text: `${open} of ${total} ${noun(total)} unresolved` }
  return {
    settled: false,
    text: `${open} of ${total} ${noun(total)} open · ${unresolved} unresolved · ${proposed} awaiting approval`,
  }
}
