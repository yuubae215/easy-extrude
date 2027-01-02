/**
 * OpenItems — what the header's `Unresolved 6` counts, and the words behind it (ADR-272).
 *
 * The header used to print three signs with a number each (`≈ ⚑ ◇`). Nobody could read them, and
 * the person they were made for never had. Now it is one word and one number, and pressing it says
 * in words what is open and leads to each.
 *
 * A thing is counted once: a conflict that was raised for a decision is a conflict here and is
 * taken out of the line of changes, so the lines add up to the number.
 */
import { glossary, TERM } from './Glossary.js'
import { FLOOR_TAB } from './FloorTabs.js'
import { discoveryDeclaration, DISCOVERY_KIND } from '../context/DiscoverySummary.js'

/** The word before the number. */
export const OPEN_ITEMS_LABEL = 'Unresolved'

/** The sign before “Not checked yet”, while no requirements file is open. */
export const UNEXAMINED_GLYPH = '◌'

/** What `◌` means — the UNEXAMINED declaration's own words, not a second copy. */
export const UNEXAMINED_LEGEND = (() => {
  const decl = discoveryDeclaration({ kind: DISCOVERY_KIND.UNEXAMINED })
  return Object.freeze({ glyph: UNEXAMINED_GLYPH, headline: decl.headline, detail: decl.detail })
})()

/** Two digits at most, so the button's width has a worst case (ADR-114). */
export const shownCount = (/** @type {number} */ n) => (n > 99 ? '99+' : `${n}`)

const counted = (n, one, many) => `${n} ${n === 1 ? one : many}`

/**
 * @param {{conflicts: number, raised: number, agenda: number, questions: number, unowned: number}} found
 *   the `examined` branch of `context.discovery`
 * @returns {{total: number, rows: {key: string, count: number, label: string, hint: string, tab: string}[]}}
 *   a row with nothing in it is still a row (PHILOSOPHY #31)
 */
export function openItems({ conflicts, raised, agenda, questions, unowned }) {
  const changes = agenda - raised
  const rows = [
    {
      key: 'conflicts', count: conflicts, tab: FLOOR_TAB.MATRIX,
      label: counted(conflicts, 'conflict', 'conflicts'),
      hint: `Requirements that cannot all be met at once.${raised ? ` Raised for a decision: ${raised}.` : ''}`,
    },
    {
      key: 'changes', count: changes, tab: FLOOR_TAB.AGENDA,
      label: `${counted(changes, 'change', 'changes')} ${glossary(TERM.AWAITING_DECISION).label}`,
      hint: 'Someone proposed another value. Until it is decided, the current value stays.',
    },
    {
      key: 'questions', count: questions, tab: FLOOR_TAB.QUESTIONS,
      label: counted(questions, 'question to answer', 'questions to answer'),
      hint: `What the requirements file does not say yet.${unowned ? ` Who is responsible for a requirement: ${unowned}.` : ''}`,
    },
  ]
  return { total: rows.reduce((sum, r) => sum + r.count, 0), rows }
}
