/**
 * ADR-197 S1b — checks offered from the selected part, the device rows, and the
 * joint adoption of a part and the camera or hand asked about it.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sensingCheckFor, sensingCheckRows, asksWhatIsAround, armCheckLines, cameraCheckLines, checksNaming, checkQuestion, armCheckPose, peopleLines, OFFERED_CHECK_KINDS } from './SensingCheckOffers.js'
import { SENSING_PREDICATE_KINDS } from './SensingPreconditions.js'
import { GRIP_PREDICATE_KINDS } from './GripPreconditions.js'
import { ARM_PREDICATE_KINDS, isNamedArmPredicate } from './ArmPreconditions.js'
import {
  CAMERA_DEVICE_PRESETS, HAND_DEVICE_PRESETS_BY_KIND, handDevicePresetsFor, withDevice, matchingDevice,
} from './DevicePresets.js'
import { DECLARED_GRIPPER_KINDS } from './GraspDeclarationCatalog.js'
import { addCheck, setCheckValue, removeDocEntry, createBlankDoc } from './DocBuilder.js'
import { cameraDeclarationOf, cameraSensingOf, withSensing, CAMERA_STATE } from '../domain/visionCamera.js'
import { resolveHand, defaultHandFor, HAND_STATE } from '../domain/robotHand.js'
import { planAdoptionOf, adoptionToast, ADOPTION_REFUSAL } from '../domain/sceneAdoption.js'
import { ADDED_CHECKS } from './AddedChecks.js'
import { questionParts } from '../view/TrialBarWords.js'
import { compileLayout } from '../layout/LayoutCompiler.js'

const CAMERA = { kind: 'camera_sees', id: 'c1', ref: 'cam', label: 'camera' }
const HAND = { kind: 'hand_fits', id: 't1', ref: 'tcp', label: 'robot_base' }

test('every check that names a device and a part is offered, and nothing else', () => {
  assert.deepEqual([...OFFERED_CHECK_KINDS].sort(), [...SENSING_PREDICATE_KINDS, ...ARM_PREDICATE_KINDS, ...GRIP_PREDICATE_KINDS, ...Object.keys(ADDED_CHECKS)].sort())
  for (const kind of ARM_PREDICATE_KINDS) assert.ok(isNamedArmPredicate(sensingCheckFor(kind, 'a', 'b').predicate), kind)
  assert.throws(() => sensingCheckFor('swept_volume', 'a', 'b'), /undeclared check kind/)
})

test('rows: one per device; a check is matched by what it names, whoever wrote it', () => {
  const part = { partId: 'p', partRef: 'box' }
  assert.deepEqual(sensingCheckRows({ ...part, devices: [] }, []), [])
  const mine = { ref: 'hand_written', status: 'pass', kind: 'camera_sees', needs: [], predicate: { kind: 'camera_sees', camera: 'cam', target: 'box', minPixels: 40 } }
  const others = { ref: 'x', status: 'pass', kind: 'camera_sees', needs: [], predicate: { kind: 'camera_sees', camera: 'cam', target: 'other' } }
  const rows = sensingCheckRows({ ...part, devices: [CAMERA, HAND] }, [others, mine])
  assert.deepEqual(rows.map(r => [r.kind, r.check?.ref ?? null, r.values[0].value]), [['camera_sees', 'hand_written', 40], ['hand_fits', null, null]])
  // Two checks about one pair stay two rows; a thing only on the screen has none.
  assert.equal(sensingCheckRows({ ...part, devices: [CAMERA] }, [mine, { ...mine, ref: 'second' }]).length, 2)
  assert.equal(sensingCheckRows({ ...part, partRef: null, devices: [CAMERA] }, [mine])[0].check, null)
})

test('an arm\'s check says from how many directions, what was asked, and what stopped it', () => {
  const detail = { directions: 100, rolls: 8, reached: 90, ok: 3, asked: ['atPart'], obstacles: ['shelf'], stopped: [{ phase: 'atPart', by: 'shelf', part: 'forearm_link', directions: 87 }], unreached: [{ directions: 10, stuck: { why: 'far', short: 41.6, joint: null, along: null, of: 100 } }], notJudged: [] }
  assert.deepEqual(armCheckLines({ detail }), ['works from 3 of 100 directions around the part (90 reach it)', 'asked at the part only'])
  assert.ok(armCheckLines({ detail: { ...detail, ok: 0 } }).includes('87: forearm link touches “shelf” at the part'))
  assert.ok(armCheckLines({ detail: { ...detail, ok: 0 } }).includes('10: the arm does not reach, it is 42 mm too short at best'))
  assert.ok(armCheckLines({ detail: { ...detail, obstacles: [] } }).some(l => /nothing else/.test(l)))
  assert.deepEqual(armCheckLines({ detail: null }), [])
  assert.throws(() => armCheckLines({ detail: { ...detail, asked: ['later'] } }), /undeclared phase/)
})

test('an answer is shown with the pose behind it; "cannot tell yet" has none to show', () => {
  const predicate = { kind: 'collision_free', robot: 'rb', target: 'part' }
  const detail = { directions: 100, ok: 3, example: { joints: [1] }, stopped: [{ phase: 'approachLine', by: 'shelf', part: 'forearm_link', directions: 40, joints: [2] }, { phase: 'approachLine', by: null, part: null, directions: 5, joints: [3], stuck: { why: 'flips', short: null, joint: null, along: 31.3, of: 300 } }] }
  const pose = (status, d = detail) => armCheckPose({ status, predicate, detail: d })
  assert.deepEqual(pose('pass'), { robot: 'rb', target: 'part', joints: [1], words: 'one of the 3 directions that work' })
  assert.deepEqual(pose('fail').joints, [2])
  assert.equal(pose('fail').words, 'where the forearm link touches “shelf” on the straight approach')
  assert.match(pose('fail', { ...detail, stopped: detail.stopped.slice(1) }).words, /^where there is a singularity after 31 mm of the 300 mm straight way/)
  assert.equal(pose('blocked'), null)
  assert.equal(pose('fail', { ...detail, stopped: [] }), null, 'nothing reaches: no pose exists')
  assert.equal(armCheckPose({ status: 'pass', predicate: { kind: 'camera_sees' }, detail: null }), null)
})

test('a new check asks only the relation; its value is set, taken off, and the check removed', () => {
  const blank = createBlankDoc('d')
  const one = addCheck(blank, sensingCheckFor('camera_sees', 'cam', 'box'))
  assert.deepEqual(one.acceptance, [{ ref: 'a_seen_cam_box', mode: 'static', predicate: { kind: 'camera_sees', camera: 'cam', target: 'box' }, requires: [] }])
  assert.equal(blank.acceptance?.length ?? 0, 0)
  const two = addCheck(one, sensingCheckFor('camera_sees', 'cam', 'box'))
  assert.equal(two.acceptance[1].ref, 'a_seen_cam_box_2')
  const asked = setCheckValue(one, 'a_seen_cam_box', 'minPixels', 40)
  assert.equal(asked.acceptance[0].predicate.minPixels, 40)
  assert.deepEqual(setCheckValue(asked, 'a_seen_cam_box', 'minPixels', null), one)
  assert.equal(removeDocEntry(one, 'check', 'a_seen_cam_box').acceptance.length, 0)
})

test('withSensing writes one fact over the stored camera and keeps the rest', () => {
  const stored = { fovHalfAngles: { horizontal: 0.5, vertical: 0.4 }, resolution: { width: 10, height: 20 } }
  assert.deepEqual(withSensing(stored, { depthRange: { near: 1, far: 2 } }), { ...stored, depthRange: { near: 1, far: 2 } })
  assert.deepEqual(withSensing(stored, { resolution: null }), { fovHalfAngles: stored.fovHalfAngles })
})

// ── devices ──────────────────────────────────────────────────────────────────

test('every device row is a valid declaration, names its source, and says what it leaves empty', () => {
  for (const p of CAMERA_DEVICE_PRESETS) {
    const frame = { camera: withDevice('camera', {}, p) }
    assert.equal(cameraDeclarationOf(frame).state, CAMERA_STATE.DECLARED, p.id)
    const sensing = cameraSensingOf(frame)
    assert.equal(sensing.state, CAMERA_STATE.DECLARED, p.id)
    assert.equal(sensing.resolution === null, /Resolution is left empty/.test(p.missing ?? ''), p.id)
  }
  for (const kind of DECLARED_GRIPPER_KINDS) for (const p of handDevicePresetsFor(kind)) {
    const r = resolveHand(withDevice(kind, defaultHandFor(kind), p))
    assert.equal(r.state, HAND_STATE.DECLARED, `${p.id}: ${r.errors}`)
    if (kind === 'parallelJaw') assert.equal(p.facts.minOpening === undefined, /Min opening is left empty/.test(p.missing ?? ''), p.id)
  }
  for (const p of [...CAMERA_DEVICE_PRESETS, ...Object.values(HAND_DEVICE_PRESETS_BY_KIND).flat()]) {
    assert.match(p.source.url, /^https:\/\//, p.id)
    assert.match(p.source.read, /^\d{4}-\d\d-\d\d$/, p.id)
  }
  assert.throws(() => handDevicePresetsFor('magnet'), /undeclared hand kind/)
})

test('the numbers are the sources’ own, converted', () => {
  const by = id => CAMERA_DEVICE_PRESETS.find(p => p.id === id).facts
  const deg = rad => Math.round(rad * 2 * 1800 / Math.PI) / 10
  assert.deepEqual(['horizontal', 'vertical'].map(k => deg(by('realsense-d435').fovHalfAngles[k])), [87, 58])
  // 570 × 460 mm at 600 mm.
  const m60 = by('zivid-2plus-m60').fovHalfAngles
  assert.deepEqual([m60.horizontal, m60.vertical].map(a => Math.round(2 * 600 * Math.tan(a))), [570, 460])
})

test('picking a device drops the last device’s facts, keeps ours, and is read back from the values', () => {
  const [d435, , m60] = CAMERA_DEVICE_PRESETS
  const first = withDevice('camera', { fovHalfAngle: 0.6 }, d435)
  assert.equal('fovHalfAngle' in first, false)
  assert.equal(matchingDevice('camera', first, CAMERA_DEVICE_PRESETS), d435)
  const second = withDevice('camera', first, m60)
  assert.equal('resolution' in second, false, 'the D435’s pixels must not stay on the M60')
  assert.equal(matchingDevice('camera', withSensing(second, { resolution: { width: 1, height: 1 } }), CAMERA_DEVICE_PRESETS), null)

  const jaws = handDevicePresetsFor('parallelJaw')
  const rg2 = withDevice('parallelJaw', { ...defaultHandFor('parallelJaw'), fingerClearance: 7 }, jaws.find(p => p.id === 'onrobot-rg2'))
  assert.deepEqual([rg2.minOpening, rg2.maxOpening, rg2.fingerClearance], [0, 110, 7])
  assert.equal('minOpening' in withDevice('parallelJaw', rg2, jaws[0]), false)
})

// ── joint adoption ───────────────────────────────────────────────────────────

/** A part, a camera and a robot carrying the part to a pallet, under screen ids (not the compiler's). */
function screenCell() {
  const at = (x) => ({ x, y: 0, z: 0 })
  const size = { x: 40, y: 40, z: 40 }
  const text = JSON.stringify(compileLayout({
    version: 'layout/1.1', strategy: 'manual',
    entities: [
      { ref: 'part', type: 'Solid', name: 'part', dimensions: size, position: at(0) },
      { ref: 'pallet', type: 'Solid', name: 'pallet', dimensions: size, position: at(500) },
      { ref: 'other', type: 'Solid', name: 'other', dimensions: size, position: at(900) },
      { ref: 'eye', type: 'CoordinateFrame', name: 'eye', position: { x: 0, y: 0, z: 900 }, camera: {} },
      { ref: 'base', type: 'CoordinateFrame', name: 'base', robotRole: 'base', position: at(-500), transfers: [{ from: 'part', to: 'pallet' }] },
      { ref: 'tool', type: 'CoordinateFrame', name: 'tool', robotRole: 'tcp', parentRef: 'base', position: { x: 0, y: 0, z: 300 } },
    ],
  }))
  return JSON.parse(text)
}
const idOf = (scene, name) => scene.objects.find(o => o.name === name).id

test('a part and a camera enter together, each once; what is not asked about stays out', () => {
  const scene = screenCell()
  scene.objects.find(o => o.name === 'base').transfers = null
  const ids = [idOf(scene, 'eye'), idOf(scene, 'part')]
  const plan = planAdoptionOf(scene, ids)
  assert.ok(plan.ok, JSON.stringify(plan))
  assert.deepEqual(plan.entities.map(e => e.ref).sort(), ids.map(id => plan.refOf.get(id)).sort())
  assert.equal(adoptionToast(plan, true), '"eye" and "part" were added to the document from the screen.')
  assert.equal(planAdoptionOf(scene, [ids[0], 'gone']).reason, ADOPTION_REFUSAL.NOT_ON_SCREEN)
})

test('a robot brings the ends of its transfers, and names the ones the document holds by their refs there', () => {
  const scene = screenCell()
  const tool = idOf(scene, 'tool'), part = idOf(scene, 'part'), pallet = idOf(scene, 'pallet')
  const all = planAdoptionOf(scene, [tool])
  assert.deepEqual(all.entities.map(e => e.name).sort(), ['base', 'pallet', 'part', 'tool'])
  // The edge has no direction: adopting an end brings the robot and the other end.
  assert.deepEqual(planAdoptionOf(scene, [pallet]).entities.map(e => e.name).sort(), ['base', 'pallet', 'part', 'tool'])
  const ends = all.entities.find(e => e.name === 'base').transfers[0]
  assert.deepEqual([ends.from, ends.to], [all.refOf.get(part), all.refOf.get(pallet)])

  const origin = scene.objects.find(o => o.parentId === pallet).id
  const held = planAdoptionOf(scene, [tool], {
    held: new Set([pallet, origin]), docRefOf: id => (id === pallet ? 'pallet-1' : null),
  })
  assert.deepEqual(held.entities.map(e => e.name).sort(), ['base', 'part', 'tool'])
  assert.equal(held.entities.find(e => e.name === 'base').transfers[0].to, 'pallet-1')
})

test('what the answer says about people: none declared, near, out of reach, not said', () => {
  const lines = (routes, within, unsaid = []) => peopleLines({ people: { routes, within }, unsaid }).join('\n')
  assert.match(lines([], []), /^people are not looked at/)
  assert.match(lines(['a', 'b'], ['a']), /looked at where people walk: “a”\nno pose of the arm reaches “b”/)
  assert.match(lines(['a'], []), /not a safety assessment/)
  assert.match(lines([], [], ['r']), /not said whether people walk on “r”/)
  assert.deepEqual(peopleLines({}), [], 'an answer that never asked it says nothing')
  const p = armCheckPose({ status: 'fail', predicate: { robot: 'rb', target: 'part' }, detail: { directions: 100, people: { routes: ['aisle'], within: ['aisle'] },
    stopped: [{ phase: 'atPart', by: 'aisle', part: 'wrist_1_link', directions: 4, joints: [1] }] } })
  assert.equal(p.words, 'where the wrist 1 link comes into “aisle”, where people walk, at the part')
})

test('a camera\'s check says why not, and that the part off its spot was not looked at (ADR-208)', () => {
  const check = (violations, detail) => ({ kind: 'camera_sees', violations, detail: { corners: 4, margin: null, pixels: 500, ...detail } })
  assert.deepEqual(cameraCheckLines(check([], {})), ['this answer leaves out: a part that stands off its spot'])
  assert.deepEqual(cameraCheckLines(check([{ kind: 'out_of_view', cornersOutside: 2 }], { margin: 10 })), ['2 of its 4 corners can fall outside the view'])
  assert.deepEqual(cameraCheckLines(check([], { pixels: undefined })), ['this answer leaves out: how many pixels are on it, a part that stands off its spot'])
  assert.deepEqual(cameraCheckLines(check([], { pixels: null, margin: 5 })), [], 'asked, but behind the camera: the violation says it')
  assert.deepEqual(cameraCheckLines({ kind: 'camera_sees', violations: [], detail: null }), [], 'nothing judged, nothing said')
  assert.throws(() => cameraCheckLines(check([{ kind: 'new' }], {})), /undeclared violation/)
  const about = { ref: 'c', status: 'blocked', needs: ['a size'], kind: 'camera_sees', placeName: 'Barcode', predicate: { kind: 'camera_sees', camera: 'cam', target: 'box_place_1' } }
  assert.match(checksNaming([about], ['cam'])[0].question, /“Barcode”/)
  assert.deepEqual(checksNaming([about], ['cam'])[0].why, ['a size'])
})

test('one row per place to put down; a camera on the arm is asked from how far (ADR-214)', () => {
  const robot = { id: 'r1', ref: 'rb', label: 'arm' }
  const to = (ref, name) => ({ kind: 'can_place', ...robot, place: { ref, name } })
  const sensing = { partId: 'p', partRef: 'box', devices: [{ ...CAMERA, wrist: true }, { kind: 'can_grip', ...robot }, to('belt_spot', 'Belt'), to('rack_spot', 'Rack')] }
  const { ref, predicate } = sensingCheckFor('can_place', 'rb', 'box', 'belt_spot')
  assert.deepEqual(predicate, { kind: 'can_place', robot: 'rb', target: 'box', place: 'belt_spot' })
  assert.notEqual(ref, sensingCheckFor('can_place', 'rb', 'box', 'rack_spot').ref)
  const asked = { ref, kind: 'can_place', status: 'blocked', needs: ['a depth'], putName: 'Belt', predicate }
  const rows = sensingCheckRows(sensing, [asked])
  assert.deepEqual(rows.map(r => [r.kind, r.check?.ref ?? null]), [['camera_sees', null], ['can_grip', null], ['can_place', ref], ['can_place', null]])
  assert.match(rows[2].question, /put it down at “Belt” without changing its hold/)
  assert.deepEqual(rows[2].values.map(v => v.key), ['gripDepth', 'preGraspDistance', 'clearance', 'peopleClearance'])
  assert.equal(rows[0].values[0].key, 'lookDistance')
  assert.equal(sensingCheckRows({ ...sensing, devices: [CAMERA] }, [])[0].values.some(v => v.key === 'lookDistance'), false)
  for (const thing of ['rb', 'box', 'belt_spot']) assert.equal(checksNaming([asked], [thing]).length, 1, thing)
  assert.match(checksNaming([asked], ['belt_spot'])[0].question, /“Belt”/)
  assert.deepEqual([{ ...CAMERA, wrist: true }, CAMERA, HAND, { kind: 'can_grip' }, { kind: 'robot_reach' }].map(asksWhatIsAround), [true, false, false, true, false])
})

test('the question of every kind can be cut at its names, in the order they are named', () => {
  for (const kind of OFFERED_CHECK_KINDS) {
    const { ref, predicate } = sensingCheckFor(kind, 'arm', 'part', 'spot')
    const [named] = checksNaming([{ ref, kind, predicate, status: 'blocked', needs: [], putName: 'Belt' }], ['part'])
    // Only a kind that asks for a place writes it in its question.
    const about = named.question.includes('“Belt”') ? named.about : named.about.slice(0, 2)
    assert.deepEqual(questionParts({ ...named, about }).filter(p => p.ref).map(p => p.ref), about.map(a => a.ref), kind)
  }
})

test('too far, too close and the wrong height are three sentences (#615)', () => {
  const unreached = [{ directions: 100, stuck: { why: 'far', short: 90, joint: null, along: null, of: null } }]
  const lines = toReach => armCheckLines({ detail: { directions: 100, rolls: 8, reached: 0, ok: 0, asked: ['atPart'], stopped: [], unreached, toReach } })
  const say = toReach => lines(toReach)[0]
  assert.equal(lines({ move: 'nearer', mm: 90, away: 1176 }).filter(l => /90 mm/.test(l)).length, 1, 'how much is missing is said once')
  assert.match(say({ move: 'nearer', mm: 90, away: 1176 }), /^too far: .*1176 mm.*90 mm nearer/)
  assert.match(say({ move: 'further', mm: 40, away: 60 }), /^too close: .*40 mm further out/)
  assert.match(say({ move: 'toShoulder', mm: 300, away: 0 }), /^too high or too low/)
  assert.throws(() => say({ move: 'sideways', mm: 1, away: 1 }), /undeclared move/)
})

test('a check that lists its measurements names no device and part, and has no question', () => {
  assert.equal(checkQuestion({ ref: 'a_fence_clearance', kind: 'collision_free', predicate: { kind: 'collision_free', scope: 'env', clearance: 25, contacts: [] } }), null)
  assert.equal(checkQuestion({ ref: 'a_tcp_reach', kind: 'robot_reach', predicate: { kind: 'robot_reach', marginMin: 25, targets: [] } }), null)
})
