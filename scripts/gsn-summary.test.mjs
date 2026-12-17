import { test } from 'node:test'
import assert from 'node:assert/strict'
import { summaryText } from './gsn-summary.mjs'
import { evaluateTriggers, evaluateDate, hasExpiryTrigger } from './expiry-trigger.mjs'

test('閉じの " は本文に入らない', () => {
  assert.equal(summaryText('summary "a b c"'), 'a b c')
})

test('閉じの無い (複数行に続く) summary も読める', () => {
  assert.equal(summaryText('summary "続きがある'), '続きがある')
})

test('summary でない行は null', () => {
  assert.equal(summaryText('labels support-exploring'), null)
})

test('要約の最後に書いた満期が反応する (2026-12-07 の回帰)', () => {
  // 貪欲版では regex が `scripts"` になり、ファイルに在っても fired=false だった。
  const s = summaryText('summary "証拠予定: x 満期=GREP:package.json::scripts"')
  const [t] = evaluateTriggers(s, { root: new URL('..', import.meta.url).pathname, statuses: new Map() })
  assert.equal(t.kind, 'GREP')
  assert.equal(t.fired, true)
})

test('満期=DATE はその日以降に due になり、前日は due でない (ADR-187)', () => {
  const s = '当事者の実利用待ち 満期=DATE:2027-01-31'
  assert.equal(evaluateDate(s, '2027-01-30').due, false)
  assert.equal(evaluateDate(s, '2027-01-31').due, true)
  assert.equal(evaluateDate(s, '2027-02-01').due, true)
  assert.equal(evaluateDate('満期なし', '2027-02-01'), null)
})

test('実在しない日付の満期=DATE は壊れた満期として言う', () => {
  const d = evaluateDate('満期=DATE:2027-02-30', '2030-01-01')
  assert.equal(d.due, false)
  assert.match(d.broken, /実在する日付ではない/)
})

test('日付の満期は gate を落とす満期の種に入らない — 同じ commit が明日赤にならない (PR #502 レビュー)', () => {
  const s = '満期=DATE:2000-01-01'
  assert.equal(hasExpiryTrigger(s), false)
  assert.deepEqual(evaluateTriggers(s, { root: new URL('..', import.meta.url).pathname, statuses: new Map() }), [])
})
