/**
 * PlaceTrial: things of the layout that somebody allows to be moved, and how far (ADR-269).
 *
 * Each allowed way becomes a value of the document, 0 where the thing stands now, so that everything that tries values
 * tries places too, and a person can slide them afterwards. What moves keeps its room: for every other thing it could
 * come near to, the check `gap_between` is added. What stands on something stays on it, and goes along only when it
 * hangs from it or is named with it: the layout would otherwise be left with a tray in the air.
 *
 * Pure: a new document, sharing what did not change.
 *
 * @typedef {'x'|'y'|'z'} Axis
 * @typedef {{things: string[], x?: number[], y?: number[], z?: number[]}} Move  refs that go together, and from where to where along each axis, mm from where they stand
 * @typedef {{min: number[], max: number[]}} Box  in the world
 */
import { addCheck } from './DocBuilder.js'
import { EQUIPMENT_KIND, kindOf } from './Equipment.js'
import { layoutForChecks, markerOf, undecidedVariableIn } from './LayoutReferences.js'
import { freeValueName, goingWith, sumOf } from './NumberValue.js'
import { sensingCheckFor } from './SensingCheckOffers.js'
import { layoutWorldPose } from '../domain/lookPlace.js'
import { carriesSource, framesAndBodies, withWhatHangs } from '../domain/placedOnFrame.js'
import { isRobotBaseFrame as isBase } from '../domain/robotFrames.js'
import { rotateVec3 } from '../domain/rotateVec3.js'

/** Room that stays beside what is moved, mm; less only where there is less today. */
export const ROOM = 10
const AXES = /** @type {const} */ (['x', 'y', 'z'])
/** Nearer than this, two faces touch, mm. */
const TOUCH = 1

const entitiesOf = (/** @type {ContextDoc} */ doc) => doc.specification?.layout?.entities ?? []
/** What can be named: a body, a camera, or a robot. A point on something goes with that thing. */
const canMove = (/** @type {any} */ e) => e.type === 'Solid' || [EQUIPMENT_KIND.ARM, EQUIPMENT_KIND.CAMERA].includes(/** @type {any} */ (kindOf(e)))
const nameOf = (/** @type {any} */ e) => e.name ?? e.ref

/** The room a thing takes in the world; a robot is the point it stands on. Null = no place, or none that stays. @returns {Box|null} */
function boxOf(/** @type {Map<string, any>} */ byRef, /** @type {any} */ e) {
  if (e.type !== 'Solid' && !isBase(e)) return null
  // A robot hangs on nothing here but its own frame: to the walk up the frames it is where an arm begins.
  const at = layoutWorldPose(byRef, isBase(e) ? { ...e, robotRole: undefined } : e), d = e.type === 'Solid' ? e.dimensions : { x: 0, y: 0, z: 0 }
  if (!('pose' in at) || !AXES.every(a => Number.isFinite(d?.[a]) && Number.isFinite(at.pose.position[a]))) return null
  const { position: p, rotation } = at.pose
  const corners = [0, 1, 2, 3, 4, 5, 6, 7].map(n => rotateVec3({ x: (n & 4 ? 1 : -1) * d.x / 2, y: (n & 2 ? 1 : -1) * d.y / 2, z: (n & 1 ? 1 : -1) * d.z / 2 }, rotation))
  return { min: AXES.map(a => p[a] + Math.min(...corners.map(c => c[a]))), max: AXES.map(a => p[a] + Math.max(...corners.map(c => c[a]))) }
}

const apart = (/** @type {Box} */ a, /** @type {Box} */ b) => Math.max(...[0, 1, 2].map(i => Math.max(a.min[i] - b.max[i], b.min[i] - a.max[i])))
const overFootprint = (/** @type {Box} */ a, /** @type {Box} */ b) => [0, 1].every(i => a.min[i] < b.max[i] + TOUCH && b.min[i] < a.max[i] + TOUCH)
/** Does `a` stand on `b`, or in it? */
function standsOn(/** @type {Box} */ a, /** @type {Box} */ b, /** @type {any} */ on) {
  if (!overFootprint(a, b)) return false
  const inside = on.innerDimensions && [0, 1].every(i => a.min[i] > b.min[i] && a.max[i] < b.max[i]) && a.min[2] > b.min[2] && a.min[2] < b.max[2]
  return Math.abs(a.min[2] - b.max[2]) <= TOUCH || !!inside
}

/** The layout's things with their boxes, and what each stands on that it does not hang from. */
function read(/** @type {ContextDoc} */ doc) {
  const layout = /** @type {any} */ (layoutForChecks(doc)), world = new Map(layout?.entities?.map((/** @type {any} */ e) => [e.ref, e]))
  const things = entitiesOf(doc).filter(canMove).map(e => ({ e, box: boxOf(world, world.get(e.ref)) }))
  const onWhat = (/** @type {any} */ t) => (t.box ? things.filter(o => o !== t && o.box && o.e.type === 'Solid' && standsOn(t.box, o.box, o.e)) : [])
  return { things, onWhat }
}

/**
 * What can be named, for whoever asks a person which of it may move.
 * @returns {{ref: string, name: string, standsOn?: string[]}[]}
 */
export function movableThings(/** @type {ContextDoc} */ doc) {
  const { things, onWhat } = read(doc)
  return things.map(t => { const on = onWhat(t).map(o => o.e.ref); return { ref: t.e.ref, name: nameOf(t.e), ...(on.length ? { standsOn: on } : {}) } })
}

/** Which way an entity goes when its own x, y or z grows, in the world; null where it hangs on the arm. */
function wayOf(/** @type {any[]} */ entities, /** @type {ContextDoc} */ doc, /** @type {any} */ e, /** @type {Axis} */ axis) {
  const unit = { x: 0, y: 0, z: 0, [axis]: 1 }
  if (!e.parentRef) return unit
  // The layout for the checks says bodies in the world already, so the place it is measured from is asked of a point put there.
  const probe = { ref: '·', type: 'CoordinateFrame', parentRef: e.parentRef, position: { x: 0, y: 0, z: 0 } }
  const world = /** @type {any} */ (layoutForChecks({ ...doc, specification: { ...doc.specification, layout: { ...doc.specification.layout, entities: [...entities, probe] } } })).entities
  const byRef = framesAndBodies(world)
  const at = layoutWorldPose(byRef, byRef.get('·'))
  return 'pose' in at ? rotateVec3(unit, at.pose.rotation) : null
}

const plus = (/** @type {any} */ node, /** @type {string} */ v) => {
  if (sumOf(node ?? 0)) return goingWith(node ?? 0, v, 1, 0)
  const marker = /** @type {string} */ (markerOf(node))
  return { $expr: `${marker === '$expr' ? `(${node.$expr})` : node[marker]} + ${v}` }
}

/**
 * @param {ContextDoc} doc @param {Move[]} moves
 * @param {string} by  what marks whose words the reasons are
 * @returns {{doc: ContextDoc, places: string[], narrowed: string[], keepsRoomTo: string[], touching: string[]}}
 *   `places`: the new values; `narrowed`: where a range was cut, and by what; `keepsRoomTo`: the added checks; `touching`: pairs that touch today, so that no room is asked
 * @throws {Error} when something that is asked for makes no sense, in words
 */
export function withPlaces(doc, moves, by) {
  const entities = entitiesOf(doc), { things, onWhat } = read(doc), of = new Map(things.map(t => [t.e.ref, t]))
  const joints = (/** @type {any} */ (doc.specification?.layout)?.constraints ?? []).filter(carriesSource)
  let next = doc
  const narrowed = /** @type {string[]} */ ([]), groups = /** @type {{all: Set<string>, sweep: {way: any, from: number, to: number}[]}[]} */ ([]), added = /** @type {any[]} */ ([]), named = new Set()

  for (const { things: refs, ...along } of moves) {
    for (const ref of refs) {
      const t = of.get(ref)
      if (!t) throw new Error(`"${ref}" is nothing that can be moved here. There is ${things.map(x => x.e.ref).join(', ')}.`)
      if (named.has(ref)) throw new Error(`"${ref}" is named twice.`)
      named.add(ref)
      if (undecidedVariableIn(/** @type {any} */ (layoutForChecks(doc)).entities.find((/** @type {any} */ e) => e.ref === ref)?.position)) throw new Error(`Where ${nameOf(t.e)} stands is not decided yet.`)
      if (joints.some(j => j.source === ref || entities.find(e => e.ref === j.source)?.parentRef === ref)) throw new Error(`${nameOf(t.e)} is carried by a joint: move what carries it.`)
    }
    const all = withWhatHangs(entities, refs, joints), roots = refs.filter(ref => !refs.some(other => other !== ref && withWhatHangs(entities, [other], joints).has(ref)))
    for (const t of things) {
      const on = !all.has(t.e.ref) && onWhat(t).find(o => all.has(o.e.ref))
      if (on) throw new Error(`${nameOf(t.e)} stands on ${nameOf(on.e)} and would be left behind: name both, ["${on.e.ref}", "${t.e.ref}"].`)
    }
    const axes = AXES.filter(a => along[a])
    if (axes.length === 0) throw new Error(`Say how far ${refs.join(', ')} may go: x, y or z.`)
    const sweep = axes.map(axis => {
      let [from, to] = /** @type {number[]} */ (along[axis])
      if (!(from <= 0 && to >= 0 && from < to)) throw new Error(`${refs.join(', ')}: ${axis} goes from 0 or less to 0 or more, for 0 is where it stands (got ${from} to ${to}).`)
      const ways = roots.map(ref => wayOf(entities, doc, entities.find(e => e.ref === ref), axis)), [way] = ways
      if (ways.some(w => AXES.some(a => Math.abs((w?.[a] ?? 9) - (way?.[a] ?? 9)) > 1e-6))) throw new Error(`${refs.join(' and ')} are measured from things that are turned another way: along ${axis} they would come apart. Move them one by one.`)
      for (const ref of way ? all : []) {
        const t = of.get(ref), under = t ? onWhat(t).filter(o => !all.has(o.e.ref)) : []
        if (!t?.box) continue
        if (Math.abs(way.z) > 1e-6 && (under.length || (t.e.type === 'Solid' && roots.includes(ref) && t.box.min[2] <= TOUCH))) throw new Error(`${nameOf(t.e)} stands on ${under.length ? nameOf(under[0].e) : 'the floor'}: it does not go up or down.`)
        if (under.length === 0) continue
        // It stays on what it stands on. What hangs over today may not hang over more.
        const on = under[0].box, was = [from, to]
        for (const [i, a] of /** @type {[number, 'x'|'y'][]} */ ([[0, 'x'], [1, 'y']])) {
          const w = way[a]
          if (Math.abs(w) < 1e-6) continue
          const ends = [Math.min(0, on.min[i] - t.box.min[i]) / w, Math.max(0, on.max[i] - t.box.max[i]) / w].sort((p, q) => p - q)
          from = Math.max(from, ends[0]); to = Math.min(to, ends[1])
        }
        if (from !== was[0] || to !== was[1]) narrowed.push(`${nameOf(t.e)} along ${axis}: ${Math.ceil(from)} to ${Math.floor(to)} mm, to stay on ${nameOf(under[0].e)}`)
      }
      from = Math.ceil(from) + 0; to = Math.floor(to) + 0
      if (!(to > from)) throw new Error(`${refs.join(', ')} cannot move along ${axis}: ${narrowed.at(-1)}.`)
      const ref = freeValueName({ ...next, variables: [...(next.variables ?? []), ...added] }, `move_${roots[0]}`, axis)
      added.push({ ref, unit: 'mm', domain: [from, to], description: `How far ${refs.map(r => nameOf(of.get(r).e)).join(' and ')} is moved along ${axis}; 0 is where it stood` })
      next = { ...next, specification: { ...next.specification, layout: { ...next.specification.layout, entities: entitiesOf(next).map(e => (roots.includes(e.ref) ? { ...e, position: { ...e.position, [axis]: plus(e.position?.[axis], ref) } } : e)) } } }
      return { way, from, to }
    })
    groups.push({ all, sweep })
  }

  const places = added.map(v => v.ref)
  const free = freeValueName(next, 'places', 'd').replace(/^v_/, 'd_')
  next = { ...next, variables: [...(next.variables ?? []), ...added],
    decisions: [...(next.decisions ?? []), { ref: free, resolves: places, nominals: Object.fromEntries(places.map(v => [v, 0])), decidedBy: [], status: /** @type {const} */ ('proposed'), rationale: `${by}0 is where each thing stood.` }] }

  // Who could come near to whom, each anywhere in its range.
  const swept = (/** @type {any} */ t) => {
    const box = { min: [...t.box.min], max: [...t.box.max] }
    for (const g of groups.filter(x => x.all.has(t.e.ref))) for (const { way, from, to } of g.sweep) if (way) AXES.forEach((a, i) => { box.min[i] += Math.min(way[a] * from, way[a] * to); box.max[i] += Math.max(way[a] * from, way[a] * to) })
    return box
  }
  const bodies = things.filter(t => t.e.type === 'Solid' && t.box), touching = /** @type {string[]} */ ([]), before = new Set((next.acceptance ?? []).map(c => c.ref))
  const moversOf = (/** @type {string} */ ref) => groups.filter(g => g.all.has(ref))
  bodies.forEach((a, i) => bodies.slice(i + 1).forEach(b => {
    const [ga, gb] = [a, b].map(t => moversOf(t.e.ref))
    if (ga.length + gb.length === 0 || (ga.length === gb.length && ga.every(g => gb.includes(g)))) return   // neither moves, or both alike
    if (apart(swept(a), swept(b)) >= ROOM) return
    const now = apart(a.box, b.box)
    if (now <= 0) { if (!onWhat(a).includes(b) && !onWhat(b).includes(a)) touching.push(`${nameOf(a.e)} and ${nameOf(b.e)}`); return }
    if ((next.acceptance ?? []).some(c => c.predicate?.kind === 'gap_between' && [c.predicate.other, c.predicate.target].every(r => r === a.e.ref || r === b.e.ref))) return
    const check = sensingCheckFor('gap_between', a.e.ref, b.e.ref)
    next = addCheck(next, { ref: check.ref, predicate: { ...check.predicate, gap: Math.max(TOUCH, Math.min(ROOM, Math.floor(now))) } })
  }))
  return { doc: next, places, narrowed, touching, keepsRoomTo: (next.acceptance ?? []).map(c => c.ref).filter(ref => !before.has(ref)) }
}

/** @typedef {import('../types/context-file').ContextDoc} ContextDoc */
