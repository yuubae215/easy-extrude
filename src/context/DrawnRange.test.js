/** ADR-270 — a box drawn on a bench is the ranges of the values, and nothing moves that did not have to. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { boxDrawn, boxOf, boxedThings, movesInto, standingOf, whyNotDrawn, whyNotHigher, worldPlace, writeBox } from './DrawnRange.js'
import { validateContext } from './ContextValidator.js'
import { layoutForChecks } from './LayoutReferences.js'

const cell = () => JSON.parse(readFileSync(new URL('../../examples/cell_together_context.json', import.meta.url), 'utf8'))
const body = (doc, ref) => layoutForChecks(doc).entities.find(e => e.ref === ref)
const BOX = { x: [-60, 60], y: [-70, 70], height: [260, 420] }

/** Two boxes on the screen's floor, one on the other, placed from the world. */
const loose = (turn = { x: 0, y: 0, z: 0, w: 1 }) => ({ version: 'context/0.7', meta: { name: 'loose' }, specification: { layout: { entities: [
  { ref: 'table', type: 'Solid', name: 'Table', dimensions: { x: 800, y: 600, z: 300 }, position: { x: 500, y: 100, z: 150 }, rotation: turn },
  { ref: 'box', type: 'Solid', name: 'Box', dimensions: { x: 100, y: 80, z: 60 }, position: { x: 520, y: 90, z: 330 } },
] } } })

test('a drawn box becomes the ranges of three values, and everything stands where it stood', () => {
  const doc = cell(), after = writeBox(doc, 'tray', BOX)
  assert.deepEqual(boxOf(after, 'tray'), { ...BOX, values: { x: 'v_tray_x', y: 'v_tray_y', height: 'v_bench_height' } })
  assert.deepEqual(after.variables.slice(-3).map(v => v.domain), [BOX.x, BOX.y, BOX.height])
  for (const ref of ['tray', 'bench', 'part']) assert.deepEqual(body(after, ref).position, body(doc, ref).position, ref)
  assert.deepEqual(boxedThings(doc), [])
  assert.deepEqual(boxedThings(after), ['tray'])
  assert.deepEqual(validateContext(after).errors, validateContext(doc).errors)
})

test('drawn again, the same values get the new range; without a height, the bench is a number again', () => {
  const once = writeBox(cell(), 'tray', BOX), again = writeBox(once, 'tray', { x: [-20, 40], y: [-10, 10], height: null })
  assert.equal(again.variables.length, once.variables.length)
  assert.deepEqual(boxOf(again, 'tray'), { x: [-20, 40], y: [-10, 10], height: null, values: { x: 'v_tray_x', y: 'v_tray_y', height: null } })
  assert.equal(again.specification.layout.entities.find(e => e.ref === 'bench').dimensions.z, 340)
})

test('outside the box it goes to the nearest place in it', () => {
  const box = { x: [20, 60], y: [-70, -30], height: [360, 420] }, doc = cell()
  assert.equal(movesInto(doc, 'tray', BOX).length, 0)
  assert.ok(movesInto(doc, 'tray', box).length > 0)
  const after = writeBox(doc, 'tray', box), was = body(doc, 'tray').position, is = body(after, 'tray').position
  assert.deepEqual([is.x - was.x, is.y - was.y, is.z - was.z], [20, -30, 20])
  assert.equal(body(after, 'bench').dimensions.z, 360)
})

test('a value somebody approved is not moved into the box', () => {
  const doc = writeBox(cell(), 'tray', BOX), d = doc.decisions.find(x => x.nominals && 'v_tray_x' in x.nominals)
  d.status = 'approved'
  assert.throws(() => writeBox(doc, 'tray', { ...BOX, x: [20, 60] }), /v_tray_x is decided to be 0, which is outside/)
  assert.deepEqual(boxOf(writeBox(doc, 'tray', { ...BOX, x: [-20, 60] }), 'tray').x, [-20, 60])
})

test('a thing placed from the world goes up with what it stands on, and nothing is left of the box but its numbers', () => {
  const doc = loose(), after = writeBox(doc, 'box', { x: [400, 600], y: [0, 200], height: [360, 500] })
  assert.equal(body(after, 'table').dimensions.z, 360)
  assert.equal(body(after, 'table').position.z, 180)
  assert.equal(body(after, 'box').position.z, 390)
  const flat = writeBox(after, 'box', { x: [400, 600], y: [0, 200], height: null })
  assert.equal(flat.specification.layout.entities[1].position.z, 390)
  assert.equal(flat.specification.layout.entities[0].dimensions.z, 360)
})

test('a rectangle on a turned body is said in the numbers of the thing that stands on it', () => {
  const quarter = loose({ x: 0, y: 0, z: Math.SQRT1_2, w: Math.SQRT1_2 })
  assert.deepEqual(boxDrawn(quarter, 'box', { center: { x: 50, y: 20 }, size: [100, 60] }), { x: [450, 510], y: [100, 200], height: null })
  assert.deepEqual(boxDrawn(cell(), 'tray', { center: { x: 10, y: -20 }, size: [100, 60] }), { x: [-40, 60], y: [-50, 10], height: null })
  const standing = standingOf(cell(), 'tray', { v_robot_distance: 700 })
  assert.deepEqual(worldPlace(standing, 10, 20, 400), { x: 710, y: 20, z: 400 })
})

test('what cannot be drawn says why', () => {
  const tenth = loose({ x: 0, y: 0, z: Math.sin(0.05), w: Math.cos(0.05) })
  assert.match(whyNotDrawn(tenth, 'box'), /at an angle to Table/)
  assert.match(whyNotDrawn(loose(), 'table'), /stands on nothing/)
  assert.match(whyNotDrawn(cell(), 'part'), /It lies in Tray/i)
  const tied = cell()
  tied.specification.layout.entities.find(e => e.ref === 'tray').position.x = { $expr: 'v_robot_distance - 650' }
  assert.match(whyNotDrawn(tied, 'tray'), /X of its position is decided by v_robot_distance - 650/)
  assert.equal(whyNotHigher(cell(), 'tray'), null)
  const high = cell(), [bench, conveyor] = ['bench', 'conveyor'].map(r => high.specification.layout.entities.find(e => e.ref === r))
  high.variables.push({ ref: 'v_all', unit: 'mm', domain: [300, 400] }); bench.dimensions.z = conveyor.dimensions.z = { $variable: 'v_all' }
  high.decisions.push({ ref: 'd_all', resolves: ['v_all'], nominals: { v_all: 340 }, status: 'proposed', decidedBy: [] })
  assert.match(whyNotHigher(high, 'tray'), /v_all, which something else reads too/)
  assert.throws(() => writeBox(cell(), 'tray', { ...BOX, y: [5, 5] }), /some width/)
})
