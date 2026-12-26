/** ADR-214 D4 — a camera the arm carries: one pose that takes the picture. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { armFromUrdf } from './ArmPreconditions.js'
import { robotModelById } from '../domain/robotModel.js'
import { forwardKinematics } from '../robotics/Kinematics.js'
import { asksWristCamera } from './WristCamera.js'
import { judgeInLayout } from './PoseChecks.js'
import { resolveSensingOperands } from './SensingPreconditions.js'
import { cameraCheckLines, armCheckPose } from './SensingCheckOffers.js'

const arm = armFromUrdf('ur5e', readFileSync(new URL(`../../${robotModelById('ur5e').urdf}`, import.meta.url), 'utf8'))
const at = (x, y, z) => ({ x, y, z })
const HAND = { kind: 'parallelJaw', maxOpening: 100, fingerClearance: 10, body: { kind: 'cylinder', radius: 40, length: 90 }, fingers: { length: 110, thickness: 10, width: 20 } }
/** The camera stands `aside` from the flange's axis, looking the way the hand points. */
const cell = ({ aside = 75, look = null, things = [] } = {}) => ({ entities: [
  { ref: 'base', type: 'CoordinateFrame', name: 'base', robotRole: 'base', robotModel: 'ur5e', position: at(0, 0, 400) },
  { ref: 'tcp', type: 'CoordinateFrame', name: 'tcp', robotRole: 'tcp', mountedOn: 'flange', parentRef: 'base', position: at(0, 0, 200), hand: HAND },
  { ref: 'cam', type: 'CoordinateFrame', name: 'wrist', parentRef: 'tcp', position: at(0, aside, -160), camera: { fovHalfAngles: { horizontal: 0.168, vertical: 0.14 }, resolution: { width: 2448, height: 2048 } } },
  { ref: 'part', type: 'Solid', name: 'part', position: at(620, 0, 380), dimensions: at(120, 80, 60) },
  ...(look ? [{ ref: 'mark', type: 'CoordinateFrame', name: 'mark', parentRef: 'part', lookArea: { size: [30, 20] }, ...look }] : []),
  ...things,
] })
const sees = (more = {}) => ({ kind: 'camera_sees', camera: 'cam', target: 'part', lookDistance: 480, ...more })
const ask = (p = sees(), l = cell()) => judgeInLayout(p, l, () => arm)
const kinds = (r) => r.violations.map(v => v.kind)

test('the example pose really puts the lens 480 mm over the middle of the top, looking down', () => {
  const r = ask()
  assert.equal(r.pass, true)
  // The camera as the tool point: 40 mm along the flange, 75 beside it.
  const f = forwardKinematics({ ...arm.body.chain, tcp: { xyz: [0, 0.075, 0.04] } }, r.detail.example.joints)
  for (const [got, want] of [[f.position.x, 0.62], [f.position.y, 0], [f.position.z, 0.41 + 0.48 - 0.4]]) assert.ok(Math.abs(got - want) < 1e-5, `${got} ≠ ${want}`)
  assert.equal(armCheckPose({ status: 'pass', predicate: sees(), detail: r.detail }).robot, 'base')
})

test('too near is out of view, too far is out of reach, and a distance nobody said is asked for', () => {
  assert.ok(kinds(ask(sees({ lookDistance: 200 }))).every(k => k === 'out_of_view'))
  assert.deepEqual(kinds(ask(sees({ lookDistance: 1200 }))), ['arm_does_not_get_there'])
  assert.match(ask(sees({ lookDistance: undefined })).blockedBy.join(), /from how far "cam" takes the picture/)
  assert.throws(() => ask(sees({ lookDistance: -1 })), /lookDistance/)
})

test('its own hand in front of it, and a thing the arm would stand in', () => {
  assert.deepEqual(kinds(ask(sees(), cell({ aside: 0 }))), ['hand_in_the_picture'])
  const roof = { ref: 'roof', type: 'Solid', name: 'roof', position: at(620, 0, 1000), dimensions: at(900, 900, 100) }
  const r = ask(sees(), cell({ things: [roof] }))
  assert.deepEqual(r.violations.map(v => [v.kind, v.by]), [['arm_touches', 'roof']])
  for (const x of [r, ask(sees(), cell({ aside: 0 })), ask(sees({ lookDistance: 1200 }))]) {
    const lines = cameraCheckLines({ ...x, kind: 'camera_sees', status: 'fail' })
    assert.ok(lines.length > 0 && lines.every(s => !/undefined/.test(s)), lines.join('\n'))
  }
})

test('a place to look at is looked at squarely, on whichever face it is', () => {
  const S = Math.SQRT1_2
  const top = ask(sees({ target: 'mark', lookDistance: 300 }), cell({ look: { position: at(20, 0, 30) } }))
  assert.equal(top.pass, true)
  // On the face towards −Y (+Z of the frame along −Y): the lens stands out sideways.
  const side = ask(sees({ target: 'mark', lookDistance: 300 }), cell({ look: { position: at(0, -40, 0), rotation: { x: S, y: 0, z: 0, w: S } } }))
  assert.equal(side.pass, true)
  const f = forwardKinematics({ ...arm.body.chain, tcp: { xyz: [0, 0.075, 0.04] } }, side.detail.example.joints)
  assert.ok(Math.abs(f.position.y + 0.34) < 1e-5 && Math.abs(f.position.z + 0.02) < 1e-5, JSON.stringify(f.position))
})

test('only a camera on a robot\'s tcp; one that stands still has no distance to say', () => {
  const l = cell()
  assert.equal(asksWristCamera(sees(), l), true)
  const still = { entities: l.entities.map(e => (e.ref === 'cam' ? { ...e, parentRef: null, position: at(620, 0, 900) } : e)) }
  assert.equal(asksWristCamera(sees(), still), false)
  assert.equal(ask(sees(), still), null)
  assert.match(resolveSensingOperands(sees(), still).blockedBy.join(), /lookDistance|distance/)
})
