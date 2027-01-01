/** ADR-269 — what somebody allows to be moved becomes a value, keeps its room, and leaves nothing behind. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { validateContext } from './ContextValidator.js'
import { layoutForChecks } from './LayoutReferences.js'
import { withValues } from './ManyTrial.js'
import { movableThings, withPlaces } from './PlaceTrial.js'

const cell = () => JSON.parse(readFileSync(new URL('../../examples/cell_together_context.json', import.meta.url), 'utf8'))
const at = (doc, ref) => layoutForChecks(doc).entities.find(e => e.ref === ref).position
const entity = (doc, ref) => doc.specification.layout.entities.find(e => e.ref === ref)

test('a place is a value, 0 where the thing stands, and what hangs from it goes along', () => {
  const doc = cell(), before = JSON.stringify(doc)
  const { doc: next, places } = withPlaces(doc, [{ things: ['conveyor'], x: [-200, 200], y: [-100, 200] }], 'AI: ')
  assert.deepEqual(places, ['v_move_conveyor_x', 'v_move_conveyor_y'])
  assert.deepEqual(validateContext(next).errors, [])
  for (const ref of ['conveyor', 'guide_left', 'part']) assert.deepEqual(at(next, ref), at(doc, ref), 'nothing has moved yet')
  const tried = withValues(next, { v_move_conveyor_x: -50, v_move_conveyor_y: 30 })
  for (const ref of ['conveyor', 'guide_left']) assert.deepEqual([at(tried, ref).x - at(doc, ref).x, at(tried, ref).y - at(doc, ref).y], [-50, 30])
  assert.deepEqual(at(tried, 'part'), at(doc, 'part'))
  assert.equal(next.decisions.at(-1).status, 'proposed')
  assert.equal(JSON.stringify(doc), before)
})

test('it still goes with the value it went with', () => {
  const { doc } = withPlaces(cell(), [{ things: ['bench'], x: [-50, 50] }], '')
  assert.equal(at(withValues(doc, { v_robot_distance: 700, v_move_bench_x: 10 }), 'bench').x, 710)
})

test('a thing stays on what it stands on, and what was cut off is told', () => {
  const { doc, narrowed } = withPlaces(cell(), [{ things: ['tray'], x: [-200, 30] }], '')
  assert.deepEqual(doc.variables.at(-1).domain, [-70, 30])   // a bench of 560 under a tray of 420
  assert.deepEqual(narrowed, ['Tray along x: -70 to 30 mm, to stay on Bench'])
})

test('room is asked beside what could come near, and not beside the rest', () => {
  const towards = withPlaces(cell(), [{ things: ['conveyor'], y: [-175, 0] }], '')
  assert.deepEqual(towards.keepsRoomTo, ['a_gap_bench_conveyor'])
  assert.equal(towards.doc.acceptance.at(-1).predicate.gap, 10)
  assert.deepEqual(withPlaces(cell(), [{ things: ['conveyor'], y: [-100, 200] }], '').keepsRoomTo, [])
  const near = cell()
  entity(near, 'conveyor').position.y = 384   // 4 mm beside the bench today
  assert.equal(withPlaces(near, [{ things: ['conveyor'], y: [-10, 200] }], '').doc.acceptance.at(-1).predicate.gap, 4)
  entity(near, 'conveyor').position.y = 380
  const touching = withPlaces(near, [{ things: ['conveyor'], y: [-10, 200] }], '')
  assert.deepEqual([touching.keepsRoomTo, touching.touching], [[], ['Bench and Conveyor']])
})

test('what makes no sense is said, and nothing is made', () => {
  for (const [moves, why] of [
    [[{ things: ['nobody'], x: [-1, 1] }], /nothing that can be moved here. There is robot_pedestal/],
    [[{ things: ['tcp'], x: [-1, 1] }], /nothing that can be moved/],
    [[{ things: ['robot_pedestal'], x: [-50, 50] }], /Robot stands on Pedestal and would be left behind: name both, \["robot_pedestal", "robot_base"\]/],
    [[{ things: ['bench'], z: [-50, 50] }], /stands on the floor: it does not go up or down/],
    [[{ things: ['tray'], z: [0, 50] }], /Tray stands on Bench: it does not go up/],
    [[{ things: ['tray'], x: [10, 50] }], /0 is where it stands/],
    [[{ things: ['tray'] }], /x, y or z/],
    [[{ things: ['tray'], x: [-5, 5] }, { things: ['tray'], y: [-5, 5] }], /named twice/],
  ]) assert.throws(() => withPlaces(cell(), moves, ''), why, JSON.stringify(moves))
})

test('a robot goes with its pedestal, and a camera on the wrist by itself', () => {
  const { doc } = withPlaces(cell(), [{ things: ['robot_pedestal', 'robot_base'], x: [-50, 50] }, { things: ['hand_camera'], y: [-20, 40] }], '')
  const tried = withValues(doc, { v_move_robot_pedestal_x: 20, v_move_hand_camera_y: 5 })
  assert.deepEqual([at(tried, 'robot_pedestal').x, at(tried, 'robot_base').x, at(tried, 'hand_camera').y], [20, 20, 80])
  assert.deepEqual(validateContext(doc).errors, [])
})

test('whoever asks a person learns what stands on what', () => {
  const things = movableThings(cell())
  assert.deepEqual(things.find(t => t.ref === 'tray'), { ref: 'tray', name: 'Tray', standsOn: ['bench'] })
  assert.deepEqual(things.find(t => t.ref === 'robot_base').standsOn, ['robot_pedestal'])
})
