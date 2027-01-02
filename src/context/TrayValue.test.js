/** ADR-271 — what is measured of a tray reaches every check, and its stops stay where they are. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { robotFrom, trayOf, whyNotTray, writeTray } from './TrayValue.js'
import { boxOf, writeBox } from './DrawnRange.js'
import { layoutForChecks } from './LayoutReferences.js'
import { linkSize, whyNotSize } from './SizeValue.js'
import { validateContext } from './ContextValidator.js'
import { questionsOf, startOf, knobsOf } from './ManyTrial.js'
import { armFromUrdf } from './ArmPreconditions.js'
import { robotModelById } from '../domain/robotModel.js'

const read = path => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')
const cell = () => JSON.parse(read('examples/cell_together_context.json'))
const body = (doc, ref) => layoutForChecks(doc).entities.find(e => e.ref === ref)
const written = (doc, ref) => doc.specification.layout.entities.find(e => e.ref === ref)
const withTray = (doc, more) => writeTray(doc, 'tray', { ...trayOf(doc, 'tray'), ...more })
const edges = doc => { const t = body(doc, 'tray'); return { left: t.position.y - t.dimensions.y / 2, back: t.position.x - t.dimensions.x / 2, bottom: t.position.z - t.dimensions.z / 2 } }
const armOf = id => armFromUrdf(id, read(robotModelById(id).urdf))

test('the sides at the stops and the bottom stay, and the part goes with the tray', () => {
  const doc = cell(), held = withTray(doc, { stops: { x: 'low', y: 'low' } })
  assert.deepEqual(edges(held), edges(doc), 'to say its stops moves nothing')
  const even = { low: 416, middle: 416, high: 416 }, after = withTray(held, { measured: { outer: { x: even, y: { low: 317, middle: 317, high: 317 }, z: { low: 142 } }, inner: { z: { low: 131, middle: 129, high: 131 } } } })
  assert.deepEqual(edges(after), edges(doc))
  assert.equal(body(after, 'tray').position.x - body(doc, 'tray').position.x, -2)
  assert.equal(body(after, 'part').position.x - body(doc, 'part').position.x, -2)
  // Its floor bulges up in the middle, 3 mm higher than in the drawing: the part lies on it.
  assert.equal(body(after, 'part').position.z - body(doc, 'part').position.z, 3)
  assert.deepEqual(validateContext(after).errors, validateContext(doc).errors)
})

test('all of it taken out again is the document it was', () => {
  const doc = cell(), after = withTray(withTray(doc, { stops: { x: 'high' }, measured: { outer: { x: { middle: 417 }, z: { high: 141 } } } }), { stops: {}, measured: {} })
  assert.deepEqual(after, doc)
})

test('a drawing that is corrected leaves the stops too; without stops the middle stays', () => {
  const doc = cell(), drawing = { ...trayOf(doc, 'tray').drawing, outer: { x: 430, y: 320, z: 140 } }
  const held = withTray(withTray(doc, { stops: { x: 'high' } }), { drawing }), t = body(held, 'tray')
  assert.equal(t.position.x + 215, body(doc, 'tray').position.x + 210)
  assert.equal(body(withTray(doc, { drawing }), 'tray').position.x, body(doc, 'tray').position.x)
})

test('a drawn range goes along: its values stay, and the place they stand for moves', () => {
  const box = { x: [-60, 60], y: [-70, 70], height: null }, doc = withTray(writeBox(cell(), 'tray', box), { stops: { x: 'low' }, measured: { outer: { x: { middle: 416 } } } })
  assert.deepEqual(boxOf(doc, 'tray').x, [-62, 58])
  assert.deepEqual(doc.variables.find(v => v.ref === 'v_tray_x').domain, [-60, 60])
  assert.equal(edges(doc).back, edges(cell()).back)
})

test('walls bowed in far enough take the hand its way: an answer of the sample cell turns to no', () => {
  const doc = cell(), values = { ...startOf(knobsOf(doc)), v_opening: 128, v_lift: 136 }, refusals = d => questionsOf(d, { armOf }).refusals(values, new Set())
  assert.deepEqual(refusals(doc), [])
  const bowed = withTray(doc, { measured: { inner: { x: { low: 400, middle: 320, high: 400 } } } })
  assert.notDeepEqual(refusals(bowed), [])
  assert.deepEqual(body(bowed, 'tray').innerDimensions, { x: 320, y: 300, z: 130 })
})

test('the robot is where the tray sees it, also when the tray is turned', () => {
  const doc = cell(), near = robotFrom(doc, 'tray')
  assert.ok(near.x < -0.9, 'behind its short side')
  written(doc, 'tray').rotation = { x: 0, y: 0, z: Math.SQRT1_2, w: Math.SQRT1_2 }
  const turned = robotFrom(doc, 'tray')
  assert.ok(Math.abs(turned.x - near.y) < 1e-6 && Math.abs(turned.y + near.x) < 1e-6)
})

test('a size is measured or decided, not both', () => {
  const link = { variable: 'v_w', isNew: true, zeroAt: 0, domain: [400, 440], stays: 'middle' }, decided = linkSize(cell(), 'tray', 'x', link)
  assert.match(whyNotTray(decided, 'tray', { drawing: trayOf(cell(), 'tray').drawing }), /v_w decides the outer W/)
  assert.match(whyNotSize(withTray(cell(), { stops: { x: 'low' } }), 'tray', 'x', 420, link), /not decided/)
  assert.match(whyNotTray(cell(), 'bench', null), /Only a tray/)
  assert.equal(written(cell(), 'tray').tray, undefined)
})
