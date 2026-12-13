/**
 * TransferTaskMath — the task-name line under a transfer's row on the robot's
 * panel (ADR-181 S3). Words only: the name, its state, its agreement with the
 * declared `task` and the reverse suggestion all come from
 * `domain/transferTask` (via `resolveTransfers`).
 *
 *   named        "palletize — from the nodes"  (+ modifiers: a node moves, steps between)
 *   unnamed      "no name for conveyor (bulk) → pallet (stacked) — said as the combination"
 *   underivable  "no name yet — undeclared: from kind, to arrangement"
 *
 * Beside it, when the declared `task` disagrees with the nodes, a caution that
 * says both and which one the estimate reads (ADR-181 D6, S3 Q2 (a) — the
 * nodes). When the nodes cannot name the transfer but a `task` is declared,
 * the reverse lookup is offered as a SUGGESTION of what to declare on the
 * nodes (owner 2026-12-13) — never written into them (原則 #31).
 *
 * Pure (no THREE / no DOM): node --test runs it.
 *
 * @module view/TransferTaskMath
 */

import { TASK_NAME_STATE, TASK_AGREEMENT, pairPatternOfName } from '../domain/transferTask.js'
import { nodePairText } from './ThroughputEstimateMath.js'
import { localize } from '../context/SynonymQuotient.js'

const en = (k) => localize(k, 'en')
const sideText = (s) => `${s.kinds.map(en).join(' or ')} (${en(s.arrangement)})`
/** "from kind" / "to node" — a `taskNameOf` missing entry, in words. */
const missingText = (m) => (m.includes('.') ? m.replace('.', ' ') : `${m} node`)

/**
 * @param {{
 *   taskName: {state: string, name: string|null, pair?: any, missing?: ReadonlyArray<string>},
 *   agreement: string, task: string|null, moving: boolean|null, steps: ReadonlyArray<string>|null,
 * }} t  a `resolveTransfers` row
 * @returns {{state: string, text: string, caution: string|null, suggestion: string|null}}
 * @throws {Error} on a name state this module has no sentence for (原則 #31)
 */
export function taskNameLine(t) {
  const { taskName, agreement, task } = t
  const modifiers = [
    t.moving === true ? 'a node moves' : null,
    Array.isArray(t.steps) && t.steps.length > 0 ? `${t.steps.map(en).join(' → ')} between` : null,
  ].filter(Boolean)
  const withModifiers = (s) => (modifiers.length ? `${s} · ${modifiers.join(' · ')}` : s)

  let text
  switch (taskName.state) {
    case TASK_NAME_STATE.NAMED:
      text = withModifiers(`${en(taskName.name)} — from the nodes`); break
    case TASK_NAME_STATE.UNNAMED:
      text = withModifiers(`no name for ${nodePairText(taskName.pair)} — said as the combination`); break
    case TASK_NAME_STATE.UNDERIVABLE:
      text = `no name from the nodes — undeclared: ${taskName.missing.map(missingText).join(', ')}`; break
    default:
      throw new Error(`TransferTaskMath: no sentence for task name state "${taskName.state}"`)
  }

  const caution = agreement === TASK_AGREEMENT.DISAGREES
    ? `the nodes say ${taskName.name ? en(taskName.name) : `an unnamed combination (${nodePairText(taskName.pair)})`}, `
      + `the task says ${en(task)} — the estimate reads the nodes`
    : null

  const pattern = taskName.state === TASK_NAME_STATE.UNDERIVABLE && task != null ? pairPatternOfName(task) : null
  const suggestion = pattern
    ? `${en(task)} would be: from ${sideText(pattern.from)} → to ${sideText(pattern.to)} — declare it on the nodes to derive the name (suggestion)`
    : null

  return { state: taskName.state, text, caution, suggestion }
}
