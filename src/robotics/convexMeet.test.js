/** ADR-214 — does a body stand in the camera's sight. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { convexMeet, sightOf, solidOf } from './convexMeet.js'

const X = [1, 0, 0], Y = [0, 1, 0], Z = [0, 0, 1]
const block = (center, half, axes = [X, Y, Z]) => solidOf({ center, axes, half, round: false })
const post = (center, r, h) => solidOf({ center, axes: [X, Y, Z], half: [r, r, h], round: true })
/** An eye 100 above a 40 × 20 rectangle. */
const sight = sightOf([0, 0, 100], [[-20, -10, 0], [20, -10, 0], [20, 10, 0], [-20, 10, 0]])

test('halfway down, the sight is half as wide as what is looked at', () => {
  // Edge of the sight at z = 50: x = 10, y = 5.
  assert.equal(convexMeet(block([12, 0, 50], [1.9, 1, 0.001]), sight), false)
  assert.equal(convexMeet(block([12, 0, 50], [2.1, 1, 0.001]), sight), true)
  assert.equal(convexMeet(block([0, 7, 50], [1, 1.9, 0.001]), sight), false)
  assert.equal(convexMeet(block([0, 7, 50], [1, 2.1, 0.001]), sight), true)
  assert.equal(convexMeet(block([0, 0, 130], [50, 50, 29]), sight), false, 'behind the eye')
  assert.equal(convexMeet(block([0, 0, 50], [500, 500, 500]), sight), true, 'all of it inside a body')
})

test('two boxes that only their edges keep apart', () => {
  // Turned by 45° about X and about Y, edge over edge: √2 + √2 is where they touch.
  const s = Math.SQRT1_2
  const lower = block([0, 0, 0], [10, 1, 1], [X, [0, s, s], [0, -s, s]])
  const upper = (z) => block([0, 0, z], [1, 10, 1], [[s, 0, -s], Y, [s, 0, s]])
  assert.equal(convexMeet(lower, upper(2 * Math.SQRT2 + 0.01)), false)
  assert.equal(convexMeet(lower, upper(2 * Math.SQRT2 - 0.01)), true)
})

test('a round part is judged a little wider than it is, never narrower', () => {
  for (let deg = 0; deg < 360; deg += 7) {
    const at = (d) => post([Math.cos(deg * Math.PI / 180) * d, Math.sin(deg * Math.PI / 180) * d, 0], 10, 5)
    assert.equal(convexMeet(at(14.99), post([0, 0, 0], 5, 5)), true)
    assert.equal(convexMeet(at(15 * 1.03), post([0, 0, 0], 5, 5)), false)
  }
})
