/** ADR-270 D5 — what is said about a box is said of the places asked about. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { drawnBoxWords } from './DrawnBoxWords.js'
import { seenFromRobot } from '../context/DrawnRange.js'

const said = (count, done = true) => drawnBoxWords({ on: 'Bench', box: { x: [0, 1], y: [0, 1], height: null }, fromArm: null, count: { most: 'a', ...count }, done, higher: null }, ref => `name of ${ref}`).count

test('how many places say yes is never rounded to all or none, and the box itself is not judged', () => {
  assert.equal(said({ asked: 405, yes: 405, most: null }), 'All 405 places asked about say yes.')
  assert.match(said({ asked: 405, yes: 404 }), /^99% of 405 places say yes\. Most often in the way: name of a\.$/)
  assert.match(said({ asked: 405, yes: 1 }), /^1% of 405 places/)
  assert.match(said({ asked: 405, yes: 0 }), /^None of 405 places says yes with the other values as they are/)
  assert.match(said({ asked: 7, yes: 2 }, false), /Still asking…$/)
  assert.equal(said({ asked: 0, yes: 0 }, false), 'Asking about the places in it…')
})

test('where the box is, is said as the robot sees it, and no axis is named', () => {
  const foot = { x: 0, y: 0 }, corners = [{ x: 590, y: -80 }, { x: 710, y: 60 }]
  const sides = fromArm => drawnBoxWords({ on: 'Bench', box: { x: [-60, 60], y: [-70, 70], height: null }, fromArm, count: { asked: 0, yes: 0, most: null }, done: false, higher: null }, String).sides
  assert.deepEqual(sides(seenFromRobot(foot, corners)).slice(0, 2), ['Room for its middle: 120 × 140 mm', 'From the robot: 590 to 710 mm ahead, 80 mm to its right to 60 mm to its left'])
  assert.doesNotMatch(sides(seenFromRobot(foot, corners)).join(' '), /\b[XYZ]\b/)
  // The same cell turned a quarter at a time around the robot reads the same.
  let turned = corners
  for (let i = 0; i < 4; i++) { turned = turned.map(({ x, y }) => ({ x: -y, y: x })); assert.deepEqual(seenFromRobot(foot, turned), { ahead: [590, 710], left: [-80, 60] }) }
  assert.match(sides({ ahead: [5, 9], left: [-30, -10] })[1], /10 to 30 mm to its right$/)
})
