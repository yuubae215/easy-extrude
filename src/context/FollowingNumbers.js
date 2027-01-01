/**
 * FollowingNumbers — the numbers a tried value decides without anybody choosing them (ADR-227 D1):
 * the finger is the hand less its housing, so it has no slider, and moving the hand moves it.
 *
 * One per `$expr` of the layout and of the checks' own numbers that reads a value on the bar. A
 * number that IS the value (`$variable`) is not one: it is on the slider already. A requirement's
 * number is not one either: it is on its answer. And where the middle of a body goes so that its side
 * stays (ADR-240), with what is on the body, is how the size is drawn, and says nothing by itself.
 *
 * Pure (PHILOSOPHY #3).
 */

import { markerOf, navigate, valuesForChecks, predicateForChecks, variablesReadIn } from './LayoutReferences.js'
import { withValues } from './ManyTrial.js'

/** What a place in an entity or a check is called. A path without a row is named by itself. */
const PLACE = Object.freeze({
  'hand.fingers.length': 'finger length', 'hand.maxOpening': 'opening', 'hand.body.length': 'housing length',
  'hand.body.size.0': 'housing width', 'hand.body.size.1': 'housing depth', 'hand.body.size.2': 'housing length',
  'innerDimensions.x': 'inside width', 'innerDimensions.y': 'inside depth', 'innerDimensions.z': 'inside height',
  gripDepth: 'grip depth', lookDistance: 'picture distance', preGraspDistance: 'straight way in',
})

/**
 * @typedef {{id: string, of: string[], owner: string, place: string, formula: string, value: number|null}} FollowingNumber
 *   `of` — the values it reads; `owner` — the thing or the check it belongs to; `value` null = it comes to no number
 */

/** Every `$expr` under a node, with the way to it. @returns {Generator<{path: string[], formula: string}>} */
function* formulasIn(node, path = []) {
  if (markerOf(node)) { if ('$expr' in node) yield { path, formula: node.$expr }; return }
  if (node === null || typeof node !== 'object') return
  for (const [key, below] of Object.entries(node)) yield* formulasIn(below, [...path, key])
}

/**
 * @param {ContextDoc} doc
 * @param {import('./ManyTrial.js').Values} values  one for every knob
 * @returns {FollowingNumber[]}  in the document's order
 */
export function followingNumbers(doc, values) {
  const tried = withValues(doc, values)
  const rowsOf = (/** @type {string} */ kind, /** @type {{ref: string, name?: string}} */ { ref, name }, /** @type {any} */ written, /** @type {any} */ read) => [...formulasIn(written)].flatMap(({ path, formula }) => {
    const of = [...variablesReadIn(navigate(written, path), doc)].filter(v => v in values)
    if (of.length === 0 || (kind === 'thing' && keepsASide(path, formula, of))) return []
    const place = path.join('.'), value = navigate(read, path)
    return [{ id: `${kind} ${ref} ${place}`, of, owner: name ?? ref, place: PLACE[place] ?? place.replace(/^position\./, '').replace(/^rotation\.turns.*/, 'turned by'), formula, value: Number.isFinite(value) ? value : null }]
  })
  const sizes = variablesReadIn((doc.specification?.layout?.entities ?? []).map(e => e.dimensions ?? null), doc)
  const keepsASide = (path, formula, of) => /^(position|translation|frames)$/.test(path[0]) && /^\w+ \* -?[\d.]+( [+-] \w+ \* [\d.]+)*( [+-] [\d.]+)?$/.test(formula) && of.every(v => sizes.has(v))
  const entities = doc.specification?.layout?.entities ?? [], read = valuesForChecks(tried.specification?.layout, tried)?.entities ?? []
  return [
    ...entities.flatMap((e, i) => rowsOf('thing', e, e, read[i])),
    ...(doc.acceptance ?? []).flatMap(c => rowsOf('check', c, c.predicate, predicateForChecks(c.predicate, tried))),
  ]
}

/** @typedef {import('../types/context-file').ContextDoc} ContextDoc */
