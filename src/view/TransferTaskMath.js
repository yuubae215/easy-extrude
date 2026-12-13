/**
 * TransferTaskMath — the task-name line under a transfer's row on the robot's
 * panel (ADR-181 S3/S4). Words only: the name, its state and the names still
 * possible all come from `domain/transferTask` (via `resolveTransfers`).
 *
 *   named        "palletize — from the nodes"  (+ modifiers: a node moves, steps between)
 *   unnamed      "no name for conveyor (bulk) → pallet (stacked) — said as the combination"
 *   underivable  "no name from the nodes — undeclared: from kind, to arrangement"
 *
 * Beside an underivable name, the names that what the nodes DO declare still
 * allows, each with what it would need (ADR-181 S4 Q2 (a); owner 2026-12-13:
 * "both directions, at suggestion-level confidence") — a suggestion, never
 * written into a node (原則 #31). When no name fits, it says so: the pair may
 * be an unnamed combination.
 *
 * Pure (no THREE / no DOM): node --test runs it.
 *
 * @module view/TransferTaskMath
 */

import { TASK_NAME_STATE, TRANSFER_TASK_NAMES } from '../domain/transferTask.js'
import { nodePairText } from './ThroughputEstimateMath.js'
import { localize } from '../context/SynonymQuotient.js'

const en = (k) => localize(k, 'en')
const sideText = (s) => `${s.kinds.map(en).join(' or ')} (${en(s.arrangement)})`
/** "from kind" / "to node" — a `taskNameOf` missing entry, in words. */
const missingText = (m) => (m.includes('.') ? m.replace('.', ' ') : `${m} node`)

/**
 * @param {{
 *   taskName: {state: string, name: string|null, pair?: any, missing?: ReadonlyArray<string>},
 *   possibleNames?: ReadonlyArray<{name: string, pattern: any}>|null,
 *   moving: boolean|null, steps: ReadonlyArray<string>|null,
 * }} t  a `resolveTransfers` row
 * @returns {{state: string, text: string, suggestion: string|null}}
 * @throws {Error} on a name state this module has no sentence for (原則 #31)
 */
export function taskNameLine(t) {
  const { taskName } = t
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

  const possible = taskName.state === TASK_NAME_STATE.UNDERIVABLE ? (t.possibleNames ?? []) : null
  const suggestion = possible == null ? null
    : possible.length === 0
      ? 'no task name fits what the nodes declare — once declared, it is said as the combination (suggestion)'
      // nothing declared rules any name out: listing all of them says nothing
      : possible.length === TRANSFER_TASK_NAMES.length
        ? 'declare kind and arrangement on both nodes to derive the name — any of the task names could fit (suggestion)'
      : `could be ${possible.map(p => `${en(p.name)} (from ${sideText(p.pattern.from)} → to ${sideText(p.pattern.to)})`).join(', or ')}`
        + ' — declare it on the nodes to derive the name (suggestion)'

  return { state: taskName.state, text, suggestion }
}
