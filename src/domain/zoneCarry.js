/**
 * zoneCarry — what goes along when a zone is moved (ADR-170 S5).
 *
 * A zone is where its members are, so moving it moves them: what belongs to it, what stands
 * on that, and so on up. A member moved by itself leaves the zone where it is, and what stands
 * on it too: only a zone carries, unless the person says that the moved thing does (S6).
 *
 * What takes its place from something else (a fixed joint, a `mounts`, a body placed from a
 * frame) is reached through but not in the answer: its holder brings it, and moving it a second
 * time would be a second writer of its pose. When its holder stays, it stays.
 *
 * Pure (no THREE, no DOM).
 * @module domain/zoneCarry
 */
import { inheritsPose } from './fixedJointFollowers.js'

/**
 * @param {{objects: Iterable<{id: string, parentId?: string|null, isZone: boolean, carries?: boolean, placedOn?: string|null}>,
 *          links: Iterable<{sourceId: string, targetId: string, jointType?: string|null, semanticType?: string|null}>,
 *          resting: Iterable<{subject: string, of: string}>,
 *          movedIds: Iterable<string>}} p  `placedOn`: the frame a body is placed from (ADR-231);
 *        `carries`: a zone does, and a moved thing the person said takes along what stands on it (S6);
 *        `resting`: what stands on what now (`SceneService.restingPairs`)
 * @returns {Set<string>} what goes along, without `movedIds`
 */
export function carriedByZones({ objects, links, resting, movedIds }) {
  const byId = new Map([...objects].map(o => [o.id, o]))
  /** The thing a frame is part of, or itself. */
  const top = (id) => {
    let cur = id
    for (const seen = new Set(); byId.get(cur)?.parentId != null && byId.has(byId.get(cur).parentId) && !seen.has(cur);) { seen.add(cur); cur = byId.get(cur).parentId }
    return cur
  }
  /** @type {Map<string, string[]>} holder → what moves with it, once it is being carried */
  const along = new Map()
  const add = (from, to) => { if (from !== to && byId.has(from) && byId.has(to)) along.set(from, [...(along.get(from) ?? []), to]) }
  const held = new Set()
  const hold = (source, target) => { add(top(target), top(source)); if (top(source) !== top(target)) held.add(top(source)) }
  for (const link of links) {
    if (inheritsPose(link)) hold(link.sourceId, link.targetId)
    // Belonging is the thing's own; a part of it that is named pulls nothing.
    else if (link.semanticType === 'contains' && byId.get(link.sourceId)?.isZone && top(link.targetId) === link.targetId) add(link.sourceId, link.targetId)
  }
  for (const o of byId.values()) if (o.placedOn != null) hold(o.id, o.placedOn)
  for (const { subject, of } of resting) add(top(of), top(subject))

  const moved = new Set(movedIds)
  const reached = new Set([...moved].filter(id => byId.get(id)?.carries ?? byId.get(id)?.isZone))
  // A held thing is reached only through its holder: declared to belong, it does not go by itself.
  const holders = new Map()
  for (const link of links) if (inheritsPose(link)) holders.set(top(link.sourceId), top(link.targetId))
  for (const o of byId.values()) if (o.placedOn != null) holders.set(o.id, top(o.placedOn))
  for (const id of reached) {
    for (const next of along.get(id) ?? []) if (!held.has(next) || holders.get(next) === id) reached.add(next)
  }
  return new Set([...reached].filter(id => !moved.has(id) && !held.has(id)))
}
