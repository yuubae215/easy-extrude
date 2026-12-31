/**
 * UnknownFields — the names in a requirements file that this app does not know.
 *
 * A misspelt name, or one a newer version writes under the same version number, used to be
 * opened without a word (原則 #11). Which names there are is the schema's to say: the table
 * `documentFields.json` is made from it, so there is no second list to keep.
 *
 * This refuses nothing: a file from a newer version still opens, and says what was not read.
 *
 * Pure: no I/O, no DOM.
 * @module context/UnknownFields
 */
import fields from './documentFields.json' with { type: 'json' }

/** @type {any} */
const DOCUMENT_FIELDS = fields

/** What JSON calls the kind of `value`. */
const kindOf = value => value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value

/** Can `value` be what `node` describes, as far as its kind and its fixed words tell? */
function fits(node, value) {
  const at = node.$ref ? DOCUMENT_FIELDS.$defs[node.$ref] : node
  const types = at.type === undefined ? null : [at.type].flat().map(t => t === 'integer' ? 'number' : t)
  if (types && !types.includes(kindOf(value))) return false
  return kindOf(value) !== 'object' || Object.entries(at.properties ?? {}).every(([key, { enum: words }]) =>
    !words || value[key] === undefined || words.includes(value[key]))
}

/** An entry of a list is named by its `ref` where it has one. */
const entryName = (entry, i) => typeof entry?.ref === 'string' ? entry.ref : i

function walk(node, value, path) {
  if (node.$ref) return walk(DOCUMENT_FIELDS.$defs[node.$ref], value, path)
  if (value === null || typeof value !== 'object') return []
  const found = []
  if (node.oneOf) {
    // The form the value is nearest to: one it fits, with the fewest strange names.
    const fitting = node.oneOf.filter(form => fits(form, value))
    const answers = (fitting.length > 0 ? fitting : node.oneOf).map(form => walk(form, value, path))
    found.push(...answers.reduce((a, b) => b.length < a.length ? b : a))
  }
  if (Array.isArray(value)) {
    if (node.items) value.forEach((entry, i) => found.push(...walk(node.items, entry, [...path, entryName(entry, i)])))
    return found
  }
  for (const [key, inner] of Object.entries(value)) {
    const known = node.properties && Object.hasOwn(node.properties, key) ? node.properties[key] : null
    if (known) found.push(...walk(known, inner, [...path, key]))
    else if (node.closed) found.push([...path, key].join('.'))
    else if (node.values) found.push(...walk(node.values, inner, [...path, key]))
  }
  return found
}

/**
 * The names in `doc` that no version of the document this app reads has, each with where it is:
 * `requirements.r_near.wieght`.
 * @param {object} doc  a requirements file, or the document of one
 * @returns {string[]}
 */
export const unknownFields = (doc) => walk(DOCUMENT_FIELDS, doc, [])

/**
 * What to tell a person who opened a file that was not read whole, or null when it was.
 * @param {{unknown?: string[], skipped?: number}} read
 * @returns {string|null}
 */
export function notReadWhole({ unknown = [], skipped = 0 }) {
  const said = []
  if (unknown.length > 0) {
    const more = unknown.length > 3 ? ` and ${unknown.length - 3} more` : ''
    said.push(`names this version does not know: ${unknown.slice(0, 3).join(', ')}${more}`)
  }
  if (skipped > 0) said.push(`${skipped} ${skipped === 1 ? 'thing' : 'things'} that could not be shown`)
  return said.length === 0 ? null : `Opened, but not all of it was read — ${said.join('; ')}. A name may be misspelt, or the file is from a newer version.`
}
