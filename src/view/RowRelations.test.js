import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { NO_RELATIONS, RELATION_LINES, relationLines, withRelations } from './RowRelations.js'
import { outlinerRows } from './OutlinerRowMath.js'
import { supportsOf } from '../domain/support.js'

const thing = (id, poseFrom = []) => [
  { id, name: id.toUpperCase(), type: 'cuboid', parentId: null },
  { id: `${id}.o`, name: 'Origin', type: 'frame', parentId: id, linked: { poseFrom } },
]
const said = (items, relations, robots) => Object.fromEntries(
  withRelations(outlinerRows(items, robots), { ...NO_RELATIONS, ...relations })
    .map(r => [r.key, [...(r.on ? [`on ${r.on.name}`] : []), ...r.relations]]).filter(([, lines]) => lines.length > 0))
const link = (sourceId, targetId, type = 'connects', posed = false) => ({ id: `${sourceId}-${targetId}`, sourceId, targetId, semanticType: type, jointType: null, posed })

test('nothing declared: no row says anything, and no row is lost', () => {
  assert.deepEqual(withRelations([], NO_RELATIONS), [])
  const rows = withRelations(outlinerRows(thing('a')), NO_RELATIONS)
  assert.deepEqual(rows.map(r => [r.key, r.relations]), [['a', []], ['a.o', []]])
})

test('a thing says what it stands on; the thing under it does not repeat it', () => {
  const items = [...thing('bench'), ...thing('bin'), ...thing('tray')]
  assert.deepEqual(said(items, { supports: [{ subject: 'bin', of: 'bench' }, { subject: 'tray', of: 'bench' }] }),
    { bin: ['on BENCH'], tray: ['on BENCH'] })
})

test('what is said and is not so is told on the thing it is said of, beside what holds it now', () => {
  const items = [...thing('bench'), ...thing('bin'), ...thing('tray')]
  assert.deepEqual(said(items, { supports: [{ subject: 'tray', of: 'bin' }], unmet: [{ subject: 'tray', of: 'bench' }] }),
    { tray: ['on BIN', 'said to be on BENCH, but is not'] })
})

test('a link names its partner at both ends, and an Origin speaks through its object', () => {
  const items = [...thing('bench'), { id: 'inlet', name: 'Inlet', type: 'annot-point', parentId: null }]
  assert.deepEqual(said(items, { links: [link('inlet', 'bench.o')] }),
    { inlet: ['connects → BENCH'], bench: ['connects ← Inlet'] })
  // Within one object the Origin is an end of its own.
  assert.deepEqual(said(thing('a'), { links: [link('a.o', 'a')] }), { 'a.o': ['connects → A'], a: ['connects ← Origin'] })
})

test('what the nesting says is not said again; what it could not say is', () => {
  const fixed = [link('part.o', 'bin.o', 'fastened', true)]
  assert.deepEqual(said([...thing('bin'), ...thing('part', ['bin.o'])],
    { links: fixed, supports: [{ subject: 'part', of: 'bin' }] }), { part: ['on BIN'] }, 'moving together and standing on are two facts')
  // Fixed in two places it has no one parent, so both are written.
  assert.deepEqual(said([...thing('a'), ...thing('b'), ...thing('part', ['a.o', 'b.o'])],
    { links: [link('part.o', 'a.o', 'fastened', true), link('part.o', 'b.o', 'fastened', true)] }),
  { a: ['fastened ← PART'], b: ['fastened ← PART'], part: ['fastened → A', 'fastened → B'] })
  // A second link beside the one that nests carries no position, so it is written.
  assert.deepEqual(said([...thing('bin'), ...thing('part', ['bin.o'])],
    { links: [...fixed, link('part.o', 'bin.o', 'references')] }),
  { bin: ['references ← PART'], part: ['references → BIN'] })
})

test('a disputed support is told at both ends, and an end that is gone says nothing', () => {
  assert.deepEqual(Object.keys(said([...thing('a'), ...thing('b')], { contested: [{ a: 'a', b: 'b' }] })), ['a', 'b'])
  assert.deepEqual(said(thing('a'), {
    links: [link('a', 'gone')], supports: [{ subject: 'a', of: 'gone' }], unmet: [{ subject: 'a', of: 'gone' }], contested: [{ a: 'gone', b: 'a' }],
  }), {})
})

test("a robot's relation is on its row, and others call it by the robot's name", () => {
  const base = { id: 'base', name: 'robot_base', type: 'frame', parentId: null }
  assert.deepEqual(said([base, ...thing('bench')], { supports: [{ subject: 'base', of: 'bench' }] }, [{ id: 'base' }]),
    { base: ['on BENCH'] })
})

test('a row shows a few lines and counts the rest', () => {
  assert.deepEqual(relationLines([]), [])
  assert.deepEqual(relationLines(['a', 'b']), ['a', 'b'])
  assert.deepEqual(relationLines(['a', 'b', 'c', 'd']), ['a', '+3 more'])
  for (const n of [0, 1, 2, 3, 9]) assert.ok(relationLines(Array.from({ length: n }, (_, i) => `${i}`)).length <= RELATION_LINES)
})

test('the shipped pick & place cell: what stands on the workbench', () => {
  const doc = JSON.parse(readFileSync(new URL('../../examples/layout_pick_place_cell.json', import.meta.url), 'utf8'))
  const { supports } = supportsOf({ unclaimed: doc.unclaimedRelations })
  const items = doc.entities.map(e => ({ id: e.ref, name: e.name, type: e.type === 'CoordinateFrame' ? 'frame' : 'cuboid', parentId: e.parentRef ?? null }))
  const on = Object.entries(said(items, { supports })).filter(([, lines]) => lines.includes('on Workbench')).map(([k]) => k)
  assert.deepEqual(on.sort(), ['output_tray', 'part_bin', 'robot_pedestal'])
})
