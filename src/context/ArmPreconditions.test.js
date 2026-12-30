import { test } from 'node:test'
import { posedParts, touches } from '../robotics/armBody.js'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { armFromUrdf, isNamedArmPredicate, judgeArmPredicate, withUnseenBodies } from './ArmPreconditions.js'
import { validateContext } from './ContextValidator.js'
import { robotModelById } from '../domain/robotModel.js'
import { forwardKinematics } from '../robotics/Kinematics.js'
import { DIRECTIONS, sphereDirections } from '../robotics/approachSurvey.js'

const armOf = (id) => armFromUrdf(id, readFileSync(new URL(`../../${robotModelById(id).urdf}`, import.meta.url), 'utf8'))
const at = (x, y, z) => ({ x, y, z })
const box = (ref, position, dimensions, more = {}) => ({ ref, type: 'Solid', name: ref, position, dimensions, ...more })
const robot = (more = {}) => [
  { ref: 'base', type: 'CoordinateFrame', name: 'base', robotRole: 'base', robotModel: 'ur5e', position: at(0, 0, 0), ...more },
  { ref: 'tcp', type: 'CoordinateFrame', name: 'tcp', robotRole: 'tcp', mountedOn: 'flange', parentRef: 'base', position: at(0, 0, 150) },
]
const PART = box('part', at(500, 0, 200), at(60, 60, 60))
const layout = (...things) => ({ entities: [...robot(), PART, ...things] })
const reach = (more = {}) => ({ kind: 'robot_reach', robot: 'base', target: 'part', ...more })
const hits = (more = {}) => ({ kind: 'collision_free', robot: 'base', target: 'part', ...more })
const ask = (p, l = layout()) => judgeArmPredicate(p, l, armOf)
const moved = (l, ref, position) => ({ entities: l.entities.map(e => (e.ref === ref ? { ...e, position } : e)) })

test('the directions cover the sphere evenly and are the same every time', () => {
  const d = sphereDirections(DIRECTIONS)
  assert.deepEqual(d, sphereDirections(DIRECTIONS))
  for (const a of ['x', 'y', 'z']) assert.ok(Math.abs(d.reduce((s, v) => s + v[a], 0) / d.length) < 0.01, a)
  assert.ok(d.every(v => Math.abs(Math.hypot(v.x, v.y, v.z) - 1) < 1e-12))
})

test('reaches: near yes, far no, and moving the part changes the answer and back', () => {
  const l = layout()
  const near = ask(reach(), l)
  assert.equal(near.pass, true)
  const far = ask(reach(), moved(l, 'part', at(1500, 0, 200)))
  assert.equal(far.pass, false)
  assert.deepEqual(far.violations.map(v => v.kind), ['no_direction_reaches'])
  assert.deepEqual(ask(reach(), moved(moved(l, 'part', at(1500, 0, 200)), 'part', PART.position)), near)
})

test('the example joints really put the tool point on the part, for a turned base too', () => {
  const half = Math.SQRT1_2
  for (const rotation of [undefined, { x: 0, y: 0, z: half, w: half }]) {
    const { detail } = ask(reach(), { entities: [...robot(rotation ? { rotation } : {}), PART] })
    const f = forwardKinematics({ ...armOf('ur5e').body.chain, tcp: { xyz: [0, 0, 0.15] } }, detail.example.joints)
    const p = rotation ? at(-f.position.y, f.position.x, f.position.z) : f.position
    // on the part's surface: the furthest axis is exactly half a side from the centre
    const off = ['x', 'y', 'z'].map(a => Math.abs(p[a] * 1000 - PART.position[a]))
    assert.ok(Math.abs(Math.max(...off) - 30) < 1e-3, JSON.stringify({ rotation, off }))
  }
})

test('touches nothing: a clear cell passes; a wall hugging the part on every side fails and names it', () => {
  const free = ask(hits())
  assert.equal(free.pass, true)
  assert.deepEqual(free.detail.obstacles, [])
  const shut = ask(hits(), layout(box('block', PART.position, at(200, 200, 200))))
  assert.equal(shut.pass, false)
  assert.ok(shut.violations.every(v => v.kind === 'touches' && v.by === 'block'))
  // each reached direction is counted once
  assert.equal(shut.violations.reduce((n, v) => n + v.directions, 0), shut.detail.reached)
})

test('a tray is walls and a floor: from above into it is clear, into the same solid block is not', () => {
  const outer = at(400, 400, 200)
  const place = at(500, 0, 200)
  const tray = box('tray', place, outer, { innerDimensions: at(380, 380, 190) })
  assert.equal(ask(hits(), layout(tray)).pass, true)
  assert.equal(ask(hits(), layout(box('tray', place, outer))).pass, false)
})

test('the clearance is asked of the arm: the same cell fails when it must stay far away', () => {
  const l = layout(box('table', at(500, 0, 85), at(600, 600, 170)))
  assert.equal(ask(hits(), l).pass, true)
  assert.equal(ask(hits({ clearance: 400 }), l).pass, false)
})

test('MOVJ and MOVL are asked only when the check gives a pre-grasp distance', () => {
  // The rest pose looks along +X. The part is behind a wall that only the way there crosses.
  const l = moved(layout(box('wall', at(350, 350, 600), at(700, 30, 1200), { rotation: { x: 0, y: 0, z: Math.sin(Math.PI / 8), w: Math.cos(Math.PI / 8) } }),
    box('wall2', at(-350, -350, 600), at(700, 30, 1200), { rotation: { x: 0, y: 0, z: Math.sin(Math.PI / 8), w: Math.cos(Math.PI / 8) } })), 'part', at(0, 550, 200))
  const pose = ask(hits(), l)
  assert.equal(pose.pass, true)
  assert.deepEqual(pose.detail.asked, ['atPart'])
  const motion = ask(hits({ preGraspDistance: 100 }), l)
  assert.deepEqual(motion.detail.asked, ['atPart', 'approachLine', 'jointMove'])
  assert.equal(motion.pass, false)
  assert.ok(motion.violations.some(v => v.phase === 'jointMove' && v.by.startsWith('wall')), JSON.stringify(motion.violations))
  // with the walls away the same motion works
  assert.equal(ask(hits({ preGraspDistance: 100 }), moved(layout(), 'part', at(0, 550, 200))).pass, true)
})

test('what is not declared blocks the check and says what to declare; nothing is filled in', () => {
  const needs = (p, entities) => judgeArmPredicate(p, { entities }, armOf).blockedBy?.join('\n') ?? 'not blocked'
  const [base, tcp] = robot()
  assert.match(needs(reach(), [{ ...base, robotModel: undefined }, tcp, PART]), /base/)
  assert.match(needs(reach(), [base, PART]), /no tcp/)
  assert.match(needs(reach(), [base, { ...tcp, mountedOn: undefined }, PART]), /flange/)
  assert.match(needs(reach(), [base, { ...tcp, position: at(20, 0, 150) }, PART]), /straight/)
  assert.match(needs(reach(), [base, tcp, { ...PART, dimensions: undefined }]), /box size/)
  // an obstacle nobody can place is not left out in silence — but the reach does not ask it
  const unplaced = { ...box('shelf', at(0, 0, 0), at(1, 1, 1)), position: undefined }
  assert.match(needs(hits(), [base, tcp, PART, unplaced]), /shelf/)
  assert.equal(needs(reach(), [base, tcp, PART, unplaced]), 'not blocked')
  assert.match(needs(hits(), [base, tcp, { ...PART, position: at(3000, 0, 0) }]), /does not reach/)
})

test('another robot\'s arm is said not to be judged', () => {
  const second = robot({ ref: 'base2', position: at(2000, 0, 0) })[0]
  assert.deepEqual(ask(hits(), { entities: [...robot(), second, PART] }).detail.notJudged, ['the arm of robot "base2"'])
})

test('a check that is written wrong is an error of the document', () => {
  assert.throws(() => ask(reach({ robot: 'part' })), /not a robot base/)
  assert.throws(() => ask(reach({ robot: 'nobody' })), /not an entity/)
  assert.throws(() => ask(reach({ target: 'nobody' })), /not an entity/)
  assert.throws(() => ask(reach({ clearance: 5 })), /collision_free/)
  assert.throws(() => ask(hits({ preGraspDistance: 0 })), /preGraspDistance/)
  assert.throws(() => isNamedArmPredicate(reach({ targets: [] })), /not both/)
  assert.throws(() => isNamedArmPredicate(hits({ contacts: [] })), /not both/)
  assert.equal(isNamedArmPredicate({ kind: 'robot_reach', targets: [] }), false)
})

test('through the validator: judged with the arm at hand, blocked without it', () => {
  const doc = JSON.parse(readFileSync(new URL('../../examples/cell_robotics_context.json', import.meta.url), 'utf8'))
  const named = { ...doc, acceptance: [...doc.acceptance, { ref: 'a_named', mode: 'static', predicate: { kind: 'robot_reach', robot: 'robot_base', target: 'workpiece' } }] }
  const resultOf = (options) => {
    const r = validateContext(named, options)
    assert.deepEqual(r.errors, [])
    return r.checkResults.find(c => c.check === 'a_named')
  }
  assert.equal(resultOf({ armOf }).status, 'pass')
  assert.equal(resultOf().status, 'blocked')
  assert.match(resultOf().needs[0], /the arm's shape/)
  // the recorded checks of the same file read as before
  const others = (d) => validateContext(d).checkResults.filter(c => c.check !== 'a_named')
  assert.deepEqual(others(named), others(doc))
})

test('a body only on the screen turns "touches nothing" into "cannot tell", and nothing else', () => {
  const unseen = [{ name: 'shelf', writable: true }, { name: 'fixture', writable: false, corners: [] }]
  const around = { detail: { within: [] } }
  const pass = { check: 'c', status: 'pass', ...around }
  const never = () => assert.fail('nothing to judge again')
  const r = withUnseenBodies(pass, unseen, never)
  assert.equal(r.status, 'blocked')
  assert.equal(r.takeIn, true)
  assert.match(r.needs[0], /"shelf" is only on the screen/)
  assert.match(r.needs[1], /the shape of "fixture", which has not arrived/)
  assert.equal(withUnseenBodies(pass, unseen.slice(1), never).takeIn, false)
  // An answer that is not about what stands around (`within`) is left alone: the reach, and numbers written in the file.
  for (const [res, bodies] of [
    [pass, []], [{ check: 'c', status: 'pass', detail: ask(reach(), layout()).detail }, unseen],
    [{ check: 'c', status: 'fail', ...around }, unseen], [{ check: 'c', status: 'pass' }, unseen],
  ]) assert.equal(withUnseenBodies(res, bodies, never), res)
})

test('an imported shape is judged by the box around it: clear of it passes, in it is "cannot tell"', () => {
  const l = layout()
  const cornersAt = (c, half) => [-1, 1].flatMap(x => [-1, 1].flatMap(y => [-1, 1].map(z => at(c.x + x * half, c.y + y * half, c.z + z * half))))
  let surveys = 0
  const asked = (corners) => withUnseenBodies({ check: 'c', status: 'pass', detail: ask(hits(), l).detail },
    [{ name: 'press', writable: false, corners }], more => { surveys++; return judgeArmPredicate(hits(), l, armOf, more) })
  const far = asked(cornersAt(at(5000, 0, 0), 300))
  assert.equal(far.status, 'pass')
  assert.deepEqual(far.detail.asBox, ['press'])
  assert.equal(far.detail.ok, ask(hits(), l).detail.ok)
  assert.equal(surveys, 0, 'beyond the arm: no pose to try')
  // Beside the part: some directions go, and asking only those that worked counts the same as asking all.
  const beside = cornersAt(at(500, 250, 300), 120)
  const some = asked(beside)
  const all = judgeArmPredicate(hits(), l, armOf, { enclosed: [{ name: 'press', corners: beside }], only: null })
  assert.equal(some.status, 'pass')
  assert.equal(some.detail.ok, all.detail.ok)
  assert.equal(some.detail.reached, all.detail.reached)
  assert.ok(some.detail.ok < far.detail.ok, `${some.detail.ok} of ${far.detail.ok}`)
  const near = asked(cornersAt(at(500, 0, 300), 400))
  assert.equal(near.status, 'blocked')
  assert.equal(near.takeIn, false)
  assert.match(near.needs.join(), /"press" is in the way.*move it, or delete it/)
})

test('a round hand and a flat one: turning is asked where it matters', () => {
  // A slot 60 mm wide over the part: the jaw's wide side fits only along it.
  const slot = [-1, 1].map(s => box(`wall${s}`, at(500, s * (30 + 60), 300), at(500, 120, 140)))
  const l = layout(...slot)
  const withHand = (hand) => ({ entities: l.entities.map(e => (e.ref === 'tcp' ? { ...e, hand } : e)) })
  const jaw = { kind: 'parallelJaw', maxOpening: 85, fingerClearance: 5 }
  const rod = ask(hits(), l)
  const flat = ask(hits(), withHand(jaw))
  assert.equal(rod.pass, true)
  assert.ok(flat.detail.ok <= rod.detail.ok)
  assert.equal(flat.detail.reached, rod.detail.reached)
})

test('a stopped direction keeps the pose it stopped in, and that pose does touch', () => {
  const l = layout(box('lid', at(500, 0, 300), at(400, 400, 400)))
  const r = ask(hits(), l)
  assert.equal(r.pass, false)
  const robot = l.entities.find(e => e.robotRole === 'base')
  const arm = armOf(robot.robotModel)
  for (const s of r.detail.stopped.filter(s => s.by === 'lid' && !s.part.startsWith('tool'))) {
    assert.equal(s.joints.length, 6)
    const w = posedParts(arm.body, [], { position: robot.position, rotation: robot.rotation ?? { x: 0, y: 0, z: 0, w: 1 } }, s.joints)
    const lid = { center: [500, 0, 300], axes: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], half: [200, 200, 200] }
    assert.ok([...w.fixed, ...w.turning(0).arm].some(p => p.part === s.part && touches(p, lid)), `${s.part}`)
  }
})

// ── ADR-197 D11: where people walk ───────────────────────────────────────────

const aisle = (x, more = {}) => ({ ref: 'aisle', type: 'AnnotatedLine', name: 'aisle', placeType: 'Route',
  traffic: { kind: 'people', width: 800 }, vertices: [{ x, y: -3000 }, { x, y: 3000 }], ...more })

test('one way must miss both: a wall alone and an aisle alone each leave a way, together none', () => {
  const wall = box('wall', at(400, 0, 250), at(60, 800, 500))
  assert.equal(ask(hits(), layout(wall)).pass, true)
  assert.equal(ask(hits(), layout(aisle(900))).pass, true)
  const both = ask(hits(), layout(wall, aisle(900)))
  assert.equal(both.pass, false)
  assert.deepEqual([...new Set(both.violations.map(v => v.by))].sort(), ['aisle', 'wall'])
})

test('an aisle over the part stops every way; moved away and back the answer follows', () => {
  const answer = x => ask(hits(), layout(aisle(x)))
  for (const x of [500, 500]) {
    assert.equal(answer(x).pass, false)
    const far = answer(3000)
    assert.equal(far.pass, true)
    assert.deepEqual(far.detail.people, { routes: ['aisle'], within: [] })
  }
})

test('the height is not asked: a line drawn on another floor height is the same column', () => {
  const up = aisle(500, { vertices: [{ x: 500, y: -3000, z: 5000 }, { x: 500, y: 3000, z: 5000 }] })
  assert.deepEqual(ask(hits(), layout(up)), ask(hits(), layout(aisle(500))))
})

test('the distance from people is its own number, and follows the one for things when absent', () => {
  const l = layout(aisle(1000))
  const ok = more => ask(hits(more), l).detail.ok
  assert.ok(ok({ peopleClearance: 40 }) < ok({}))
  assert.ok(ok({ clearance: 40, peopleClearance: 0 }) > ok({ clearance: 40 }))
  assert.throws(() => ask(reach({ peopleClearance: 5 }), l), /asked by collision_free/)
  assert.throws(() => ask(hits({ peopleClearance: -1 }), l), /≥ 0/)
})

test('nothing said is said, never read as "no people"', () => {
  const none = ask(hits())
  assert.deepEqual([none.detail.people.routes, none.detail.unsaid], [[], []])
  const unsaid = ask(hits(), layout(aisle(500, { traffic: undefined })))
  assert.equal(unsaid.pass, true)
  assert.deepEqual(unsaid.detail.unsaid, ['aisle'])
  const things = ask(hits(), layout(aisle(500, { traffic: { kind: 'things' } })))
  assert.deepEqual([things.pass, things.detail.unsaid], [true, []])
  assert.deepEqual(ask(hits(), layout(aisle(500, { placeType: 'Boundary' }))).detail.people.routes, [])
  for (const [more, why] of [[{ traffic: { kind: 'people' } }, /the width of "aisle"/], [{ vertices: { $ref: 'v' } }, /no line written/]]) {
    assert.match(ask(hits(), layout(aisle(500, more))).blockedBy.join(), why)
  }
  // The reach asks nothing about people.
  assert.equal(ask(reach(), layout(aisle(500, { traffic: { kind: 'people' } }))).pass, true)
})

test('a part no direction reaches says which way and how far, and moving it so is enough (#615)', () => {
  const where = (x, y, z) => { const l = moved(layout(), 'part', at(x, y, z)); return { l, d: ask(reach(), l).detail } }
  const far = where(1500, 0, 200).d.toReach
  assert.equal(far.move, 'nearer')
  assert.equal(far.away, 1500)
  assert.equal(ask(reach(), where(1500 - far.mm, 0, 200).l).pass, true)
  assert.equal(ask(reach(), where(1500 - far.mm + 3, 0, 200).l).pass, false)
  assert.equal(where(1600, 0, 200).d.toReach.mm, far.mm + 100, 'the number follows the part')
  assert.equal(where(100000, 0, 200).d.toReach.mm, far.mm + 98500, 'however far away')

  // An arm whose elbow hardly bends cannot come near its own base.
  const stiff = id => { const arm = armOf(id); return { ...arm, jointLimits: arm.body.rest.map((_, i) => (i === 2 ? { min: -0.4, max: 0.4 } : { min: -6.28, max: 6.28 })) } }
  const near = x => judgeArmPredicate(reach(), where(x, 0, 200).l, stiff)
  const close = near(200).detail.toReach
  assert.equal(close.move, 'further')
  assert.equal(near(200 + close.mm).pass, true)

  assert.equal(where(0, 0, 3000).d.toReach.move, 'toShoulder')
  assert.equal('toReach' in where(500, 0, 200).d, false)
})
