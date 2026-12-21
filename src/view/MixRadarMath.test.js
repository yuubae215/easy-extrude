import { test } from 'node:test'
import assert from 'node:assert/strict'
import { radarShape, valueAt, mixShares, RADAR_MAX } from './MixRadarMath.js'
import { CRITERIA_CATEGORIES } from '../context/CriteriaCatalog.js'

const box = { cx: 100, cy: 100, r: 80 }

test('every category has an axis, and the vertices sit at value / max along it', () => {
  const { vertices, blank } = radarShape({ D: 50, Q: 100, C: 0, S: 25 }, box)
  assert.deepEqual(vertices.map(v => v.category), [...CRITERIA_CATEGORIES])
  assert.deepEqual(vertices.map(v => [v.x, v.y]), [[100, 60], [180, 100], [100, 100], [80, 100]])
  assert.deepEqual(blank, [])
})

test('a blank axis is reported, not drawn as an answer; a ratio past the rim sits on it', () => {
  const { vertices, blank } = radarShape({ D: 250, Q: null }, box)
  assert.deepEqual(blank, ['Q', 'C', 'S'])
  assert.equal(vertices[0].y, 20)   // D clamped to the rim
})

test('the pointer is projected on the pulled axis only, clamped and rounded', () => {
  assert.equal(valueAt('Q', { x: 140, y: 30 }, box), 50)     // off-axis y is ignored
  assert.equal(valueAt('D', { x: 100, y: 0 }, box), RADAR_MAX) // past the rim
  assert.equal(valueAt('S', { x: 150, y: 100 }, box), 0)     // the wrong side is 0
  assert.throws(() => valueAt('X', { x: 0, y: 0 }, box))
})

test('shares are whole percent of the total, and none while an axis is blank or all are 0', () => {
  assert.deepEqual(mixShares({ D: 40, Q: 25, C: 15, S: 20 }), { D: 40, Q: 25, C: 15, S: 20 })
  assert.deepEqual(mixShares({ D: 1, Q: 1, C: 1, S: 1 }), { D: 25, Q: 25, C: 25, S: 25 })
  assert.equal(mixShares({ D: 1, Q: 1, C: 1 }), null)
  assert.equal(mixShares({ D: 0, Q: 0, C: 0, S: 0 }), null)
})
