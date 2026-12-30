/**
 * stepSolids — how many solids a STEP file says it holds, each counted as often as it
 * stands in the assembly (#623). The reader leaves out a solid it cannot make, or has no
 * memory left for, and says the file was read; only the file itself can tell that one is missing.
 *
 * Pure: no DOM, no I/O.
 * @module step/stepSolids
 */
import { entities, masked, ref } from './stepOriginal.js'

const SOLIDS = Object.freeze(['MANIFOLD_SOLID_BREP', 'BREP_WITH_VOIDS', 'FACETED_BREP'])
const refsIn = (/** @type {string|undefined} */ list) => [...(list ?? '').matchAll(/#(\d+)/g)].map(m => Number(m[1]))
const into = (/** @type {Map<number, number[]>} */ map, /** @type {number} */ key, /** @type {number} */ value) => { const list = map.get(key); if (list) list.push(value); else map.set(key, [value]) }

/**
 * Never more than the file holds: a solid whose place in the assembly this cannot follow
 * counts once, and one that nothing shows not at all.
 * @param {string} text  a STEP file, one char per byte
 * @returns {number}
 */
export function solidsWritten(text) {
  const mask = masked(text)
  const solids = new Set(SOLIDS.flatMap(kind => [...entities(mask, kind)].map(e => e.id)))
  if (solids.size === 0) return 0

  /** representation → the solids in it. @type {Map<number, number[]>} */
  const held = new Map()
  for (const kind of ['ADVANCED_BREP_SHAPE_REPRESENTATION', 'FACETED_BREP_SHAPE_REPRESENTATION', 'SHAPE_REPRESENTATION']) {
    for (const { id, args } of entities(mask, kind)) for (const item of refsIn(args[1])) if (solids.has(item)) into(held, id, item)
  }
  /** representation → those said to be the same shape. @type {Map<number, number[]>} */
  const same = new Map()
  for (const { args } of entities(mask, 'SHAPE_REPRESENTATION_RELATIONSHIP')) {
    const a = ref(args[2]), b = ref(args[3])
    if (a !== null && b !== null) { into(same, a, b); into(same, b, a) }
  }
  /** part → the assemblies it hangs in, once per use. @type {Map<number, number[]>} */
  const parents = new Map()
  for (const { args } of entities(mask, 'NEXT_ASSEMBLY_USAGE_OCCURRENCE')) {
    const parent = ref(args[3]), child = ref(args[4])
    if (parent !== null && child !== null) into(parents, child, parent)
  }
  /** @type {Map<number, number>} */
  const times = new Map()
  const timesOf = (/** @type {number} */ part) => {
    if (!times.has(part)) {
      times.set(part, 0)   // an assembly inside itself ends here
      times.set(part, parents.has(part) ? parents.get(part).reduce((n, p) => n + timesOf(p), 0) : 1)
    }
    return times.get(part)
  }

  const shapeOf = new Map([...entities(mask, 'PRODUCT_DEFINITION_SHAPE')].map(e => [e.id, ref(e.args[2])]))
  /** @type {Map<number, number>} */
  const count = new Map()
  for (const { args } of entities(mask, 'SHAPE_DEFINITION_REPRESENTATION')) {
    const part = shapeOf.get(ref(args[0])), shown = ref(args[1])
    if (part == null || shown === null) continue
    const seen = new Set([shown])
    for (const rep of seen) for (const other of same.get(rep) ?? []) seen.add(other)
    for (const rep of seen) for (const solid of held.get(rep) ?? []) count.set(solid, (count.get(solid) ?? 0) + timesOf(part))
  }
  return [...new Set([...held.values()].flat())].reduce((n, solid) => n + Math.max(1, count.get(solid) ?? 0), 0)
}
