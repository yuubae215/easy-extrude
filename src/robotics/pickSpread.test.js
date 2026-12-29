/** ADR-230: when closing fingers turn a crooked part straight, and chance that can be had again. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { staysCrooked } from './pickSpread.js'
import { isSeed, lotsFrom, normalFrom } from './lots.js'

const DEG = Math.PI / 180

/**
 * Two fingers press on a part turned by `tilt`: worked out from the points where they touch, without the
 * formula. Do forces along the line between the points stay inside the friction cones of the part's faces?
 */
function wedged(tilt, along, width, friction) {
  const n = [Math.cos(tilt), Math.sin(tilt)], u = [-n[1], n[0]]
  // The first point of the finger's face (from -along/2 to along/2) that meets the part's face as the finger comes along X.
  const reach = (y) => (width / 2 - n[1] * y) / n[0], y = reach(-along / 2) > reach(along / 2) ? -along / 2 : along / 2
  const line = [2 * reach(y), 2 * y]   // from the one point to the other, across the part's middle
  return Math.abs(line[0] * u[0] + line[1] * u[1]) <= friction * Math.abs(line[0] * n[0] + line[1] * n[1])
}

test('a part stays crooked where the line between its edges is inside the friction cone, and only as far as that', () => {
  for (const [along, width, friction] of [[20, 80, 0.3], [20, 80, 0.5], [30, 80, 0.3], [40, 60, 0.6], [10, 60, 0.4]]) {
    const stays = staysCrooked(20 * DEG, along, width, friction, 0)
    if (stays === 0) { assert.ok(!wedged(0.01 * DEG, along, width, friction)); continue }
    // The points move a little along the faces as the part turns: the formula leaves that out.
    assert.ok(wedged(stays * 0.8, along, width, friction) && !wedged(stays * 1.25, along, width, friction), `${along} ${width} ${friction}: ${stays / DEG}`)
    assert.equal(staysCrooked(stays / 2, along, width, friction, 0), stays / 2)
  }
})

test('longer fingers or less friction turn it straight; a soft face takes up what is left', () => {
  assert.equal(staysCrooked(3 * DEG, 30, 80, 0.3, 0), 0)
  assert.equal(staysCrooked(3 * DEG, 20, 80, 0.2, 0), 0)
  assert.ok(staysCrooked(3 * DEG, 20, 80, 0.3, 0) > 0)
  assert.equal(staysCrooked(3 * DEG, 20, 80, 0.3, 1), 0)
})

test('lots: the same seed again and again, spread as they should be', () => {
  const draw = (seed, n) => { const lot = normalFrom(lotsFrom(seed)); return Array.from({ length: n }, lot) }
  assert.deepEqual(draw(5, 20), draw(5, 20))
  assert.notDeepEqual(draw(5, 20), draw(6, 20))
  const all = draw(1, 20000), mean = all.reduce((a, b) => a + b) / all.length
  assert.ok(Math.abs(mean) < 0.03 && Math.abs(Math.sqrt(all.reduce((s, x) => s + (x - mean) ** 2, 0) / all.length) - 1) < 0.03)
  assert.deepEqual([0, 226, 2 ** 32, -1, 1.5, '3'].map(isSeed), [true, true, false, false, false, false])
})
