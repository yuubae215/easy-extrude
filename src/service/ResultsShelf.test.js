/** ResultsShelf — a result is there once however often its file is opened (ADR-254 D3). */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { changeShelf, readShelf } from './ResultsShelf.js'

const storage = (start = null) => { let kept = start; return { getItem: () => kept, setItem: (_, v) => { kept = v } } }
const result = (ref, on) => ({ ref: `out_${ref}`, on, stage: 'decided', project: ref, people: [], values: [], numbers: [] })
const refs = s => readShelf(s).map(o => o.project)

test('put in twice it is there once; the newest day stands first, and of one day the last one put in', () => {
  const s = storage()
  changeShelf({ add: [result('a', '2026-01-02'), result('b', '2026-03-01')] }, s)
  changeShelf({ add: [result('a', '2026-01-02'), result('c', '2026-03-01')] }, s)
  assert.deepEqual(refs(s), ['c', 'b', 'a'])
  changeShelf({ remove: ['out_b'] }, s)
  assert.deepEqual(refs(s), ['c', 'a'])
})

test('a shelf that cannot be read is empty, a row that cannot is left out, and one that cannot be written says so', () => {
  assert.deepEqual(readShelf(storage('{')), [])
  assert.deepEqual(readShelf(storage('{"a":1}')), [])
  assert.deepEqual(refs(storage(JSON.stringify([result('a', '2026-01-02'), { ref: 'x' }, null]))), ['a'])
  assert.equal(changeShelf({ add: [result('a', '2026-01-02')] }, { getItem: () => null, setItem: () => { throw new Error('full') } }), false)
})
