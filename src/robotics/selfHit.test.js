/** ADR-260: the arm, its hand and the part it holds may not touch each other. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { armFromUrdf } from '../context/ArmPreconditions.js'
import { armCheckPose, touched } from '../context/SensingCheckOffers.js'
import { poseClaimOf } from '../context/PoseEvidence.js'
import { touchWords } from '../view/CycleWords.js'
import { robotModelById } from '../domain/robotModel.js'
import { toolParts } from '../domain/robotTool.js'
import { axesOf, isOwnPart, partsMeet, posedParts, selfHit, standingParts, toolBody } from './armBody.js'
import { convexMeet, solidOf } from './convexMeet.js'
import { HELD_PART, holdsAt, nearestTouch, surveyGrips } from './gripSurvey.js'
import { armFormOf } from './urKinematics.js'

const load = (/** @type {string} */ id) => armFromUrdf(id, readFileSync(new URL(`../../${robotModelById(id).urdf}`, import.meta.url), 'utf8'))
const ARMS = { ur5e: load('ur5e'), ur20: load('ur20') }
const xyz = (x, y, z) => ({ x, y, z }), BASE = { position: xyz(0, 0, 0), rotation: { x: 0, y: 0, z: 0, w: 1 } }
const HAND = { kind: 'parallelJaw', maxOpening: 100, fingerClearance: 8, body: { kind: 'cylinder', radius: 40, length: 90 }, fingers: { length: 60, thickness: 10, width: 20 } }
const TOOL = toolBody(toolParts(HAND, 150))
const down = { approach: xyz(0, 0, -1), closing: xyz(0, 1, 0), tip: xyz(0, 0, 0), lean: 0 }
/** A part straight in front of the base with nothing else there, taken hold of from above. */
const asked = (x, more = {}) => ({
  arm: ARMS.ur5e, base: BASE, tool: TOOL, handLength: 150, grips: [down],
  part: { ref: 'part', center: xyz(x, 0, 0), rotation: BASE.rotation, size: xyz(60, 60, 60) }, obstacles: [], clearance: 5, straight: null, ...more,
})
const elbowUp = (dh, q) => { const [s, e] = armFormOf(dh, q); return s * e < 0 }
/** How each arm pose with the elbow up ends, under the shoulder and the wrist. */
function ends(o) {
  const out = {}
  for (const r of holdsAt(o)(down)) {
    const q = r.line?.[0] ?? r.stoppedAt
    if (!q || !elbowUp(o.arm.dh, q)) continue
    const [s, , w] = armFormOf(o.arm.dh, q)
    out[`${s > 0 ? '+' : '-'}${s * w > 0 ? '+' : '-'}`] = r.line ? 'works' : r.by
  }
  return out
}

test('near the base the arm meets itself one way round and not the other, on both sides alike; farther out neither', () => {
  const near = ends(asked(200)), far = ends(asked(450))
  assert.equal(Object.keys(near).length, 4)
  assert.equal(near['++'] === 'works', near['-+'] === 'works')
  assert.equal(near['+-'] === 'works', near['--'] === 'works')
  assert.equal(Object.values(near).filter(isOwnPart).length, 2, JSON.stringify(near))
  assert.deepEqual([...new Set(Object.values(far))], ['works'])
  // The one that is left has the fourth joint away from the base.
  assert.equal(near['+-'], 'works')
})

test('with no way round it left it is a no, where the arm alone would have got there', () => {
  const { reached, ok, stopped } = surveyGrips(asked(140))
  assert.deepEqual([reached, ok], [1, 0])
  assert.ok(isOwnPart(stopped[0].by), stopped[0].by)
  const near = nearestTouch(asked(140))
  assert.ok(isOwnPart(near?.by) && near.short === null)
  // The mark is where the two are, at the arm and not at the part.
  assert.ok(Math.hypot(near.place.x, near.place.y) < 400 && Object.values(near.place).every(Number.isFinite))
})

test('neighbours are not asked, nor what lies in each other in every pose', () => {
  // The cans end below the knuckle of the upper arm, as the real ones do (Issue #640). One drawn up to the shoulder joint lies in it.
  const text = readFileSync(new URL(`../../${robotModelById('ur5e').urdf}`, import.meta.url), 'utf8')
  const tall = text.replace('xyz="0 0 0.08655"', 'xyz="0 0 0.1185"').replace('radius="0.058" length="0.0251"', 'radius="0.075" length="0.089"')
  assert.notEqual(tall, text)
  for (const [arm, drawnIntoEachOther] of [[ARMS.ur5e, []], [ARMS.ur20, []], [armFromUrdf('ur5e', tall), ['base_link | upper_arm_link']]]) {
    assert.deepEqual([...arm.body.builtIn].map(p => p.replace(/ [\d.,]+/g, '')), drawnIntoEachOther)
    const p = posedParts(arm.body, [], BASE, arm.body.rest)
    assert.equal(selfHit(arm.body, BASE, [...p.fixed, ...p.turning(0).arm]), null)
  }
})

test('the can is asked against the upper arm, and no turn of the shoulder brings them together', () => {
  for (const { body } of Object.values(ARMS)) for (let pan = 0; pan < 360; pan += 30) for (let lift = 0; lift < 360; lift += 5) {
    const q = [pan * Math.PI / 180, lift * Math.PI / 180, ...body.rest.slice(2)]
    const upper = posedParts(body, [], BASE, q).fixed.filter(p => p.part === 'upper_arm_link')
    assert.ok(upper.length >= 2)
    assert.ok(!upper.some(u => standingParts(body, BASE).some(c => partsMeet(c, u))), `pan ${pan} lift ${lift}`)
  }
})

test('what the hand holds is asked like the hand', () => {
  const { body } = ARMS.ur5e, q = body.rest
  const hit = (/** @type {object[]} */ tool) => { const p = posedParts(body, /** @type {any} */ (tool), BASE, q), t = p.turning(0); return selfHit(body, BASE, [...p.fixed, ...t.arm, ...t.tool]) }
  const board = (/** @type {number} */ wide) => ({ part: HELD_PART, round: false, center: [0, 0, 0.15], rotation: BASE.rotation, half: [wide, wide, 0.01] })
  assert.equal(hit([...TOOL, board(0.03)]), null)
  const big = hit([...TOOL, board(1.5)])
  assert.equal(big?.part, HELD_PART)
  assert.ok(isOwnPart(big?.by))
})

test('two parts meet where the solids do: against the full test on fixed random pairs', () => {
  let s = 5
  const r = () => (s = s * 16807 % 2147483647) / 2147483647
  const part = () => {
    const q = [r() - 0.5, r() - 0.5, r() - 0.5, r() - 0.5], n = Math.hypot(...q), w = 20 + 60 * r()
    return /** @type {any} */ ({ part: 'x', round: true, center: [0, 1, 2].map(() => 300 * (r() - 0.5)), half: [w, w, 20 + 200 * r()], axes: axesOf({ x: q[0] / n, y: q[1] / n, z: q[2] / n, w: q[3] / n }) })
  }
  let met = 0, differ = 0
  for (let i = 0; i < 4000; i++) {
    const a = part(), b = part(), full = convexMeet(solidOf(a), solidOf(b)), quick = partsMeet(a, b)
    assert.ok(full || !quick, 'never more than the full test, whose prisms lie around the cylinders')
    met += Number(quick); differ += Number(full !== quick)
  }
  assert.ok(met > 1000 && differ < 40, `${met} ${differ}`)
})

test('a thing of the cell is named first, and an arm that meets itself is not called near', () => {
  const lid = { ref: 'lid', box: { center: [200, 0, 60], axes: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], half: [30, 30, 5] } }
  assert.deepEqual([...new Set(Object.values(ends(asked(200, { obstacles: [lid] }))))], ['lid'])
  assert.equal(nearestTouch(/** @type {any} */ (asked(200, { obstacles: [lid] })))?.by, 'lid')
})

test('it is said without the marks a thing of the cell is named in, and no other tool is asked about it', () => {
  const o = asked(200), own = [...holdsAt(o)(down)].find(r => isOwnPart(r.by))
  const row = { kind: 'can_grip', status: 'fail', violations: [], predicate: { robot: 'base', target: 'part' }, detail: { ways: 1, reached: 1, ok: 0, at: 'pick', within: 900, unreached: [], stopped: [{ phase: own.phase, by: own.by, part: own.part, directions: 1, joints: own.stoppedAt }] } }
  const { words } = armCheckPose(row)
  assert.match(words, /touches the arm's own [a-z ]+ link holding the part/)
  assert.doesNotMatch(words, /“/)
  assert.equal(poseClaimOf(row), null)
  assert.equal(touched('tray'), '“tray”')
  assert.match(touchWords({ by: own.by, part: own.part, phase: 'carry' }), /^The [a-z0-9 ]+ touches the arm's own [a-z ]+ here\./)
})
