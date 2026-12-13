/**
 * The throughput estimate (ADR-178 S1). Each block below is the evidence one
 * goal of `docs/gsn/adr-178-throughput-is-estimated-from-the-swing-the-layout-draws.gsn`
 * cites — the block's heading names the decision.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import {
  CAMERA_CONFIGURATION, UNDECLARED_IS_A_MISS, CONDITION_UNKNOWN, ESTIMATE_KIND,
  MEASURED_THROUGHPUT_ROWS, SWING_ANGLE_TOLERANCE_DEG,
  assertMeasuredRows, swingAngleDeg, cameraConfigurationFor, estimateThroughput,
  azimuthJ1Error, AZIMUTH_J1_TOLERANCE_DEG,
} from './throughputEstimate.js'
import { ROBOT_MODEL_ID } from './robotModel.js'
import { resolveRobots, ROBOT_ROLE } from './robotFrames.js'
import { kinematicsDeclarationFromUrdf } from './robotKinematics.js'
import { inverseKinematics } from '../robotics/urKinematics.js'

const deg = d => d * Math.PI / 180
const ORIGIN = { position: { x: 0, y: 0, z: 0 }, quaternion: null }
/** A point at azimuth `a` degrees, radius `r`, in the base frame of ORIGIN. */
const at = (a, r = 1000, z = 0) => ({ x: r * Math.cos(deg(a)), y: r * Math.sin(deg(a)), z })

/** A declared node pair (ADR-181 D7). */
const pair = (fk, fa, tk, ta) => ({ from: { kind: fk, arrangement: fa }, to: { kind: tk, arrangement: ta } })
const PALLETIZE_PAIR = pair('conveyor', 'arranged', 'pallet', 'stacked')
const DEPALLETIZE_PAIR = pair('pallet', 'stacked', 'conveyor', 'arranged')
/** UR20 · palletize (still nodes, nothing between) · hand camera — the conditions the shipped rows were measured under. */
const MEASURED = Object.freeze({
  nodePair: PALLETIZE_PAIR, steps: [], moving: false,
  robotModel: ROBOT_MODEL_ID.UR20, cameraConfiguration: CAMERA_CONFIGURATION.HAND,
})
const facts = (swing, over = {}) => ({ basePose: ORIGIN, from: at(0), to: at(swing), ...MEASURED, ...over })
const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} ≉ ${b}`)

// ── D3: the swing is the azimuth difference, the short way round ───────────

test('D3: 179° and −179° are 2° apart, not 358°', () => {
  close(swingAngleDeg(ORIGIN, at(179), at(-179)), 2, 1e-9)
  close(swingAngleDeg(ORIGIN, at(-179), at(179)), 2, 1e-9)
})

test('D3: pick and place on the same azimuth swing 0°, whatever their radius and height', () => {
  close(swingAngleDeg(ORIGIN, at(30, 500, 0), at(30, 1400, 900)), 0, 1e-9)
})

test('D3: exactly opposite is 180° (the wrap boundary is closed on that side)', () => {
  close(swingAngleDeg(ORIGIN, at(0), at(180)), 180, 1e-9)
  close(swingAngleDeg(ORIGIN, at(-90), at(90)), 180, 1e-9)
})

test('D3: the angle is read in the BASE frame — a translated, yawed base sees the same swing', () => {
  const yaw = deg(37)
  const base = {
    position: { x: 2500, y: -800, z: 700 },
    quaternion: { x: 0, y: 0, z: Math.sin(yaw / 2), w: Math.cos(yaw / 2) },
  }
  const world = (a, r) => ({ x: 2500 + r * Math.cos(deg(a) + yaw), y: -800 + r * Math.sin(deg(a) + yaw), z: 300 })
  close(swingAngleDeg(base, world(10, 900), world(125, 1100)), 115, 1e-9)
})

test('D3: a base mounted upside down mirrors azimuths but keeps the swing', () => {
  // 180° about X: base XY is world XY with Y flipped.
  const base = { position: { x: 0, y: 0, z: 2000 }, quaternion: { x: 1, y: 0, z: 0, w: 0 } }
  close(swingAngleDeg(base, at(0), at(90)), 90, 1e-9)
})

test('D3: a point on the base axis has no azimuth — no swing, not 0°', () => {
  assert.equal(swingAngleDeg(ORIGIN, { x: 0, y: 0, z: 500 }, at(90)), null)
})

// ── D3 (machine): the azimuth difference stands in for the J1 difference ───

test('D3 machine: on the palletizing template the azimuth swing is within 5° of the UR20\'s IK J1 swing', () => {
  // The hypothesis of the GSN (AzimuthErrorIsSmallForPalletizing): the shoulder
  // offset d4 shifts J1 off the azimuth by acos(d4 / r), so the swing error is
  // the DIFFERENCE of that shift between the pick radius and the place radius.
  // The template (examples/layout_palletizing.json) stands the base at
  // (0, 0, 700) mm and stacks four boxes at radii 0.74–1.13 m; the pick is its
  // infeed conveyor's top, a quarter-turn away at 1.0 m (ADR-178 S3a — it was
  // an assumed point at 0.9 m before the template had a conveyor). Falsified at > 5°.
  const urdf = readFileSync(fileURLToPath(new URL('../../public/robot/skeleton_ur20.urdf', import.meta.url)), 'utf8')
  const dh = kinematicsDeclarationFromUrdf(urdf).dh
  const layout = JSON.parse(readFileSync(fileURLToPath(new URL('../../examples/layout_palletizing.json', import.meta.url)), 'utf8'))
  const baseAt = layout.entities.find(e => e.robotRole === 'base').position
  const boxes = layout.entities.filter(e => /^box_/.test(e.ref)).map(e => e.position)
  assert.equal(boxes.length, 4)

  const base = { position: baseAt, quaternion: null }
  const conveyor = layout.entities.find(e => e.ref === 'infeed_conveyor')
  const pick = { x: conveyor.position.x, y: conveyor.position.y, z: conveyor.position.z + conveyor.dimensions.z / 2 }
  // Flange pointing straight down (approach −Z), in metres, in the base frame.
  const j1 = (p) => {
    const x = (p.x - baseAt.x) / 1000, y = (p.y - baseAt.y) / 1000, z = (p.z - baseAt.z) / 1000 + 0.3
    const solutions = inverseKinematics(dh, [1, 0, 0, x, 0, -1, 0, y, 0, 0, -1, z, 0, 0, 0, 1])
    assert.ok(solutions.length > 0, `UR20 reaches (${x}, ${y}, ${z})`)
    return solutions[0][0]   // the first shoulder branch, the same for both ends
  }
  let worst = 0
  for (const box of boxes) {
    const azimuth = swingAngleDeg(base, pick, box)
    let dj = Math.abs(j1(box) - j1(pick)) * 180 / Math.PI
    if (dj > 180) dj = 360 - dj
    worst = Math.max(worst, Math.abs(dj - azimuth))
  }
  assert.ok(worst <= 5, `azimuth vs J1 swing differ by ${worst.toFixed(2)}° (> 5° falsifies the approximation)`)
})

test('D3 machine (S3b): away from the template, the azimuth misses J1 by |asin(d4/r_from) − asin(d4/r_to)| — over 5° when the radii differ a lot', () => {
  // The S3a leftover: the template's radii (0.74–1.13 m) kept the error at
  // 4.1°, but the hypothesis was about radii that differ a lot. With the flange
  // pointing straight down the wrist centre stands over the tcp, so J1 sits off
  // the azimuth by asin(d4 / r) — and the swing error is the difference of that
  // offset between the two ends. This pins the model against the IK on a grid
  // and records where it crosses the 5° line (GSN: AzimuthErrorIsSmallForPalletizing).
  const urdf = readFileSync(fileURLToPath(new URL('../../public/robot/skeleton_ur20.urdf', import.meta.url)), 'utf8')
  const dh = kinematicsDeclarationFromUrdf(urdf).dh
  const base = { position: { x: 0, y: 0, z: 0 }, quaternion: null }
  const j1 = (x, y) => {
    const solutions = inverseKinematics(dh, [1, 0, 0, x, 0, -1, 0, y, 0, 0, -1, 0.3, 0, 0, 0, 1])
    assert.ok(solutions.length > 0, `UR20 reaches (${x}, ${y})`)
    return solutions[0][0]
  }
  const deg = 180 / Math.PI
  const model = (ra, rb) => Math.abs(Math.asin(dh.d4 / ra) - Math.asin(dh.d4 / rb)) * deg
  const errorAt = (ra, rb, swing) => {
    const a = { x: ra, y: 0, z: 0 }
    const b = { x: rb * Math.cos(swing / deg), y: rb * Math.sin(swing / deg), z: 0 }
    let dj = Math.abs(j1(b.x, b.y) - j1(a.x, a.y)) * deg
    if (dj > 180) dj = 360 - dj
    return Math.abs(dj - swingAngleDeg(base, a, b))
  }
  for (const [ra, rb] of [[1.0, 1.0], [0.8, 1.2], [0.6, 1.4], [0.5, 1.5], [0.4, 1.6]]) {
    for (const swing of [90, 135]) close(errorAt(ra, rb, swing), model(ra, rb), 0.05)
  }
  // Well outside the 5° line for a near and a far end (the template, whose
  // pairs are closer in radius, stays inside it — the test above).
  assert.ok(errorAt(0.5, 1.5, 90) > 15, 'a 0.5 m / 1.5 m pair misses J1 by about 16°')
})

// ── D5: the camera configuration comes from the parenting ──────────────────

const scene = (...extra) => [
  { id: 'b1', name: 'robot_base', parentId: null, robotRole: ROBOT_ROLE.BASE },
  { id: 't1', name: 'tcp', parentId: 'b1', robotRole: ROBOT_ROLE.TCP },
  { id: 'b2', name: 'robot_base', parentId: null, robotRole: ROBOT_ROLE.BASE },
  { id: 't2', name: 'tcp', parentId: 'b2', robotRole: ROBOT_ROLE.TCP },
  ...extra,
]
const robotsOf = objs => resolveRobots(objs)

test('D5: a camera on the tcp\'s grandchild is still a hand camera', () => {
  const objs = scene(
    { id: 'bracket', parentId: 't1' },
    { id: 'mount', parentId: 'bracket' },
    { id: 'cam', parentId: 'mount', camera: {} },
  )
  const [r1, r2] = robotsOf(objs)
  assert.equal(cameraConfigurationFor(r1, objs), CAMERA_CONFIGURATION.HAND)
  // Another arm's wrist camera is not fixed for this one (Q3).
  assert.equal(cameraConfigurationFor(r2, objs), CAMERA_CONFIGURATION.NONE)
})

test('D5: a camera standing on the floor (or on a base) is fixed — for every robot', () => {
  const objs = scene(
    { id: 'pole', parentId: null },
    { id: 'cam', parentId: 'pole', camera: {} },
  )
  for (const r of robotsOf(objs)) assert.equal(cameraConfigurationFor(r, objs), CAMERA_CONFIGURATION.FIXED)
  const onBase = scene({ id: 'cam', parentId: 'b1', camera: {} })
  assert.equal(cameraConfigurationFor(robotsOf(onBase)[0], onBase), CAMERA_CONFIGURATION.FIXED)
})

test('D5: a hand camera wins over a fixed one for its own robot', () => {
  const objs = scene({ id: 'c1', parentId: null, camera: {} }, { id: 'c2', parentId: 't1', camera: {} })
  const [r1, r2] = robotsOf(objs)
  assert.equal(cameraConfigurationFor(r1, objs), CAMERA_CONFIGURATION.HAND)
  assert.equal(cameraConfigurationFor(r2, objs), CAMERA_CONFIGURATION.FIXED)
})

test('D5: no camera is none; a frame without a camera declaration is not a camera', () => {
  const objs = scene({ id: 'not-a-camera', parentId: 't1' })
  assert.equal(cameraConfigurationFor(robotsOf(objs)[0], objs), CAMERA_CONFIGURATION.NONE)
})

test('D5: a cyclic parent chain does not hang — it just never reaches a tcp', () => {
  const objs = scene({ id: 'x', parentId: 'y' }, { id: 'y', parentId: 'x', camera: {} })
  assert.equal(cameraConfigurationFor(robotsOf(objs)[0], objs), CAMERA_CONFIGURATION.FIXED)
})

// ── D4: interpolate the time, only between neighbouring rows ───────────────

test('D4: at a row\'s angle the measured value comes back as it was measured', () => {
  const at90 = estimateThroughput(facts(90))
  assert.equal(at90.kind, ESTIMATE_KIND.ESTIMATED)
  assert.deepEqual({ ...at90.secondsPerCase }, { min: 18, max: 18 })
  close(at90.casesPerHour.min, 200); close(at90.casesPerHour.max, 200)
  assert.equal(at90.basis.rowCount, 1)

  const at180 = estimateThroughput(facts(180))
  assert.deepEqual({ ...at180.secondsPerCase }, { min: 21.2, max: 22.5 })
  close(at180.casesPerHour.min, 3600 / 22.5); close(at180.casesPerHour.max, 3600 / 21.2)
})

test('D4: 135° is the midpoint of the time band, and the rate is derived from the time', () => {
  const e = estimateThroughput(facts(135))
  assert.equal(e.kind, ESTIMATE_KIND.ESTIMATED)
  close(e.secondsPerCase.min, (18 + 21.2) / 2, 1e-9)
  close(e.secondsPerCase.max, (18 + 22.5) / 2, 1e-9)
  close(e.casesPerHour.min, 3600 / e.secondsPerCase.max)
  close(e.casesPerHour.max, 3600 / e.secondsPerCase.min)
  assert.equal(e.basis.source, 'measuredRows')
  assert.equal(e.basis.rowCount, 2)
  assert.deepEqual([...e.basis.rowSwingDeg], [90, 180])
  assert.equal(e.basis.provenance.length, 2)
})

test('D4: 89° and 181°-equivalent swings are outside the measured range — no number', () => {
  const below = estimateThroughput(facts(89))
  assert.equal(below.kind, ESTIMATE_KIND.OUTSIDE_MEASURED_RANGE)
  assert.deepEqual({ ...below.measuredRangeDeg }, { min: 90, max: 180 })
  assert.equal('secondsPerCase' in below, false)
  // A 3-row table whose last row is 170°: 175° lies beyond it.
  const rows = [...MEASURED_THROUGHPUT_ROWS.filter(r => r.swingDeg === 90), { ...MEASURED_THROUGHPUT_ROWS[1], swingDeg: 170 }]
  assert.equal(estimateThroughput(facts(175), rows).kind, ESTIMATE_KIND.OUTSIDE_MEASURED_RANGE)
})

test('D4 (Q2): within the declared tolerance of a row\'s angle is that row\'s angle', () => {
  const nearly = estimateThroughput(facts(90 - SWING_ANGLE_TOLERANCE_DEG * 0.999))
  assert.equal(nearly.kind, ESTIMATE_KIND.ESTIMATED)
  assert.deepEqual({ ...nearly.secondsPerCase }, { min: 18, max: 18 })
  assert.equal(estimateThroughput(facts(90 - SWING_ANGLE_TOLERANCE_DEG * 1.01)).kind, ESTIMATE_KIND.OUTSIDE_MEASURED_RANGE)
  // Floating point from geometry: a quarter turn built with cos/sin is not exactly 90.
  assert.equal(estimateThroughput({ ...facts(0), to: { x: 1e-12, y: 1000, z: 0 } }).kind, ESTIMATE_KIND.ESTIMATED)
})

test('D4: a three-row table makes a polyline, each piece between its own neighbours', () => {
  const rows = [
    ...MEASURED_THROUGHPUT_ROWS,
    { ...MEASURED_THROUGHPUT_ROWS[0], swingDeg: 120, secondsPerCase: { min: 19, max: 19.5 }, provenance: 'test row' },
  ]
  const a = estimateThroughput(facts(105), rows)
  close(a.secondsPerCase.min, 18.5); close(a.secondsPerCase.max, 18.75)
  assert.deepEqual([...a.basis.rowSwingDeg], [90, 120])
  const b = estimateThroughput(facts(150), rows)
  close(b.secondsPerCase.min, (19 + 21.2) / 2); close(b.secondsPerCase.max, (19.5 + 22.5) / 2)
  assert.deepEqual([...b.basis.rowSwingDeg], [120, 180])
})

test('D4: a single matching row answers only at its own angle', () => {
  const rows = [MEASURED_THROUGHPUT_ROWS[0]]
  assert.equal(estimateThroughput(facts(90), rows).kind, ESTIMATE_KIND.ESTIMATED)
  assert.equal(estimateThroughput(facts(100), rows).kind, ESTIMATE_KIND.OUTSIDE_MEASURED_RANGE)
})

// ── D1 / D8: rows carry their conditions; a different or unknown one is never drawn ──

test('D1: a row is drawn only when every condition matches', () => {
  assert.equal(estimateThroughput(facts(135, { nodePair: DEPALLETIZE_PAIR })).kind, ESTIMATE_KIND.ESTIMATED)
  for (const over of [
    { cameraConfiguration: CAMERA_CONFIGURATION.FIXED },
    { cameraConfiguration: CAMERA_CONFIGURATION.NONE },
    { nodePair: null },
    { cameraConfiguration: null },
  ]) {
    const e = estimateThroughput(facts(135, over))
    assert.equal(e.kind, ESTIMATE_KIND.NO_MATCHING_ROW, JSON.stringify(over))
  }
})

test('ADR-181 S4 (DEF-090): an undeclared node pair, steps between or moving finds no row — never read as the rows\' own value', () => {
  assert.deepEqual([...UNDECLARED_IS_A_MISS], ['nodePair', 'steps', 'moving'])
  assert.equal(estimateThroughput(facts(90)).kind, ESTIMATE_KIND.ESTIMATED)
  for (const k of UNDECLARED_IS_A_MISS) {
    for (const absent of [null, undefined]) {
      const e = estimateThroughput(facts(90, { [k]: absent }))
      assert.equal(e.kind, ESTIMATE_KIND.NO_MATCHING_ROW, `${k} = ${absent}`)
    }
  }
})

test('D1: a row with an unknown condition is never drawn — not even by an "unknown" input', () => {
  const rows = MEASURED_THROUGHPUT_ROWS.map(r => ({ ...r, cameraConfiguration: CONDITION_UNKNOWN }))
  assert.equal(estimateThroughput(facts(135), rows).kind, ESTIMATE_KIND.NO_MATCHING_ROW)
  assert.equal(estimateThroughput(facts(135, { cameraConfiguration: CONDITION_UNKNOWN }), rows).kind, ESTIMATE_KIND.NO_MATCHING_ROW)
})

test('D8: the UR20 rows are drawn for a UR20 only — a UR5e or an undeclared model gets no number', () => {
  assert.equal(estimateThroughput(facts(135)).kind, ESTIMATE_KIND.ESTIMATED)
  const ur5e = estimateThroughput(facts(135, { robotModel: ROBOT_MODEL_ID.UR5E }))
  assert.equal(ur5e.kind, ESTIMATE_KIND.NO_MATCHING_ROW)
  assert.equal(ur5e.conditions.robotModel, ROBOT_MODEL_ID.UR5E)
  assert.equal(estimateThroughput(facts(135, { robotModel: null })).kind, ESTIMATE_KIND.NO_MATCHING_ROW)
})

test('D1: the table refuses itself when malformed — unknown words, bad bands, a two-valued polyline', () => {
  const row = MEASURED_THROUGHPUT_ROWS[0]
  // ADR-181 D7: rows are keyed by node-pair patterns of known words
  assert.throws(() => assertMeasuredRows([{ ...row, nodePairs: [] }]), /at least one node pair/)
  assert.throws(() => assertMeasuredRows([{ ...row, nodePairs: [{ from: { kinds: ['robotArm'], arrangement: 'stacked' }, to: row.nodePairs[0].to }] }]), /not a node kind/)
  assert.throws(() => assertMeasuredRows([{ ...row, moving: undefined }]), /moving must say/)
  // a row on a still node and a row on a moving one are different conditions
  assert.doesNotThrow(() => assertMeasuredRows([row, { ...row, swingDeg: 90.5, moving: true }]))
  assert.throws(() => assertMeasuredRows([{ ...row, robotModel: 'ur10e' }]), /not in the catalog/)
  assert.throws(() => assertMeasuredRows([{ ...row, cameraConfiguration: 'drone' }]), /camera configuration/)
  assert.throws(() => assertMeasuredRows([{ ...row, secondsPerCase: { min: 20, max: 18 } }]), /secondsPerCase/)
  assert.throws(() => assertMeasuredRows([{ ...row, swingDeg: 200 }]), /swingDeg/)
  assert.throws(() => assertMeasuredRows([row, { ...row, swingDeg: 90.5 }]), /two-valued/)
  assert.doesNotThrow(() => assertMeasuredRows([row, { ...row, swingDeg: 90.5, robotModel: ROBOT_MODEL_ID.UR5E }]))
})

// ── D7: the four answers, one input each ───────────────────────────────────

test('D7: each of the four answers has an input that produces it, and there is no fifth', () => {
  assert.deepEqual(Object.values(ESTIMATE_KIND).sort(),
    ['estimated', 'noMatchingRow', 'notDeclared', 'outsideMeasuredRange'])
  assert.equal(estimateThroughput(facts(135)).kind, ESTIMATE_KIND.ESTIMATED)
  assert.equal(estimateThroughput(facts(45)).kind, ESTIMATE_KIND.OUTSIDE_MEASURED_RANGE)
  assert.equal(estimateThroughput(facts(135, { robotModel: ROBOT_MODEL_ID.UR5E })).kind, ESTIMATE_KIND.NO_MATCHING_ROW)
  const nd = estimateThroughput(facts(135, { to: null }))
  assert.equal(nd.kind, ESTIMATE_KIND.NOT_DECLARED)
  assert.deepEqual(nd.missing, ['to'])
  assert.deepEqual(estimateThroughput(facts(135, { from: null, to: null })).missing, ['from', 'to'])
})

test('D7: the reason given is the first missing thing — declaration, then row, then range', () => {
  // undeclared AND no row → notDeclared
  assert.equal(estimateThroughput(facts(45, { from: null, robotModel: null })).kind, ESTIMATE_KIND.NOT_DECLARED)
  // no row AND out of range → noMatchingRow
  assert.equal(estimateThroughput(facts(45, { robotModel: null })).kind, ESTIMATE_KIND.NO_MATCHING_ROW)
})

test('D7: a `from` end on the base axis has no swing — outside the measured range with swingDeg null', () => {
  const e = estimateThroughput({ ...facts(0), from: { x: 0, y: 0, z: 400 } })
  assert.equal(e.kind, ESTIMATE_KIND.OUTSIDE_MEASURED_RANGE)
  assert.equal(e.swingDeg, null)
})

// ── D6: the front's answer — writes no Fact, rides no contract ─────────────

test('D6: the estimate imports only the robot catalog, the robot frames, the camera identity and the task-name table', () => {
  const src = readFileSync(fileURLToPath(new URL('./throughputEstimate.js', import.meta.url)), 'utf8')
  const imports = [...src.matchAll(/^import\s[^;]*?from\s+['"]([^'"]+)['"]/gm)].map(m => m[1]).sort()
  // ./transferTask.js — the node-pair patterns rows are keyed by (ADR-181 D7):
  // a pure table of words, no solver
  assert.deepEqual(imports, ['./robotFrames.js', './robotModel.js', './transferTask.js', './visionCamera.js'])
  // and it never names the measured-cycle-time Fact (ADR-053) in code
  const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
  assert.equal(/cycleTime/.test(code), false)
})

test('D3: azimuthJ1Error — the pinned model, the 5° line, and an end inside the shoulder offset', () => {
  assert.equal(AZIMUTH_J1_TOLERANCE_DEG, 5)
  assert.deepEqual({ ...azimuthJ1Error(0.201, 1, 1) }, { deg: 0, beyondTolerance: false })
  const far = azimuthJ1Error(0.201, 0.5, 1.5)
  assert.ok(far.beyondTolerance && Math.abs(far.deg - 16.0) < 0.1)
  assert.deepEqual({ ...azimuthJ1Error(201, 150, 1000) }, { deg: null, insideOffset: true })   // any one length unit
  assert.equal(azimuthJ1Error(0.201, 0, 1), null)
  assert.equal(azimuthJ1Error(NaN, 1, 1), null)
})
