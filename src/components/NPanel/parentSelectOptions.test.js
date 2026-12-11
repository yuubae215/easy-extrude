import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parentSelectOptions, NO_PARENT_LABEL, UNLISTED_PARENT_LABEL } from './parentSelectOptions.js'

const OPTS = [{ id: 'conv', name: 'conveyor' }, { id: 'pal', name: 'pallet' }]

test('a frame without a parent shows "none", not the first object', () => {
  const rows = parentSelectOptions(OPTS, null)
  assert.equal(rows[0].value, '')
  assert.equal(rows[0].label, NO_PARENT_LABEL)
  assert.equal(rows[0].disabled, true)
  assert.deepEqual(rows.slice(1).map(r => r.value), ['conv', 'pal'])
})

test('a frame with a listed parent gets no "none" row', () => {
  const rows = parentSelectOptions(OPTS, 'pal')
  assert.deepEqual(rows.map(r => r.value), ['conv', 'pal'])
})

test('a parent the list leaves out is named, not replaced by the first row', () => {
  const rows = parentSelectOptions(OPTS, 'mesh')
  assert.equal(rows[0].value, 'mesh')
  assert.equal(rows[0].label, UNLISTED_PARENT_LABEL)
  assert.equal(rows[0].disabled, true)
})
