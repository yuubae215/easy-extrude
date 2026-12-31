/**
 * stepOriginal — somebody else's STEP file, taken into a file of ours without redrawing it
 * (ADR-246 D2). Its text is copied as it stands: only the entity numbers move, and one axis
 * placement is added to each shape that stands at the top, for the assembly to hold it by.
 *
 * Text is one char per byte (latin1), so a name in any encoding comes out as it went in.
 *
 * Pure: no DOM, no I/O.
 * @module step/stepOriginal
 */

/** The same text at the same places, with nothing inside a string or a comment to be misread. */
export const masked = (text) => text.replace(/'[^']*'|\/\*[\s\S]*?\*\//g, s => (s[0] === "'" ? `'${' '.repeat(s.length - 2)}'` : ' '.repeat(s.length)))

/** What stands between the bracket at `open` and its partner, cut at the commas of that level. */
function argsAt(mask, open) {
  const args = []
  let depth = 0, from = open + 1
  for (let i = open; i < mask.length; i++) {
    const c = mask[i]
    if (c === '(') depth++
    else if (c === ')') { if (--depth === 0) { args.push(mask.slice(from, i).trim()); return args } }
    else if (c === ',' && depth === 1) { args.push(mask.slice(from, i).trim()); from = i + 1 }
  }
  throw new Error('stepOriginal: a bracket is never closed')
}

/** Every simple entity of one kind: its number and its arguments. */
export function* entities(mask, kind) {
  for (const m of mask.matchAll(new RegExp(`#(\\d+)\\s*=\\s*${kind}\\s*\\(`, 'g'))) yield { id: Number(m[1]), args: argsAt(mask, m.index + m[0].length - 1) }
}

export const ref = (arg) => (/^#\d+$/.test(arg ?? '') ? Number(arg.slice(1)) : null)

/**
 * @typedef {object} Original
 * @property {string} schema        what its header says it is written in
 * @property {string} data          its entities, renumbered to start above `above`
 * @property {number} last          the highest number used
 * @property {{definition: number, representation: number, context: number, origin: number}[]} tops
 *   the parts or assemblies that are in no other one; `origin` = the placement added to each
 */

/**
 * @param {string} text   a STEP file (ISO 10303-21), one char per byte
 * @param {number} above  numbers up to this one are taken
 * @returns {Original|null}  null when the file names no part with a shape: there is nothing to hold it by
 */
export function takenIn(text, above) {
  let mask = masked(text)
  const sections = [...mask.matchAll(/\bDATA\s*(?:\([^;]*\))?\s*;([\s\S]*?)\bENDSEC\s*;/g)]
  const header = mask.match(/\bFILE_SCHEMA\s*\(/)
  const schema = header ? text.slice(header.index, mask.indexOf(';', header.index)).match(/'([^']*)'/)?.[1] ?? '' : ''
  const between = (/** @type {string} */ from) => sections.map(s => { const start = s.index + s[0].indexOf(';') + 1; return from.slice(start, start + s[1].length) }).join('\n')
  let data = between(text)
  mask = between(mask)

  const inside = new Set([...entities(mask, 'NEXT_ASSEMBLY_USAGE_OCCURRENCE')].map(e => ref(e.args[4])))
  const shapeOf = new Map([...entities(mask, 'PRODUCT_DEFINITION_SHAPE')].map(e => [e.id, ref(e.args[2])]))
  /** @type {Map<number, number>} */
  const drawn = new Map()
  for (const { args } of entities(mask, 'SHAPE_DEFINITION_REPRESENTATION')) {
    const definition = shapeOf.get(ref(args[0])), representation = ref(args[1])
    if (definition != null && representation != null && !drawn.has(definition)) drawn.set(definition, representation)
  }

  let last = 0
  for (const m of mask.matchAll(/#(\d+)\s*=/g)) last = Math.max(last, Number(m[1]))
  const tops = [], added = [], inserts = []
  for (const [definition, representation] of drawn) {
    if (inside.has(definition)) continue
    const at = mask.search(new RegExp(`#${representation}\\s*=`))
    if (at === -1) continue
    const statement = mask.slice(at, mask.indexOf(';', at))
    const items = statement.match(/REPRESENTATION\s*\(\s*'[^']*'\s*,\s*\(/)
    if (!items) continue
    const args = argsAt(statement, items.index + items[0].indexOf('('))
    const context = ref(args[2])
    if (context === null) continue
    const origin = last + 4
    added.push(`#${last + 1}=CARTESIAN_POINT('',(0.,0.,0.));`, `#${last + 2}=DIRECTION('',(0.,0.,1.));`, `#${last + 3}=DIRECTION('',(1.,0.,0.));`,
      `#${origin}=AXIS2_PLACEMENT_3D('',#${last + 1},#${last + 2},#${last + 3});`)
    last = origin
    inserts.push({ at: at + items.index + items[0].length, text: args[1].replace(/[()\s]/g, '') ? `#${origin},` : `#${origin}` })
    tops.push({ definition: definition + above, representation: representation + above, context: context + above, origin: origin + above })
  }
  if (!tops.length) return null
  for (const { at, text } of inserts.sort((a, b) => b.at - a.at)) data = data.slice(0, at) + text + data.slice(at)
  data = `${data.trim()}\n${added.join('\n')}`.replace(/'[^']*'|\/\*[\s\S]*?\*\/|#(\d+)/g, (all, n) => (n === undefined ? all : `#${Number(n) + above}`))
  return { schema, data, last: last + above, tops }
}
