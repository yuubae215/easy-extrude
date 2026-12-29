import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { heldBack, linkPosition, readAxes, unlinkPosition } from './PositionValue.js'
import { linkSize, readSizes, unlinkSize, whyNotSize } from './SizeValue.js'
import { linkTurn, readTurns, unlinkTurn, whyNotTurn } from './TurnValue.js'
import { linkCheckNumber, tiedNumbers, unlinkCheckNumber, whyNotCheckNumber } from './CheckNumberValue.js'
import { moved } from './NumberValue.js'
import { setEntityPose } from './DocBuilder.js'
import { layoutForChecks, predicateForChecks } from './LayoutReferences.js'
import { knobsOf, withValues } from './ManyTrial.js'
import { followingNumbers } from './FollowingNumbers.js'
import { changedThings } from './ValueTrial.js'
import { validateContext } from './ContextValidator.js'
import { rotateVec3 } from '../domain/rotateVec3.js'

const cell = () => JSON.parse(readFileSync(new URL('../../examples/cell_together_context.json', import.meta.url), 'utf8'))
const at = (doc, ref) => layoutForChecks(doc).entities.find(e => e.ref === ref)
const value = (variable, domain, more = {}) => ({ variable, isNew: true, zeroAt: 0, domain, ...more })
const same = (a, b) => assert.ok(Object.keys(b).every(k => Math.abs(a[k] - b[k]) < 1e-6), `${JSON.stringify(a)} is not ${JSON.stringify(b)}`)

test('a higher bench stands on the floor, and everything on it rises', () => {
  const doc = cell(), tied = linkSize(doc, 'bench', 'z', value('v_bench', [200, 600], { stays: 'low' }))
  assert.deepEqual(validateContext(tied).errors, [])
  assert.deepEqual(layoutForChecks(tied).entities, layoutForChecks(doc).entities)
  assert.deepEqual(readSizes(tied, 'bench'), [{ axis: 'z', variables: ['v_bench'], says: 'v_bench' }])
  assert.deepEqual(readAxes(tied, 'bench').map(a => [a.axis, a.says, a.bySize]), [['x', 'v_robot_distance', false], ['z', 'v_bench * 0.5', true]])
  const tried = withValues(tied, { v_bench: 440 })
  assert.equal(at(tried, 'bench').dimensions.z, 440)
  assert.equal(at(tried, 'bench').position.z, 220)
  for (const ref of ['tray', 'part']) assert.equal(at(tried, ref).position.z, at(doc, ref).position.z + 100)
  assert.deepEqual(changedThings(tied, tried).map(t => t.ref), ['bench', 'tray', 'part'])
  const back = unlinkSize(tied, 'bench', 'z')
  assert.deepEqual([back.specification, back.decisions], [doc.specification, doc.decisions])
})

test('what is on or beyond the side that moves goes with it, the rest stays by the side that stays', () => {
  const higher = withValues(linkSize(cell(), 'conveyor', 'z', value('v_h', [200, 600], { stays: 'low' })), { v_h: 440 })
  assert.equal(at(higher, 'guide_left').position.z, 360 + 100)
  const tray = withValues(linkSize(cell(), 'tray', 'z', value('v_h', [100, 300], { stays: 'low' })), { v_h: 240 })
  assert.equal(at(tray, 'tray').innerDimensions.z, 230, 'its floor is as thick as before')
  assert.equal(at(tray, 'part').position.z, at(cell(), 'part').position.z)
  assert.deepEqual(followingNumbers(tray, { v_h: 240 }).map(n => [n.owner, n.place, n.value]), [['Tray', 'inside height', 230]], 'where its middle goes says nothing by itself')
  const wide = withValues(linkSize(cell(), 'bench', 'y', value('v_w', [300, 900], { stays: 'high' })), { v_w: 560 })
  assert.equal(at(wide, 'bench').position.y, -50)
})

test('the side that stays does so on a turned body', () => {
  const s = Math.SQRT1_2, doc = setEntityPose(cell(), 'robot_pedestal', { rotation: { x: s, y: 0, z: 0, w: s } })
  const tried = withValues(linkSize(doc, 'robot_pedestal', 'z', value('v_h', [200, 600], { stays: 'low' })), { v_h: 500 })
  same(at(tried, 'robot_pedestal').position, { x: 0, y: -50, z: 200 })
})

test('sizes that cannot be are refused', () => {
  const why = (ref, axis, now, more) => whyNotSize(cell(), ref, axis, now, value('v_n', [200, 600], { stays: 'middle', ...more }))
  assert.match(why('bench', 'z', 340, { domain: [0, 600] }), /above 0/)
  assert.equal(why('bench', 'x', 560, {}), null)
  assert.match(why('tray', 'x', 420, { domain: [300, 500] }), /At 300/, 'a tray is as long as it is deep')
  const both = linkSize(cell(), 'tray', 'y', value('v_deep', [100, 400], { stays: 'middle' }))
  assert.match(whyNotSize(both, 'tray', 'x', 420, value('v_long', [380, 500], { stays: 'middle' })), /At 380/)
  assert.equal(whyNotSize(both, 'tray', 'x', 420, value('v_long', [400, 500], { stays: 'middle' })), null)
})

test('an angle becomes a value: the thing faces as it does, turns about its own axis, and a second turn follows the first', () => {
  const doc = cell(), tied = linkTurn(doc, 'hand_camera', 'x', value('v_tilt', [-30, 60], { zeroAt: -10 }))
  assert.deepEqual(validateContext(tied).errors, [])
  assert.deepEqual(readTurns(tied, 'hand_camera'), [{ index: 0, axis: 'x', variables: ['v_tilt'], says: 'v_tilt - 10', degrees: 0 }])
  same(at(tied, 'hand_camera').rotation, { x: 0, y: 0, z: 0, w: 1 })
  const tried = withValues(tied, { v_tilt: 40 })
  same(rotateVec3({ x: 0, y: 0, z: 1 }, at(tried, 'hand_camera').rotation), { x: 0, y: -0.5, z: Math.sqrt(3) / 2 })
  const two = withValues(linkTurn(tied, 'hand_camera', 'z', value('v_pan', [-90, 90])), { v_tilt: 100, v_pan: 90 })
  same(rotateVec3({ x: 1, y: 0, z: 0 }, at(two, 'hand_camera').rotation), { x: 0, y: 0, z: 1 })
  const one = unlinkTurn(two, 'hand_camera', 0)
  same(at(one, 'hand_camera').rotation, at(two, 'hand_camera').rotation)
  assert.deepEqual(readTurns(one, 'hand_camera').map(t => t.index), [1])
  assert.equal(unlinkTurn(one, 'hand_camera', 1).specification.layout.entities.find(e => e.ref === 'hand_camera').rotation.turns, undefined)
})

test('a drag does not undo a turn, and a turn that waits is waited for', () => {
  const tied = linkTurn(cell(), 'bench', 'z', value('v_turn', [-90, 90])), rotation = { x: 0, y: 0, z: Math.SQRT1_2, w: Math.SQRT1_2 }
  assert.deepEqual(heldBack(tied, 'bench', { rotation }), [{ axis: 'turn', says: 'v_turn' }])
  assert.deepEqual(heldBack(tied, 'bench', { rotation: { x: 0, y: 0, z: 0, w: 1 } }), [])
  assert.deepEqual(setEntityPose(tied, 'bench', { rotation }), tied)
  assert.deepEqual(at({ ...tied, decisions: tied.decisions.slice(0, -1) }, 'bench').position.x, { $undecided: 'v_turn' })
  const sized = linkSize(cell(), 'bench', 'z', value('v_h', [200, 600], { stays: 'low' }))
  assert.deepEqual(setEntityPose(sized, 'bench', { rotation: { x: Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 } }), sized, 'laid down, it would stand on another side')
  assert.deepEqual(heldBack(sized, 'bench', { rotation: { x: Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 } }), [{ axis: 'turn', says: 'v_h' }])
  assert.deepEqual(setEntityPose(sized, 'bench', { rotation }).specification.layout.entities.find(e => e.ref === 'bench').rotation, rotation)
  assert.match(whyNotTurn(sized, 'bench', 'x', value('v_lean', [-9, 9])), /changes its size/)
  assert.equal(whyNotTurn(sized, 'bench', 'z', value('v_lean', [-9, 9])), null)
})

test('how deep the fingers hold is one value in every check about the part that said the same', () => {
  const doc = cell(), tied = linkCheckNumber(doc, 'a_can_grip', 'gripDepth', value('v_deep', [10, 50]))
  assert.deepEqual(validateContext(tied).errors, [])
  assert.deepEqual(tied.acceptance.filter(c => tiedNumbers(c.predicate).gripDepth).map(c => c.ref), ['a_hand_fits', 'a_can_grip', 'a_can_place', 'a_can_carry'])
  assert.ok(knobsOf(tied).some(k => k.ref === 'v_deep' && k.decided === 30))
  const tried = withValues(tied, { v_deep: 45 })
  for (const c of tried.acceptance.slice(0, 1)) assert.equal(predicateForChecks(c.predicate, tried).gripDepth, 45)
  assert.deepEqual(unlinkCheckNumber(tied, 'a_can_place', 'gripDepth').acceptance, doc.acceptance)
  assert.match(whyNotCheckNumber(doc, 'a_can_grip', 'gripDepth', value('v_deep', [0, 50])), /above 0/)
  assert.match(whyNotCheckNumber(doc, 'a_can_grip', 'peopleClearance', value('v_far', [1, 50])), /Type a number first/)
  // The template asks for no limit on the turn (ADR-224); whoever has one can decide it like the rest.
  const limited = { ...doc, acceptance: doc.acceptance.map(c => (c.ref === 'a_can_carry' ? { ...c, predicate: { ...c.predicate, maxTurn: 90 } } : c)) }
  for (const [ref, key, domain, unit] of [['a_can_carry', 'maxTurn', [45, 180], '°'], ['a_stays_held', 'safety', [1, 4], '×'], ['a_camera_sees', 'margin', [5, 40], 'mm'], ['a_can_grip', 'clearance', [1, 20], 'mm']]) {
    const one = linkCheckNumber(limited, ref, key, value('v_n', domain))
    assert.deepEqual(validateContext(one).errors, [], key)
    assert.equal(one.variables.at(-1).unit, unit)
  }
})

test('a place and a size decide together, and each is let go of alone', () => {
  const doc = cell(), tied = linkSize(doc, 'bench', 'x', value('v_long', [400, 800], { stays: 'low' }))
  assert.equal(readAxes(tied, 'bench')[0].says, 'v_robot_distance + v_long * 0.5 - 280')
  assert.equal(at(withValues(tied, { v_long: 600, v_robot_distance: 700 }), 'bench').position.x, 720)
  assert.deepEqual(unlinkSize(tied, 'bench', 'x').specification, doc.specification)
  const alone = unlinkPosition(tied, 'bench', 'x')
  assert.deepEqual(readAxes(alone, 'bench').map(a => [a.says, a.bySize]), [['v_long * 0.5 + 370', true]])
  const again = linkPosition(alone, 'bench', 'x', value('v_x', [0, 900]))
  assert.equal(at(withValues(again, { v_x: 660, v_long: 600 }), 'bench').position.x, 680)
  assert.deepEqual([[{ $expr: 'a - b * 2 + 3' }, 4], [{ $expr: 'a / 2' }, 1], [{ $decision: 'd' }, -1], [{ $variable: 'v' }, 2], [{ $expr: 'v - 2' }, 2], [5, 1]].map(([n, by]) => moved(n, by)),
    [{ $expr: 'a - b * 2 + 7' }, { $expr: '(a / 2) + 1' }, { $expr: 'd - 1' }, { $expr: 'v + 2' }, { $variable: 'v' }, 6])
})

test('letting go of a place keeps the size a value', () => {
  const both = linkPosition(linkSize(cell(), 'bench', 'z', value('v_h', [200, 600], { stays: 'low' })), 'bench', 'y', value('v_y', [-100, 100]))
  assert.deepEqual(readSizes(unlinkPosition(both, 'bench', 'y'), 'bench').length, 1)
})
