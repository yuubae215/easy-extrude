/**
 * ThroughputEstimateMath.test.js — the estimate line under a transfer (ADR-178 S3a).
 *
 * Run with:  node --test src/view/ThroughputEstimateMath.test.js
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { estimateLine, unmatchedConditions } from './ThroughputEstimateMath.js'
import { ESTIMATE_KIND, estimateThroughput, CAMERA_CONFIGURATION, MEASURED_THROUGHPUT_ROWS } from '../domain/throughputEstimate.js'
import { pairPatternOfName } from '../domain/transferTask.js'
import { ROBOT_MODEL_ID } from '../domain/robotModel.js'
import { resolveRobots } from '../domain/robotFrames.js'
import { transferEstimates } from '../domain/transfer.js'
import { compileLayout } from '../layout/LayoutCompiler.js'

const BASE = { position: { x: 0, y: 0, z: 0 }, quaternion: null }
/** The declared node pair of a palletizing transfer (ADR-181 D7). */
const PALLETIZE_PAIR = { from: { kind: 'conveyor', arrangement: 'arranged' }, to: { kind: 'pallet', arrangement: 'stacked' } }
/** The conditions the shipped rows were measured under: declared nodes, still, nothing between. */
const MATCHING = {
  nodePair: PALLETIZE_PAIR, steps: [], moving: false, robotModel: ROBOT_MODEL_ID.UR20, cameraConfiguration: CAMERA_CONFIGURATION.HAND,
}
const at = (deg) => ({ x: Math.cos(deg * Math.PI / 180) * 1000, y: Math.sin(deg * Math.PI / 180) * 1000, z: 0 })
const estimate = (swing, over = {}) => estimateThroughput({ basePose: BASE, from: at(0), to: at(swing), ...MATCHING, ...over })

// ── One sentence per answer kind (D7 — closed) ──────────────────────────────

test('every answer kind has a sentence, and an unknown kind throws', () => {
  for (const kind of Object.values(ESTIMATE_KIND)) {
    const sample = {
      [ESTIMATE_KIND.ESTIMATED]:              () => estimate(90),
      [ESTIMATE_KIND.OUTSIDE_MEASURED_RANGE]: () => estimate(45),
      [ESTIMATE_KIND.NO_MATCHING_ROW]:        () => estimate(90, { robotModel: ROBOT_MODEL_ID.UR5E }),
      [ESTIMATE_KIND.NOT_DECLARED]:           () => estimateThroughput({ basePose: BASE, from: null, to: at(90), ...MATCHING }),
    }[kind]
    assert.ok(sample, `a sample for ${kind}`)
    const answer = sample()
    assert.equal(answer.kind, kind)
    const line = estimateLine(answer)
    assert.ok(line.text.length > 0)
  }
  assert.throws(() => estimateLine({ kind: 'measured' }), /no sentence for estimate kind "measured"/)
  assert.throws(() => estimateLine(null), /no sentence/)
})

test('estimated: worded as an estimate, with swing, s/case, cases/h and the measured row it sits on', () => {
  const line = estimateLine(estimate(90))
  assert.equal(line.tone, 'estimate')
  assert.match(line.text, /≈ 200 cases\/h \(estimated\)/)
  assert.match(line.text, /18 s\/case/)
  assert.match(line.text, /swing 90°/)
  assert.match(line.basis, /^measured at 90° — /)
  assert.match(line.basis, /about 200 cases\/h at 90°/)
})

test('estimated between rows: a band, and both rows named as the basis', () => {
  const line = estimateLine(estimate(135))
  // 135° is halfway: s/case [19.6, 20.25] → cases/h [178, 184]
  assert.match(line.text, /≈ 178–184 cases\/h \(estimated\)/)
  assert.match(line.text, /19\.6–20\.3 s\/case/)
  assert.match(line.basis, /^interpolated between the rows measured at 90° and 180° — /)
})

test('outside the measured range: says so, and that it is not extrapolated', () => {
  const line = estimateLine(estimate(30))
  assert.equal(line.tone, 'gap')
  assert.match(line.text, /swing 30° is outside the measured range \(90°–180°\); not extrapolated/)
  assert.equal(line.basis, null)
})

test('outside the measured range because an end stands on the base axis', () => {
  const answer = estimateThroughput({ basePose: BASE, from: { x: 0, y: 0, z: 300 }, to: at(90), ...MATCHING })
  assert.equal(answer.kind, ESTIMATE_KIND.OUTSIDE_MEASURED_RANGE)
  assert.match(estimateLine(answer).text, /on the robot's own axis, so it has no swing \(measured: 90°–180°\)/)
})

// ── No matching row names what does not match ───────────────────────────────

test('no matching row: names the robot model the table lacks, with the models it has', () => {
  const line = estimateLine(estimate(90, { robotModel: ROBOT_MODEL_ID.UR5E }))
  assert.equal(line.tone, 'gap')
  assert.equal(line.text, 'No estimate — no measured row for robot model UR5e (6-axis) (rows exist for: UR20 (6-axis))')
})

test('no matching row: an undeclared node pair and a fixed camera are both named', () => {
  const line = estimateLine(estimate(90, { nodePair: null, cameraConfiguration: CAMERA_CONFIGURATION.FIXED }))
  assert.match(line.text, /node pair not declared \(rows need: palletize, depalletize\)/)
  assert.match(line.text, /camera fixed \(rows exist for: on the hand\)/)
})

test('no matching row: every condition is in the table, only not together', () => {
  const rows = [
    { nodePairs: [pairPatternOfName('palletize')], robotModel: 'ur20', cameraConfiguration: 'hand', moving: false },
    { nodePairs: [pairPatternOfName('depalletize')], robotModel: 'ur5e', cameraConfiguration: 'hand', moving: false },
  ]
  const depal = { from: { kind: 'pallet', arrangement: 'stacked' }, to: { kind: 'conveyor', arrangement: 'arranged' } }
  const conditions = { nodePair: depal, robotModel: 'ur20', cameraConfiguration: 'hand', steps: [], moving: false }
  assert.deepEqual(unmatchedConditions(conditions, rows), [])
  const line = estimateLine({ kind: ESTIMATE_KIND.NO_MATCHING_ROW, conditions }, { rows })
  assert.match(line.text, /no measured row for this node pair, robot model and camera together/)
})

test('not declared: names the missing end(s)', () => {
  assert.match(estimateLine({ kind: ESTIMATE_KIND.NOT_DECLARED, missing: ['to'] }).text, /the to end is not in the scene/)
  assert.match(estimateLine({ kind: ESTIMATE_KIND.NOT_DECLARED, missing: ['from', 'to'] }).text, /the from and to ends are not in the scene/)
})

// ── The template moves the estimate (the S3 screen check, in node) ──────────

test('palletizing template: 90° → about 200 cases/h; turning the pallet to 180° → 160–170', () => {
  const layout = JSON.parse(readFileSync(fileURLToPath(new URL('../../examples/layout_palletizing.json', import.meta.url)), 'utf8'))
  const objects = compileLayout(layout).objects
  const [robot] = resolveRobots(objects)
  assert.ok(robot, 'the template has a robot')
  const byId = new Map(objects.map(o => [o.id, o]))
  const basePose = { position: robot.baseFrame.translation, quaternion: robot.baseFrame.rotation }
  const lineFor = (objs) => {
    const positionOf = (id) => objs.find(o => o.id === id).position
    const [only] = transferEstimates(robot, objs, { basePose, positionOf })
    return estimateLine(only.estimate)
  }

  const asShipped = lineFor(objects)
  assert.equal(asShipped.tone, 'estimate', asShipped.text)
  assert.match(asShipped.text, /≈ 200 cases\/h \(estimated\).*swing 90°/)

  // Move the pallet to the far side of the base, opposite the conveyor.
  const pallet = byId.get('solid_pallet')
  const turned = objects.map(o => (o === pallet ? { ...o, position: { x: -900, y: 0, z: pallet.position.z } } : o))
  const after = lineFor(turned)
  assert.match(after.text, /≈ 160–170 cases\/h \(estimated\).*swing 180°/)
})

// ── D3: the note under an estimate the azimuth may misread (owner 2026-12-11 — (b)) ──

test('a caution only past the 5° line, only under an estimate', () => {
  const est = estimateThroughput({
    basePose: { position: { x: 0, y: 0, z: 0 } },
    from: { x: 1000, y: 0, z: 0 }, to: { x: 0, y: 1000, z: 0 },
    ...MATCHING,
  })
  assert.equal(estimateLine(est).caution, null)
  assert.equal(estimateLine(est, { azimuthError: { deg: 4.1, beyondTolerance: false } }).caution, null)
  const past = estimateLine(est, { azimuthError: { deg: 11.9, beyondTolerance: true } })
  assert.match(past.caution, /J1 turns about 12° more or less here.*beyond the 5°/)
  assert.equal(past.tone, 'estimate')   // the number stays; the note qualifies it
  assert.match(estimateLine(est, { azimuthError: { deg: null, insideOffset: true } }).caution, /J1 not checked/)
  // A gap has no number to be off.
  const gap = estimateLine({ kind: ESTIMATE_KIND.NOT_DECLARED, missing: ['to'] }, { azimuthError: { deg: 20, beyondTolerance: true } })
  assert.equal(gap.caution, null)
})

test('ADR-181 S2/S4: a declared step between misses every row and says so; [] does not; undeclared does since S4', () => {
  const base = { basePose: { position: { x: 0, y: 0, z: 0 }, quaternion: null },
    from: { x: 1000, y: 0, z: 0 }, to: { x: 0, y: 1000, z: 0 },
    ...MATCHING }
  const plain = estimateThroughput(base)
  assert.equal(plain.kind, ESTIMATE_KIND.ESTIMATED)
  assert.deepEqual(estimateThroughput({ ...base, steps: [] }), plain, '[] = nothing between = the plain move')
  const undeclared = estimateThroughput({ ...base, steps: null })
  assert.equal(undeclared.kind, ESTIMATE_KIND.NO_MATCHING_ROW, 'undeclared is a miss (ADR-181 S4 — DEF-090)')
  assert.match(estimateLine(undeclared).text, /steps between not declared \(rows need: nothing between\)/)
  const withSteps = estimateThroughput({ ...base, steps: Object.freeze(['inspect', 'process']) })
  assert.equal(withSteps.kind, ESTIMATE_KIND.NO_MATCHING_ROW)
  const line = estimateLine(withSteps)
  assert.match(line.text, /steps between inspect → process/)
  assert.match(line.text, /nothing between/)
})

test('ADR-181 S2 (PR #475 review): the steps condition is read off the rows, not written beside them', () => {
  const base = { basePose: { position: { x: 0, y: 0, z: 0 }, quaternion: null },
    from: { x: 1000, y: 0, z: 0 }, to: { x: 0, y: 1000, z: 0 },
    ...MATCHING }
  // A table that HAS measured an inspect between: the same steps now match, and
  // the gap's wording names what the table has — nothing here knows the words.
  const rows = MEASURED_THROUGHPUT_ROWS.map(r => ({ ...r, steps: ['inspect'], provenance: 'test row' }))
  assert.equal(estimateThroughput({ ...base, steps: ['inspect'] }, rows).kind, ESTIMATE_KIND.ESTIMATED)
  const plain = estimateThroughput({ ...base, steps: [] }, rows)
  assert.equal(plain.kind, ESTIMATE_KIND.NO_MATCHING_ROW)
  assert.deepEqual(unmatchedConditions(plain.conditions, rows), [{ condition: 'steps', value: 'nothing between', tableHas: ['inspect'] }])
})

// ── ADR-181 S3: the node pair and moving nodes, worded ──────────────────────

test('ADR-181 S3: an unnamed pair is said as its combination, with the names the rows have', async () => {
  const { pairPatternText, nodePairText } = await import('./ThroughputEstimateMath.js')
  const pair = { from: { kind: 'conveyor', arrangement: 'bulk' }, to: { kind: 'pallet', arrangement: 'stacked' } }
  assert.equal(nodePairText(pair), 'conveyor (bulk) → pallet (stacked)')
  assert.equal(nodePairText({ from: { kind: 'container', arrangement: 'bulk' }, to: { kind: 'fixture', arrangement: 'arranged' } }), 'bulk picking')
  assert.equal(pairPatternText(pairPatternOfName('palletize')), 'palletize')
  const line = estimateLine(estimate(90, { nodePair: pair }))
  assert.match(line.text, /node pair conveyor \(bulk\) → pallet \(stacked\) \(rows exist for: palletize, depalletize\)/)
})

test('ADR-181 S3: a declared named pair no row has is said by its name', () => {
  const repal = { from: { kind: 'pallet', arrangement: 'stacked' }, to: { kind: 'pallet', arrangement: 'stacked' } }
  const line = estimateLine(estimate(90, { nodePair: repal }))
  assert.match(line.text, /node pair repalletize \(rows exist for: palletize, depalletize\)/)
})

test('ADR-181 S3 Q4 (a): a moving node is named — the rows were measured still', () => {
  const line = estimateLine(estimate(90, { moving: true }))
  assert.match(line.text, /moving nodes a node moving \(rows exist for: still nodes\)/)
  // ADR-181 S4: undeclared is named too, never read as "still"
  assert.match(estimateLine(estimate(90, { moving: null })).text, /moving nodes not declared \(rows need: still nodes\)/)
})
