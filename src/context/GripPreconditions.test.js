/** ADR-214 — one pose that reaches, holds and touches nothing; and one hold for both places. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { armFromUrdf, withUnseenBodies } from './ArmPreconditions.js'
import { validateContext } from './ContextValidator.js'
import { robotModelById } from '../domain/robotModel.js'
import { forwardKinematics } from '../robotics/Kinematics.js'
import { waysToHold } from '../robotics/gripSurvey.js'
import { gripCheckLines, armCheckPose } from './SensingCheckOffers.js'
import { judgeInLayout } from './PoseChecks.js'
import { validateLayoutDsl } from '../layout/LayoutValidator.js'
import { createBlankDoc } from './DocBuilder.js'

const read = new Map()
const armOf = (id) => read.get(id) ?? read.set(id, armFromUrdf(id, readFileSync(new URL(`../../${robotModelById(id).urdf}`, import.meta.url), 'utf8'))).get(id)
const at = (x, y, z) => ({ x, y, z })
const box = (ref, position, dimensions, more = {}) => ({ ref, type: 'Solid', name: ref, position, dimensions, ...more })
const HAND = { kind: 'parallelJaw', maxOpening: 100, fingerClearance: 10, body: { kind: 'cylinder', radius: 40, length: 90 }, fingers: { length: 110, thickness: 10, width: 20 } }
/** A 120 × 80 × 60 part whose top is at z 410, and a place to put it on a belt beside. */
const cell = ({ hand = HAND, turns, things = [] } = {}) => ({ entities: [
  { ref: 'base', type: 'CoordinateFrame', name: 'base', robotRole: 'base', robotModel: 'ur5e', position: at(0, 0, 400) },
  { ref: 'tcp', type: 'CoordinateFrame', name: 'tcp', robotRole: 'tcp', mountedOn: 'flange', parentRef: 'base', position: at(0, 0, 200), ...(hand ? { hand } : {}) },
  box('part', at(620, 0, 380), at(120, 80, 60)),
  box('belt', at(620, 600, 150), at(400, 300, 300)),
  { ref: 'put', type: 'CoordinateFrame', name: 'put', parentRef: 'belt', position: at(0, 0, 150), putPlace: turns ? { turns } : {} },
  ...things,
] })
const grip = (more = {}) => ({ kind: 'can_grip', robot: 'base', target: 'part', gripDepth: 30, clearance: 5, ...more })
const place = (more = {}) => grip({ kind: 'can_place', place: 'put', ...more })
const ask = (p, l = cell()) => judgeInLayout(p, l, armOf)
/** A tray on a bench, its inside `gap` − 10 wider than the part on every side. */
const tray = (gap, wall) => [box('bench', at(620, 0, 170), at(500, 500, 340)), box('tray', at(620, 0, 340 + (wall + 10) / 2), at(120 + 2 * gap, 80 + 2 * gap, wall + 10), { innerDimensions: at(100 + 2 * gap, 60 + 2 * gap, wall) })]
/** Guides along the belt, 130 apart: they take the part's 120 side, or its 80 side without the fingers. */
const guides = [box('guideA', at(620, 670, 320), at(400, 10, 40)), box('guideB', at(620, 530, 320), at(400, 10, 40))]

test('the example really holds the part: the fingertips stand 30 mm in, inside the part', () => {
  const r = ask(grip())
  assert.equal(r.pass, true)
  const f = forwardKinematics({ ...armOf('ur5e').body.chain, tcp: { xyz: [0, 0, 0.2] } }, r.detail.example.joints)
  const off = [f.position.x * 1000 - 620, f.position.y * 1000, f.position.z * 1000 + 400 - 380].map(Math.abs)
  // On one axis it is 30 mm in from a face, on the others in the middle.
  const inFrom = [60 - off[0], 40 - off[1], 30 - off[2]]
  assert.ok(inFrom.some((d, i) => Math.abs(d - 30) < 1e-2 && off.every((o, j) => j === i || o < 1e-2)), JSON.stringify({ off }))
})

test('every way to hold a box closes on two faces the stroke takes, as deep as asked', () => {
  const size = at(120, 80, 60)
  const ways = waysToHold(HAND, size, 30)
  assert.equal(ways.length, 2 * 24 * 2, '80 and 60 fit in 100 with 10 to spare on each side; 120 does not')
  for (const w of ways) {
    const across = w.closing.x ? 'x' : w.closing.y ? 'y' : 'z'
    assert.notEqual(across, 'x')
    assert.equal(Math.abs(w.approach[across]), 0)
    // Back out along the approach by the depth: on the surface.
    const back = ['x', 'y', 'z'].map(a => Math.abs(w.tip[a] - w.approach[a] * 30) / (size[a] / 2))
    assert.ok(Math.abs(Math.max(...back) - 1) < 1e-9)
  }
  assert.deepEqual(ways.map(w => w.lean), ways.map(w => w.lean).toSorted((a, b) => a - b), 'straight ones first')
  assert.equal(waysToHold(HAND, size, 111).length, 0, 'deeper than the fingers are long')
})

test('straight at a face is blocked, leaning works: under a beam, in a tray', () => {
  const l = cell({ things: [...tray(100, 60), box('beam', at(620, 0, 570), at(80, 300, 20))] })
  const r = ask(grip(), l)
  assert.equal(r.pass, true)
  assert.ok(r.detail.example.lean >= 15)
  assert.ok(gripCheckLines({ ...r, kind: 'can_grip', status: 'pass' }).some(s => /the hand has to lean 30°/.test(s)))
  const open = ask(grip(), cell({ things: [...tray(100, 60)] }))
  assert.equal(open.detail.example.lean, 0)
  assert.ok(open.detail.ok > r.detail.ok)
})

test('the hand fits the stroke and the arm reaches, but the tray wall is where the finger goes', () => {
  const r = ask(grip(), cell({ things: [...tray(12, 60)] }))
  assert.equal(r.pass, false)
  assert.ok(r.violations.every(v => v.kind === 'touches' && v.at === 'pick'))
  assert.ok(r.violations.some(v => v.by === 'tray' && /finger/.test(v.part)))
  assert.equal(judgeInLayout({ kind: 'hand_fits', hand: 'tcp', target: 'part' }, cell(), armOf), null, 'the opening alone is its own judge')
})

test('straight in and out: what stands in the way of leaving is a no', () => {
  const lid = { things: [...tray(100, 60), box('beam', at(620, 0, 570), at(80, 300, 20))] }
  const still = ask(grip(), cell(lid)), out = ask(grip({ preGraspDistance: 100 }), cell(lid))
  assert.ok(out.detail.ok < still.detail.ok)
  assert.deepEqual(out.detail.asked, ['atPart', 'approachLine'])
})

test('put down with the same hold: free belt yes, guides no, and only a direction that was said to be fine helps', () => {
  assert.equal(ask(place()).pass, true)
  const own = ask(place(), cell({ things: guides }))
  assert.equal(own.pass, false)
  assert.ok(own.violations.every(v => v.kind === 'touches' && v.at === 'put') && own.violations.some(v => /guide/.test(v.by) && /finger/.test(v.part)))
  assert.equal(own.detail.turnsSaid, false)
  assert.ok(gripCheckLines({ ...own, kind: 'can_place', status: 'fail' }).some(s => /nobody has said that another is fine/.test(s)))
  assert.equal(ask(place(), cell({ things: guides, turns: [180] })).pass, false)
  const turned = ask(place(), cell({ things: guides, turns: [90] }))
  assert.equal(turned.pass, true)
  assert.equal(turned.detail.turn, 90)
})

test('what can be picked one way and put down only another way is a no, and says it is the change of hold', () => {
  // Where it is picked its long sides are closed, where it is put down its ends are.
  const near = (y) => box(`wall${y}`, at(620, y, 380), at(400, 10, 60))
  const pickEnds = [near(56), near(-56)]
  const putSides = [box('endA', at(620 + 71, 600, 330), at(10, 200, 60)), box('endB', at(620 - 71, 600, 330), at(10, 200, 60))]
  assert.equal(ask(grip(), cell({ things: pickEnds })).pass, true)
  assert.equal(ask(place(), cell({ things: putSides })).pass, true, 'put down alone it would go')
  const r = ask(place(), cell({ things: [...pickEnds, ...putSides] }))
  assert.equal(r.pass, false)
  assert.equal(r.violations[0].kind, 'no_shared_grip')
  assert.ok(r.violations[0].atPick > 0 && r.violations[0].atPlace > 0)
  assert.ok(gripCheckLines({ ...r, kind: 'can_place', status: 'fail' }).some(s => /none does both/.test(s)))
})

test('something stands where the part would: said as such; a part that cannot be picked is said first', () => {
  const full = ask(place(), cell({ things: [box('other', at(620, 600, 330), at(50, 50, 60))] }))
  assert.deepEqual(full.violations.map(v => [v.kind, v.by]), [['no_room_to_put_down', 'other']])
  const stuck = ask(place(), cell({ things: [...tray(12, 60)] }))
  assert.equal(stuck.detail.at, 'pick')
  assert.ok(gripCheckLines({ ...stuck, kind: 'can_place', status: 'fail' })[0].startsWith('it cannot be picked up'))
})

test('a shape known only by its box, beside the pick, can cost the hold the put needs: cannot tell, and names it', () => {
  const l = cell()
  const r = { check: 'c', status: 'pass', detail: ask(place(), l).detail }
  assert.ok(r.detail.within.radius > ask({ kind: 'collision_free', robot: 'base', target: 'part' }, l).detail.within.radius, 'the held part stands out beyond the hand')
  const cornersOf = (c, h) => [-1, 1].flatMap(x => [-1, 1].flatMap(y => [-1, 1].map(z => at(c.x + x * h.x, c.y + y * h.y, c.z + z * h.z))))
  const asked = (corners) => withUnseenBodies(r, [{ name: 'press', writable: false, corners }], more => judgeInLayout(place(), l, armOf, more))
  const lid = asked(cornersOf(at(620, 0, 500), at(300, 300, 60)))
  assert.equal(lid.status, 'blocked')
  assert.match(lid.needs[0], /"press" is in the way/)
  const beside = asked(cornersOf(at(620, -200, 380), at(100, 60, 100)))
  assert.equal(beside.status, 'pass')
  assert.ok(beside.detail.gripped < r.detail.gripped)
  assert.deepEqual(beside.detail.asBox, ['press'])
})

test('what the hand cannot take is a no; every no has words and a pose where there is one', () => {
  const rows = [
    [grip(), cell({ hand: { ...HAND, maxOpening: 60 } }), 'no_side_fits_stroke'],
    [grip({ gripDepth: 115 }), cell(), 'grip_too_shallow'],
    [grip(), { entities: cell().entities.map(e => (e.ref === 'part' ? { ...e, position: at(3000, 0, 380) } : e)) }, 'no_way_to_hold_reaches'],
    [grip({ gripDepth: undefined }), cell({ hand: { kind: 'suction', cupDiameter: 90, body: { kind: 'cylinder', radius: 30, length: 170 }, cupHeight: 30 } }), 'no_face_for_cup'],
    [grip(), cell({ things: [...tray(12, 60)] }), 'touches'],
  ]
  for (const [p, l, kind] of rows) {
    const r = ask(p, l)
    assert.equal(r.pass, false, JSON.stringify(r))
    assert.ok(r.violations.some(v => v.kind === kind), `${kind}: ${JSON.stringify(r.violations)}`)
    const check = { ...r, kind: p.kind, status: 'fail', predicate: p }
    assert.ok(gripCheckLines(check).every(s => typeof s === 'string' && !/undefined|NaN/.test(s)), gripCheckLines(check).join('\n'))
    assert.equal(armCheckPose(check) !== null, kind === 'touches')
  }
})

test('what is not declared is asked for, never filled in', () => {
  const needs = (p, l) => ask(p, l).blockedBy.join(' | ')
  assert.match(needs(grip(), cell({ hand: null })), /declares no hand/)
  assert.match(needs(grip(), cell({ hand: { kind: 'parallelJaw', maxOpening: 100 } })), /does not say its shape/)
  assert.match(needs(grip({ gripDepth: undefined })), /how deep the fingers must hold/)
  assert.match(judgeInLayout(grip(), cell(), null).blockedBy[0], /arm/)
  const onPart = cell(); onPart.entities.find(e => e.ref === 'put').parentRef = 'part'
  assert.match(needs(place(), onPart), /hangs from "part", the part to be put down/)
  assert.throws(() => ask(place({ place: undefined })), /place must name/)
  assert.throws(() => ask(place({ place: 'belt' })), /does not say that parts are put down there/)
  assert.throws(() => ask(grip({ place: 'put' })), /asked by can_place/)
  assert.throws(() => ask(grip({ gripDepth: 0 })), /gripDepth/)
})

test('a document holds both checks, and they are judged with its arm', () => {
  const doc = createBlankDoc()
  doc.specification = doc.specification ?? { decisions: [], trace: [] }
  doc.specification.layout = { version: '1.1', name: 'cell', entities: cell({ turns: [180] }).entities }
  doc.acceptance = [{ ref: 'a', mode: 'static', predicate: grip() }, { ref: 'b', mode: 'static', predicate: place() }]
  const r = validateContext(doc, { armOf })
  assert.deepEqual(r.checkResults.map(c => c.status), ['pass', 'pass'], JSON.stringify(r.errors))
  assert.deepEqual(validateContext(doc).checkResults.map(c => c.status), ['blocked', 'blocked'])
  const { layout } = doc.specification
  layout.entities.find(e => e.ref === 'put').putPlace.turns = [45]
  assert.match(judgeInLayout(place(), layout, armOf).blockedBy.join(), /putPlace.turns/)
  assert.match(validateLayoutDsl(layout).errors.join(), /"put"\) putPlace.turns/)
  layout.entities.find(e => e.ref === 'part').putPlace = {}
  assert.match(validateLayoutDsl(layout).errors.join(), /only a CoordinateFrame is a place to put a part down/)
})

test('a cup sits on a face, says no depth, and puts down with the same face', () => {
  const cup = { hand: { kind: 'suction', cupDiameter: 40, body: { kind: 'cylinder', radius: 30, length: 170 }, cupHeight: 30 } }
  const r = ask(place({ gripDepth: undefined }), cell(cup))
  assert.equal(r.pass, true, JSON.stringify(r))
  assert.equal(r.detail.ways, 6 * 8)
  assert.match(ask(grip(), cell(cup)).blockedBy.join(), /is a suction cup/)
  // The guides that stop the jaw let the cup through: it holds from above only.
  assert.equal(ask(place({ gripDepth: undefined }), cell({ ...cup, things: guides })).pass, true)
})
