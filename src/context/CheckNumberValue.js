/**
 * CheckNumberValue — a number a check asks with becomes a value to decide (ADR-240): how deep the
 * fingers hold, how far the straight approach is, from how far a picture is taken.
 *
 * The same number is usually asked in several checks about one part (the grip, the place, the
 * way). Those that say the same number of today read the value too: they were one thing before.
 *
 * Pure: every writer returns a new document.
 */
import { markerOf } from './LayoutReferences.js'
import { NUMBER_UNIT, dropStoodProposals, numberOf, readsValue, takeValue, whyNotLink } from './NumberValue.js'

const LENGTH = Object.freeze({ unit: NUMBER_UNIT.LENGTH, above: 0 })
/** What each number is counted in, and what it cannot be. */
const KIND_OF = Object.freeze({
  gripDepth: LENGTH, preGraspDistance: LENGTH, lookDistance: LENGTH, clearance: LENGTH, gap: LENGTH, peopleClearance: LENGTH, margin: LENGTH,
  minPixels: Object.freeze({ unit: NUMBER_UNIT.PIXELS, above: 0 }),
  maxTurn: Object.freeze({ unit: NUMBER_UNIT.ANGLE, above: 0 }),
  safety: Object.freeze({ unit: NUMBER_UNIT.TIMES, least: 1 }),
})
/** The numbers of a check that can read a value. */
export const VALUE_KEYS = Object.freeze(Object.keys(KIND_OF))

/** @param {string} key @returns {{unit: string, above?: number, least?: number}} */
export function kindOfNumber(key) {
  const kind = KIND_OF[key]
  if (!kind) throw new Error(`CheckNumberValue: undeclared number "${key}" — add it to KIND_OF`)
  return kind
}

const checkOf = (/** @type {ContextDoc} */ doc, ref) => (doc.acceptance ?? []).find(c => c.ref === ref) ?? null

/** The numbers of a check that a value decides, each as it is written. @param {object|null} predicate @returns {Record<string, string>} */
export const tiedNumbers = (predicate) => Object.fromEntries(VALUE_KEYS.flatMap(key => {
  const marker = markerOf(predicate?.[key])
  return marker ? [[key, String(predicate[key][marker])]] : []
}))

/** The other checks about the same thing that ask with the same number. @param {ContextDoc} doc @param {string} ref @param {string} key @returns {string[]} */
export function askTheSame(doc, ref, key) {
  const asked = checkOf(doc, ref)?.predicate
  return (doc.acceptance ?? []).filter(c => c.ref !== ref && c.predicate?.target === asked?.target && typeof c.predicate?.[key] === 'number' && c.predicate[key] === asked[key]).map(c => c.ref)
}

/** @param {ContextDoc} doc @param {string} ref @param {string} key @param {import('./NumberValue.js').Link} link @returns {string|null} */
export function whyNotCheckNumber(doc, ref, key, link) {
  const now = checkOf(doc, ref)?.predicate?.[key]
  return typeof now === 'number' ? whyNotLink(doc, now, link, kindOfNumber(key)) : 'Type a number first.'
}

/**
 * Have a number of a check, and the same number in the other checks about the thing, read a value.
 * @param {ContextDoc} doc @param {string} ref  the check @param {string} key @param {import('./NumberValue.js').Link} link
 * @throws {Error} what `whyNotCheckNumber` says
 */
export function linkCheckNumber(doc, ref, key, link) {
  const refusal = whyNotCheckNumber(doc, ref, key, link)
  if (refusal) throw new Error(refusal)
  const clone = structuredClone(doc), { predicate } = checkOf(clone, ref), same = askTheSame(doc, ref, key)
  const written = takeValue(clone, predicate[key], link, kindOfNumber(key))
  for (const r of [ref, ...same]) checkOf(clone, r).predicate[key] = { ...written }
  return clone
}

/**
 * Write the number of today again, in every check about the thing that reads the value the same way.
 * @param {ContextDoc} doc @param {string} ref @param {string} key
 */
export function unlinkCheckNumber(doc, ref, key) {
  const clone = structuredClone(doc), asked = checkOf(doc, ref)?.predicate, read = readsValue(doc, asked?.[key])
  if (!read) return clone
  const number = numberOf(asked[key], doc)
  for (const { predicate } of clone.acceptance) if (predicate?.target === asked.target && readsValue(doc, predicate[key])?.says === read.says) predicate[key] = number
  dropStoodProposals(clone, read.variables)
  return clone
}

/** @typedef {import('../types/context-file').ContextDoc} ContextDoc */
