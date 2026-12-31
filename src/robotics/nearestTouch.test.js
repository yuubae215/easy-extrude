/** ADR-255 D8: of the ways to hold that touch something, the one that is shown is the one that lacks the least room, with the arm as one would choose it. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { armFromUrdf } from '../context/ArmPreconditions.js'
import { robotModelById } from '../domain/robotModel.js'
import { toolParts } from '../domain/robotTool.js'
import { toolBody } from './armBody.js'
import { nearestTouch, surveyGrips } from './gripSurvey.js'
import { armFormOf } from './urKinematics.js'

const arm = armFromUrdf('ur5e', readFileSync(new URL(`../../${robotModelById('ur5e').urdf}`, import.meta.url), 'utf8'))
const UP = { x: 0, y: 0, z: 0, w: 1 }, xyz = (x, y, z) => ({ x, y, z })
const box = (ref, [x, y, z], [w, d, h]) => ({ ref, box: { center: [x, y, z], axes: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], half: [w / 2, d / 2, h / 2] } })
const HAND = { kind: 'parallelJaw', maxOpening: 100, fingerClearance: 8, body: { kind: 'cylinder', radius: 40, length: 90 }, fingers: { length: 60, thickness: 10, width: 20 } }
const down = { approach: xyz(0, 0, -1), closing: xyz(0, 1, 0), tip: xyz(0, 0, 0), lean: 0 }, side = { approach: xyz(1, 0, 0), closing: xyz(0, 1, 0), tip: xyz(0, 0, 0), lean: 0 }
/** A part 80 wide on a bench, a wall beside it `wall` mm from its middle: the open finger is 60 out. */
const asked = (wall, grips, more = {}) => ({
  arm, base: { position: xyz(0, 0, 400), rotation: UP }, tool: toolBody(toolParts(HAND, 150)), handLength: 150, grips,
  part: { ref: 'part', center: xyz(600, 0, 380), rotation: UP, size: xyz(120, 80, 60) },
  obstacles: [box('bench', [620, 0, 175], [500, 500, 350]), box('wall', [600, wall + 5, 400], [300, 10, 100])], clearance: 5, straight: null, ...more,
})
const near = (got, want) => assert.ok(Math.abs(got - want) <= 0.1, `${got} ≠ ${want}`)

test('the least room missing wins, and is what is missing: 60 out, 5 asked, the wall at 62', () => {
  const o = asked(62, [side, down]), found = nearestTouch(o)
  assert.equal(surveyGrips(o).ok, 0)
  assert.deepEqual([found.part, found.by, found.phase], ['tool finger', 'wall', 'atPart'])
  near(found.short, 3)
  near(nearestTouch(asked(64, [down])).short, 1)
  // With that much less asked it works, and with a little less than that it does not.
  assert.ok(surveyGrips({ ...o, clearance: 5 - found.short }).ok > 0)
  assert.equal(surveyGrips({ ...o, clearance: 5 - found.short + 0.1 }).ok, 0)
  // The mark is between the two.
  assert.ok(found.place.y >= 59 && found.place.y <= 63, `${found.place.y}`)
})

test('of ways as near as each other the elbow is up', () => {
  const [shoulder, elbow] = armFormOf(arm.dh, nearestTouch(asked(62, [down])).joints)
  assert.ok(shoulder * elbow < 0)
})

test('with everything deep in something the arm stands as one would have it, and no number is told', () => {
  const buried = asked(62, [side, down], { obstacles: [box('block', [600, 0, 400], [400, 400, 400])] }), found = nearestTouch(buried)
  assert.equal(found.short, null)
  const [shoulder, elbow] = armFormOf(arm.dh, found.joints)
  assert.ok(shoulder * elbow < 0)
})

test('where nothing is touched there is none: the arm does not get there', () => {
  assert.equal(nearestTouch(asked(62, [down], { part: { ref: 'part', center: xyz(3000, 0, 380), rotation: UP, size: xyz(120, 80, 60) } })), null)
})
