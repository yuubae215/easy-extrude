import { test } from 'node:test'
import assert from 'node:assert/strict'
import { openItems, shownCount } from './OpenItems.js'
import { floorTabOrThrow } from './FloorTabs.js'

const NONE = { conflicts: 0, raised: 0, agenda: 0, questions: 0, unowned: 0 }

test('行の数を足すと、ヘッダーの数になる — 議題に上げた衝突は 1 回だけ数える (ADR-272)', () => {
  const { total, rows } = openItems({ conflicts: 2, raised: 1, agenda: 3, questions: 5, unowned: 4 })
  assert.deepEqual(rows.map(r => r.count), [2, 2, 5])
  assert.equal(total, 9)
  assert.match(rows[0].hint, /Raised for a decision: 1\./)
  assert.match(rows[2].hint, /Who is responsible for a requirement: 4\./)
})

test('0 の行も在る。どの行にも行き先のタブが在る (原則 #31)', () => {
  const { total, rows } = openItems(NONE)
  assert.equal(total, 0)
  assert.deepEqual(rows.map(r => r.label), ['0 conflicts', '0 changes awaiting decision', '0 questions to answer'])
  for (const r of rows) floorTabOrThrow(r.tab)
})

test('質問だけが残る文書で 0 と言わない', () => {
  assert.equal(openItems({ ...NONE, questions: 3 }).total, 3)
})

test('1 つのときは単数で言い、幅は 2 桁で止まる', () => {
  assert.deepEqual(openItems({ conflicts: 1, raised: 0, agenda: 1, questions: 1, unowned: 0 }).rows.map(r => r.label),
    ['1 conflict', '1 change awaiting decision', '1 question to answer'])
  assert.equal(shownCount(99), '99')
  assert.equal(shownCount(100), '99+')
})
