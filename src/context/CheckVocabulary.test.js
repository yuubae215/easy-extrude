import { test } from 'node:test'
import assert from 'node:assert/strict'
import { QUOTIENT_TABLE, canonicalKeyIn, canonicalKey } from './SynonymQuotient.js'
import { VALID_PREDICATE_KINDS } from './ContextDslSchema.js'

// ADR-197 — the words for what a check asks are the predicate kinds, both ways:
// a kind added without a word (or a word for a kind that does not exist) fails.
test('the dictionary\'s check words and the predicate kinds name the same things, both ways', () => {
  const words = QUOTIENT_TABLE.filter(e => e.cat === 'check').map(e => e.key)
  assert.deepEqual([...words].sort(), [...VALID_PREDICATE_KINDS].sort())
})

test('the owner\'s sentences fold onto the check they ask (当事者 2026-12-21 / 22 / 26)', () => {
  assert.equal(canonicalKeyIn('当たらない', 'check'), 'collision_free')
  assert.equal(canonicalKeyIn('干渉しない', 'check'), 'collision_free')
  assert.equal(canonicalKeyIn('届く', 'check'), 'robot_reach')
  assert.equal(canonicalKeyIn('届く姿勢が取れるか', 'check'), 'robot_reach')
  assert.equal(canonicalKeyIn('見えるか', 'check'), 'camera_sees')
  assert.equal(canonicalKeyIn('掴めるか', 'check'), 'hand_fits')
  assert.equal(canonicalKeyIn('吸着できる', 'check'), 'hand_fits')
  assert.equal(canonicalKeyIn('とる姿勢', 'check'), 'can_grip')
  assert.equal(canonicalKeyIn('おく姿勢', 'check'), 'can_place')
  assert.equal(canonicalKeyIn('置けるか', 'check'), 'can_place')
})

test('the check words are scoped: they do not change how the shared lookup reads', () => {
  for (const term of ['当たらない', '見える', '掴める', '届く']) {
    assert.notEqual(canonicalKey(term), canonicalKeyIn(term, 'check'), term)
  }
})
