/**
 * EquipmentWords: what the equipment list says, and what is typed into it (ADR-258). Pure.
 */
import { EQUIPMENT_FIELDS, EQUIPMENT_KIND, fieldsFor, withAt, wordsOf } from '../context/Equipment.js'
import { navigate } from '../context/LayoutReferences.js'
import { GRIPPER_KIND } from '../context/GraspDeclarationCatalog.js'
import { DRIVE } from '../domain/robotHand.js'
import { ROBOT_MODELS } from '../domain/robotModel.js'
import { typedNumber } from './OutcomeWords.js'

/** @typedef {import('../context/Equipment.js').EquipmentKind} EquipmentKind */
/** @typedef {import('../context/Equipment.js').EquipmentField} EquipmentField */

export const KIND_WORD = Object.freeze({ [EQUIPMENT_KIND.ARM]: 'Arm', [EQUIPMENT_KIND.HAND]: 'Hand', [EQUIPMENT_KIND.CAMERA]: 'Camera' })
export const BASIS_WORDS = Object.freeze({ measured: 'Measured', asserted: 'From the maker', assumed: 'Assumed' })
const WORDS = Object.freeze({
  [GRIPPER_KIND.PARALLEL_JAW]: 'parallel jaw', [GRIPPER_KIND.SUCTION]: 'suction cup',
  [DRIVE.PNEUMATIC]: 'air', [DRIVE.ELECTRIC]: 'a motor', [DRIVE.VACUUM]: 'vacuum',
  ...Object.fromEntries(Object.values(ROBOT_MODELS).map(m => [m.id, m.name])),
})
/** @param {string} word */
export const wordShown = word => WORDS[word] ?? word

const digits = (/** @type {number} */ n, /** @type {number} */ places) => Math.round(n * 10 ** places) / 10 ** places
/** A number as it is shown and typed. @param {number} value @param {number} [scale] */
export const shownNumber = (value, scale) => String(scale ? digits(value * scale, 1) : digits(value, 4))
/** `85 mm`, `parallel jaw`, or a dash. @param {any} value @param {{unit?: string, scale?: number}} field */
export const valueWords = (value, { unit, scale }) => (value === undefined ? '–' : typeof value === 'string' ? wordShown(value) : `${shownNumber(value, scale)}${unit ? ` ${unit}` : ''}`)

const at = (/** @type {any} */ values, /** @type {string} */ path) => navigate(values, path.split('.'))

/** Every number a row states: `[label, words]`. @param {import('../context/Equipment.js').EquipmentRow} row */
export const statedWords = ({ kind, values }) => fieldsFor(kind, values).filter(f => at(values, f.path) !== undefined).map(f => /** @type {const} */ ([f.label, valueWords(at(values, f.path), f)]))

/** What the boxes hold when they are opened with these values. @param {EquipmentKind} kind @param {any} values @returns {Record<string, string>} */
export const textsOf = (kind, values) => Object.fromEntries(EQUIPMENT_FIELDS[kind].flatMap(f => {
  const value = at(values, f.path)
  return value === undefined ? [] : [[f.path, typeof value === 'string' ? value : shownNumber(value, f.scale)]]
}))

/**
 * What was typed, as the values of a row. A box nobody touched keeps its number to the last digit.
 * @param {EquipmentKind} kind @param {Record<string, string>} texts @param {any} base  the values the boxes were opened with
 * @returns {{values: any, asked: EquipmentField[], wrong: EquipmentField|null}}  `asked`: the boxes to show; `wrong`: the first that holds no number
 */
export function readForm(kind, texts, base) {
  const before = textsOf(kind, base)
  let values = {}, wrong = null
  // The words stand before what hangs on them, so each line knows whether it is asked.
  for (const field of EQUIPMENT_FIELDS[kind]) {
    const text = texts[field.path] ?? '', words = wordsOf(field, values)
    if ((field.when && !field.when(values)) || text.trim() === '') continue
    if (words) { if (words.includes(text)) values = withAt(values, field.path, text); continue }
    const number = typedNumber(text)
    if (Number.isNaN(number)) { wrong ??= field; continue }
    values = withAt(values, field.path, text === before[field.path] ? at(base, field.path) : field.scale ? digits(number / field.scale, 4) : number)
  }
  return { values, asked: fieldsFor(kind, values), wrong }
}

/** `OnRobot RG2, version 2` */
export const rowWords = (/** @type {{model: string, rev: number}} */ { model, rev }) => `${model}, version ${rev}`

/**
 * One line on where a thing of the project stands against the list.
 * @param {import('../context/Equipment.js').ProjectEquipment} item
 * @returns {{text: string, caution: boolean}}
 */
export function standingWords({ is, row, newer, differs }) {
  if (!is) return { text: 'Nobody has said which one it is.', caution: false }
  if (!row) return { text: 'This version is not in the list here. The project has its own numbers and goes on with them.', caution: false }
  const own = differs.length ? `${differs.length} number${differs.length === 1 ? ' is' : 's are'} not those of the list.` : ''
  if (newer) return { text: `Version ${newer.rev} is out${newer.why ? `: ${newer.why}` : '.'}${own ? ` ${own}` : ''}`, caution: true }
  return own ? { text: own, caution: true } : { text: 'Its numbers are those of the list.', caution: false }
}
