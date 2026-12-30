/**
 * NumberValue — a number somebody typed becomes a value to decide, wherever it is written
 * (ADR-238, and ADR-240 for the sizes and what a check asks with).
 *
 * What is written is the marker a document has always been able to hold (ADR-206 D1): the number
 * reads a variable, alone or with a fixed number beside it. Nothing changes on the day it is
 * tied: a value nobody decided yet gets a proposed decision that says the number of today, and one
 * that has a value already keeps it, the rest going into the fixed number.
 *
 * Pure.
 */
import { decisionOnVariable, markerOf, valuesForChecks, variableRefsOf, variablesDecidedBy, variablesReadIn } from './LayoutReferences.js'

/** The units a number of a document is written in where a value can take its place. */
export const NUMBER_UNIT = Object.freeze({ LENGTH: 'mm', ANGLE: '°', PIXELS: 'px', TIMES: '×' })
/** What a file may call a unit instead. */
const ALSO = Object.freeze({ deg: NUMBER_UNIT.ANGLE })
/** Where the number stood is a proposal: nobody decided on it. */
export const STOOD_NOTE = 'Where it stood when it became a value to decide.'

/** @param {number} x */
export const tidy = (x) => Math.round(x * 1e6) / 1e6 + 0

/** @param {ContextDoc} doc @param {string} ref @returns {number|null} */
export function decidedOf(doc, ref) {
  const d = decisionOnVariable(doc.decisions ?? [], ref)
  return d?.nominals?.[ref] ?? d?.nominal ?? null
}

const plain = (/** @type {number} */ x) => Math.abs(x).toFixed(9).replace(/\.?0+$/, '')

/**
 * @typedef {{terms: Map<string, number>, base: number}} Sum  each value so many times, and a fixed number
 */
const TERM = /^\s*([+-])?\s*(?:([A-Za-z_][\w.]*)(?:\s*\*\s*(-?\d+\.?\d*))?|(\d+\.?\d*))(?=\s*(?:[+-]|$))/

/** A number of the document as a sum of values and a fixed number; null when it is written any other way. @param {any} node @returns {Sum|null} */
export function sumOf(node) {
  if (typeof node === 'number') return { terms: new Map(), base: node }
  const marker = markerOf(node)
  if (marker === '$variable') return { terms: new Map([[node.$variable, 1]]), base: 0 }
  if (marker !== '$expr') return null
  const sum = { terms: new Map(), base: 0 }
  for (let rest = node.$expr, first = true; rest.trim() !== ''; first = false) {
    const [all, sign, name, times, number] = TERM.exec(rest) ?? []
    if (all === undefined || (!first && !sign)) return null
    const way = sign === '-' ? -1 : 1
    if (name === undefined) sum.base += way * Number(number)
    else sum.terms.set(name, (sum.terms.get(name) ?? 0) + way * Number(times ?? 1))
    rest = rest.slice(all.length)
  }
  return sum
}

/** A sum in the grammar of `$expr`, which has no exponents: `v`, `v + 100`, `v * 0.5 - 40`; a number when it reads nothing. @param {Sum} sum */
export function written({ terms, base }) {
  const all = [...terms].filter(([, times]) => plain(times) !== '0')
  if (all.length === 0) return tidy(base)
  if (all.length === 1 && all[0][1] === 1 && plain(base) === '0') return { $variable: all[0][0] }
  const text = all.map(([name, times], i) => (Math.abs(times) === 1 ? `${i === 0 ? (times < 0 ? '-' : '') : times < 0 ? ' - ' : ' + '}${name}`
    : i === 0 ? `${name} * ${times < 0 ? '-' : ''}${plain(times)}` : ` ${times < 0 ? '-' : '+'} ${name} * ${plain(times)}`)).join('')
  return { $expr: plain(base) === '0' ? text : `${text} ${base < 0 ? '-' : '+'} ${plain(base)}` }
}

/** A number that also goes with a value, so many times. @param {any} node  one `sumOf` reads @param {string} variable @param {number} times @param {number} by  added to the fixed number */
export function goingWith(node, variable, times, by) {
  const { terms, base } = sumOf(node)
  return written({ terms: new Map([...terms, [variable, (terms.get(variable) ?? 0) + times]]), base: base + by })
}

/**
 * A number that no longer goes with these values: it stays what it is today, and still goes with the others.
 * @param {any} node @param {(variable: string, times: number) => boolean} gone @param {ContextDoc} doc
 */
export function notGoingWith(node, gone, doc) {
  const sum = sumOf(node)
  if (!sum) return numberOf(node, doc)
  const [out, kept] = [true, false].map(is => [...sum.terms].filter(([name, times]) => gone(name, times) === is))
  return written({ terms: new Map(kept), base: sum.base + numberOf(written({ terms: new Map(out), base: 0 }), doc) })
}

/** A number of the document moved by so much, whether it is typed or reads a value. @param {any} node @param {number} by */
export function moved(node, by) {
  const sum = sumOf(node ?? 0)
  return sum ? written({ ...sum, base: sum.base + by }) : { $expr: `${markerOf(node) === '$expr' ? `(${node.$expr})` : node[markerOf(node)]} ${by < 0 ? '-' : '+'} ${plain(by)}` }
}

/** The variables a marker reads, and how it says it; null for a number. @param {ContextDoc|null} doc @param {any} node */
export function readsValue(doc, node) {
  const marker = markerOf(node)
  return marker ? { variables: variableRefsOf(node, new Map((doc?.variables ?? []).map(v => [v.ref, v]))), says: String(node[marker]) } : null
}

/**
 * The values of the document a number in this unit could read: one number each.
 * @param {ContextDoc|null} doc @param {string} unit
 * @returns {{ref: string, description: string|null, domain: number[], decided: number|null}[]}
 */
export const linkableValues = (doc, unit) => (doc?.variables ?? [])
  .filter(v => (ALSO[v.unit] ?? v.unit) === unit && !v.region && Array.isArray(v.domain) && v.domain.every(Number.isFinite))
  .map(v => ({ ref: v.ref, description: v.description ?? null, domain: v.domain, decided: decidedOf(doc, v.ref) }))

const refsOf = (/** @type {ContextDoc} */ doc) => new Set(Object.values(doc ?? {}).filter(Array.isArray).flat().map(e => e?.ref))
/** A name of `stem_what` nothing in the document has. @param {ContextDoc|null} doc @param {string} stem @param {string} what */
export function freeValueName(doc, stem, what) {
  return freeRef(doc, `v_${stem}_${what}`.replace(/\W+/g, '_'))
}
function freeRef(/** @type {ContextDoc} */ doc, stem) {
  const taken = refsOf(doc)
  let ref = stem
  for (let n = 2; taken.has(ref); n++) ref = `${stem}_${n}`
  return ref
}

/**
 * @typedef {{variable: string, isNew: boolean, zeroAt: number, domain?: [number, number], description?: string}} Link
 *   `zeroAt` — the number there is where the value is 0; `domain` — of a new value
 */

/**
 * What stands in the way of this link, in words, or null.
 * @param {ContextDoc|null} doc @param {number} now  the number of today @param {Link} link
 * @param {{unit: string, above?: number, least?: number}} [kind]  `above` / `least` — what the number must stay above, or not go below
 */
export function whyNotLink(doc, now, { variable, isNew, zeroAt, domain }, { unit, above, least } = { unit: NUMBER_UNIT.LENGTH }) {
  if (!Number.isFinite(zeroAt)) return 'Say where the value is 0.'
  if (isNew && !/^[A-Za-z_]\w*$/.test(variable)) return 'A name has letters, digits and _ only, and does not begin with a digit.'
  if (isNew && refsOf(doc).has(variable)) return `"${variable}" is taken. Choose another name.`
  const known = isNew ? null : linkableValues(doc, unit).find(v => v.ref === variable)
  if (!isNew && !known) return 'Choose a value.'
  const [lo, hi] = known?.domain ?? domain ?? []
  if (!(lo < hi)) return 'The range needs a smaller and a larger number.'
  if (above !== undefined && !(lo + zeroAt > above)) return `It has to stay above ${above}. The range begins at ${tidy(lo + zeroAt)}.`
  if (least !== undefined && !(lo + zeroAt >= least)) return `It cannot go below ${least}. The range begins at ${tidy(lo + zeroAt)}.`
  const value = tidy(now - zeroAt)
  if (known && known.decided !== null) return tidy(known.decided - value) === 0 ? null : `That value is ${known.decided} now, and this is ${value}. Type ${tidy(known.decided + zeroAt)} here first.`
  return value >= lo && value <= hi ? null : `It is ${value} now, outside ${lo} to ${hi}. Bring it into the range first.`
}

/** Where a value is 0 for the number to stay as it is: as the value is decided, else at the origin it is counted from. */
export const zeroFor = (/** @type {number} */ now, /** @type {number|null} */ decided) => (decided === null ? 0 : tidy(now - decided))

/**
 * Bring the value of a link into a document being written: the variable, when it is new, and the
 * proposal that it is the number of today, when nobody decided it.
 * @param {object} clone  written to @param {number} now @param {Link} link @param {{unit: string, above?: number, least?: number}} kind
 * @returns {object} what the number is written as
 * @throws {Error} what `whyNotLink` says
 */
export function takeValue(clone, now, link, kind) {
  const refusal = whyNotLink(clone, now, link, kind)
  if (refusal) throw new Error(refusal)
  const { variable, isNew, domain, description } = link, zeroAt = tidy(link.zeroAt)
  if (isNew) clone.variables = [...(clone.variables ?? []), { ref: variable, unit: kind.unit, domain, ...(description ? { description } : {}) }]
  if (decidedOf(clone, variable) === null) {
    clone.decisions = [...(clone.decisions ?? []), { ref: freeRef(clone, `d_${variable}`), resolves: [variable], nominals: { [variable]: tidy(now - zeroAt) }, decidedBy: [], status: 'proposed', rationale: STOOD_NOTE }]
  }
  return written({ terms: new Map([[variable, 1]]), base: zeroAt })
}

/**
 * The number a marker stands for, to write in its place.
 * @param {any} node @param {ContextDoc} doc
 * @throws {Error} while its value is not decided
 */
export function numberOf(node, doc) {
  const number = valuesForChecks(node, doc)
  if (typeof number !== 'number') throw new Error('It has no number until its value is decided')
  return number
}

/**
 * After a number was let go: the value stays in the document, but the proposal that only said the
 * number of that day goes once nothing reads the value. It would hold the value there.
 * @param {object} clone  written to @param {string[]} mine  the variables let go of
 */
export function dropStoodProposals(clone, mine) {
  const read = new Set([...variablesReadIn(clone.specification?.layout, clone), ...variablesReadIn(clone.acceptance, clone), ...(clone.requirements ?? []).flatMap(r => r.constrains ?? [])])
  clone.decisions = (clone.decisions ?? []).filter(d => !(d.rationale === STOOD_NOTE && d.status === 'proposed' && variablesDecidedBy(d).every(v => mine.includes(v) && !read.has(v))))
}

/** @typedef {import('../types/context-file').ContextDoc} ContextDoc */
