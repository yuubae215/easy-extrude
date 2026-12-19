import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  FLOOR_MODE, COACH_BY_FLOOR_MODE, COACH_FIGURE, coachTermFor, coachCard,
  parseSeen, serializeSeen, coachToShow,
} from './TermCoach.js'
import { GLOSSARY, TERM } from './Glossary.js'
import { FIGURE } from '../components/Onboarding/TermFigures.js'

test('every floor mode declares its coached word (or null) — no mode is undecided (#31)', () => {
  assert.deepEqual(Object.keys(COACH_BY_FLOOR_MODE).sort(), Object.values(FLOOR_MODE).sort())
  assert.throws(() => coachTermFor({ active: true, mode: 'sculpt' }), /undeclared floor mode/)
})

test('the coached word is the open feature\'s; a closed floor coaches nothing', () => {
  assert.equal(coachTermFor({ active: true, mode: FLOOR_MODE.NEGOTIATE }), TERM.REQUIREMENTS_PANEL)
  assert.equal(coachTermFor({ active: true, mode: FLOOR_MODE.AUTHOR }), TERM.ADJUST_RANGES)
  assert.equal(coachTermFor({ active: true, mode: FLOOR_MODE.GHOST }), TERM.UNDECIDED_RANGES)
  assert.equal(coachTermFor({ active: false, mode: null }), null)
  assert.equal(coachTermFor({ active: true, mode: null }), null)
})

test('every coached word has a glossary row, a figure, and the figure has markup', () => {
  for (const term of Object.values(COACH_BY_FLOOR_MODE).filter(Boolean)) {
    assert.ok(GLOSSARY[term], `${term} is not in the glossary`)
    const card = coachCard(term)
    assert.equal(card.label, GLOSSARY[term].label, 'the card\'s words are the glossary\'s')
    assert.equal(card.explain, GLOSSARY[term].explain)
    assert.ok(FIGURE[card.figure], `figure "${card.figure}" has no markup`)
  }
  assert.deepEqual(Object.keys(COACH_FIGURE).sort(),
    [...new Set(Object.values(COACH_BY_FLOOR_MODE).filter(Boolean))].sort(),
    'a figure for a word nothing coaches is dead; a coached word without one throws')
  assert.throws(() => coachCard(TERM.TCP), /has no figure/)
})

test('seen words round-trip; unreadable storage is an empty set, never a throw', () => {
  const seen = new Set([TERM.UNDECIDED_RANGES, TERM.REQUIREMENTS_PANEL])
  assert.deepEqual(parseSeen(serializeSeen(seen)), seen)
  assert.deepEqual(parseSeen(null), new Set())
  assert.deepEqual(parseSeen('{not json'), new Set())
  assert.deepEqual(parseSeen('{"a":1}'), new Set())
  assert.deepEqual(parseSeen('["x", 3, null]'), new Set(['x']))
})

test('the COACH slot holds one at a time: the gesture hint first, the word waits, a seen word never returns', () => {
  const term = TERM.REQUIREMENTS_PANEL
  assert.deepEqual(coachToShow({ term, seen: new Set(), gestureHintVisible: true }), { kind: 'gesture-hint' })
  assert.deepEqual(coachToShow({ term, seen: new Set(), gestureHintVisible: false }), { kind: 'term', term })
  assert.equal(coachToShow({ term, seen: new Set([term]), gestureHintVisible: false }), null)
  assert.equal(coachToShow({ term: null, seen: new Set(), gestureHintVisible: false }), null)
})
