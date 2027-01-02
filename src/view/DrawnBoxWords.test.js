/** ADR-270 D5 — what is said about a box is said of the places asked about. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { drawnBoxWords } from './DrawnBoxWords.js'

const said = (count, done = true) => drawnBoxWords({ on: 'Bench', box: { x: [0, 1], y: [0, 1], height: null }, fromArm: null, count: { most: 'a', ...count }, done, higher: null }, ref => `name of ${ref}`).count

test('how many places say yes is never rounded to all or none, and the box itself is not judged', () => {
  assert.equal(said({ asked: 405, yes: 405, most: null }), 'All 405 places asked about say yes.')
  assert.match(said({ asked: 405, yes: 404 }), /^99% of 405 places say yes\. Most often in the way: name of a\.$/)
  assert.match(said({ asked: 405, yes: 1 }), /^1% of 405 places/)
  assert.match(said({ asked: 405, yes: 0 }), /^None of 405 places says yes with the other values as they are/)
  assert.match(said({ asked: 7, yes: 2 }, false), /Still asking…$/)
  assert.equal(said({ asked: 0, yes: 0 }, false), 'Asking about the places in it…')
})
