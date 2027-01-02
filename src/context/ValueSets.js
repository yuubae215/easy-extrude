/**
 * ValueSets — sets of values kept to be compared (ADR-218): `valueSets[]` of the document.
 *
 * A set is what somebody wants to come back to. It decides nothing: no marker of the layout
 * reads it, and what it answers is asked anew each time, so no answer is written with it.
 * A `Proposal` is another thing: one change with a before and an after, that ends approved
 * or rejected. A set has neither; one is looked at as often as another.
 *
 * Pure: a new document each time, sharing everything it did not change (`asksTheSame`).
 */

/** @typedef {Record<string, number>} Values  by variable ref */
/** @typedef {{ref: string, values: Values, by?: string, note?: string}} ValueSet */

const REF = /^set_([1-9]\d*)$/

/** The set's number; 0 for a ref that is none. */
const numberOf = (ref) => Number(REF.exec(ref)?.[1] ?? 0)

/** `set_1` is A, `set_26` is Z, `set_27` is AA: the name stays with the set when another is removed. */
export function setLabel(ref) {
  let label = ''
  for (let n = numberOf(ref); n > 0; n = Math.floor((n - 1) / 26)) label = String.fromCharCode(65 + (n - 1) % 26) + label
  return label
}

/** @param {Values} a @param {Values} b */
export const sameValues = (a, b) => Object.keys({ ...a, ...b }).every(ref => a[ref] === b[ref])

/**
 * Keep these values as a set of their own.
 * @param {ContextDoc} doc @param {Values} values
 * @param {string|null} [by]  who keeps them; left out when nobody is known to act, never guessed
 * @param {string} [note]
 */
export function keepValues(doc, values, by = null, note = '') {
  const sets = doc.valueSets ?? []
  const ref = `set_${Math.max(0, ...sets.map(s => numberOf(s.ref))) + 1}`
  return { ...doc, valueSets: [...sets, { ref, values: { ...values }, ...(by ? { by } : {}), ...(note ? { note } : {}) }] }
}

/** @param {ContextDoc} doc @param {string} ref */
export const removeValueSet = (doc, ref) => withSets(doc, (doc.valueSets ?? []).filter(s => s.ref !== ref))

/** @param {ContextDoc} doc @param {string} ref @param {string} note  empty = none */
export function noteValueSet(doc, ref, note) {
  return withSets(doc, (doc.valueSets ?? []).map(s => {
    if (s.ref !== ref) return s
    const { note: _, ...rest } = s
    return note.trim() ? { ...rest, note: note.trim() } : rest
  }))
}

/** A variable left the document: its value leaves the sets, and a set of nothing else goes with it. */
export function withoutVariable(/** @type {ContextDoc} */ doc, variable) {
  if (!doc.valueSets) return doc
  const left = doc.valueSets.map(s => ({ ...s, values: Object.fromEntries(Object.entries(s.values).filter(([ref]) => ref !== variable)) }))
  return withSets(doc, left.filter(s => Object.keys(s.values).length > 0))
}

function withSets(/** @type {ContextDoc} */ doc, sets) {
  const { valueSets: _, ...rest } = doc
  return sets.length ? { ...rest, valueSets: sets } : rest
}

/** What no answer depends on: the kept sets, and the order plans are listed in (ADR-273). */
const NO_ANSWER = Object.freeze(['valueSets', 'planOrder'])

/**
 * Do these documents ask the same of the same values? Then the answers at hand still hold.
 * By identity: an edit that copied what it did not change is asked again, which is only slower.
 */
export const asksTheSame = (a, b) => Object.keys({ ...a, ...b }).every(key => NO_ANSWER.includes(key) || a[key] === b[key])

/**
 * R17 — the shape of `valueSets[]` against the document.
 * @param {ContextDoc} ctx
 * @returns {string[]}
 */
export function valueSetIssues(ctx) {
  const variables = new Set((ctx.variables ?? []).map(v => v?.ref)), actors = new Set((ctx.actors ?? []).map(a => a?.ref))
  const seen = new Set(), errors = []
  for (const set of ctx.valueSets ?? []) {
    const where = `valueSets: "${set?.ref}"`
    if (!REF.test(set?.ref)) errors.push(`${where}: ref must be "set_" and a number from 1`)
    if (seen.has(set?.ref)) errors.push(`${where} is there more than once`)
    seen.add(set?.ref)
    const values = Object.entries(set?.values ?? {})
    if (values.length === 0) errors.push(`${where} holds no value`)
    for (const [ref, value] of values) {
      if (!variables.has(ref)) errors.push(`${where}: "${ref}" does not reference any variable in variables[]`)
      if (!Number.isFinite(value)) errors.push(`${where}: the value of "${ref}" is not a number`)
    }
    if (set?.by !== undefined && !actors.has(set.by)) errors.push(`${where}: by "${set.by}" is not an actor of the document`)
  }
  return errors
}

/** @typedef {import('../types/context-file').ContextDoc} ContextDoc */
