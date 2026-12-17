import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  parseGsn, topGoal, countOpenBranches, derivedTopState, TOP_STATE_BY_STATUS,
  ciScopeOf, ciScopeDrift,
} from './gsn-tree.mjs'

const ROOT = new URL('..', import.meta.url).pathname

const TREE = `GOALS t

goal Top
uuid x
summary "top"
state UnderReview
labels schema-adr, term-q
artifacts
- "docs/adr/ADR-900-t.md"

    strategy S
    uuid x
    summary "s"

        goal A
        uuid x
        summary "a"
        labels def-012, from-D1

        goal B
        uuid x
        summary "b"
        labels owner-trial

            solution E
            uuid x
            summary "ran it"
            artifacts
            - "src/x.test.js"

        goal C
        uuid x
        summary "c"
        labels decision-D1
`

test('字下げで親子をつなぎ、state・labels・artifacts を読む', () => {
  const nodes = parseGsn(TREE)
  const top = topGoal(nodes)
  assert.equal(top.ident, 'Top')
  assert.equal(top.state, 'UnderReview')
  assert.deepEqual(top.labels, ['schema-adr', 'term-q'])
  assert.deepEqual(top.artifacts, ['docs/adr/ADR-900-t.md'])
  const e = nodes.find(n => n.ident === 'E')
  assert.equal(e.parent.ident, 'B')
  assert.deepEqual(e.artifacts, ['src/x.test.js'])
})

test('未決の枝は def-NNN と owner-* と support-* の goal だけを数える', () => {
  assert.equal(countOpenBranches(parseGsn(TREE)), 2)
})

test('最上位の state は Status と未決の枝の数から導く (ADR-187 D1)', () => {
  assert.equal(derivedTopState('Proposed', 3), 'UnderReview')
  assert.equal(derivedTopState('Accepted (2026-12-16 — 当事者)', 0), 'Approved')
  assert.equal(derivedTopState('Accepted', 2), 'ToBeDeveloped')
  assert.equal(derivedTopState('Partially superseded by ADR-150', 0), 'Approved')
  assert.equal(derivedTopState('Superseded by ADR-150', 0), 'ToBeReviewed')
  assert.equal(derivedTopState('Rejected', 0), 'Disapproved')
})

test('表に無い Status は throw する (原則 #31)', () => {
  assert.throws(() => derivedTopState('Withdrawn', 0), /TOP_STATE_BY_STATUS に無い/)
})

test('導いた state は 5 つの state のどれかで、5 つとも使われる', () => {
  const got = new Set(Object.values(TOP_STATE_BY_STATUS).flatMap(f => [f(0), f(1)]))
  assert.deepEqual([...got].sort(),
    ['Approved', 'Disapproved', 'ToBeDeveloped', 'ToBeReviewed', 'UnderReview'])
})

test('テストのファイルは CI の範囲に入り、範囲外は null (ADR-187 D2)', () => {
  assert.equal(ciScopeOf('src/domain/placement.test.js'), 'src')
  assert.equal(ciScopeOf('core/tests/test_engine.py'), 'core')
  assert.equal(ciScopeOf('e2e/smoke.spec.js'), 'e2e')
  assert.equal(ciScopeOf('tools/screencast/test/dsl.test.mjs'), 'screencast')
  assert.equal(ciScopeOf('scripts/gsn-tree.test.mjs'), 'gsn-debt')
  assert.equal(ciScopeOf('scripts/commit-meta.test.mjs'), null)
  assert.equal(ciScopeOf('docs/adr/ADR-001.md'), 'not-a-test')
})

test('CI の範囲の表は package.json・playwright・ci.yml の実物と食い違っていない', () => {
  assert.deepEqual(ciScopeDrift(ROOT), [])
})
