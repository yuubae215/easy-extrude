import { test } from 'node:test'
import assert from 'node:assert/strict'
import { stanceOfStatus, LINE_STANCE, STANCE_WORDS } from './LineStance.js'
import { LINE_STATUS } from '../context/CriteriaLine.js'

test('every line status is provisional or final; an undeclared one throws (ADR-196 D3)', () => {
  assert.equal(stanceOfStatus(LINE_STATUS.HEARING), LINE_STANCE.PROVISIONAL)
  assert.equal(stanceOfStatus(LINE_STATUS.AGREED), LINE_STANCE.FINAL)
  assert.equal(stanceOfStatus(LINE_STATUS.CHANGE_PROPOSED), LINE_STANCE.FINAL)
  for (const s of Object.values(LINE_STATUS)) assert.ok(STANCE_WORDS[stanceOfStatus(s)].label)
  assert.throws(() => stanceOfStatus('nope'))
})
