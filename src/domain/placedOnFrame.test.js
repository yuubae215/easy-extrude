/** ADR-231 — a body whose place is given from a coordinate frame. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { keptTogether, measuredFrom, placedOnIssues, solidsInWorld, standingOn } from './placedOnFrame.js'
import { declaredPoseOf, POSE_ENTITY_KIND } from './declaredPose.js'
import { compileLayout } from '../layout/LayoutCompiler.js'
import { decompileLayout } from '../layout/LayoutDecompiler.js'
import { validateLayoutDsl } from '../layout/LayoutValidator.js'
import { compileContext } from '../context/ContextCompiler.js'
import { entitiesUsingVariable, layoutForChecks, undecidedVariableIn } from '../context/LayoutReferences.js'
import { setEntityPose, setPlacedOn } from '../context/DocBuilder.js'
import { withValues } from '../context/ManyTrial.js'
import { resolveSearchLayout } from './searchGeometry.js'

const FLAT = { x: 0, y: 0, z: 0, w: 1 }
const about = (axis, degrees) => ({ ...FLAT, [axis]: Math.sin(degrees * Math.PI / 360), w: Math.cos(degrees * Math.PI / 360) })
const near = (got, want) => { for (const k of Object.keys(want)) assert.ok(Math.abs(got[k] - want[k]) < 1e-6, `${k}: ${got[k]}, not ${want[k]}`) }
const size = { x: 100, y: 80, z: 60 }
const layout = (tray = {}, part = {}) => ({ version: 'layout/1.1', strategy: 'manual', constraints: [], entities: [
  { ref: 'part', type: 'Solid', name: 'Part', dimensions: size, parentRef: 'floor', position: { x: 90, y: 0, z: 30 }, ...part },
  { ref: 'floor', type: 'CoordinateFrame', name: 'Floor', parentRef: 'tray', position: { x: 0, y: 0, z: -60 } },
  { ref: 'tray', type: 'Solid', name: 'Tray', dimensions: { x: 400, y: 300, z: 140 }, position: { x: 700, y: 0, z: 410 }, ...tray },
] })
const cell = () => JSON.parse(readFileSync(new URL('../../examples/cell_together_context.json', import.meta.url), 'utf8'))
const stands = (doc, ref) => layoutForChecks(doc).entities.find(e => e.ref === ref)
const drawn = (l, name) => compileLayout(l).objects.find(o => o.name === name)

test('a body stands where the frame puts it, moved or turned with what the frame is on', () => {
  near(drawn(layout(), 'Part').position, { x: 790, y: 0, z: 380 })
  near(drawn(layout({ position: { x: 700, y: 50, z: 410 } }), 'Part').position, { x: 790, y: 50, z: 380 })
  const { position, orientation } = drawn(layout({ rotation: about('z', 90) }), 'Part')
  near(position, { x: 700, y: 90, z: 380 }); near(orientation, about('z', 90))
  const tilted = solidsInWorld(layout({ rotation: about('y', 30) })).entities[0]
  near(tilted.position, { x: 700 + 90 * Math.cos(Math.PI / 6) - 30 * 0.5, y: 0, z: 410 - 90 * 0.5 - 30 * Math.cos(Math.PI / 6) })
  assert.ok(!('parentRef' in tilted), 'and is a body in the world from then on')
})

test('it can be placed from a frame written on the body, and from the middle of one', () => {
  near(drawn(layout({ frames: [{ ref: 'edge', translation: { x: 0, y: 0, z: 70 } }] }, { parentRef: 'edge' }), 'Part').position, { x: 790, y: 0, z: 510 })
  near(drawn(layout({}, { parentRef: 'tray_origin' }), 'Part').position, { x: 790, y: 0, z: 440 })
})

test('scene and layout say the same thing both ways', () => {
  const scene = compileLayout(layout({ rotation: about('y', 30) }))
  assert.equal(scene.objects.find(o => o.name === 'Part').placedOn.frameId, scene.objects.find(o => o.name === 'Floor').id)
  const { dsl } = decompileLayout(scene)
  assert.deepEqual(dsl.entities[0].parentRef, 'floor')
  assert.deepEqual(compileLayout(dsl), scene)
  near(resolveSearchLayout({ sceneDsl: dsl }).dsl.entities[0].position, scene.objects.find(o => o.name === 'Part').position)
})

test('what cannot place a body is refused, with what to do', () => {
  const why = (l) => placedOnIssues(l).join('\n')
  assert.match(why(layout({}, { parentRef: 'tray' })), /not a frame/)
  assert.match(why(layout({}, { parentRef: 'nowhere' })), /not in the layout/)
  assert.match(why(layout({}, { position: undefined })), /measured from "floor"/)
  assert.match(why(layout({ parentRef: 'part_origin' })), /itself/)
  const held = layout({}, { parentRef: 'tcp' })
  held.entities.push({ ref: 'tcp', type: 'CoordinateFrame', name: 'TCP', robotRole: 'tcp', position: { x: 0, y: 0, z: 0 } })
  assert.match(why(held), /robot's/)
  const twice = { ...layout(), constraints: [{ source: 'part_origin', target: 'tray_origin', jointType: 'fixed', semanticType: 'fastened' }] }
  assert.match(why(twice), /also fixed/)
  assert.equal(validateLayoutDsl(twice).valid, false)
  assert.equal(validateLayoutDsl(layout()).valid, true)
})

test('in the cell, turning the tray takes the part along, and only the tray is written', () => {
  const doc = cell(), before = stands(doc, 'part').position, turned = setEntityPose(doc, 'tray', { rotation: about('z', 90) })
  const { x } = stands(doc, 'tray').position
  near(before, { x: x + 90, y: 75, z: 380 })
  near(stands(turned, 'part').position, { x: x - 75, y: 90, z: 380 })
  assert.deepEqual(turned.specification.layout.entities.find(e => e.ref === 'part'), doc.specification.layout.entities.find(e => e.ref === 'part'))
})

test('a body on something without a place waits for the same value, and is not drawn', () => {
  const doc = cell()
  doc.decisions = doc.decisions.filter(d => d.nominals?.v_robot_distance === undefined && !String(d.resolves).endsWith('v_robot_distance'))
  assert.equal(undecidedVariableIn(stands(doc, 'part').position), 'v_robot_distance')
  const { undecided } = compileContext(doc)
  for (const ref of ['bench', 'tray', 'part', 'guide_left']) assert.ok(undecided.includes(ref), ref)
  near(stands(withValues(doc, { v_robot_distance: 650 }), 'part').position, { x: 740, y: 75, z: 380 })
})

test('a value that moves the bench is said to move what is placed from it', () => {
  const moved = entitiesUsingVariable(cell(), 'v_robot_distance').map(e => e.ref)
  assert.deepEqual(moved, ['bench', 'tray', 'part', 'conveyor', 'guide_left', 'guide_right'])
})

test('the document says it, and takes it back', () => {
  const doc = cell(), at = { position: { x: 1, y: 2, z: 3 }, rotation: FLAT }
  const world = setPlacedOn(doc, 'part', { parentRef: null, ...at })
  assert.ok(!('parentRef' in world.specification.layout.entities.find(e => e.ref === 'part')))
  near(stands(world, 'part').position, at.position)
  assert.deepEqual(setPlacedOn(world, 'part', { parentRef: 'tray_floor', ...at }).specification.layout.entities.find(e => e.ref === 'part').parentRef, 'tray_floor')
  assert.deepEqual(setPlacedOn(doc, 'tray_floor', { parentRef: null, ...at }), doc, 'a frame is not placed this way')
})

test('on the screen the body goes with the frame; moved by hand it is placed from the same frame, from there', () => {
  const frame = { position: { x: 700, y: 0, z: 350 }, rotation: FLAT }, on = { position: { x: 90, y: 0, z: 30 }, rotation: FLAT }
  const { body } = keptTogether({ frame, body: on, on, seen: undefined })
  near(body.position, { x: 790, y: 0, z: 380 })
  const seen = { frame, body }
  assert.equal(keptTogether({ frame, body, on, seen }), null)
  const tilted = { ...frame, rotation: about('x', 20) }
  near(keptTogether({ frame: tilted, body, on, seen }).body.position, standingOn(tilted, on).position)
  const dragged = { ...body, position: { x: 800, y: 40, z: 380 } }
  near(keptTogether({ frame, body: dragged, on, seen }).on.position, { x: 100, y: 40, z: 30 })
  near(measuredFrom(tilted, standingOn(tilted, on)).position, on.position)
})

test('what is written of a body placed from a frame is where it is from there', () => {
  const obj = { _position: { x: 790, y: 0, z: 380 }, orientation: about('y', 30), placedOn: { frameId: 'f', position: { x: 90.0000000000001, y: -1e-14, z: 30 }, rotation: { ...FLAT, x: 1e-17 } } }
  assert.deepEqual(declaredPoseOf(POSE_ENTITY_KIND.SOLID, obj), { position: { x: 90, y: 0, z: 30 }, rotation: FLAT })
})
