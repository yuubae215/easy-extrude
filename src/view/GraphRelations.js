/**
 * GraphRelations — what the Graph says and offers about the one thing that is selected
 * in it (ADR-207): each of its relations as a line, with the link a press can take away.
 *
 * A node is an object together with its `Origin` (ADR-094), so the relations of both are
 * the node's. Unlike the list's rows (`RowRelations`), nothing is left out because the
 * tree already shows it: a relation that is not listed here could not be taken away.
 *
 * Pure.
 */
import { isOriginFrame } from '../domain/originFrame.js'
import { isFlangeMountedTcp, isRobotFlangeFrame } from '../domain/robotFrames.js'

/** @typedef {import('./RowRelations.js').Relations} Relations */

/** The object an `Origin` belongs to, or the thing itself. */
const thing = (byId, id) => {
  const item = byId.get(id)
  return item && isOriginFrame(item) && byId.has(item.parentId) ? item.parentId : id
}

/**
 * @param {ReadonlyMap<string, {name: string, parentId?: string|null}>} byId  the panel's items
 * @param {Relations} relations
 * @param {string} nodeId
 * @returns {Array<{key: string, text: string, linkId: string|null, on?: {id: string, name: string}}>}
 *          `linkId` null = not a link: a declaration changed in Properties, or, with `on`, what
 *          the thing stands on now
 */
export function relationsOfNode(byId, { links, supports, unmet, contested }, nodeId) {
  const name = (id) => byId.get(thing(byId, id))?.name
  const mine = (id) => thing(byId, id) === nodeId
  const out = []
  for (const { id, sourceId, targetId, semanticType } of links) {
    if (!byId.has(sourceId) || !byId.has(targetId) || mine(sourceId) === mine(targetId)) continue
    out.push({ key: id, linkId: id, text: mine(sourceId) ? `${semanticType} → ${name(targetId)}` : `${semanticType} ← ${name(sourceId)}` })
  }
  for (const { subject, of } of supports) {
    if (byId.has(of) && mine(subject)) out.push({ key: `on:${subject}:${of}`, linkId: null, text: `on ${name(of)}`, on: { id: thing(byId, of), name: name(of) } })
  }
  for (const { subject, of } of unmet) {
    if (byId.has(of) && mine(subject)) out.push({ key: `unmet:${subject}:${of}`, linkId: null, text: `said to be on ${name(of)}, but is not` })
  }
  for (const { a, b } of contested) {
    const other = mine(a) ? b : mine(b) ? a : null
    if (other && byId.has(other)) out.push({ key: `disputed:${a}:${b}`, linkId: null, text: `disputed: what rests on what, with ${name(other)}` })
  }
  return out
}

/**
 * One link in words, from its source to its target. Null once it is gone.
 * @param {ReadonlyMap<string, {name: string, parentId?: string|null}>} byId
 * @param {Relations} relations
 * @param {string|null} linkId
 */
export function linkWords(byId, { links }, linkId) {
  const link = links.find(l => l.id === linkId)
  if (!link || !byId.has(link.sourceId) || !byId.has(link.targetId)) return null
  const name = (id) => byId.get(thing(byId, id)).name
  return `${name(link.sourceId)}: ${link.semanticType} → ${name(link.targetId)}`
}

/**
 * The things the tree does not draw, because they have no partner at all. They stand
 * below it by name, so that they can be linked too. An `Origin` is its object's.
 * @template {{id: string, name: string, parentId?: string|null}} I
 * @param {ReadonlyArray<I>} items
 * @param {ReadonlyMap<string, I>} byId
 * @param {ReadonlyMap<string, string>} drawn  entity id → node id
 * @returns {Array<{item: I, label: string}>}
 */
export function looseThings(items, byId, drawn) {
  return items.filter(i => !drawn.has(i.id) && thing(byId, i.id) === i.id).map(item => {
    const holder = item.parentId != null ? byId.get(thing(byId, item.parentId)) : null
    return { item, label: holder ? `${item.name} (${holder.name})` : item.name }
  })
}

/** May `Change parent…` be offered? The menu says why where a frame looks free and is not. */
export function parentCanChange(item) {
  return item.type === 'frame' && !item.locked && !isOriginFrame(item) && !isFlangeMountedTcp(item) && !isRobotFlangeFrame(item) && item.linked.poseFrom.length === 0
}
