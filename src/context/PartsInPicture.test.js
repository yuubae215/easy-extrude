/** ADR-233: does the camera find the part wherever it lies in the tray? */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { armFromUrdf } from './ArmPreconditions.js'
import { robotModelById } from '../domain/robotModel.js'
import { withArrangement } from './LyingPlaces.js'
import { questionsOf } from './ManyTrial.js'
import { canStand, FOR_SUPPLY, machineNumbers } from './MachineNumbers.js'
import { shareSeen } from './PartsInPicture.js'
import { supplyWords } from '../view/SupplyWords.js'

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')
const arm = armFromUrdf('ur5e', read(robotModelById('ur5e').urdf)), armOf = () => arm
const YES = { v_hand_length: 150, v_opening: 128, v_picture_distance: 460, v_robot_distance: 650, v_lift: 136, v_joint_speed: 100, v_joint_acceleration: 250, v_grip_force: 50 }
const thing = (doc, ref) => doc.specification.layout.entities.find(e => e.ref === ref)
const cell = (arrangement, change = _ => {}) => {
  const doc = JSON.parse(read('examples/cell_together_context.json'))
  thing(doc, 'tray').flowNode = withArrangement(thing(doc, 'tray').flowNode, arrangement)
  change(doc)
  return doc
}
const survey = (doc, more = {}) => { const steps = questionsOf(doc, { armOf }).supply({ ...YES, ...more }); for (;;) { const s = steps.next(); if (s.done) return s.value } }
const seen = (told) => told.places.map(p => p.seen.is)

const IDENTITY = { x: 0, y: 0, z: 0, w: 1 }, eye = { x: 0, y: 0, z: 500 }
const plate = { center: { x: 0, y: 0, z: 0 }, rotation: IDENTITY, size: { x: 100, y: 100, z: 10 } }
const lid = (x, wide, z = 100) => ({ by: 'lid', other: null, box: { center: [x, 0, z], axes: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], half: [wide / 2, 500, 1] } })

test('the share that is seen is the one of the picture: what stands nearer to the eye covers more', () => {
  assert.deepEqual(shareSeen(eye, plate, []), { share: 1, most: null })
  assert.equal(shareSeen(eye, plate, [lid(0, 400)]).share, 0)
  const half = lid(-100, 200), told = shareSeen(eye, plate, [half])
  assert.equal(told.most, half)
  assert.ok(Math.abs(told.share - 0.5) < 0.01)
  // 40 mm wide at the height of the part, and as wide as 80 mm of it half way up to the eye.
  const [near, far] = [250, 6].map(z => shareSeen(eye, plate, [lid(0, 40, z)]).share)
  assert.ok(Math.abs(near - 0.25) < 0.05 && far > near * 1.9, `${near} ${far}`)
  assert.equal(shareSeen(eye, plate, [lid(0, 400, -20)]).share, 1, 'what lies under it covers nothing')
})

test('one picture has the drawn part in it; the others have one of their own, and their cycle begins there', () => {
  const told = survey(cell('arranged'))
  assert.deepEqual(seen(told), ['one', 'own', 'own', 'own'])
  assert.equal(told.picture.outline.length, 4)
  assert.ok(told.places.slice(1).every(p => p.seen.poses.length > 0))
  assert.match(supplyWords(told), /one picture has 1 of 4 in it, 3 need a picture of their own/)
})

test('a wider view has more of them in one picture; imaged too small, it is told how small', () => {
  const wide = cell('arranged', d => { thing(d, 'hand_camera').camera.fovHalfAngles = { horizontal: 0.55, vertical: 0.5 } })
  assert.ok(seen(survey(wide)).filter(is => is === 'one').length > 1)
  const sharp = cell('arranged', d => { d.acceptance.find(c => c.ref === 'a_camera_sees').predicate.minPixels = 3000 })
  const { places } = survey(sharp)
  assert.deepEqual([places[1].how, places[1].seen.is, places[1].seen.why.kind, places[1].seen.why.needs], ['unseen', 'none', 'too_few_pixels', 3000])
})

test('covered by the parts on it; how much has to be seen is said, and unsaid only what is covered whole is not found', () => {
  const told = survey(cell('bulk')), under = told.places[0].seen
  assert.deepEqual([under.is, under.why.kind, under.why.other, under.why.needs], ['none', 'covered', 4, 0.7])
  const unsaid = survey(cell('bulk', d => { delete thing(d, 'hand_camera').camera.minVisible })).places[0].seen
  assert.equal(unsaid.is, 'one')
  assert.equal(unsaid.share, under.share)
})

test('a camera that stands still takes no picture of its own over a part; without a check nothing is told', () => {
  const still = cell('arranged', d => {
    const camera = thing(d, 'hand_camera'), { position, rotation } = { position: { x: 740, y: 75, z: 900 }, rotation: { x: 1, y: 0, z: 0, w: 0 } }
    Object.assign(camera, { position, rotation }); delete camera.parentRef
    delete d.acceptance.find(c => c.ref === 'a_camera_sees').predicate.lookDistance
  })
  assert.deepEqual([...new Set(seen(survey(still)))].sort(), ['none', 'one'])
  const none = survey(cell('arranged', d => { d.acceptance = d.acceptance.filter(c => c.ref !== 'a_camera_sees') }))
  assert.equal(none.picture, null)
  assert.ok(none.places.every(p => p.seen === null))
  assert.match(supplyWords(none), /not looked at: whether the camera finds them/)
  const blind = survey(cell('arranged', d => { delete thing(d, 'hand_camera').camera.fovHalfAngles }))
  assert.match(supplyWords(blind), /whether the camera finds them is not told.*field of view/)
})

test('the share is a number of the real machine, read by the overview, and no more than all of it', () => {
  const number = machineNumbers(cell('bulk')).find(n => n.path.startsWith('f_part_to_be_seen'))
  assert.deepEqual([number.provisional, number.of], [true, [FOR_SUPPLY]])
  assert.deepEqual([0, 0.5, 1, 1.2].map(v => canStand(number, v)), [false, true, true, false])
})
