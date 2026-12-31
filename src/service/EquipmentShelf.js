/**
 * EquipmentShelf: the equipment list as this browser keeps it (ADR-258 D5).
 *
 * The rows that come with the app are not kept here. A file of the list is how it goes from one
 * browser to another; a project never needs it, for it keeps its own numbers.
 */
import { BUILT_IN, rowIssues } from '../context/Equipment.js'

/** @typedef {import('../context/Equipment.js').EquipmentRow} EquipmentRow */

const KEY = 'ee_equipment'

/** The rows added here or read from a file; one that cannot be read is left out. @returns {EquipmentRow[]} */
export function ownRows(storage = globalThis.localStorage) {
  let kept
  try { kept = JSON.parse(storage.getItem(KEY) ?? '[]') } catch { return [] }
  return (Array.isArray(kept) ? kept : []).filter(row => rowIssues(row).length === 0)
}

/** The whole list. @returns {EquipmentRow[]} */
export const allRows = (storage = globalThis.localStorage) => [...BUILT_IN, ...ownRows(storage)]

/** @param {readonly EquipmentRow[]} rows @returns {boolean} false = the browser would not keep it */
export function keepRows(rows, storage = globalThis.localStorage) {
  try { storage.setItem(KEY, JSON.stringify(rows)); return true } catch { return false }
}
