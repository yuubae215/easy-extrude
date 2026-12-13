import { test } from 'node:test'
import assert from 'node:assert/strict'
import { claimFaceFrame, CLAIM_FACE_TOTAL, CLAIM_FACE_RISE, CLAIM_FACE_PEAK } from './ClaimFaceMath.js'

test('lit within the 300ms response band, then fades to nothing by the end', () => {
  assert.ok(CLAIM_FACE_RISE <= 0.3)
  assert.equal(claimFaceFrame(0).opacity, 0)
  assert.equal(claimFaceFrame(CLAIM_FACE_RISE).opacity, CLAIM_FACE_PEAK)
  assert.ok(claimFaceFrame(CLAIM_FACE_TOTAL * 0.6).opacity < CLAIM_FACE_PEAK)
  const end = claimFaceFrame(CLAIM_FACE_TOTAL)
  assert.equal(end.done, true)
  assert.ok(end.opacity <= 1e-9)
})

test('monotone after the rise (no second pulse)', () => {
  let prev = Infinity
  for (let t = CLAIM_FACE_RISE; t <= CLAIM_FACE_TOTAL; t += 0.02) {
    const o = claimFaceFrame(t).opacity
    assert.ok(o <= prev + 1e-12)
    prev = o
  }
})

test('reduced motion: a static lit face held for the same duration', () => {
  const a = claimFaceFrame(0.01, true).opacity, b = claimFaceFrame(CLAIM_FACE_TOTAL * 0.9, true).opacity
  assert.ok(a > 0)
  assert.equal(a, b)
  assert.equal(claimFaceFrame(CLAIM_FACE_TOTAL, true).done, true)
})
