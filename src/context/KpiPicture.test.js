/** ADR-226 — a KPI's picture is measured from the cell, by the file that ships as well as by hand. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { checkPictureOf, kpiPictureOf, AGREES_WITHIN } from './KpiPicture.js'
import { validateContext } from './ContextValidator.js'
import { layoutForChecks, predicateForChecks } from './LayoutReferences.js'
import { answerCheck } from './PoseChecks.js'
import { armFromUrdf } from './ArmPreconditions.js'
import { judgeCameraSees, resolveSensingOperands } from './SensingPreconditions.js'
import { questionsOf, withValues } from './ManyTrial.js'
import { removeDocEntry } from './DocBuilder.js'
import { robotModelById } from '../domain/robotModel.js'
import { handWords, holdWords, jointWords, mostWords, pictureLabels, pictureSays } from '../view/KpiPictureWords.js'
import { armCheckPose, gripCheckLines } from './SensingCheckOffers.js'
import { KPI_PICTURES } from './ContextDslSchema.js'
import { QUOTIENT_TABLE, canonicalKeyIn } from './SynonymQuotient.js'

const read = (name) => JSON.parse(readFileSync(new URL(`../../examples/${name}_context.json`, import.meta.url), 'utf8'))
const armOf = (id) => armFromUrdf(id, readFileSync(new URL(`../../${robotModelById(id).urdf}`, import.meta.url), 'utf8'))
/** The rows of the checks a picture is read from, as the service makes them. */
const rowsOf = (doc) => doc.acceptance.filter(c => ['camera_sees', 'hand_fits'].includes(c.predicate?.kind)).map(c => {
  const predicate = predicateForChecks(c.predicate, doc)
  return { ref: c.ref, predicate, needs: [], ...answerCheck(predicate, layoutForChecks(doc), armOf) }
})
const pictureOf = (doc, ref) => kpiPictureOf(doc, doc.requirements.find(r => r.ref === ref), rowsOf(doc))
const near = (got, want, by = 1e-6) => assert.ok(Math.abs(got - want) < by, `${got} ≠ ${want}`)
const far = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)

/** A camera looking straight down from 1000 over the middle of a box whose top is at 600: 400 mm. */
const cell = ({ fov = { horizontal: 0.2, vertical: 0.1 }, resolution = { width: 2000, height: 1000 }, kpi = {}, x = 0 } = {}) => ({
  version: 'context/0.7', meta: { name: 'c' }, actors: [{ ref: 'a' }], given: [], variables: [{ ref: 'v_h', domain: [0, 2000], unit: 'mm' }], decisions: [{ ref: 'd', resolves: 'conflict_v_h', nominal: 1000 }],
  requirements: [{ ref: 'r', by: 'a', owner: 'a', constrains: ['v_h'], criterion: { op: '>=', value: 100 }, kpi: { name: 'width', unit: 'mm', shows: { picture: 'view_width', check: 'sees' }, ...kpi } }],
  specification: { layout: { entities: [
    { ref: 'cam', type: 'CoordinateFrame', name: 'Camera', position: { x, y: 0, z: { $variable: 'v_h' } }, rotation: { x: 1, y: 0, z: 0, w: 0 }, camera: { fovHalfAngles: fov, ...(resolution && { resolution }) } },
    { ref: 'part', type: 'Solid', name: 'Part', position: { x: 0, y: 0, z: 550 }, dimensions: { x: 60, y: 40, z: 100 } },
  ] } },
  acceptance: [{ ref: 'sees', mode: 'static', predicate: { kind: 'camera_sees', camera: 'cam', target: 'part' } }],
})

test('the width is that of the view at the part\'s nearest side, and the frame lies there', () => {
  const p = pictureOf(cell(), 'r')
  near(p.measured, 2 * 400 * Math.tan(0.2))
  near(far(...p.span), p.measured)
  for (const c of p.frame) near(c.z, 600)
  near(p.at.x, 0); near(p.at.y, 0); near(p.at.z, 600)
  near(far(p.neededLines[0][0], p.neededLines[1][0]), 100)
  // The part is not in the middle of the picture: the spot stays on the part.
  near(pictureOf(cell({ x: 30 }), 'r').at.x, 0)
})

test('what the frame just holds the check calls seen, and a hair more it does not', () => {
  const doc = cell(), p = pictureOf(doc, 'r'), layout = layoutForChecks(doc)
  const { operands } = resolveSensingOperands(doc.acceptance[0].predicate, layout)
  const seesPoint = (x) => judgeCameraSees({ ...operands, target: { ref: 'dot', corners: [{ x, y: 0, z: 600 }] } }).pass
  assert.equal(seesPoint(p.measured / 2 - 0.01), true)
  assert.equal(seesPoint(p.measured / 2 + 0.01), false)
})

test('pixels on a millimetre: the image\'s width over the view\'s', () => {
  const kpi = { unit: 'px/mm', shows: { picture: 'pixels_per_mm', check: 'sees' } }
  near(pictureOf(cell({ kpi }), 'r').measured, 2000 / (2 * 400 * Math.tan(0.2)))
  const none = pictureOf(cell({ kpi, resolution: null }), 'r')
  assert.equal(none.kind, 'things')
  assert.match(pictureSays(none), /No picture yet: camera "cam" declares no resolution/)
})

test('a formula that says another number than the cell is told apart from one with rounded constants', () => {
  const measured = pictureOf(cell(), 'r').measured
  const at = (share) => pictureOf(cell({ kpi: { expr: `${(measured * share).toFixed(4)} + v_h - v_h` } }), 'r')
  assert.equal(at(1 + AGREES_WITHIN * 0.9).agrees, true)
  assert.equal(pictureSays(at(1.01)), '')
  assert.equal(at(1.1).agrees, false)
  assert.match(pictureSays(at(1.1)), /The 3D view measures 162 mm, the formula says 178/)
  // Whether it is met is the formula's answer.
  assert.deepEqual([at(1).status, at(0.5).status, pictureOf(cell(), 'r').status], ['pass', 'fail', null])
})

test('a value nobody decided gives no picture, says so, and still points at what it moves', () => {
  const doc = { ...cell(), decisions: [] }, p = pictureOf(doc, 'r')
  assert.deepEqual([p.kind, p.things.map(t => t.name)], ['things', ['Camera']])
  assert.match(p.reason, /v_h/)
  assert.equal(p.things[0].position, null)
})

test('a KPI without a picture points at what its values place, or says that nothing stands by it', () => {
  const doc = cell({ kpi: { shows: undefined } })
  assert.deepEqual(pictureOf(doc, 'r'), { kind: 'things', ref: 'r', by: 'values', reason: null, things: [{ ref: 'cam', name: 'Camera', position: { x: 0, y: 0, z: 1000 }, rotation: { x: 1, y: 0, z: 0, w: 0 }, size: null }] })
  // By a decision's name too, as well as by the variable's.
  doc.specification.layout.entities[0].position.z = { $decision: 'd' }
  assert.equal(pictureOf(doc, 'r').by, 'values')
  doc.requirements[0].constrains = []
  doc.specification.trace = [{ from: 'r', to: 'part', kind: 'constrains' }, { from: 'r', to: 'constraint:a→b', kind: 'constrains' }]
  assert.deepEqual([pictureOf(doc, 'r').by, pictureOf(doc, 'r').things.map(t => t.name)], ['trace', ['Part']])
  doc.specification.trace = []
  assert.equal(pictureSays(pictureOf(doc, 'r')), 'Nothing in the 3D view stands by this KPI.')
})

test('the camera on the arm: the frame is where the check has the lens, and the pose is the one that takes it', () => {
  const doc = withValues(read('cell_together'), { v_picture_distance: 460 }), p = pictureOf(doc, 'r_part_off_its_spot')
  assert.equal(p.kind, 'view_width')
  assert.deepEqual(pictureLabels(p), { has: 'sees 186 mm', needs: 'needs at least 160' })
  assert.equal(p.agrees, true)
  assert.ok(p.seen && !p.armless && p.pose.joints.length === 6)
  near(far(p.eye, p.at), 460, 1e-3)
  assert.deepEqual(pictureLabels(pictureOf(doc, 'r_detail')), { has: '13.1 px', needs: 'at least 12' })
  const away = pictureOf(withValues(doc, { v_picture_distance: 1500 }), 'r_part_off_its_spot')
  assert.ok(away.armless && away.pose === null)
  assert.match(pictureSays(away), /No pose of the arm takes this picture/)
})

test('a finger: as long as the hand says, bent as far as the formula says', () => {
  const at = (v) => pictureOf(withValues(read('cell_together'), { v_hand_length: v }), 'r_fingers_stay_stiff')
  const p = at(150)
  assert.deepEqual([p.kind, p.length, p.status, p.hand.ref], ['finger_bend', 60, 'pass', 'tcp'])
  near(p.bend, 60 ** 3 / 4e7)
  assert.deepEqual(pictureLabels(p), { has: 'bends 0.005 mm', needs: 'at most 0.1' })
  assert.equal(pictureSays(p), '')
  assert.deepEqual([at(250).length, at(250).status], [160, 'fail'])
})

test('a hand that does not say how long its fingers are gives no picture, and says so', () => {
  const doc = read('cell_together')
  delete doc.specification.layout.entities.find(e => e.ref === 'tcp').hand.fingers
  delete doc.specification.layout.entities.find(e => e.ref === 'tcp').hand.body
  const p = pictureOf(doc, 'r_fingers_stay_stiff')
  assert.equal(p.kind, 'things')
  assert.match(pictureSays(p), /No picture yet: the hand of “tcp” does not say how long its fingers are/)
})

const YES = { v_hand_length: 150, v_opening: 128, v_picture_distance: 460, v_robot_distance: 650, v_lift: 136, v_joint_speed: 100, v_joint_acceleration: 250, v_grip_force: 50 }
/** The cycle's picture as the bar has it: from the answers to these values. */
const cycleOf = (values) => {
  const doc = read('cell_together'), asking = questionsOf(doc, { armOf })
  const p = kpiPictureOf(withValues(doc, values), doc.requirements.find(r => r.ref === 'r_cycle_time'), [{ ref: 'a_can_carry', ...asking.answerOf('a_can_carry', values) }], armOf)
  return { p, time: asking.answerOf('r_cycle_time', values), carried: asking.answerOf('a_can_carry', values) }
}

test('a cycle: its parts come to the time that is answered, and the way goes from the part to where it is put down', () => {
  const { p, time, carried } = cycleOf(YES), { cycle } = carried.detail.carry
  assert.equal(p.kind, 'cycle_path')
  near(p.seconds, time.kpi)
  near(p.parts.reduce((sum, x) => sum + x.seconds, 0), time.kpi)
  assert.equal(p.status, time.status)
  assert.deepEqual(p.parts.map(x => x.name), ['picture', 'to the part', 'take it', 'carry it', 'put down', 'back'])
  // The hand holds the part at the depth that is asked: the fingertips are that far below its top.
  const [take, put] = [p.parts[2], p.parts[4]], top = cycle.pick.center.z + cycle.size.z / 2
  near(take.at.z, top - 30, 0.5)
  near(put.at.x, cycle.put.center.x, 0.5); near(put.at.y, cycle.put.center.y, 0.5)
  near(p.parts[0].at.x, p.ways[0].points[0].x)
  // One way without a gap, back to where it began.
  for (const [i, way] of p.ways.entries()) near(far(way.points.at(-1), p.ways[(i + 1) % p.ways.length].points[0]), 0, 0.5)
  assert.deepEqual(pictureLabels(p), { has: `one cycle ${time.kpi.toFixed(2)} s`, needs: 'at most 5.8' })
  assert.equal(pictureSays(p), '')
})

test('a cycle: each part says how the arm moves in it, a straight way is straight, and what takes most is named by its variable', () => {
  const { p, time } = cycleOf(YES)
  assert.deepEqual(p.parts.map(x => x.moves.map(m => m.move).join(' ')), ['picture', 'turns', 'lines hand lines', 'turns', 'lines hand lines', 'turns'])
  for (const x of p.parts) near(x.moves.reduce((sum, m) => sum + m.seconds, 0), x.seconds)
  const bow = ({ points }) => { const [a, b] = [points[0], points.at(-1)]; return Math.max(...points.map(q => far(a, q) + far(q, b) - far(a, b))) }
  for (const way of p.ways) assert.ok(way.move === 'lines' ? bow(way) < 0.5 : bow(way) > 1, `${way.move}: ${bow(way)}`)
  near(p.most.seconds, time.parts.lines)
  assert.deepEqual([p.most.move, p.most.times, p.most.each], ['lines', 4, { variable: 'v_lift', mm: 136 }])
  assert.deepEqual(mostWords(p.most), [`most: straight ${time.parts.lines.toFixed(2)} s`, 'v_lift 136 mm × 4'])
  // A slow arm: the joints take most, and the list keeps its two lines.
  const slow = cycleOf({ ...YES, v_joint_speed: 30 }).p.most
  assert.deepEqual([slow.move, mostWords(slow)[1]], ['turns', 'done × 3'])
})

/** The hand's picture and the row it stands by, with the part or the hand changed. */
const handOf = (values, change = () => {}) => {
  const doc = withValues(read('cell_together'), values)
  change(ref => doc.specification.layout.entities.find(e => e.ref === ref), doc)
  const row = rowsOf(doc).find(c => c.ref === 'a_hand_fits')
  return { p: checkPictureOf(doc, row, [row]), row }
}

test('a hand that opens: each side of the part with the room beside it, and one of them has to fit', () => {
  const { p } = handOf({ v_opening: 124 })
  assert.deepEqual([p.kind, p.ref, p.opening, p.clearance, p.status], ['hand_opens', 'a_hand_fits', 124, 8, 'pass'])
  assert.deepEqual(p.sides.map(s => [s.width, s.fits]), [[120, false], [80, true], [60, true]])
  assert.deepEqual(handWords(p), { title: 'hand opens 124 mm', sides: ['120 + 8 mm', '80 + 8 mm', '60 + 8 mm'], fit: 'one side has to fit: 2 of 3', deep: 'hold 30 mm deep, fingers 60 mm' })
  // Exactly as wide as asked goes in.
  assert.deepEqual([127.9, 128].map(v => handOf({ v_opening: v }).p.sides[0].fits), [false, true])
  assert.equal(handWords(handOf({ v_opening: 60 }).p).fit, 'one side has to fit: none')
})

test('the hand\'s picture and the check say the same, whatever the hand and the part are', () => {
  const said = new Set()
  for (const v_opening of [60, 68, 88, 128]) for (const v_hand_length of [110, 120, 150]) for (const z of [20, 30, 60]) for (const minOpening of [undefined, 70]) {
    const { p, row } = handOf({ v_opening, v_hand_length }, of => { of('part').dimensions.z = z; if (minOpening && minOpening < v_opening) of('tcp').hand.minOpening = minOpening })
    assert.equal(p.status, row.status)
    assert.equal(p.sides.some(s => s.held), row.status === 'pass')
    said.add(`${row.status} ${p.sides.some(s => s.fits)}`)
  }
  assert.deepEqual([...said].sort(), ['fail false', 'fail true', 'pass true'])
})

test('a cup, a hand that says nothing and another check have no such picture', () => {
  assert.equal(handOf({}, of => { of('tcp').hand = { kind: 'suctionCup', cupDiameter: 40 } }).p, null)
  assert.equal(handOf({}, of => { delete of('tcp').hand }).p, null)
  const doc = read('cell_together')
  assert.equal(checkPictureOf(doc, rowsOf(doc).find(c => c.ref === 'a_camera_sees'), rowsOf(doc)), null)
})

test('no way to carry, no cycle to show: what its values move, and the answer itself says why', () => {
  const { p, time } = cycleOf({ ...YES, v_lift: 1000 })
  assert.equal(time.status, 'blocked')
  assert.deepEqual([p.kind, p.reason], ['things', null])
})

test('every shipped file whose KPI names a picture gives one that agrees with its formula', () => {
  let asked = 0
  for (const name of ['cell_together', 'cell_conflict', 'cell_phase2', 'cell_region']) {
    const doc = read(name)
    assert.deepEqual(validateContext(doc).errors, [], name)
    const at = name === 'cell_phase2' ? withValues(doc, { v_working_distance: 400 }) : doc
    for (const r of doc.requirements.filter(r => r.kpi?.shows)) {
      asked++
      const p = pictureOf(at, r.ref)
      assert.equal(p.kind, r.kpi.shows.picture, `${name} ${r.ref}: ${p.reason}`)
      if (p.kind !== 'finger_bend') assert.equal(p.agrees, true, `${name} ${r.ref}: ${p.measured} against ${p.formula}`)
    }
  }
  assert.equal(asked, 7)
})

test('a file that names a picture wrongly is refused with the reason', () => {
  const errors = (kpi, acceptance) => validateContext({ ...cell({ kpi }), ...(acceptance ? { acceptance } : {}) }).errors.join('\n')
  assert.equal(errors({}).includes('kpi.shows'), false)
  assert.match(errors({ shows: { picture: 'nice', check: 'sees' } }), /kpi.shows.picture "nice" is not valid. Use one of: view_width, pixels_per_mm, finger_bend/)
  assert.match(errors({ unit: 's' }), /counts mm, but the KPI is in s/)
  assert.match(errors({ shows: { picture: 'view_width' } }), /is not a camera_sees check/)
  assert.match(errors({}, [{ ref: 'sees', mode: 'static', predicate: { kind: 'hand_fits', hand: 'cam', target: 'part' } }]), /is not a camera_sees check/)
  assert.match(errors({ shows: { picture: 'finger_bend', check: 'sees' } }), /is not a hand_fits check/)
})

test('a picture whose check is not in the file does not keep the file from opening, and says so', () => {
  const doc = cell({ kpi: { shows: { picture: 'view_width', check: 'gone' } } })
  assert.deepEqual(validateContext(doc).errors.filter(e => /shows/.test(e)), [])
  assert.match(pictureSays(pictureOf(doc, 'r')), /No picture yet: it is read from the check “gone”, which is not in the file/)
})

test('a check that is removed takes the pictures read from it along, and leaves the number', () => {
  const doc = cell(), after = removeDocEntry(doc, 'check', 'sees')
  assert.deepEqual(after.requirements[0].kpi, { name: 'width', unit: 'mm' })
  assert.deepEqual(validateContext(after).errors.filter(e => /shows/.test(e)), [])
  assert.ok(doc.requirements[0].kpi.shows, 'the document it was given stays')
})

test('the dictionary\'s picture words and the pictures name the same things, both ways', () => {
  assert.deepEqual(QUOTIENT_TABLE.filter(e => e.cat === 'kpiPicture').map(e => e.key).sort(), Object.keys(KPI_PICTURES).sort())
  assert.equal(canonicalKeyIn('写る幅', 'kpiPicture'), 'view_width')
  assert.equal(canonicalKeyIn('解像度', 'kpiPicture'), 'pixels_per_mm')
})

test('a cycle time measured on the way points at what its values move, and at what goes along, not at the robot whose speed it is', () => {
  const doc = JSON.parse(readFileSync(new URL('../../examples/cell_together_context.json', import.meta.url), 'utf8'))
  const { kind, by, things } = kpiPictureOf(doc, doc.requirements.find(r => r.ref === 'r_cycle_time'), [])
  assert.deepEqual([kind, by, things.map(t => t.name)], ['things', 'values', ['TCP', 'Hand camera', 'Bench', 'Tray', 'Part', 'Conveyor', 'Guide left', 'Guide right']])
  assert.ok(things.filter(t => t.size).every(t => t.position))
})

test('the joints: how much of its limit each is asked for, and the place on the way where it is the most', () => {
  const jointsOf = (more) => {
    const values = { ...YES, ...more }, doc = withValues(read('cell_together'), values), asking = questionsOf(doc, { armOf })
    const rows = ['a_can_carry', 'a_joints_keep_up'].map(ref => ({ ref, predicate: doc.acceptance.find(c => c.ref === ref).predicate, ...asking.answerOf(ref, values) }))
    return checkPictureOf(doc, rows[1], rows, armOf)
  }
  const p = jointsOf({ v_robot_distance: 700 }), tight = p.ways.filter(w => w.tight)
  assert.deepEqual([p.kind, p.status, p.joints.length, p.ways.length, tight.length], ['joint_load', 'fail', 6, 7, 1])
  assert.deepEqual(p.joints.map(j => j.share > 1), [false, false, true, false, false, false])
  near(far(p.tightest.at, tight[0].points[0]), 0)
  assert.deepEqual(jointWords(p), { title: 'of what each joint can do', joints: ['87 %', '47 %', '107 %', '84 %', '0 %', '87 %'], spot: 'J3 needs 306 °/s², limit 286', most: 'most: J3 acceleration', why: 'elbow 15° from straight' })
  const fine = jointsOf({})
  assert.equal(fine.status, 'pass')
  assert.equal(jointWords(fine).why, 'on a move by joints')
  assert.equal(jointsOf({ v_opening: 124 }), null, 'no way, no numbers')
})

test('the ways to hold: each ends in one of five ways, and where the arm cannot go on is told (ADR-255 D7)', () => {
  const holdsOf = (ref, more) => {
    const values = { ...YES, ...more }, doc = withValues(read('cell_together'), values)
    const row = { ref, predicate: doc.acceptance.find(c => c.ref === ref).predicate, ...questionsOf(doc, { armOf }).answerOf(ref, values) }
    return { p: checkPictureOf(doc, row, [row], armOf), row }
  }
  const counts = (p) => Object.fromEntries(p.ends.map(e => [e.end, e.ways]))
  const { p } = holdsOf('a_can_grip', { v_robot_distance: 800, v_lift: 200 })
  assert.deepEqual(counts(p), { works: 0, reach: 92, limit: 0, singular: 6, touches: 46 })
  assert.equal(p.ends.reduce((sum, e) => sum + e.ways, 0), p.ways)
  assert.deepEqual([p.kind, p.at, p.status, p.stuck.why], ['ways_to_hold', 'pick', 'fail', 'flips'])
  assert.deepEqual(holdWords(p), { title: '144 ways to take hold', ends: ['works', 'out of reach', 'joint limit', 'singularity', 'touches'], spot: 'singularity 181 mm from the part', under: 'came nearest, shown in 3D' })
  assert.equal(p.shown, 'singular')
  // The arm stands where the way stops: the hand as far along as is said.
  const { row } = holdsOf('a_can_grip', { v_robot_distance: 800, v_lift: 200 })
  assert.match(armCheckPose(row).words, /^where there is a singularity after 181 mm/)
  assert.ok(gripCheckLines(row).some(l => /^88: the arm does not reach, it is \d+ mm too short at best$/.test(l)))
  // None gets as far as the straight way: how much is missing, where the hand would be.
  const away = holdsOf('a_can_grip', { v_robot_distance: 900 }).p
  assert.deepEqual([away.stuck.why, away.stuck.along, away.shown], ['far', null, 'reach'])
  assert.match(holdWords(away).spot, /^\d+ mm out of reach$/)
  // One way is enough: nothing is marked, the others are counted.
  const yes = holdsOf('a_can_grip', {}).p
  assert.deepEqual([yes.status, yes.stuck, yes.shown, counts(yes).works, holdWords(yes).under], ['pass', null, null, 8, 'one that works is enough'])
  const put = holdsOf('a_can_place', {}).p
  assert.deepEqual([holdWords(put).title, put.ends.reduce((sum, e) => sum + e.ways, 0)], ['8 ways to put it down', 8])
  // A carrying has a picture of its own ways only where it fails to hold.
  assert.equal(holdsOf('a_can_carry', {}).p, null)
  assert.equal(holdsOf('a_can_carry', { v_robot_distance: 900 }).p.kind, 'ways_to_hold')
})

test('where a way only lacks a little room, that one is shown: the arm, the mark and the words are about it (ADR-255 D8)', () => {
  const shownOf = (ref, more) => {
    const values = { ...YES, ...more }, doc = withValues(read('cell_together'), values), asking = questionsOf(doc, { armOf })
    const { predicate } = doc.acceptance.find(c => c.ref === ref), answer = asking.answerOf(ref, values)
    const row = { ref, predicate, kind: predicate.kind, ...asking.toShow(values, new Map([[ref, answer]]))[0][1] }
    return { row, answer, p: checkPictureOf(doc, row, [row], armOf), pose: armCheckPose(row) }
  }
  // The fingers go 124 apart and are 10 thick; the wall of the tray is 75 from the middle of the part: 3 mm are left, and 5 are asked.
  const first = { v_hand_length: 150, v_opening: 124, v_lift: 100 }, { row, answer, p, pose } = shownOf('a_can_grip', first), { nearest } = row.detail
  assert.deepEqual([nearest.part, nearest.by, nearest.lean, nearest.phase], ['tool finger', 'tray', 0, 'atPart'])
  near(nearest.short, 2, 0.1)
  assert.equal(pose.words, 'where the tool finger needs 2 mm more room to “tray” holding the part where it is')
  assert.deepEqual([p.shown, p.stuck, holdWords(p).spot, holdWords(p).under], ['touches', null, '2 mm more room needed', 'came nearest, shown in 3D'])
  // Between the finger and the wall, which stands at y 150.
  assert.ok(p.touch.place.y > 146 && p.touch.place.y < 151, `${p.touch.place.y}`)
  assert.ok(gripCheckLines(row).includes('nearest to working: straight at a face, tool finger needs 2 mm more room to “tray”'))
  // The answer is the one it was: only what is shown of it is more.
  const { nearest: _, ...rest } = row.detail
  assert.deepEqual({ ...answer }, { status: row.status, violations: row.violations, detail: rest })
  // A carrying that fails there shows the same; a yes, and a way that only cannot go on, are left as they are.
  assert.deepEqual(shownOf('a_can_carry', first).pose.joints, pose.joints)
  assert.equal(shownOf('a_can_grip', {}).row.detail.nearest, undefined)
  assert.equal(shownOf('a_can_grip', { v_robot_distance: 800, v_lift: 200 }).p.shown, 'singular')
})
