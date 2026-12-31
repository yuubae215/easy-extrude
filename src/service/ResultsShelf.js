/**
 * ResultsShelf — the results of every project opened on this device (ADR-254 D3).
 *
 * The file is where a result lives. This is a copy of it kept in the browser, so that projects
 * can be looked at side by side; when the browser forgets it, opening the files brings it back.
 * One result is one row however often its file is opened, because its `ref` is its own.
 */
import { outcomeIssues } from '../context/Outcomes.js'

/** @typedef {import('../context/Outcomes.js').Outcome} Outcome */

const KEY = 'ee_results'

/** @returns {Outcome[]} the newest day first; a row that cannot be read is left out */
export function readShelf(storage = globalThis.localStorage) {
  let kept
  try { kept = JSON.parse(storage.getItem(KEY) ?? '[]') } catch { return [] }
  return (Array.isArray(kept) ? kept : []).filter(o => outcomeIssues({ outcomes: [o] }).length === 0).sort((a, b) => b.on.localeCompare(a.on))
}

/**
 * Put these in and take those out.
 * @param {{add?: Outcome[], remove?: string[]}} change
 * @returns {boolean} false = the browser would not keep it
 */
export function changeShelf({ add = [], remove = [] }, storage = globalThis.localStorage) {
  if (add.length === 0 && remove.length === 0) return true
  const gone = new Set([...remove, ...add.map(o => o.ref)])
  try {
    // The one put in last stands first among those of its day.
    storage.setItem(KEY, JSON.stringify([...[...add].reverse(), ...readShelf(storage).filter(o => !gone.has(o.ref))]))
    return true
  } catch { return false }
}
