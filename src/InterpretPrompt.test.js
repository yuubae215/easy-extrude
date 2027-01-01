import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SCHEMA_SUMMARY } from '../cli/commands/interpret.js'
import { VALID_SEMANTIC_TYPES } from './layout/LayoutDslSchema.js'

test('`interpret` tells the AI to use no relation the validator refuses', () => {
  const told = [...SCHEMA_SUMMARY.matchAll(/^- Use "(\w+)"/gm)].map(m => m[1])
  assert.ok(told.length > 0, 'the rules are worded another way: read them anew here')
  assert.deepEqual(told.filter(word => !VALID_SEMANTIC_TYPES.includes(word)), [])
})
