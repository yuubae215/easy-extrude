/**
 * PropertiesTab — what the closed Properties panel says on its tab (#496).
 *
 * The panel used to be closed at start with `N` as its only door, and selecting
 * something changed nothing visible while it was closed. Closed, it now keeps a
 * tab on the right edge ("Properties"), and the tab names what the panel would
 * show — so a selection is visibly waiting there, without the panel covering the
 * right 200px of the 3D view on every click.
 *
 * Pure: reads the selection's display copy and the derived lists the panel
 * already subscribes to. One row per selection kind, and an undeclared kind
 * throws (原則 #31): a fall-through would make "nothing selected" and "a kind
 * nobody thought about" read the same on the tab.
 */

import { SELECTION_KIND } from '../domain/selection.js'
import { glossary, TERM } from './Glossary.js'

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`

// A grasp relation is named by the glossary, the same word the Properties panel's
// section heading uses (#508 / PR #513 review) — never spelled here.
const graspWord = () => glossary(TERM.GRASP_RELATION).label

/** How each selection kind names its subject. */
const SUBJECT_BY_KIND = Object.freeze({
  [SELECTION_KIND.EMPTY]:     () => null,
  [SELECTION_KIND.ENTITIES]:  (members, { outlinerItems }) => members.length === 1
    ? (outlinerItems.find(i => i.id === members[0])?.name ?? members[0])
    : plural(members.length, 'object', 'objects'),
  // A variable's on-screen name is its ref (the Outliner's Document tab shows the same).
  [SELECTION_KIND.VARIABLES]: (members) => members.length === 1
    ? members[0]
    : plural(members.length, 'variable', 'variables'),
  [SELECTION_KIND.RELATIONS]: (members, { relations }) => members.length === 1
    ? `${graspWord()}: ${relations.find(r => r.objectRef === members[0])?.objectLabel ?? members[0]}`
    : plural(members.length, graspWord().toLowerCase(), `${graspWord().toLowerCase()}s`),
})

/** The selection kinds the tab declares a subject for (the census reads this). */
export const PROPERTIES_TAB_KINDS = Object.freeze(Object.keys(SUBJECT_BY_KIND))

/**
 * @param {{ selection: {kind: string, members: string[]},
 *           outlinerItems?: {id: string, name: string}[],
 *           relations?: {objectRef: string, objectLabel: string}[] }} input
 * @returns {string|null} what is selected, in the words the Outliner uses; null with nothing selected
 */
export function propertiesTabSubject({ selection, outlinerItems = [], relations = [] }) {
  const kind = selection?.kind ?? SELECTION_KIND.EMPTY
  if (!Object.prototype.hasOwnProperty.call(SUBJECT_BY_KIND, kind)) {
    throw new Error(`PropertiesTab: undeclared selection kind "${kind}" — add a row to SUBJECT_BY_KIND`)
  }
  const members = selection?.members ?? []
  if (members.length === 0) return null
  return SUBJECT_BY_KIND[kind](members, { outlinerItems, relations })
}
