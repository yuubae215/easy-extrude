import { test } from 'node:test'
import assert from 'node:assert/strict'
import { summaryText } from './gsn-summary.mjs'
import { evaluateTriggers } from './expiry-trigger.mjs'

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
