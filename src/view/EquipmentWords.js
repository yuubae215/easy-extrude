/**
 * EquipmentWords: what the equipment list says, and what is typed into it (ADR-258). Pure.
 */
import { EQUIPMENT_FIELDS, EQUIPMENT_KIND, fieldsFor, withAt, wordsOf } from '../context/Equipment.js'
import { navigate } from '../context/LayoutReferences.js'
import { GRIPPER_KIND } from '../context/GraspDeclarationCatalog.js'
import { DRIVE } from '../domain/robotHand.js'
import { ROBOT_MODELS } from '../domain/robotModel.js'
import { gripCheckLines } from '../context/SensingCheckOffers.js'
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

/** Under these heads the hands stand, those that hold the part first. */
export const HOLDS_HEADS = Object.freeze({ pass: 'Can hold the part', fail: 'Cannot hold the part', blocked: 'Cannot tell' })
/** Why a hand does not hold the part, or why nobody can tell; null where it holds it or nobody asks. @param {import('../context/EquipmentSwap.js').HoldsAnswer|null} holds */
export function holdsWords(holds) {
  if (!holds || holds.status === 'pass' || holds.check === null) return null   // where it cannot stand, the refusal says it
  const why = (holds.status === 'fail' ? gripCheckLines({ ...holds.check, kind: holds.check.predicate.kind }) : holds.check.needs).join(' · ')
  return `${holds.status === 'fail' ? 'It cannot hold the part' : 'Nobody can tell whether it holds the part'}: ${why}.`
}
/** `opens to 85 mm · 160.5 mm long`: what a hand is told apart by; for the others the first numbers they state. @param {import('../context/Equipment.js').EquipmentRow} row */
export function shortWords(row) {
  if (row.kind !== EQUIPMENT_KIND.HAND) return statedWords(row).slice(0, 2).map(([label, words]) => `${label}: ${words}`).join(' · ')
  const { hand, position } = row.values, mm = (/** @type {number} */ n) => `${shownNumber(n)} mm`
  return [hand.maxOpening !== undefined && `opens to ${mm(hand.maxOpening)}`, hand.cupDiameter !== undefined && `cup ⌀${mm(hand.cupDiameter)}`, position ? `${mm(position.z)} long` : 'size not stated'].filter(Boolean).join(' · ')
}
/**
 * What taking a hand does beside its numbers: one sentence each.
 * @param {{lines: import('../context/Equipment.js').TakeLine[], widened: string[], reopened: string[]}} plan
 */
export function alsoWords({ lines, widened, reopened }) {
  const own = lines.filter(l => l.what === 'value').length, some = (/** @type {number} */ n, /** @type {string} */ thing) => `${n} ${thing}${n === 1 ? '' : 's'}`
  return [own > 0 && `${some(own, 'value')} of this project ${own === 1 ? 'goes' : 'go'} with the hand${widened.length ? `, and ${some(widened.length, 'range')} ${widened.length === 1 ? 'is' : 'are'} widened for it` : ''}.`,
    reopened.length > 0 && 'What was agreed about them is open again.'].filter(Boolean).join(' ')
}

/** What a thing of the project is called, and what stands small beside it: a hand is a hand first, and the name is that of its point (ADR-274). @param {string} name @param {EquipmentKind} kind */
export const thingWords = (name, kind) => (kind === EQUIPMENT_KIND.HAND ? { title: KIND_WORD[kind], beside: name } : { title: name, beside: KIND_WORD[kind] })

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
