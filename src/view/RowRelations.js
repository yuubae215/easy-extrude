/**
 * RowRelations — what each row of the left panel says about its partners, in
 * words: what it rests on, and what it is linked to (ADR-205).
 *
 * The rows' nesting already says what moves together, so a link that put the row
 * under its partner is not said again. Everything else a person declared is:
 * a support (`domain/support.js`), a pair whose declarations disagree, and every
 * other link, at both of its ends.
 *
 * An object and its `Origin` are one thing to a reader, so a relation at the
 * `Origin` is written on the object's row, which is in sight while closed.
 *
 * Pure. Names are read from the rows, so a rename needs no refresh, and an end
 * that has no row (deleted) says nothing.
 */
import { isOriginFrame } from '../domain/originFrame.js'

/**
 * @typedef {{links: ReadonlyArray<{id: string, sourceId: string, targetId: string, semanticType: string,
 *                                  jointType: string|null, posed: boolean}>,
 *            supports: ReadonlyArray<{subject: string, of: string}>,
 *            contested: ReadonlyArray<{a: string, b: string}>}} Relations
 *          `posed`: the source takes its position from the target (`inheritsPose`)
 */

/** Nothing declared. @type {Relations} */
export const NO_RELATIONS = Object.freeze({ links: Object.freeze([]), supports: Object.freeze([]), contested: Object.freeze([]) })

/** Lines a row shows before the rest is counted; the tooltip and the menu have all. */
export const RELATION_LINES = 2

/**
 * @template {{key: string, item: any, depth: number, robot: boolean}} R
 * @param {ReadonlyArray<R>} rows  `outlinerRows`, unfolded
 * @param {Relations} relations
 * @returns {Array<R & {relations: string[]}>}
 */
export function withRelations(rows, { links, supports, contested }) {
  const byId = new Map()      // entity id → { item, above: ids of the rows it sits under }
  const said = new Map()      // entity id → lines
  const path = []
  for (const { item, depth, robot } of rows) {
    path.length = depth
    path[depth] = item.id
    if (!robot) { byId.set(item.id, { item, above: new Set(path.slice(0, depth)) }); said.set(item.id, []) }
  }
  const thing = (id) => {
    const { item } = byId.get(id)
    return isOriginFrame(item) && byId.has(item.parentId) ? item.parentId : id
  }
  /** Both ends as the rows that speak for them; null when the nesting says it or an end is gone. */
  const ends = (a, b, nestable) => {
    if (!byId.has(a) || !byId.has(b)) return null
    if (nestable && byId.get(a).above.has(b)) return null
    const [from, to] = [thing(a), thing(b)]
    return from === to ? [a, b] : [from, to]
  }
  const name = (id) => byId.get(id).item.name
  const say = (id, line) => { if (!said.get(id).includes(line)) said.get(id).push(line) }

  for (const { subject, of } of supports) {
    const at = ends(subject, of, true)
    if (at) say(at[0], `resting on ${name(at[1])}`)
  }
  for (const { a, b } of contested) {
    const at = ends(a, b, false)
    if (!at) continue
    say(at[0], `disputed: what rests on what, with ${name(at[1])}`)
    say(at[1], `disputed: what rests on what, with ${name(at[0])}`)
  }
  for (const { sourceId, targetId, semanticType, posed } of links) {
    const at = ends(sourceId, targetId, posed)
    if (!at) continue
    say(at[0], `${semanticType} → ${name(at[1])}`)
    say(at[1], `${semanticType} ← ${name(at[0])}`)
  }
  return rows.map(row => ({ ...row, relations: row.robot ? [] : said.get(row.item.id) }))
}

/**
 * The lines a row shows: all of them, or the first and how many more there are.
 * @param {ReadonlyArray<string>} relations
 */
export function relationLines(relations) {
  if (relations.length <= RELATION_LINES) return [...relations]
  const kept = relations.slice(0, RELATION_LINES - 1)
  return [...kept, `+${relations.length - kept.length} more`]
}
