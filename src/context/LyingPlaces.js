/**
 * LyingPlaces: where the part may be when the robot comes for it (ADR-229). One drawn part stands
 * for all of them only if they all lie as it does; how they lie is said on the thing that holds
 * them (`flowNode.arrangement`, ADR-181):
 *
 *   arranged   in rows from the drawn one, `gap` apart;
 *   scattered  loose in one layer, `count` of them;
 *   bulk       `count` of them in a heap, on each other and leaning.
 *
 * All of them are there at once, the drawn one the first: what stands in the way of taking one is
 * mostly the others. Loose ones lie as `partPile` lays them, the same for the same count and seed.
 *
 * Pure. Millimetres; the outline is told in the frame of the tray.
 *
 * @module context/LyingPlaces
 */

import { FLOW_NODE_ARRANGEMENT } from '../domain/flowNode.js'
import { pileOf } from '../robotics/partPile.js'
import { FIRST_SEED } from '../robotics/lots.js'
import { quatMul, rotateVec3 } from '../domain/rotateVec3.js'

/** What one of the others in the tray is called where a check names what is touched. */
export const NEXT_PART = 'another part'
export const isNextPart = (/** @type {string|null|undefined} */ ref) => !!ref?.startsWith(NEXT_PART)
/** More than so many are not asked about: each is a whole carrying to look for. */
export const MOST_PARTS = 60
/** The arrangements a pick is asked over. `stacked` is not one: layers come off in an order, which nothing here knows. */
export const ASKED_ARRANGEMENTS = Object.freeze([FLOW_NODE_ARRANGEMENT.ARRANGED, FLOW_NODE_ARRANGEMENT.SCATTERED, FLOW_NODE_ARRANGEMENT.BULK])

const IDENTITY = Object.freeze({ x: 0, y: 0, z: 0, w: 1 })
const conj = (q) => ({ x: -q.x, y: -q.y, z: -q.z, w: q.w })
const add = (a, b) => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z })
const less = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z })

/**
 * The tray the drawn part lies in, or null.
 * @param {object|null|undefined} layout  resolved @param {string} targetRef
 */
export function holderOf(layout, targetRef) {
  const part = layout?.entities?.find(e => e.ref === targetRef)
  if (!Number.isFinite(part?.position?.x)) return null
  return layout.entities.find(e => {
    if (!e.innerDimensions || !Number.isFinite(e.position?.x)) return false
    const p = rotateVec3(less(part.position, e.position), conj(e.rotation ?? IDENTITY))
    return ['x', 'y', 'z'].every(a => Math.abs(p[a]) <= e.dimensions[a] / 2)
  }) ?? null
}

/** What a part covers seen from above, and how high it reaches, in the frame of the tray. */
function seenFromAbove(size, { position: p, rotation }) {
  const corners = [-1, 1].flatMap(x => [-1, 1].flatMap(y => [-1, 1].map(z => add(p, rotateVec3({ x: x * size.x / 2, y: y * size.y / 2, z: z * size.z / 2 }, rotation)))))
  return { outline: hullOf(corners), top: Math.max(...corners.map(c => c.z)) }
}

/** The corners round these points, in order (Andrew's monotone chain). */
function hullOf(points) {
  const sorted = points.map(({ x, y }) => ({ x, y })).sort((a, b) => a.x - b.x || a.y - b.y)
  const half = (all) => all.reduce((/** @type {{x: number, y: number}[]} */ hull, p) => {
    const turnsRight = () => { const [a, b] = hull.slice(-2); return (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x) <= 1e-6 }
    while (hull.length > 1 && turnsRight()) hull.pop()
    return [...hull, p]
  }, [])
  return [half(sorted), half(sorted.toReversed())].flatMap(h => h.slice(0, -1))
}

/**
 * @typedef {{outline: {x: number, y: number}[], top: number, stand: {position: object, rotation: object}}} LyingPlace
 *   `outline` seen from above and `top`, its highest point: in the frame of the tray; `stand`: the part's middle, in the world
 */

/** @typedef {'left'|'right'|'top'|'bottom'} Side */
/** On which side of the tray, as the picture of it shows it (X to the right, Y up), something stands. @param {object} holder @param {{x: number, y: number, z: number}} point  in the world @returns {Side} */
export function sideOf(holder, point) {
  const p = rotateVec3(less(point, holder.position), conj(holder.rotation ?? IDENTITY))
  return Math.abs(p.x) / holder.dimensions.x >= Math.abs(p.y) / holder.dimensions.y ? (p.x < 0 ? 'left' : 'right') : (p.y < 0 ? 'bottom' : 'top')
}

/** Which of the possible heaps is drawn, and which misses a pick is tried with. @param {{seed?: number}|null|undefined} node */
export const seedOf = (node) => node?.seed ?? FIRST_SEED

/** The last heap, for every part of it is asked about in turn. */
let laid = { key: '', lies: /** @type {import('../robotics/partPile.js').Lies[]} */ ([]) }
function pileFor(o) {
  const key = JSON.stringify(o)
  if (laid.key !== key) laid = { key, lies: pileOf(o) }
  return laid.lies
}

/**
 * @param {object} layout  resolved @param {string} targetRef
 * @returns {import('../types/one-of').OneOf<{blockedBy: string[]}|{holder: string, arrangement: string, wanted: number|null, places: LyingPlace[]}|null>}
 *   `wanted`: how many are said to lie there, loose; fewer places = no more go in. null = nobody has said how the parts lie, or it is one nothing is asked about
 */
export function lyingPlaces(layout, targetRef) {
  const holder = holderOf(layout, targetRef), node = holder?.flowNode
  if (!node?.arrangement || !ASKED_ARRANGEMENTS.includes(node.arrangement)) return null
  const part = layout.entities.find(e => e.ref === targetRef), { dimensions: size } = part
  const turned = holder.rotation ?? IDENTITY, back = conj(turned), inner = holder.innerDimensions, name = holder.name ?? holder.ref
  const drawn = { position: rotateVec3(less(part.position, holder.position), back), rotation: quatMul(back, part.rotation ?? IDENTITY) }
  const told = (wanted, lies) => ({ holder: holder.ref, arrangement: node.arrangement, wanted, places: lies.map(l => (
    { ...seenFromAbove(size, l), stand: { position: add(holder.position, rotateVec3(l.position, turned)), rotation: quatMul(turned, l.rotation) } })) })

  if (node.arrangement === FLOW_NODE_ARRANGEMENT.ARRANGED) {
    if (!(Number.isFinite(node.gap) && node.gap > 0)) return { blockedBy: [`how far apart the parts lie in “${name}” (its gap, mm)`] }
    const { outline } = seenFromAbove(size, drawn)
    // From the drawn one both ways, for as long as a whole part is inside.
    const line = (axis) => {
      const half = Math.max(...outline.map(c => c[axis])) - drawn.position[axis], pitch = 2 * half + node.gap, room = inner[axis] / 2 - half + 1e-6
      const all = [drawn.position[axis]]
      for (let at = all[0] - pitch; at >= -room; at -= pitch) all.push(at)
      for (let at = all[0] + pitch; at <= room; at += pitch) all.push(at)
      return all
    }
    const xs = line('x')
    return told(null, line('y').flatMap(y => xs.map(x => ({ position: { x, y, z: drawn.position.z }, rotation: drawn.rotation }))))
  }

  const { count } = node
  if (!(Number.isInteger(count) && count > 0)) return { blockedBy: [`how many parts lie in “${name}” (its count)`] }
  if (count > MOST_PARTS) return { blockedBy: [`no more than ${MOST_PARTS} parts are asked about, and ${count} lie in “${name}”`] }
  const floor = { x: 0, y: 0, z: -holder.dimensions.z / 2 + (holder.dimensions.z - inner.z) }
  const lies = pileFor({ size, room: inner, count, heap: node.arrangement === FLOW_NODE_ARRANGEMENT.BULK, seed: seedOf(node), first: { position: less(drawn.position, floor), rotation: drawn.rotation } })
  return told(count, lies.map(l => ({ position: add(l.position, floor), rotation: l.rotation })))
}

/** The layout with the part lying there and all the others round it. @param {object} layout @param {string} targetRef @param {{places: LyingPlace[]}} lying @param {LyingPlace} place */
export function layoutLyingAt(layout, targetRef, { places }, place) {
  const part = layout.entities.find(e => e.ref === targetRef)
  return { ...layout, entities: [
    ...layout.entities.map(e => (e === part ? { ...e, parentRef: undefined, ...place.stand } : e)),
    ...places.filter(p => p !== place).map((p, i) => ({ ref: `${NEXT_PART} ${i + 1}`, type: 'Solid', name: NEXT_PART, dimensions: part.dimensions, ...p.stand })),
  ] }
}

/** The declaration with another seed. @param {object|undefined} node @param {number} seed */
export const withSeed = (node, seed) => ({ ...(node ?? {}), seed })

/** The declaration with another arrangement; its other words stay as they are written, a `gap` read from a fact too. @param {object|undefined} node @param {string|null} arrangement */
export function withArrangement(node, arrangement) {
  const { arrangement: _, ...rest } = node ?? {}
  return arrangement === null ? rest : { ...rest, arrangement }
}
