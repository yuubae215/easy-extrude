/** ADR-259: what another tool says is about the pose it was asked of, and about nothing that came after. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ManyTrialController } from './ManyTrialController.js'

const CHECK = { ref: 'c', kind: 'can_grip', status: 'pass', violations: [], predicate: { robot: 'r', target: 't' }, detail: { ways: 1, at: 'pick', within: {}, stopped: [], unreached: [], example: { joints: [0] } } }
const REPLY = { contractVersion: 1, question: 'pose_is_clear', status: 'pass', by: { id: 'x', version: '1' }, method: { kind: 'geometry', name: 'X' }, numbers: [], assumes: [], leavesOut: [] }

/** An open bar on one answer, with a tool that answers when it is told to. */
function open(more = {}) {
  const shown = []
  const many = new ManyTrialController(/** @type {any} */ ({
    ctxService: { poseQuestionOf: () => ({ question: {}, notHanded: [] }), followingOf: () => [], standingOf: () => ({}) },
    setBar: bar => shown.push(bar.evidence?.kind ?? null), setCycle: () => {}, poseChanged: () => {},
  }))
  let answer, fail
  const proof = { asked: 0, ask: () => { proof.asked++; return new Promise((resolve, reject) => { answer = resolve; fail = reject }) } }
  many._on = /** @type {any} */ ({ proof, bar: { told: true, chosen: { kind: 'answer', ref: 'c' }, checks: [CHECK], requirements: [], values: { v: 1 }, start: { v: 1 }, ranges: {}, evidence: null, shown: 'c', ...more } })
  many._drawThings = () => {}
  many._ask = () => {}
  return { many, proof, shown, answer: r => answer(r), fail: e => fail(e), now: () => many._on.bar.evidence?.kind ?? null }
}

test('asked, then told; a second press while it is asked is one question', async () => {
  const o = open(), done = o.many.checkPose()
  assert.equal(o.now(), 'asking')
  o.many.checkPose()
  assert.equal(o.proof.asked, 1)
  o.answer(REPLY); await done
  assert.equal(o.now(), 'agrees')
})

test('a value that moved, or another answer, takes it away, and an answer that comes late is not told', async () => {
  for (const leave of [o => o.many.setValue('v', 2), o => o.many.choose('answer', 'c'), o => o.many._show({ checks: [{ ...CHECK }] })]) {
    const o = open({ fixed: [] }), done = o.many.checkPose()
    leave(o)
    assert.equal(o.now(), null)
    o.answer(REPLY); await done
    assert.equal(o.now(), null)
  }
})

test('a tool that fails is said, and the answers stay', async () => {
  const o = open(), done = o.many.checkPose()
  o.fail(new Error('it fell over')); await done
  assert.deepEqual(o.many._on.bar.evidence, { kind: 'cannot_tell', reason: 'it fell over' })
  assert.deepEqual(o.many._on.bar.checks, [CHECK])
})

test('nothing is asked while the answers are of other values', () => {
  const o = open({ told: false })
  o.many.checkPose()
  assert.equal(o.proof.asked, 0)
})
