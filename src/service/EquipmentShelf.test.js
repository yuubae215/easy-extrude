/** EquipmentShelf: what cannot be read is left out, and what cannot be kept says so (ADR-258 D5). */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BUILT_IN } from '../context/Equipment.js'
import { allRows, keepRows, ownRows } from './EquipmentShelf.js'

const storage = (start = null) => { let kept = start; return { getItem: () => kept, setItem: (_, v) => { kept = v } } }
const arm = { kind: 'arm', model: 'Our UR5e', rev: 1, on: '2026-12-31', basis: 'asserted', from: 'Data sheet', values: { robotModel: 'ur5e' } }

test('the rows of the app come first and are not kept in the browser', () => {
  const s = storage()
  assert.deepEqual(allRows(s), BUILT_IN)
  assert.equal(keepRows([arm], s), true)
  assert.deepEqual([ownRows(s), allRows(s).length], [[arm], BUILT_IN.length + 1])
})

test('a list that cannot be read is empty, a row that cannot is left out, and one that cannot be written says so', () => {
  assert.deepEqual(ownRows(storage('{')), [])
  assert.deepEqual(ownRows(storage('{"a":1}')), [])
  assert.deepEqual(ownRows(storage(JSON.stringify([arm, { kind: 'arm' }, null]))), [arm])
  assert.equal(keepRows([arm], { setItem: () => { throw new Error('full') } }), false)
})
