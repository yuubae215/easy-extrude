/** ADR-267, ADR-268 — a device of the list stands in: its own numbers are held, and a copy says nobody agreed to them. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { BUILT_IN, rowsOf, valuesIn } from './Equipment.js'
import { copyWith, standIn } from './EquipmentTrial.js'
import { kpiWith } from './AdmissiblePromotion.js'
import { validateContext } from './ContextValidator.js'

const cell = (name = 'together') => JSON.parse(readFileSync(new URL(`../../examples/cell_${name}_context.json`, import.meta.url), 'utf8'))
const hand = (model) => rowsOf(BUILT_IN, 'hand', model)[0]
const nominals = (doc) => doc.decisions[0].nominals
const tcpOf = (doc) => doc.specification.layout.entities.find(e => e.ref === 'tcp')

test('the values that stand for the hand become its numbers, and the project is not touched', () => {
  const doc = cell(), before = JSON.stringify(doc)
  const { doc: tried, held, notStated, refusal } = standIn(doc, 'tcp', hand('Robotiq 2F-140'))
  assert.equal(refusal, null)
  assert.deepEqual(held, { v_hand_length: 220.9, v_opening: 140 })
  assert.equal(valuesIn(tried, 'tcp').position.z, 220.9)
  assert.ok(notStated.includes('Time constant'), 'the closing time is still that of the hand before')
  assert.equal(JSON.stringify(doc), before)
})

test('a value nobody has decided yet is held too', () => {
  const doc = cell()
  doc.decisions = []
  assert.deepEqual(standIn(doc, 'tcp', hand('Robotiq 2F-140')).held, { v_hand_length: 220.9, v_opening: 140 })
  assert.deepEqual(copyWith(doc, 'tcp', hand('Robotiq 2F-140'), 'AI: ').doc.decisions, [], 'nothing is decided for anybody')
})

test('a length worked out in another way is a refusal, not an answer about a hand that does not exist', () => {
  const doc = cell()
  tcpOf(doc).position.z = { $expr: 'v_hand_length + 10' }
  const { held, refusal } = standIn(doc, 'tcp', hand('Robotiq 2F-140'))
  assert.deepEqual(held, { v_opening: 140 })
  assert.match(refusal, /comes to 160 mm; Robotiq 2F-140 has 220.9 mm/)
})

test('one value for two numbers of the hand cannot be both', () => {
  const doc = cell()
  tcpOf(doc).hand.maxOpening = { $variable: 'v_hand_length' }
  assert.match(standIn(doc, 'tcp', hand('Robotiq 2F-140')).refusal, /Robotiq 2F-140 has/)
})

test('a copy has the hand and its numbers, and a decision on them is open again', () => {
  const doc = cell()
  doc.decisions[0].status = 'agreed'
  const { doc: copy, reopened, widened } = copyWith(doc, 'tcp', hand('Robotiq 2F-140'), 'AI: ')
  assert.deepEqual([reopened, widened], [['d_first_design'], []])
  assert.deepEqual(nominals(copy), { ...nominals(doc), v_hand_length: 220.9, v_opening: 140 })
  const [d] = copy.decisions
  assert.deepEqual([d.status, d.decidedBy], ['proposed', []])
  assert.match(d.rationale, /AI: v_hand_length 220.9, v_opening 140: Robotiq 2F-140\.$/)
  assert.deepEqual(tcpOf(copy).equipment, { model: 'Robotiq 2F-140', rev: 3 })
  assert.deepEqual(validateContext(copy).errors, [])
})

test('a hand outside the range widens it in the copy, and says so', () => {
  const { doc: copy, widened } = copyWith(cell('suction'), 'tcp', hand('Convum SGS PJG80'), 'AI: ')
  assert.deepEqual(widened, ['v_hand_length'])
  assert.deepEqual(copy.variables.find(v => v.ref === 'v_hand_length').domain, [72, 300])
  assert.deepEqual(validateContext(copy).errors, [])
})

test('what is signed stays: there is no copy with another number', () => {
  const doc = cell()
  doc.decisions[0].status = 'signed'
  const { doc: copy, refusal } = copyWith(doc, 'tcp', hand('Robotiq 2F-140'), 'AI: ')
  assert.equal(copy, null)
  assert.match(refusal, /d_first_design is signed: v_hand_length, v_opening/)
})

const camera = (model) => rowsOf(BUILT_IN, 'camera', model)[0]
const numberOf = (doc, ref, d = 460) => kpiWith(doc.requirements.find(r => r.ref === ref), { v_picture_distance: d }, doc.given)

test('a formula about the picture is brought to the camera that stands in', () => {
  for (const name of ['together', 'suction']) {
    const { doc, unclear } = standIn(cell(name), 'hand_camera', camera('RealSense D435'))
    const wide = 2 * Math.tan(87 / 2 * Math.PI / 180) * 460
    assert.ok(Math.abs(numberOf(doc, 'r_part_off_its_spot') / wide - 1) < 0.002, 'as wide as 87 degrees are')
    assert.ok(Math.abs(numberOf(doc, 'r_detail') / (1280 / wide) - 1) < 0.002)
    assert.deepEqual(unclear, {})
  }
})

test('a number the camera does not state is no number, and not the one of the camera before', () => {
  const { doc, unclear } = standIn(cell(), 'hand_camera', camera('Zivid 2+ M60'))
  assert.match(unclear.r_detail, /Zivid 2\+ M60 does not say how many pixels/)
  assert.equal(numberOf(doc, 'r_detail'), null)
  assert.ok(numberOf(doc, 'r_part_off_its_spot') > 400)
})

test('a formula that does not say what it counts gives no number with another camera', () => {
  const doc = cell()
  for (const r of doc.requirements) delete r.kpi.shows
  assert.deepEqual(Object.keys(standIn(doc, 'hand_camera', camera('RealSense D435')).unclear), ['r_detail', 'r_part_off_its_spot'])
  // The same numbers as before: then the formula still is right.
  const same = { kind: 'camera', model: 'The one there is', rev: 1, on: '2027-01-02', basis: 'measured', from: 'us', values: valuesIn(doc, 'hand_camera') }
  assert.deepEqual(standIn(doc, 'hand_camera', same).unclear, {})
})

test('a copy with another camera has the formulas that were asked, and says so at each', () => {
  const { doc: copy, rewritten, unclear } = copyWith(cell(), 'hand_camera', camera('Zivid 2+ M60'), 'AI: ')
  assert.deepEqual([rewritten, unclear], [['r_part_off_its_spot'], ['r_detail']])
  assert.match(copy.requirements.find(r => r.ref === 'r_part_off_its_spot').note, /AI: the formula is for Zivid 2\+ M60 now\.$/)
  assert.deepEqual(validateContext(copy).errors, [])
})

test('a camera with a lens sees what its maker says: the sensor behind the focal length', () => {
  // The lens maker's own angles on a sensor of 8.8 mm, brought to the 8.45 mm that are read: the two ways agree.
  const seen = (/** @type {number} */ deg) => Math.atan(Math.tan(deg * Math.PI / 360) * 2448 * 0.00345 / 8.8)
  for (const [mm, deg] of [[16, 30.8], [25, 20.0], [35, 14.3]]) {
    const { horizontal } = camera(`Basler a2A2440 + ${mm} mm lens`).values.camera.fovHalfAngles
    assert.ok(Math.abs(horizontal / seen(deg) - 1) < 0.01, `${mm} mm: ${horizontal} and ${seen(deg)}`)
  }
  assert.ok(Math.abs(camera('FLIR BFS-PGE-50S5 + 25 mm lens').values.camera.fovHalfAngles.horizontal - seen(18.9)) < 1e-4)
})

test('another arm does not take over how fast the joints of the one before speed up', () => {
  const arm = (model) => rowsOf(BUILT_IN, 'arm', model)[0], limit = (doc) => doc.specification.layout.entities.find(e => e.ref === 'robot_base').motion.jointAccelerationLimit
  assert.ok(limit(cell()))
  for (const doc of [standIn(cell(), 'robot_base', arm('UR20')).doc, copyWith(cell(), 'robot_base', arm('UR20'), 'AI: ').doc]) {
    assert.equal(limit(doc), undefined)
    assert.deepEqual(validateContext(doc).errors, [])
  }
  assert.ok(limit(standIn(cell(), 'robot_base', arm('UR5e')).doc), 'the same arm keeps it')
})
