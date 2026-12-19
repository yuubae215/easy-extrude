import { test } from 'node:test'
import assert from 'node:assert/strict'
import { toastReason, FALLBACK_REASON } from './ToastReason.js'

test('ADR citations are dropped from an English message', () => {
  assert.equal(toastReason(new Error('a viewer cannot also be a robot frame — one field per fact (ADR-168 D2)')),
    'a viewer cannot also be a robot frame — one field per fact')
  assert.equal(toastReason(new Error('spatial view unavailable — ADR-059 stage 2')), 'spatial view unavailable')
})

test('a message in the developer script is replaced, and the error is logged', () => {
  const logged = []
  const orig = console.error
  console.error = (...a) => logged.push(a)
  try {
    assert.equal(toastReason(new Error('interval は $decision 経由でのみ確定できる')), FALLBACK_REASON)
  } finally { console.error = orig }
  assert.equal(logged.length, 1)
})

test('empty or non-Error values get the fallback, never "undefined"', () => {
  const orig = console.error
  console.error = () => {}
  try {
    assert.equal(toastReason(undefined), FALLBACK_REASON)
    assert.equal(toastReason(new Error('')), FALLBACK_REASON)
    assert.equal(toastReason('plain words'), 'plain words')
  } finally { console.error = orig }
})

test('an English message that quotes a Japanese name is shown, not replaced (#508 review)', () => {
  assert.equal(toastReason(new Error('entity "作業台" has no footprint (ADR-170 D4)')), 'entity "作業台" has no footprint')
  assert.equal(toastReason(new Error("could not read 「レイアウト案.json」 — it is not a layout")), "could not read 「レイアウト案.json」 — it is not a layout")
})

test('the fallback names a move that works without a console', () => {
  assert.doesNotMatch(FALLBACK_REASON, /console/)
  assert.match(FALLBACK_REASON, /try again|report/)
})
