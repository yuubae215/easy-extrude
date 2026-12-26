/**
 * ManyTrialWords — the sentences of the bar that tries several values together (ADR-215). Pure.
 */
import { kpiWords, rangeWords, valueWords } from './RangeWords.js'
import { panelNumber } from './PanelNumbers.js'

/** What a check is about, short enough for a button on a phone. Every kind that can be asked here has a row (原則 #31). */
const CHECK_SHORT = Object.freeze({
  camera_sees: 'camera sees it', hand_fits: 'hand opens enough', can_grip: 'can pick up', can_place: 'can put down',
  robot_reach: 'arm reaches', collision_free: 'touches nothing',
  no_overlap: 'no overlap', reach_covers: 'reach covers', swept_volume: 'swept volume',
})

/** @param {{kind: string}} check  a row of `ContextService.rowsOfMany().checks` */
export function checkShort({ kind }) {
  if (!CHECK_SHORT[kind]) throw new Error(`ManyTrialWords: undeclared check kind "${kind}" — add it to CHECK_SHORT`)
  return CHECK_SHORT[kind]
}

/** @param {{requirement: object, kpi: number|null}} row  `resolution 13.13 px/mm`, or the variable's name where no number is computed */
export function requirementShort({ requirement: r, kpi }) {
  return kpi === null ? r.kpi?.name ?? r.constrains.join(', ') : `${r.kpi.name} ${valueWords(roundTo(kpi), r.kpi.unit)}`
}

/** What is behind a requirement's answer. */
export function requirementWhy({ requirement: r, status, kpi, needs }) {
  if (status === 'blocked') return needs.join(' · ')
  return kpi === null ? `needs ${r.constrains[0]} at ${rangeWords(r.admissible.interval)}` : kpiWords(r, roundTo(kpi))
}

/** Three figures are enough to compare by. */
const roundTo = (x) => Number(x.toPrecision(4))

/**
 * How many say yes. What no value here answers is counted apart, so that "all" is never said of it.
 * @param {{status: string, ref: string}[]} rows
 * @param {string[]} open  refs no value here answers
 */
export function countWords(rows, open) {
  const asked = rows.filter(r => !open.includes(r.ref)), yes = asked.filter(r => r.status === 'pass').length
  const rest = rows.length - asked.length
  return `${asked.length === 0 ? 'Nothing is asked of these values' : yes === asked.length ? `All ${yes} say yes` : `${yes} of ${asked.length} say yes`}${rest ? `, ${rest} cannot be told yet` : ''}`
}

/**
 * Where a knob works while the others stay: `195–248 mm`, or that moving it alone does not get there.
 * @param {{ranges: {from: number, to: number}[], current: boolean}|undefined} range @param {string|null} unit
 */
export function knobRangeWords(range, unit) {
  if (!range?.current) return 'asking…'
  if (range.ranges.length === 0) return 'not by this alone'
  const last = range.ranges.length - 1
  return range.ranges.map(({ from, to }, i) => {
    const end = i === last ? valueWords(to, unit ?? undefined) : panelNumber(to)
    return from === to ? end : `${panelNumber(from)}–${end}`
  }).join(', ')
}

/** `v_hand_length 150 → 195 mm`, one per changed value. */
export const changesWords = ({ changed, values }, from, knobs) => changed.map(ref =>
  `${ref} ${panelNumber(from[ref])} → ${valueWords(values[ref], knobs.find(k => k.ref === ref).unit ?? undefined)}`)

/**
 * The line of the proposal.
 * @param {import('../controller/ManyTrialController.js').ManyBar} bar
 * @returns {{says: string, changes: string[], press: string|null}|null}  null = there is nothing to propose about
 */
export function proposalWords({ proposal: p, values, knobs, requirements }) {
  const count = n => (n === 1 ? 'one value' : `${n} values`)
  switch (p.kind) {
    case 'not_asked': return null
    case 'searching': return { says: 'Looking for the fewest changes that make every answer yes…', changes: [], press: null }
    case 'found': return { says: `Change ${count(p.changed.length)} and every answer is yes:`, changes: changesWords(p, values, knobs), press: 'Try these' }
    case 'none': {
      const said = `No combination found (${p.tried} tried).`
      if (!p.concession) return { says: `${said} No single requirement stands in the way alone.`, changes: [], press: null }
      const { requirement: r } = requirements.find(x => x.ref === p.concession.requirement)
      return { says: `${said} Every other answer is yes if ${r.kpi.name} may be ${valueWords(roundTo(p.concession.kpi), r.kpi.unit)} instead of ${panelNumber(r.criterion.value)}:`,
        changes: changesWords(p.concession, values, knobs), press: 'Try these' }
    }
    default: throw new Error(`ManyTrialWords: undeclared proposal "${/** @type {any} */ (p).kind}"`)
  }
}
