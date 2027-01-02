/** Equipment: a row never changes, and a project changes only when somebody takes one (ADR-258). */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { validateContext } from './ContextValidator.js'
import { compileContext } from './ContextCompiler.js'
import { layoutForChecks } from './LayoutReferences.js'
import { BUILT_IN, differsFrom, equipmentFile, equipmentIn, mergedLists, modelsOf, nextRow, planTake, readEquipmentFile, rowIssues, rowsOf, valuesIn } from './Equipment.js'

const example = () => JSON.parse(readFileSync(new URL('../../examples/cell_together_context.json', import.meta.url), 'utf8'))
const entity = (doc, ref) => doc.specification.layout.entities.find(e => e.ref === ref)
const row = (more = {}) => ({ kind: 'hand', model: 'Jaw 60', rev: 1, on: '2026-12-31', basis: 'measured', from: 'Calipers', values: { mass: 0.9, hand: { kind: 'parallelJaw', maxOpening: 60, body: { kind: 'cylinder', radius: 40, length: 90 }, fingers: { length: 72, thickness: 12, width: 20 }, drive: { kind: 'pneumatic', speed: 80, delay: 0.03, timeConstant: 0.05 } } }, ...more })
const said = (more = {}) => { const { rev: _rev, ...rest } = row(more); return rest }
const lineOf = (plan, path) => plan.lines.find(l => l.path === path)

test('every row that comes with the app is a row; a hand with its size is version 2, one that counts its closing version 3, and each says what it adds', () => {
  for (const r of BUILT_IN) assert.deepEqual([r.model, rowIssues(r), !r.why], [r.model, [], r.rev === 1])
  assert.deepEqual(BUILT_IN.filter(r => r.rev !== 1).map(r => [r.model, r.rev]), [['Robotiq 2F-85', 2], ['Robotiq 2F-85', 3], ['Robotiq 2F-140', 2], ['Robotiq 2F-140', 3], ['OnRobot RG2', 2], ['OnRobot RG2', 3]])
  assert.equal(new Set(BUILT_IN.map(r => `${r.model} ${r.rev}`)).size, BUILT_IN.length, 'no name stands for two of them')
})

test('the size of each maker\'s hand is that of its drawing, open: how far out, how wide, how thick a finger', () => {
  // Height open + coupling, width over all, width over the fingertips: each a number that stands on the drawing.
  const drawn = { 'Robotiq 2F-85': [149.3 + 11.2, 152.4, 100.6], 'Robotiq 2F-140': [209.7 + 11.2, 207, 155.6], 'OnRobot RG2': [174, 149, 124] }
  for (const [model, [out, wide, tips]] of Object.entries(drawn)) {
    const { hand, position } = BUILT_IN.find(r => r.model === model && r.rev === 2).values, near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${model}: ${a}, drawn ${b}`)
    near(position.z, out)
    near(hand.body.size[2] + hand.fingers.length, out)
    near(hand.body.size[0], wide)
    near(hand.maxOpening + 2 * hand.fingers.thickness, tips)
  }
})

test('a maker\'s hand taken into the sample is its own size, once the project has the length for it', () => {
  const two = BUILT_IN.find(r => r.model === 'Robotiq 2F-140' && r.rev === 2), doc = example()
  assert.match(planTake(doc, 'tcp', two).refusal, /off the fingers.*it ends 220\.9 mm from the flange: set that length first/)
  Object.assign(doc.decisions[0].nominals, { v_hand_length: 220.9, v_opening: 140 })
  const plan = planTake(doc, 'tcp', two), hand = layoutForChecks(plan.doc).entities.find(e => e.ref === 'tcp').hand
  assert.equal(plan.refusal, null)
  assert.deepEqual([hand.body.size, hand.fingers, hand.look, hand.maxOpening], [two.values.hand.body.size, two.values.hand.fingers, 'links', 140])
  assert.deepEqual(validateContext(plan.doc).errors, [])
})

test('taking a row writes the numbers, through the facts, and leaves alone what the project decides', () => {
  const doc = example(), before = structuredClone(doc), plan = planTake(doc, 'tcp', row())
  assert.deepEqual(doc, before, 'the document given is not touched')
  assert.equal(plan.refusal, null)
  const tcp = entity(plan.doc, 'tcp')
  assert.deepEqual(tcp.equipment, { model: 'Jaw 60', rev: 1 })
  assert.equal(tcp.hand.fingers.thickness, 12)
  assert.equal(tcp.mass, 0.9)
  // The opening is a variable. The finger is the device itself: what was worked out from a variable gives way (ADR-265).
  assert.deepEqual([tcp.hand.maxOpening, tcp.hand.fingers.length], [{ $variable: 'v_opening' }, 72])
  assert.deepEqual([lineOf(plan, 'hand.maxOpening').what, lineOf(plan, 'hand.fingers.length').what], ['decided', 'change'])
  // The speed is a fact: it takes the number, and how it is known.
  assert.deepEqual(tcp.hand.drive.speed, { $fact: 'f_grip_speed.attrs.value.value' })
  const speed = plan.doc.given.find(f => f.ref === 'f_grip_speed')
  assert.deepEqual([speed.attrs.value, speed.status], [{ value: 80, unit: 'mm/s' }, 'measured'])
  assert.equal(lineOf(plan, 'hand.drive.delay').what, 'basis', 'the same number, no longer only assumed')
  // Friction and force are the project's: the row cannot state them, so they stay.
  assert.deepEqual(tcp.hand.hold, entity(doc, 'tcp').hand.hold)
  assert.deepEqual([plan.doc.decisions, plan.doc.approvals, plan.doc.variables], [doc.decisions, doc.approvals, doc.variables])
  assert.deepEqual(validateContext(plan.doc).errors, [])
  compileContext(plan.doc)
})

test('a newer version changes no project: it is told, and its numbers come only when it is taken', () => {
  const taken = planTake(example(), 'tcp', row()).doc, frozen = JSON.stringify(taken), judged = JSON.stringify(layoutForChecks(taken))
  const { row: second } = nextRow([row()], said({ why: 'The finger was measured with its rubber', values: { ...row().values, hand: { ...row().values.hand, fingers: { length: 72, thickness: 10, width: 20 } } } }), { isNew: false })
  assert.equal(second.rev, 2)
  const now = equipmentIn(taken, [...BUILT_IN, row(), second]).find(e => e.ref === 'tcp')
  assert.equal(JSON.stringify(taken), frozen)
  assert.equal(JSON.stringify(layoutForChecks(taken)), judged)
  assert.deepEqual([now.is.rev, now.newer.rev, now.differs], [1, 2, now.differs])
  assert.deepEqual(now.differs.map(l => l.path), ['hand.maxOpening'], 'the project still opens 124 mm wide, and this hand does not (ADR-274)')
  const plan = planTake(taken, 'tcp', second)
  assert.deepEqual(plan.lines.filter(l => l.what === 'change').map(l => [l.path, l.now, l.then]), [['hand.fingers.thickness', 12, 10]])
  assert.equal(entity(plan.doc, 'tcp').equipment.rev, 2)
  assert.equal(equipmentIn(plan.doc, [...BUILT_IN, row(), second]).find(e => e.ref === 'tcp').newer, null)
})

test('a number changed in the project is told as different; a row the list does not have is told as not there, never filled in', () => {
  const taken = planTake(example(), 'tcp', row()).doc
  entity(taken, 'tcp').hand.fingers.width = 33
  const [here] = equipmentIn(taken, [row()]).filter(e => e.ref === 'tcp')
  assert.deepEqual(here.differs.map(l => [l.path, l.now, l.then]), [['hand.maxOpening', 124, 60], ['hand.fingers.width', 33, 20]])
  const [away] = equipmentIn(taken, BUILT_IN).filter(e => e.ref === 'tcp')
  assert.deepEqual([away.is, away.row, away.newer, away.differs], [{ model: 'Jaw 60', rev: 1 }, null, null, []])
  assert.deepEqual(rowsOf(BUILT_IN, 'hand', 'Jaw 60'), [])
  assert.deepEqual(equipmentIn(example(), BUILT_IN).map(e => [e.ref, e.is]), [['robot_base', null], ['tcp', null], ['hand_camera', null]])
})

test('a fact another thing reads too stays: the number is written on this one alone', () => {
  const doc = example(), other = structuredClone(entity(doc, 'tcp'))
  doc.specification.layout.entities.push({ ...other, ref: 'tcp_2' })
  const after = planTake(doc, 'tcp', row()).doc
  assert.equal(entity(after, 'tcp').hand.drive.speed, 80)
  assert.deepEqual(after.given, doc.given)
})

test('another model does not keep what only the last one stated; the same model does', () => {
  const doc = example(), camera = BUILT_IN.find(r => r.model === 'Zivid 2+ M60')
  const plan = planTake(doc, 'hand_camera', camera)
  assert.equal(lineOf(plan, 'camera.resolution.width').what, 'gone')
  const seen = entity(plan.doc, 'hand_camera').camera
  assert.equal('resolution' in seen, false)
  assert.deepEqual(seen.minVisible, entity(doc, 'hand_camera').camera.minVisible, 'what the camera has to see is the project\'s')
  seen.resolution = { width: 2448, height: 2048 }
  const again = planTake(plan.doc, 'hand_camera', camera)
  assert.equal(differsFrom(again.lines), false)
  assert.deepEqual(entity(again.doc, 'hand_camera').camera.resolution, { width: 2448, height: 2048 })
})

test('a cup in place of a jaw is another hand: nothing of the jaw is left in it', () => {
  const cup = BUILT_IN.find(r => r.model === 'OnRobot VG10 ⌀30'), plan = planTake(example(), 'tcp', cup)
  assert.deepEqual(entity(plan.doc, 'tcp').hand, { kind: 'suction', cupDiameter: 30 })
  assert.ok(plan.lines.some(l => l.path === 'hand' && l.what === 'gone'))
  assert.deepEqual(validateContext(plan.doc).errors.filter(e => /hand|equipment/.test(e)), [])
  const round = example()
  entity(round, 'tcp').hand.body = { kind: 'cylinder', radius: 40, length: 90 }
  const box = planTake(round, 'tcp', row({ values: { hand: { ...row().values.hand, body: { kind: 'box', size: [80, 60, 90] } } } }))
  assert.deepEqual(entity(box.doc, 'tcp').hand.body, { kind: 'box', size: [80, 60, 90] })
})

test('a row that does not go with a decided value is refused, with the reason', () => {
  const doc = example(), opening = layoutForChecks(doc).entities.find(e => e.ref === 'tcp').hand.maxOpening
  const { refusal } = planTake(doc, 'tcp', row({ values: { hand: { kind: 'parallelJaw', maxOpening: opening + 60, minOpening: opening + 50 } } }))
  assert.match(refusal, /minOpening/)
})

test('a formula of the shape stays where the row does not state the whole shape, or says the same number', () => {
  const part = row({ values: { hand: { ...row().values.hand, body: undefined } } })
  assert.equal(lineOf(planTake(example(), 'tcp', part), 'hand.fingers.length').what, 'decided')
  const same = row({ values: { hand: { ...row().values.hand, fingers: { length: 60, thickness: 10, width: 20 } } } })
  assert.deepEqual(entity(planTake(example(), 'tcp', same).doc, 'tcp').hand.fingers.length, { $expr: 'v_hand_length - 90' })
})

test('a hand that does not come to where the project has the TCP is refused, with both numbers', () => {
  const long = row({ values: { hand: { ...row().values.hand, body: { kind: 'cylinder', radius: 40, length: 170 } } } })
  assert.match(planTake(example(), 'tcp', long).refusal, /150 mm from the flange\) is off the fingers \(170–242 mm\)/)
})

test('what a project says of a hand can go into the list, without what nobody decided', () => {
  const values = valuesIn(example(), 'tcp')
  assert.equal(values.hand.fingers.thickness, 10)
  assert.equal('hold' in values.hand, false)
  const { row: made } = nextRow(BUILT_IN, { ...said(), values }, { isNew: true })
  const before = example(), { doc, lines } = planTake(before, 'tcp', made)
  assert.equal(differsFrom(lines), false)
  assert.deepEqual(layoutForChecks(doc).entities.map(({ equipment: _is, ...e }) => e), layoutForChecks(before).entities, 'the project only names it')
  assert.equal(doc.given.find(f => f.ref === 'f_grip_speed').status, 'measured', 'and knows how its numbers are known')
  assert.deepEqual(equipmentIn(doc, [made]).find(e => e.ref === 'tcp').differs, [])
})

test('a version is never changed or given out twice, and says what it changes', () => {
  const list = [...BUILT_IN, row()]
  const no = (more, how = { isNew: false }) => nextRow(list, said(more), how).refusal
  assert.match(no({}), /Nothing is different/)
  assert.match(no({ values: { ...row().values, mass: 1 } }), /what this version changes/)
  assert.match(no({ model: ' jaw  60', values: { ...row().values, mass: 1 } }, { isNew: true }), /already/)
  assert.match(no({ kind: 'camera', values: { camera: {} } }), /another kind/)
  assert.match(no({ values: { hand: { kind: 'parallelJaw' } }, why: 'x' }), /maxOpening/)
  assert.match(no({ from: ' ', why: 'x' }), /where the numbers are from/)
  const made = nextRow(list, said({ model: 'JAW 60', why: 'x', values: { ...row().values, mass: 1 } }), { isNew: false, after: 4 }).row
  assert.deepEqual([made.model, made.rev], ['Jaw 60', 5], 'one model keeps one spelling, and a version some project names is left out')
})

test('two lists come together; of two that say different things of one version, the one here stays', () => {
  const other = row({ basis: 'assumed' }), third = row({ rev: 3, why: 'x' })
  const { rows, added, differing } = mergedLists([row()], [row(), other, third, ...BUILT_IN])
  assert.deepEqual([rows, added, differing], [[row(), third], [third], [other]])
})

test('a file of the list is read back; a row with a name it does not know is counted, not guessed', () => {
  const file = JSON.parse(JSON.stringify(equipmentFile([row()])))
  assert.deepEqual(readEquipmentFile(file), { rows: [row()], unread: 0 })
  file.equipment.push(row({ values: { hand: { kind: 'parallelJaw', maxOpening: 60, finger: 5 } } }), row({ values: { hand: { kind: 'parallelJaw', maxOpening: '60' } } }), null)
  assert.deepEqual(readEquipmentFile(file), { rows: [row()], unread: 3 })
  assert.equal(readEquipmentFile({ version: 'context/0.7' }), null)
  assert.equal(readEquipmentFile(null), null)
})

test('only an arm, a hand or a camera names a row (R19)', () => {
  const doc = example()
  entity(doc, 'tcp').equipment = { model: 'Jaw 60', rev: 0 }
  doc.specification.layout.entities.find(e => e.type === 'Solid').equipment = { model: 'Table', rev: 1 }
  assert.equal(validateContext(doc).errors.filter(e => /equipment/.test(e)).length, 2)
})
