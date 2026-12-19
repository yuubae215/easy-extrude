import { test } from 'node:test'
import assert from 'node:assert/strict'
import { retiredDeclarations, unprovenRemovals } from './deferral-removal.mjs'

const T = (kind, fired, broken = null) => ({ kind, fired, broken })
const rows = [
  { id: 'DEF-001', expiry: 'unfired' },
  { id: 'DEF-002', expiry: 'fired' },
  { id: 'DEF-003', expiry: 'prose' },
  { id: 'DEF-004', expiry: 'gone-file' },
]
const evaluate = (e) => ({
  unfired: [T('GONE', false)],
  fired: [T('GREP', true)],
  prose: [],
  'gone-file': [T('GONE', false, 'x.js が存在しない')],
}[e])

test('満期が発火していない行を宣言なしに消すと問われる', () => {
  assert.deepEqual(unprovenRemovals(rows, [], '', evaluate).map(r => r.id), ['DEF-001'])
})

test('残っている行・発火済み・散文だけ・GONE のファイルごと消えた行は問わない', () => {
  assert.deepEqual(unprovenRemovals(rows, [{ id: 'DEF-001' }], '', evaluate), [])
})

test('Retires-DEF に理由があれば通る — 理由の無い行は数えない', () => {
  assert.deepEqual(unprovenRemovals(rows, [], 'x\nRetires-DEF: DEF-001 — src/A.test.js が問う\n', evaluate), [])
  assert.deepEqual(unprovenRemovals(rows, [], 'Retires-DEF: DEF-001\n', evaluate).map(r => r.id), ['DEF-001'])
  assert.deepEqual(unprovenRemovals(rows, [], 'Retires-DEF: DEF-001 —   \n', evaluate).map(r => r.id), ['DEF-001'])
})

test('retiredDeclarations は id と理由を読む', () => {
  assert.deepEqual([...retiredDeclarations('Retires-DEF: DEF-095 — the census test\n')],
    [['DEF-095', 'the census test']])
})
