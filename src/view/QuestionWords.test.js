import { test } from 'node:test'
import assert from 'node:assert/strict'
import { questionRows } from './QuestionWords.js'

const q = (ref, prompt) => ({ ref, prompt })

test('同じ説明は最初の 1 件だけが言い、各件の固有の文は残る (#498)', () => {
  const rows = questionRows([
    q('a', 'Nobody owns "x" — declare one'),
    q('b', 'Missing value'),
    q('c', 'Nobody owns "y" — declare one'),
    q('d', 'Nobody owns "z" — something else — with a dash'),
  ])
  assert.deepEqual(rows.map(r => [r.question.ref, r.lead, r.why]), [
    ['a', 'Nobody owns "x"', 'declare one'],
    ['b', 'Missing value', null],
    ['c', 'Nobody owns "y"', null],
    ['d', 'Nobody owns "z"', 'something else — with a dash'],
  ])
})

test('最初の件に答えて消えると、次の件が説明を引き継ぐ (2 回通す)', () => {
  const all = [q('a', 'A — why'), q('b', 'B — why'), q('c', 'C — why')]
  assert.deepEqual(questionRows(all).map(r => r.why), ['why', null, null])
  assert.deepEqual(questionRows(all.slice(1)).map(r => r.why), ['why', null])
  assert.deepEqual(questionRows(all.slice(2)).map(r => r.why), ['why'])
  assert.deepEqual(questionRows([]), [])
})
