/**
 * linkOptions — which kinds of link can be declared between two things (ADR-038),
 * and which of them the left panel's Graph offers for two of its nodes (ADR-207).
 */
import { CoordinateFrame } from './CoordinateFrame.js'
import { Solid }           from './Solid.js'
import { AnnotatedLine }   from './AnnotatedLine.js'
import { AnnotatedRegion } from './AnnotatedRegion.js'
import { AnnotatedPoint }  from './AnnotatedPoint.js'
import { findOriginFrame } from './originFrame.js'
import { inheritsPose }    from './fixedJointFollowers.js'

/**
 * Returns the set of valid link options for a given source/target entity pair.
 * Each option carries jointType (URDF kinematic), semanticType (domain annotation),
 * and a display label. Based on ADR-038 validation table.
 *
 * @param {object|null} source
 * @param {object|null} target
 * @returns {{ jointType: string|null, semanticType: string, label: string }[]}
 */
export function linkOptions(source, target) {
  const isAnnotated = o => o instanceof AnnotatedLine || o instanceof AnnotatedRegion || o instanceof AnnotatedPoint
  const isCF = o => o instanceof CoordinateFrame

  const options = []

  // ── Kinematic (fixed joint) options ──────────────────────────────────────
  if (isCF(source) && isCF(target)) {
    options.push({ jointType: 'fixed', semanticType: 'fastened', label: 'Fixed · Fastened' })
    options.push({ jointType: 'fixed', semanticType: 'aligned',  label: 'Fixed · Aligned' })
  }
  if (isAnnotated(source) && isCF(target)) {
    options.push({ jointType: 'fixed', semanticType: 'mounts',   label: 'Fixed · Mounts' })
  }

  // ── Topological / semantic annotation options ─────────────────────────────
  if (source instanceof AnnotatedRegion) {
    options.push({ jointType: null, semanticType: 'contains',  label: 'Contains' })
  }
  if (source instanceof AnnotatedLine) {
    if (source.placeType === 'Route' && target instanceof AnnotatedPoint && target.placeType === 'Hub') {
      // Tact-time constrained route connections (deadline + speed stored in properties).
      options.push({ jointType: null, semanticType: 'connects', label: 'Tact 30 s · 1.5 m/s',  properties: { deadline: 30,  speed: 1.5 } })
      options.push({ jointType: null, semanticType: 'connects', label: 'Tact 60 s · 1.5 m/s',  properties: { deadline: 60,  speed: 1.5 } })
      options.push({ jointType: null, semanticType: 'connects', label: 'Tact 120 s · 1.5 m/s', properties: { deadline: 120, speed: 1.5 } })
    } else {
      options.push({ jointType: null, semanticType: 'connects', label: 'Connects' })
    }
  }
  if ((source instanceof AnnotatedLine || source instanceof AnnotatedRegion) && target instanceof Solid) {
    options.push({ jointType: null, semanticType: 'bounded_by', label: 'Bounded By (500mm)',   properties: { clearance: 500 } })
    options.push({ jointType: null, semanticType: 'bounded_by', label: 'Bounded By (1000mm)',  properties: { clearance: 1000 } })
    options.push({ jointType: null, semanticType: 'bounded_by', label: 'Bounded By (no gap)',  properties: { clearance: 0 } })
  }
  // Anchor → CoordinateFrame: tolerance-constrained references presets (ADR-043 Phase 4).
  if (source instanceof AnnotatedPoint && source.placeType === 'Anchor' && isCF(target)) {
    options.push({ jointType: null, semanticType: 'references', label: 'Tolerance ±1 mm',  properties: { tolerance: 1 } })
    options.push({ jointType: null, semanticType: 'references', label: 'Tolerance ±5 mm',  properties: { tolerance: 5 } })
    options.push({ jointType: null, semanticType: 'references', label: 'Tolerance ±10 mm', properties: { tolerance: 10 } })
  } else {
    options.push({ jointType: null, semanticType: 'references', label: 'References' })
  }
  options.push({ jointType: null, semanticType: 'represents', label: 'Represents' })

  return options
}

/**
 * What can be declared from one node of the Graph to another. A node is an object
 * together with its `Origin` (ADR-094), so what only frames can do is offered on the
 * object, and declared between the frames.
 *
 * A link that would move its source (`inheritsPose`) is left out, with the reason,
 * where the source already takes its position from something else, or where the target
 * moves with the source — a loop no pose can satisfy.
 *
 * @param {ReadonlyMap<string, any>} objects  the scene's entities by id
 * @param {Iterable<import('./SpatialLink.js').SpatialLink>} links
 * @param {string} sourceId
 * @param {string} targetId
 * @returns {{options: Array<{jointType: string|null, semanticType: string, label: string, properties?: object,
 *            sourceId: string, targetId: string, desc?: string}>, note: string|null}}
 */
export function nodeLinkOptions(objects, links, sourceId, targetId) {
  const ends = (id) => [objects.get(id), findOriginFrame(objects.values(), id)].filter(Boolean)
  const name = (id) => objects.get(id)?.name ?? '?'
  const moving = [...links].filter(inheritsPose)

  /** The thing at the top of `parentId`: what moves when the frame's holder moves. */
  const rootOf = (id) => {
    const seen = new Set()
    let cur = id
    while (objects.get(cur)?.parentId != null && !seen.has(cur)) { seen.add(cur); cur = objects.get(cur).parentId }
    return cur
  }
  const movesWith = (id, holder) => {
    const seen = new Set()
    const reach = (root) => {
      if (root === holder) return true
      if (seen.has(root)) return false
      seen.add(root)
      return moving.some(l => rootOf(l.sourceId) === root && reach(rootOf(l.targetId)))
    }
    return reach(rootOf(id))
  }
  const held = moving.find(l => rootOf(l.sourceId) === rootOf(sourceId))
  const blocked = held
    ? `"${name(rootOf(sourceId))}" already moves with "${name(rootOf(held.targetId))}". Disconnect that to fix it elsewhere.`
    : movesWith(targetId, rootOf(sourceId))
      ? `"${name(rootOf(targetId))}" moves with "${name(rootOf(sourceId))}", so it cannot also hold it.`
      : null

  const options = [], said = new Set()
  let refused = false
  for (const source of ends(sourceId)) for (const target of ends(targetId)) {
    for (const option of linkOptions(source, target)) {
      if (said.has(option.label)) continue
      said.add(option.label)
      if (!inheritsPose(option)) { options.push({ ...option, sourceId: source.id, targetId: target.id }); continue }
      if (blocked) { refused = true; continue }
      options.push({ ...option, sourceId: source.id, targetId: target.id,
        desc: `${name(sourceId)} then moves with ${name(targetId)}` })
    }
  }
  // What moves together is what most links are made for, so it stands first.
  options.sort((a, b) => Number(inheritsPose(b)) - Number(inheritsPose(a)))
  return { options, note: refused ? blocked : null }
}
