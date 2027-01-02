/**
 * docs/DATA_MODEL.md draws the data there is: every box, field and arrow of its diagrams is in a
 * schema, every field of the requirements document is drawn or listed, and every way in or out of
 * the app is on the first picture.
 *
 * What it does not see: whether an arrow's words say the right thing, and how many there are at
 * each end.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, repoPath } from './census/sources.js'
import { VALID_ENTITY_TYPES } from './layout/LayoutDslSchema.js'
import { HEADER_VERB, menuFor } from './view/HeaderEntrances.js'

const json = (/** @type {string} */ file) => JSON.parse(readFileSync(repoPath(file), 'utf8'))
const context = json('schema/context-0.8.schema.json'), layout = json('schema/layout-1.2.schema.json'), scene = json('schema/scene-1.6.schema.json')
const page = readFileSync(repoPath('docs/DATA_MODEL.md'), 'utf8')
const [, requirements, placed] = [...page.matchAll(/```mermaid\n([\s\S]*?)```/g)].map(m => m[1])
const section = (/** @type {number} */ n) => page.split(/^## /m)[n]
const firstCells = (/** @type {number} */ n) => [...section(n).matchAll(/^\|(.+)\|$/gm)].map(m => m[1].split('|')[0].trim()).filter(c => c.startsWith('`')).map(c => c.replace(/`/g, ''))

const entity = layout.$defs.entity.properties
/** The box of a diagram → the fields its data has. */
const fieldsOf = (/** @type {string} */ box) => {
  if (box === 'entities' || VALID_ENTITY_TYPES.includes(box)) return entity
  if (box === 'transfers') return entity.transfers.items.properties
  if (box === 'constraints') return layout.$defs.constraint.properties
  const def = context.properties[box]?.items?.$ref?.split('/').pop()
  assert.ok(def, `${box} is not in the requirements document`)
  return context.$defs[def].properties
}
const boxesOf = (/** @type {string} */ diagram) => [...diagram.matchAll(/^ {2}(\w+)\["[^"]+"\] \{\n([\s\S]*?)^ {2}\}/gm)]
  .map(m => ({ box: m[1], fields: [...m[2].matchAll(/^\s+\w+ (\w+)/gm)].map(f => f[1]) }))
const arrowsOf = (/** @type {string} */ diagram) => [...diagram.matchAll(/^ {2}(\w+) \S+--\S+ (\w+) : "[^"(]+\(([^)]+)\)"/gm)].map(m => ({ ends: [m[1], m[2]], by: m[3].split(', ') }))

test('every box, field and arrow of the diagrams is in a schema', () => {
  for (const diagram of [requirements, placed]) {
    const boxes = boxesOf(diagram), arrows = arrowsOf(diagram)
    assert.ok(boxes.length > 5 && arrows.length > 5)
    assert.equal(arrows.length, [...diagram.matchAll(/^ {2}\w+ \S+--\S+ \w+ :/gm)].length, 'each arrow names its field in (brackets)')
    for (const { box, fields } of boxes) assert.deepEqual(fields.filter(f => !(f in fieldsOf(box))), [], `${box}: not in the schema`)
    for (const { ends, by } of arrows) {
      assert.deepEqual(ends.filter(e => !boxes.some(b => b.box === e)), [], 'an arrow to a box that is not drawn')
      for (const f of by) assert.ok(f.startsWith('$') ? f in context.$defs.ref.properties : ends.some(e => f in fieldsOf(e)), `${ends.join(' - ')}: no field ${f}`)
    }
  }
})

test('every field of the requirements document is listed with the type it has', () => {
  const types = readFileSync(repoPath('src/types/context-doc.d.ts'), 'utf8')
  const doc = types.slice(types.indexOf('export interface ContextDSL {'))
  const rows = [...section(5).matchAll(/^\| `(\w+)` \| (?:`([^`]+)`|([^|`]+)) \| [^|]+ \|$/gm)].map(m => ({ field: m[1], type: m[2] ?? null, plain: m[3]?.trim() }))
  assert.deepEqual(rows.map(r => r.field).sort(), Object.keys(context.properties).sort(), 'docs/DATA_MODEL.md, section 5')
  for (const { field, type, plain } of rows) {
    const named = new RegExp(`^  ${field}\\??: (\\w+(?:\\[\\])?);`, 'm').exec(doc.slice(0, doc.indexOf('\n}\n')))?.[1] ?? null
    assert.equal(type, named, `${field} has the type ${named ?? 'without a name'}`)
    if (!type) assert.equal(plain, field === 'version' ? '決まった文字列' : '名前の無い型', field)
  }
  const drawn = boxesOf(requirements).map(b => b.box).filter(b => b !== 'entities')
  assert.deepEqual(rows.slice(0, drawn.length).map(r => r.field).sort(), drawn.sort(), 'the fields that are drawn stand first')
})

test('every kind of thing of the scene has its row, and says whether requirements can hold it', () => {
  const rows = [...section(4).matchAll(/^\| .+ \| `(\w+)` \| (\S+) \|$/gm)].map(m => ({ type: m[1], where: m[2] }))
  const types = scene.$defs.object.oneOf.map((/** @type {{$ref: string}} */ o) => scene.$defs[o.$ref.split('/').pop()].properties.type.const)
  assert.deepEqual(rows.map(r => r.type).sort(), types.sort())
  assert.deepEqual(rows.filter(r => r.where === '書ける').map(r => r.type).sort(), [...VALID_ENTITY_TYPES].sort())
  for (const [file, names] of [['scene-file', [...rows.map(r => r.type), 'Link']], ['context-doc', ['HydratedEntity', 'HydratedConstraint']], ['context-file', ['ContextDoc', 'ProjectFile']]]) {
    const src = readFileSync(repoPath(`src/types/${file}.d.ts`), 'utf8')
    for (const n of names) assert.ok(new RegExp(`^export (interface|type) ${n}\\b`, 'm').test(src) && page.includes(`\`${n}\``), `${n} in ${file}`)
  }
  assert.deepEqual(boxesOf(placed).map(b => b.box).filter(b => b !== 'transfers' && b !== 'constraints').sort(), [...VALID_ENTITY_TYPES].sort())
})

test('every way to save, open, export and import is on the first picture or named under it', () => {
  const ways = [HEADER_VERB.EXPORT, HEADER_VERB.IMPORT].flatMap(v => menuFor(v).items.map(i => i.label))
  assert.deepEqual(ways.filter(w => !section(1).includes(w)), [], 'docs/DATA_MODEL.md, section 1')
})

test('the types it names are there', () => {
  for (const file of firstCells(6)) assert.ok(readFileSync(repoPath(file), 'utf8').length > 0)
})
