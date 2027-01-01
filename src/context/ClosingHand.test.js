/** ADR-266: fingertips that come out as the hand closes, and cups in rows. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { armFromUrdf, handOn, readRobot } from './ArmPreconditions.js'
import { BUILT_IN } from './Equipment.js'
import { judgeInLayout } from './PoseChecks.js'
import { armCheckPose } from './SensingCheckOffers.js'
import { judgeHandFits } from './SensingPreconditions.js'
import { matchingDevice, withDevice, handDevicePresetsFor } from './DevicePresets.js'
import { robotModelById } from '../domain/robotModel.js'
import { cupMiddles, cupsReach, cupsSpan, furthestShift, handMountGap, handTipZ, resolveHand, tipShift, wireGripperFromHand } from '../domain/robotHand.js'
import { closingParts, toolParts } from '../domain/robotTool.js'
import { forwardKinematics } from '../robotics/Kinematics.js'
import { waysToHold } from '../robotics/gripSurvey.js'

const arm = armFromUrdf('ur5e', readFileSync(new URL(`../../${robotModelById('ur5e').urdf}`, import.meta.url), 'utf8')), armOf = () => arm
const at = (x, y, z) => ({ x, y, z }), near = (a, b, by = 1e-6) => assert.ok(Math.abs(a - b) <= by, `${a}, not ${b}`)
const handOf = (model, rev) => resolveHand(BUILT_IN.find(r => r.model === model && r.rev === rev).values.hand).hand
const linked = ['Robotiq 2F-85', 'Robotiq 2F-140', 'OnRobot RG2'].map(model => handOf(model, 3))
/** A 120 × 80 × 60 part on a bench, and the hand over it. */
const cell = (hand) => ({ entities: [
  { ref: 'base', type: 'CoordinateFrame', name: 'base', robotRole: 'base', robotModel: 'ur5e', position: at(0, 0, 400) },
  { ref: 'tcp', type: 'CoordinateFrame', name: 'tcp', robotRole: 'tcp', mountedOn: 'flange', parentRef: 'base', position: at(0, 0, handTipZ(hand)), hand },
  { ref: 'part', type: 'Solid', name: 'part', position: at(560, 0, 380), dimensions: at(120, 80, 60) },
  { ref: 'bench', type: 'Solid', name: 'bench', position: at(560, 0, 175), dimensions: at(400, 400, 350) },
] })
const grip = (gripDepth = 25) => ({ kind: 'can_grip', robot: 'base', target: 'part', gripDepth, clearance: 2, preGraspDistance: 60 })
/** Of a point so far out from the flange, in the pose that is shown: how deep it is in the part, and that it is in the middle otherwise. */
function deepIn(r, out) {
  const { position: p } = forwardKinematics({ ...arm.body.chain, tcp: { xyz: [0, 0, out / 1000] } }, r.detail.example.joints)
  const inside = [60 - Math.abs(p.x * 1000 - 560), 40 - Math.abs(p.y * 1000), 30 - Math.abs(p.z * 1000 + 400 - 380)], middle = [60, 40, 30]
  const along = inside.findIndex((d, i) => inside.every((o, j) => j === i || Math.abs(o - middle[j]) < 0.05))
  assert.ok(along >= 0, JSON.stringify(inside))
  return inside[along]
}

test('the tips go round the link: 0 wide open, the drawing\'s number closed, and a link\'s length from its pin all the way', () => {
  for (const hand of linked) {
    const { link, travel } = hand.swing, half = hand.maxOpening / 2, tips = [0, 0.2, 0.5, 0.8, 1].map(k => ({ beside: half * (1 - k), out: tipShift(hand, hand.maxOpening * (1 - k)) }))
    near(tips[0].out, 0); near(tips.at(-1).out, travel)
    // The pin is where the first two circles round the ends cross; every other tip is as far from it.
    const [a, b] = [tips[0], tips.at(-1)], m = { beside: (a.beside + b.beside) / 2, out: (a.out + b.out) / 2 }, chord = Math.hypot(a.beside - b.beside, a.out - b.out), up = Math.sqrt(link ** 2 - chord ** 2 / 4)
    const pin = { beside: m.beside - up * (b.out - a.out) / chord, out: m.out - up * (a.beside - b.beside) / chord }
    for (const t of tips) near(Math.hypot(t.beside - pin.beside, t.out - pin.out), link)
  }
  // The RG2's own work range: 81.8 mm below the housing at the middle, 42.6 at 110.
  near(linked[2].fingers.length + tipShift(linked[2], 0), 81.8)
  assert.equal(tipShift(handOf('OnRobot RG2', 2), 30), 0, 'a hand that does not say so stays as it was')
})

test('every place of a closing finger is inside the boxes that are judged', () => {
  for (const hand of linked) for (const width of [0, 20, 55, 80]) {
    const boxes = closingParts(hand, 0.2, width).slice(1)
    for (let opening = width; opening <= hand.maxOpening; opening += 1) {
      for (const f of toolParts({ ...hand, opening }, 0.2).slice(1)) {
        // By its inner and outer face: each stands in a box that reaches as far out.
        for (const x of [f.center[0] - f.size[0] / 2 + 1e-9, f.center[0], f.center[0] + f.size[0] / 2 - 1e-9]) {
          assert.ok(boxes.some(b => Math.abs(x - b.center[0]) <= b.size[0] / 2 && f.center[2] + f.size[2] / 2 <= b.center[2] + b.size[2] / 2 + 1e-9), `${opening} at ${x}`)
        }
      }
      assert.ok(furthestShift(hand, hand.maxOpening, width) >= tipShift(hand, opening) - 1e-9)
    }
  }
})

test('the part is held where the closed tips are: the flange stands back by as much as they come out', () => {
  const [open, closing] = [2, 3].map(rev => judgeInLayout(grip(), cell(handOf('OnRobot RG2', rev)), armOf))
  assert.deepEqual([open.pass, closing.pass], [true, true])
  const hand = linked[2], out = tipShift(hand, closing.detail.example.width)
  assert.ok(closing.detail.example.width === 80 || closing.detail.example.width === 60)
  near(deepIn(closing, handTipZ(hand) + out), 25, 1e-2)
  near(deepIn(open, handTipZ(hand)), 25, 1e-2)
  assert.ok(out > 20, 'so much deeper than asked the real tips went before')
  assert.equal(armCheckPose({ ...closing, status: 'pass', predicate: grip() }).width, closing.detail.example.width)
  assert.equal(armCheckPose({ ...open, status: 'pass', predicate: grip() }).width, undefined)
})

test('a hand on a rail is asked as it always was', () => {
  const entities = cell(handOf('Zimmer GEP2010', 1)).entities, r = readRobot(new Map(entities.map(e => [e.ref, e])), entities, 'base', 'can_grip')
  assert.equal(r.closedOn, null)
  assert.deepEqual(handOn(r, 20), { tool: r.tool, handLength: 99.5 })
})

test('a swing that cannot be is told, and another device does not keep the last one\'s', () => {
  const hand = linked[2], errors = (swing, more = {}) => resolveHand({ ...hand, ...more, swing }).errors
  assert.match(errors({ link: 30, travel: 39.2 })[0], /a link this short/)
  assert.match(errors({ link: 55 })[0], /needs link > 0 and travel > 0/)
  assert.match(errors(hand.swing, { body: undefined, fingers: undefined })[0], /needs the housing and the fingers/)
  const robotiq = handDevicePresetsFor('parallelJaw')[0], next = withDevice('parallelJaw', hand, robotiq)
  assert.equal(next.swing, undefined)
  assert.equal(matchingDevice('parallelJaw', linked[0], handDevicePresetsFor('parallelJaw')).id, 'robotiq-2f85')
})

test('cups in rows all sit on the part, and a cup alone as before', () => {
  const hand = handOf('OnRobot VGC10', 1), fits = (size) => judgeHandFits({ hand, target: { ref: 'part', size }, gripDepth: null })
  assert.deepEqual(cupsSpan(hand), [65, 65])
  assert.equal(fits(at(65, 65, 10)).pass, true)
  assert.deepEqual(fits(at(64, 200, 60)).violations[0].need, [65, 65])
  // The faces that take it, each from both sides: 65 square only along its sides, 85 square at 45° too.
  const turnsOn = (size) => waysToHold(hand, size, 0).filter(w => w.approach.z === -1).length
  assert.deepEqual([64, 65, 78, 80, 85].map(a => turnsOn(at(a, a, 10))), [0, 4, 4, 8, 8])
  const one = { kind: 'suction', cupDiameter: 40 }
  assert.deepEqual([39, 40].map(a => waysToHold(one, at(a, 90, 10), 0).length), [0, 16])
  // A long one goes across a wide part and not across a narrow one.
  const long = handOf('Schmalz FMG 12 ⌀20', 1)
  assert.deepEqual(cupsSpan(long), [170, 50])
  assert.deepEqual([at(180, 60, 20), at(60, 180, 20), at(160, 160, 20)].map(size => judgeHandFits({ hand: long, target: { ref: 'part', size }, gripDepth: null }).pass), [true, true, false])
  assert.ok(waysToHold(long, at(60, 180, 20), 0).every(w => Math.abs(w.closing.y) > 0.99))
})

test('cups in rows hold a tipping part by the row that is farthest out, as worked out row by row', () => {
  for (const model of ['OnRobot VGC10', 'OnRobot VGP20', 'Schmalz FMG 12 ⌀20']) {
    const hand = handOf(model, 1), middles = cupMiddles(hand), { tip } = cupsReach(hand)
    // Tipped by 1 about either axis, each row pulls in proportion to how far out it is; of the weaker axis the outermost row needs, for all cups alike:
    const needs = ['x', 'y'].map(a => { const most = Math.max(...middles.map(m => m[a])); return most ? middles.length * most / middles.reduce((sum, m) => sum + m[a] ** 2, 0) : 0 })
    near(2 / tip, Math.max(...needs))
  }
  assert.equal(cupsReach(handOf('Schmalz FMG 3 ⌀50', 1)).tip, 25, 'one row tips over it as one cup does')
  assert.equal(cupsReach({ cupDiameter: 40 }), null)
  // The search knows one cup: it gets the circle round them all.
  near(wireGripperFromHand(handOf('OnRobot VGC10', 1)).cupDiameter * 1000, 2 * Math.hypot(17.5, 17.5) + 30)
  near(wireGripperFromHand({ kind: 'suction', cupDiameter: 40 }).cupDiameter, 0.04)
})

test('the new hands are as long and as wide as their makers draw them', () => {
  const drawn = { 'Zimmer GEP2010': 99.5, 'OnRobot VGC10': 101.5, 'OnRobot VGP20': 92, 'Convum SGS PJG60': 71, 'Convum SGS PJG80': 72, 'Convum SGS PBG75': 92, 'Schmalz FMG 12 ⌀20': 130, 'Schmalz FMG 3 ⌀50': 130, 'Schmalz FMG 2 ⌀100': 130,
    'SMC MHZ2-16D': 67.3, 'SMC MHZ2-20D': 84.8, 'SMC MHZ2-25D': 102.7, 'SMC RMHZ2': 138, 'SMC RMHF2': 89.3, 'CKD LSH-A16D1-HP1': 67.3, 'CKD LSH-A20D1-HP1': 84.8, 'CKD LSH-A25D1-HP1': 102.7, 'CKD RLSH-A20D1 (UR)': 142, 'CKD RHLF-16CS (UR, Y2)': 131.8 }
  for (const [model, out] of Object.entries(drawn)) {
    const { hand, position } = BUILT_IN.find(r => r.model === model && r.rev === 1).values
    near(position.z, out)
    assert.equal(handMountGap(resolveHand(hand).hand, out), null)
  }
})
