/**
 * ManyTrialWords — the sentences of the bar that tries several values together (ADR-215). Pure.
 */
import { kpiWords, rangeWords, valueWords } from './RangeWords.js'
import { panelNumber } from './PanelNumbers.js'
import { sameValues } from '../context/ValueSets.js'

/** What a check is about, short enough for a button on a phone. Every kind that can be asked here has a row (原則 #31). */
const CHECK_SHORT = Object.freeze({
  camera_sees: 'camera sees it', hand_fits: 'hand opens enough', can_grip: 'can pick up', can_place: 'can put down', can_carry: 'can carry', stays_held: 'stays in hand', joints_keep_up: 'joints keep up',
  robot_reach: 'arm reaches', collision_free: 'touches nothing',
  no_overlap: 'no overlap', reach_covers: 'reach covers', swept_volume: 'swept volume', gap_between: 'room between them',
})

/** @param {{kind: string}} check  a row of `ContextService.rowsOfMany().checks` */
export function checkShort({ kind }) {
  if (!CHECK_SHORT[kind]) throw new Error(`ManyTrialWords: undeclared check kind "${kind}" — add it to CHECK_SHORT`)
  return CHECK_SHORT[kind]
}

/**
 * `resolution` `13.13` `px/mm`, or the variable's name where no number is computed. In parts, so that
 * the number can have a place of its own width: it changes while the buttons beside it are read.
 * @param {{requirement: object, kpi: number|null}} row
 * @returns {{name: string, number: string|null, unit: string}}
 */
export function requirementShort({ requirement: r, kpi }) {
  // A number that is only not known now (another check says no first) keeps its place: nothing beside it moves when it comes.
  if (kpi === null) return { name: r.kpi?.name ?? r.constrains.join(', '), number: r.kpi?.measuredBy ? '–' : null, unit: r.kpi?.measuredBy ? r.kpi.unit ?? '' : '' }
  return { name: r.kpi.name, number: panelNumber(roundTo(kpi)), unit: r.kpi.unit ?? '' }
}

/**
 * The number a check has measured, for its button, or null for a kind that has none. It keeps its place while it is not known.
 * @param {{kind: string, detail?: any}} check
 * @returns {{number: string|null, unit: string}}
 */
export const checkNumber = ({ kind, detail }) => (kind === 'gap_between' ? { number: detail ? panelNumber(detail.gap) : '–', unit: 'mm' } : { number: null, unit: '' })

/** What is behind a requirement's answer. */
export function requirementWhy({ requirement: r, status, kpi, needs }) {
  if (status === 'blocked') return needs.join(' · ')
  return kpi === null ? `needs ${r.constrains[0]} at ${rangeWords(r.admissible.interval)}` : kpiWords(r, roundTo(kpi))
}

/** The numbers nobody has measured that an answer stands on, or null (ADR-228 D4). @param {import('../context/MachineNumbers.js').MachineNumber[]} numbers @param {string} ref */
export function provisionalWords(numbers, ref) {
  const on = numbers.filter(n => n.provisional && n.of.includes(ref))
  return on.length ? `Provisional: nobody has measured ${on.map(n => `${lowerFirst(n.name)} (${panelNumber(n.value)}${n.unit ? ` ${n.unit}` : ''})`).join(', ')}.` : null
}
const lowerFirst = (/** @type {string} */ s) => s.charAt(0).toLowerCase() + s.slice(1)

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

/**
 * What follows a value by a formula, on one line under its slider: `Hand finger length 60 · Part x 740`.
 * @param {import('../context/FollowingNumbers.js').FollowingNumber[]} following @param {string} knob
 */
export const followingWords = (following, knob) => following.filter(f => f.of.includes(knob)).map(({ owner, place, value }) =>
  `${owner} ${place} ${value === null ? 'no number' : panelNumber(roundTo(value))}`).join(' · ')

/** The same with how each is worked out, where there is room for it. */
export const formulaWords = (following, knob) => following.filter(f => f.of.includes(knob)).map(({ owner, place, formula, value }) =>
  `${owner} ${place} = ${formula}${value === null ? ', which is no number here' : ` = ${panelNumber(roundTo(value))}`}`)

const SEARCHING = Object.freeze({ says: 'Looking for the fewest changes that make every answer yes…', changes: Object.freeze([]), press: null })

/** `v_hand_length 150 → 195 mm`, one per changed value. */
export const changesWords = ({ changed, values }, from, knobs) => changed.map(ref =>
  `${ref} ${panelNumber(from[ref])} → ${valueWords(values[ref], knobs.find(k => k.ref === ref).unit ?? undefined)}`)

/** The answers that say no, or could: what no value here answers is not among them. */
const refused = ({ requirements, checks, open }) => [...requirements, ...checks].some(r => r.status !== 'pass' && !open.includes(r.ref))

/**
 * What the bar's one place for words says while no answer is pressed. It always says something:
 * the place keeps its height, and between a moved value and its answers the words stay as they were.
 * @param {import('../controller/ManyTrialController.js').ManyBar} bar
 * @returns {{says: string, changes: string[], press: string|null}}
 */
export function proposalWords(bar) {
  const { proposal: p, values, knobs, requirements } = bar
  const count = n => (n === 1 ? 'one value' : `${n} values`), fixed = bar.fixed.length === 1 ? bar.fixed[0] : `${bar.fixed.length} values`
  switch (p.kind) {
    case 'not_asked':
      if (!bar.answered) return { says: 'Asking…', changes: [], press: null }
      // What is decided lives in the page until a file is saved: said where the decision was made.
      if (!refused(bar) && bar.decided && sameValues(bar.values, bar.start)) return { says: 'These values are decided. Closing the page loses what is not saved in a file.', changes: [], press: 'Save file', saves: true }
      if (!refused(bar) && bar.numbers.some(n => n.provisional)) return { says: 'Nothing has to change. Some answers stand on provisional numbers: put in the real machine\'s at the end of the list.', changes: [], press: null }
      if (!refused(bar)) return { says: 'Nothing has to change. Move a value to see what it does, or press an answer to see why.', changes: [], press: null }
      return SEARCHING
    case 'searching': return SEARCHING
    case 'found': {
      const change = `hange ${count(p.changed.length)} and every answer is yes:`
      const says = bar.fixed.length && (p.stay === null || p.changed.includes(p.stay)) ? `With ${fixed} fixed, c${change}` : p.stay === null ? `C${change}` : p.changed.includes(p.stay) ? `The others alone do not do it. C${change}`
        : `Leave ${p.stay} at ${panelNumber(values[p.stay])}, c${change}`
      return { says, changes: changesWords(p, values, knobs), press: 'Try these' }
    }
    case 'none': {
      if (bar.fixed.length === knobs.length) return { says: 'Every value is fixed. Let one go to see what would do.', changes: [], press: null }
      const said = `No combination found${bar.fixed.length ? ` with ${fixed} fixed` : ''} (${p.tried} tried${p.stopped ? ', then the time was up' : ''}).`
      if (!p.concession) return { says: `${said}${p.stopped ? '' : ' No single requirement stands in the way alone.'}${bar.fixed.length ? ' Letting a value go may do.' : ''}`, changes: [], press: null }
      const { requirement: r } = requirements.find(x => x.ref === p.concession.requirement)
      return { says: `${said} Every other answer is yes if ${r.kpi.name} may be ${valueWords(roundTo(p.concession.kpi), r.kpi.unit)} instead of ${panelNumber(r.criterion.value)}:`,
        changes: changesWords(p.concession, values, knobs), press: 'Try these' }
    }
    default: throw new Error(`ManyTrialWords: undeclared proposal "${/** @type {any} */ (p).kind}"`)
  }
}

/**
 * What a kept set is (ADR-218): where it leaves the decided values, and what it does not name.
 * @param {import('../controller/ManyTrialController.js').KeptSet} set
 * @param {{start: import('../context/ManyTrial.js').Values, knobs: import('../context/ManyTrial.js').Knob[]}} bar
 */
export function setWords({ values, missing, by }, { start, knobs }) {
  const changed = knobs.map(k => k.ref).filter(ref => values[ref] !== start[ref])
  return [
    changed.length ? changesWords({ changed, values }, start, knobs).join(', ') : 'The values it began with',
    ...(missing.length ? [`${missing.join(', ')} not kept, so as decided`] : []),
    ...(by ? [`kept by ${by}`] : []),
  ].join(' · ')
}

/** The answers a decision on these values goes against, by their short names. */
export const refusedNames = (bar) => [...bar.requirements.map(r => [r, () => requirementShort(r).name]), ...bar.checks.map(c => [c, () => checkShort(c)])]
  .filter(([r]) => r.status !== 'pass' && !bar.open.includes(r.ref)).map(([, name]) => name())

/**
 * What is about to be decided (ADR-219): what says no to it comes first, for it is what is given up.
 * @param {import('../controller/ManyTrialController.js').ManyBar} bar
 */
export function decideWords(bar) {
  if (bar.refusal) return bar.refusal
  if (!bar.told) return 'Asking…'
  const no = refusedNames(bar)
  return [
    no.length ? `Says no: ${no.join(', ')}` : 'Every answer is yes',
    ...(bar.along.length ? [`also decides ${bar.along.join(', ')} as it stands`] : []),
  ].join(' · ')
}

/**
 * How the values in the bar stand, next to the count.
 * @param {import('../controller/ManyTrialController.js').ManyBar} bar
 * @param {boolean} atStart  they are the ones it was opened with
 * @param {string|null} keptAs
 */
export const standingWords = ({ decided }, atStart, keptAs) =>
  atStart && decided ? 'decided' : keptAs ? `kept as ${keptAs}` : atStart ? 'not decided' : 'not saved'
