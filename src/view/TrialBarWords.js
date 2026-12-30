/**
 * TrialBarWords — the sentences of the bar that tries a value (ADR-209). Pure.
 */
import { rangeWords, valueWords } from './RangeWords.js'
import { panelNumber } from './PanelNumbers.js'
import { rangePictures } from './RangePictureMath.js'

/** What a value is called on screen: a variable in millimetres is a distance to whoever moves it. */
export const valueNoun = (unit) => (unit === 'mm' ? 'distance' : 'value')

/** @param {{ref: string, unit?: string}} variable @param {boolean} named */
export const tryWords = ({ ref, unit }, named) => (named ? `Try ${ref}` : `Try a ${valueNoun(unit)}`)

/**
 * A check's question cut at the names in it, so that each name can be a button.
 * @param {{question: string, about: {ref: string, name: string}[]}} check
 * @returns {({words: string}|{ref: string, name: string})[]}
 */
export function questionParts({ question, about }) {
  const parts = []
  let rest = question
  for (const thing of about) {
    const at = rest.indexOf(`“${thing.name}”`)
    if (at === -1) throw new Error(`questionParts: “${thing.name}” is not in "${question}"`)
    parts.push({ words: rest.slice(0, at).trim() }, thing)
    rest = rest.slice(at + thing.name.length + 2)
  }
  return [...parts, { words: rest.trim() }]
}

/**
 * Where on the scale the answer is yes, or that nowhere is (原則 #31). Null when there is
 * nothing to say: no check asked, or one that lacks more than this value.
 * @param {{ranges: {from: number, to: number}[], asked: number, notAsked: number, answered: boolean}} yes
 * @param {{from: number, to: number}} scale
 * @param {string} [unit]
 * @returns {string|null}
 */
export function yesWords(yes, scale, unit) {
  if (!yes.answered) return null
  const whole = `${panelNumber(scale.from)}–${valueWords(scale.to, unit)}`
  const where = yes.ranges.map(({ from, to }) => (from === to ? valueWords(from, unit) : `${panelNumber(from)}–${valueWords(to, unit)}`))
  const says = where.length ? `Green is “yes”${yes.asked > 1 ? ' for all' : ''}: ${where.join(', ')}` : `No ${valueNoun(unit)} in ${whole} gives “yes”`
  return `${says}${yes.notAsked ? ' (the arm is asked only at the value shown)' : ''}.`
}

/**
 * What the people who disagree want, and whether the value tried is inside it. Green on the
 * scale says only what the checks say; a value can be green and outside someone's range.
 * @param {{requirement: string, by: string, set: [number, number]}[]} wanted
 * @param {number|null} value
 * @param {string} [unit]
 * @returns {{requirement: string, inside: boolean|null, words: string}[]}
 */
export function wantedRows(wanted, value, unit) {
  const [picture] = rangePictures(Object.fromEntries(wanted.map(w => [w.requirement, w.set])), value)
  return wanted.map(({ requirement, by, set }) => {
    const inside = picture.bars.find(b => b.requirement === requirement).inside
    return { requirement, inside, words: `${inside === null ? '' : inside ? '✓ ' : '✕ outside '}${by}: ${rangeWords(set, unit)}` }
  })
}
