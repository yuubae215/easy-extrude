/** ADR-259: the pose an answer is shown with is asked of another tool, and what comes back is set beside the claim. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import Ajv2020 from 'ajv/dist/2020.js'
import { load } from '@easy-extrude/proof-rapier'
import { armFromUrdf } from './ArmPreconditions.js'
import { judgeInLayout } from './PoseChecks.js'
import { layoutForChecks, predicateForChecks } from './LayoutReferences.js'
import { questionsOf, withValues } from './ManyTrial.js'
import { armCheckPose } from './SensingCheckOffers.js'
import { EVIDENCE, evidenceOf, poseClaimOf, poseQuestion } from './PoseEvidence.js'
import { isAnswer, PROOF_CONTRACT_VERSION, PROOF_QUESTION } from './ProofContract.js'
import { robotModelById } from '../domain/robotModel.js'

const read = path => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')
const contract = path => JSON.parse(read(`packages/proof-contract/${path}`))
const ajv = new Ajv2020({ strict: true, strictRequired: false, formats: { uri: true } })
const isQuestion = ajv.compile(contract('schema/pose-is-clear-question.schema.json')), keepsToSchema = ajv.compile(contract('schema/answer.schema.json'))
const arm = armFromUrdf('ur5e', read(robotModelById('ur5e').urdf)), armOf = () => arm

const DOC = JSON.parse(read('examples/cell_together_context.json'))
const YES = { v_hand_length: 195, v_opening: 128, v_picture_distance: 460, v_robot_distance: 650, v_lift: 140, v_joint_speed: 100, v_joint_acceleration: 250, v_grip_force: 50 }
/** One check of the template with these values, as the bar has it. */
function rowOf(ref, values, doc = DOC) {
  const tried = withValues(doc, values), { predicate } = doc.acceptance.find(c => c.ref === ref)
  return { ref, kind: predicate.kind, violations: [], ...questionsOf(doc, { armOf }).answerOf(ref, values), predicate: predicateForChecks(predicate, tried), layout: layoutForChecks(tried) }
}
async function asked(row, layout = row.layout) {
  const claim = poseClaimOf(row)
  assert.ok(claim, `${row.kind} claims nothing: ${row.status}`)
  const { question, notHanded } = poseQuestion(row, layout, armOf, [])
  assert.ok(isQuestion(question), JSON.stringify(isQuestion.errors))
  return { claim, question, said: evidenceOf(claim, (await load())(question), notHanded) }
}

test('the arm of the template: both tools say the same of every pose it is shown in, and the gap is the one worked out by hand', async () => {
  const gaps = {}
  for (const ref of ['a_can_grip', 'a_can_place', 'a_can_carry', 'a_camera_sees']) {
    const { said } = await asked(rowOf(ref, YES))
    assert.equal(said.kind, EVIDENCE.AGREES, ref)
    gaps[ref] = [said.about.between.standing, Math.round(said.about.value * 10) / 10]
  }
  // The part is 60 high and the fingers go 30 deep: their tips are 30 over what it stands on.
  assert.deepEqual(gaps.a_can_grip, ['tray', 30])
  assert.deepEqual(gaps.a_can_place, ['conveyor', 30])
})

test('a no is asked at the pose that is shown: the part in the hand is in the tray wall there too', async () => {
  const low = await asked(rowOf('a_can_carry', { ...YES, v_lift: 100 }))
  assert.deepEqual(low.claim, { touches: true, moving: 'held part', standing: 'tray' })
  assert.equal(low.said.kind, EVIDENCE.AGREES)
  assert.deepEqual(low.said.about.between, { moving: 'held part', standing: 'tray' })
  assert.ok(low.said.about.value <= low.said.about.needed)
})

const at = (x, y, z) => ({ x, y, z })
const HAND = { kind: 'parallelJaw', maxOpening: 100, fingerClearance: 10, body: { kind: 'cylinder', radius: 40, length: 90 }, fingers: { length: 110, thickness: 10, width: 20 } }
const cell = (things = [], put = {}) => ({ entities: [
  { ref: 'base', type: 'CoordinateFrame', name: 'base', robotRole: 'base', robotModel: 'ur5e', position: at(0, 0, 400) },
  { ref: 'tcp', type: 'CoordinateFrame', name: 'tcp', robotRole: 'tcp', mountedOn: 'flange', parentRef: 'base', position: at(0, 0, 200), hand: HAND },
  { ref: 'part', type: 'Solid', name: 'part', position: at(620, 0, 380), dimensions: at(120, 80, 60) },
  { ref: 'belt', type: 'Solid', name: 'belt', position: at(620, 600, 150), dimensions: at(400, 300, 300) },
  { ref: 'put', type: 'CoordinateFrame', name: 'put', parentRef: 'belt', position: at(0, 0, 150), putPlace: put },
  ...things,
] })
const solid = (ref, position, dimensions) => ({ ref, type: 'Solid', name: ref, position, dimensions })
const judged = (predicate, layout) => {
  const { pass, ...r } = judgeInLayout(predicate, layout, armOf)
  return { kind: predicate.kind, status: pass ? 'pass' : 'fail', ...r, predicate }
}
const grip = more => ({ kind: 'can_grip', robot: 'base', target: 'part', gripDepth: 30, clearance: 5, ...more })

test('each kind of answer that looks at what is around is asked, a yes and a no', async () => {
  const bench = solid('bench', at(620, 0, 170), at(500, 500, 340)), slab = solid('slab', at(620, 0, 450), at(300, 300, 20)), walls = [solid('wallA', at(620, 62, 400), at(300, 30, 200)), solid('wallB', at(620, -62, 400), at(300, 30, 200)), solid('wallC', at(702, 0, 400), at(30, 90, 200)), solid('wallD', at(538, 0, 400), at(30, 90, 200))]
  const seen = []
  for (const [predicate, layout] of [
    [grip(), cell([bench])],
    [grip(), cell([bench, slab, ...walls])],
    [grip({ kind: 'can_place', place: 'put' }), cell([bench], { turns: [90] })],
    [grip({ kind: 'can_place', place: 'put' }), cell([bench, solid('lid', at(620, 600, 400), at(400, 300, 20))])],
    [{ kind: 'collision_free', robot: 'base', target: 'part', clearance: 5 }, cell([bench])],
    [{ kind: 'collision_free', robot: 'base', target: 'part', clearance: 5 }, cell([bench, slab, ...walls])],
  ]) {
    const row = judged(predicate, layout)
    if (poseClaimOf(row) === null) { seen.push([row.kind, row.status, null]); continue }
    const { said } = await asked(row, layout)
    seen.push([row.kind, row.status, said.kind])
  }
  assert.deepEqual(seen, [
    ['can_grip', 'pass', 'agrees'], ['can_grip', 'fail', 'agrees'],
    ['can_place', 'pass', 'agrees'], ['can_place', 'fail', 'agrees'],
    ['collision_free', 'pass', 'agrees'], ['collision_free', 'fail', 'agrees'],
  ])
})

test('where the answer says nothing about touching there is nothing to ask', () => {
  const far = cell(); far.entities.find(e => e.ref === 'part').position = at(3000, 0, 380)
  assert.equal(poseClaimOf(judged(grip(), far)), null, 'it does not get there')
  assert.equal(poseClaimOf(judged({ kind: 'robot_reach', robot: 'base', target: 'part' }, cell())), null, 'the reach asks nothing about what is around')
  assert.equal(poseClaimOf(rowOf('a_joints_keep_up', YES)), null)
  assert.equal(poseClaimOf({ kind: 'hand_fits', status: 'pass', predicate: { kind: 'hand_fits' }, detail: null, violations: [] }), null)
  assert.equal(poseClaimOf({ ...rowOf('a_can_grip', YES), status: 'blocked' }), null)
  // A held part that touches on its way out: the pose that is shown is the one before it.
  const stopped = [{ phase: 'line', by: 'beam', part: 'held part', directions: 3, joints: [0, 0, 0, 0, 0, 0] }]
  const row = rowOf('a_can_grip', YES)
  assert.equal(poseClaimOf({ ...row, status: 'fail', detail: { ...row.detail, ok: 0, example: null, stopped } }), null)
})

const gap = (moving, standing, value, needed = 5) => ({ name: 'gap', value, needed, unit: 'mm', between: { moving, standing } })
const reply = (status, numbers, more = {}) => ({ contractVersion: PROOF_CONTRACT_VERSION, question: 'pose_is_clear', status, by: { id: 'x', version: '1' }, method: { kind: 'geometry', name: 'X' }, numbers, assumes: [], leavesOut: [], ...more })

test('a yes and a no against each other are told, with the gap they differ about', () => {
  const clear = { touches: false }, touches = { touches: true, moving: 'finger', standing: 'tray' }
  const found = evidenceOf(clear, reply('fail', [gap('elbow', 'shelf', 1, 0), gap('finger', 'tray', 2)]), [])
  assert.deepEqual([found.kind, found.about.between.moving], ['disagrees', 'finger'], 'the pair that is too near, not one that is merely nearer')
  const away = evidenceOf(touches, reply('pass', [gap('finger', 'tray', 80)]), [])
  assert.deepEqual([away.kind, away.rounding], ['disagrees', false])
  assert.equal(evidenceOf(touches, reply('pass', [gap('finger', 'tray', 6)]), []).rounding, true)
  const other = evidenceOf(touches, reply('fail', [gap('elbow', 'shelf', 1)]), [])
  assert.deepEqual([other.kind, other.about.between.moving], ['disagrees', 'elbow'], 'it touches something else than was said')
})

test('what is no answer says neither yes nor no', () => {
  const ok = reply('pass', [gap('finger', 'tray', 30)])
  for (const bad of [null, undefined, 'pass', {}, { ...ok, contractVersion: 1 }, { ...ok, by: undefined }, { ...ok, status: 'yes' }, { ...ok, numbers: [{ ...ok.numbers[0], value: NaN }] }, { ...ok, numbers: [{ ...ok.numbers[0], unit: 'm' }] },
    { ...ok, leavesOut: undefined }, reply('fail', ok.numbers), reply('pass', [gap('finger', 'tray', 1)])]) {
    assert.equal(evidenceOf({ touches: false }, bad, []).kind, EVIDENCE.CANNOT_TELL, JSON.stringify(bad))
  }
  assert.deepEqual(evidenceOf({ touches: false }, reply('blocked', [], { reason: 'no such shape' }), []), { kind: 'cannot_tell', reason: 'no such shape' })
})

test('what is read here as an answer is what the contract calls one', () => {
  assert.equal(PROOF_CONTRACT_VERSION, contract('contract-version.json').contractVersion)
  for (const name of ['pass', 'fail', 'blocked']) {
    const example = contract(`examples/answer-${name}.json`)
    assert.ok(isAnswer(example, PROOF_QUESTION.POSE_IS_CLEAR), name)
    for (const key of Object.keys(example)) {
      const { [key]: _, ...rest } = example
      assert.equal(isAnswer(rest, PROOF_QUESTION.POSE_IS_CLEAR), keepsToSchema(rest), `${name} without ${key}`)
    }
  }
})

test('the pose that is asked about is the pose that is shown', () => {
  const row = rowOf('a_can_grip', YES), { question } = poseQuestion(row, row.layout, armOf, [])
  const shown = { ...row, detail: { ...row.detail, example: { ...row.detail.example, joints: armCheckPose(row).joints.map((q, i) => (i === 0 ? q + 0.5 : q)) } } }
  assert.notDeepEqual(poseQuestion(shown, row.layout, armOf, []).question.moving, question.moving)
})
