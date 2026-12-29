/** ADR-229: like boxes lying loose in a tray, laid out the same way every time. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pileOf } from './partPile.js'
import { axesOf, touches } from './armBody.js'
import { FIRST_SEED } from './lots.js'

const size = { x: 120, y: 80, z: 60 }, room = { x: 400, y: 300, z: 130 }
const first = { position: { x: 90, y: 75, z: 30 }, rotation: { x: 0, y: 0, z: 0, w: 1 } }
const pile = (count, heap = true, more = {}) => pileOf({ size, room, count, heap, first, seed: FIRST_SEED, ...more })
const boxOf = ({ position: p, rotation }) => ({ round: false, center: [p.x, p.y, p.z], axes: axesOf(rotation), half: [size.x / 2, size.y / 2, size.z / 2] })
const lowestOf = (b) => b.center[2] - b.axes.reduce((sum, a, i) => sum + Math.abs(a[2]) * b.half[i], 0)

test('no part goes into another or through the floor, and none hangs over nothing', () => {
  for (const [heap, seed] of [[true, FIRST_SEED], [false, FIRST_SEED], ...Array.from({ length: 12 }, (_, i) => /** @type {[boolean, number]} */ ([true, i]))]) {
    const boxes = pile(9, heap, { seed }).map(boxOf)
    for (const [i, b] of boxes.entries()) {
      assert.ok(lowestOf(b) > -0.5)
      const others = boxes.filter((_, k) => k !== i)
      assert.ok(others.every(o => !touches(b, o, -0.5)), `seed ${seed}: ${i}`)
      // Lying on the floor, or near enough to one below it.
      const under = { ...b, center: [b.center[0], b.center[1], b.center[2] - 25] }
      assert.ok(lowestOf(b) < 1 || others.some(o => touches(under, o)), `seed ${seed}: ${i} hangs`)
    }
  }
})

test('a heap leans and climbs, one layer does neither', () => {
  const tilt = ({ rotation }) => Math.max(...axesOf(rotation).map(a => Math.abs(a[2])))
  assert.ok(pile(8).some(p => tilt(p) < 0.95) && pile(8).some(p => p.position.z > 90))
  assert.ok(pile(6, false).every(p => tilt(p) > 1 - 1e-9 && Math.abs(p.position.z - 30) < 1e-9))
})

test('the same count is the same heap, and one more leaves the others where they are', () => {
  assert.deepEqual(pile(7), pile(7))
  assert.deepEqual(pile(7).slice(0, 6), pile(6))
  assert.deepEqual(pile(1), [first])
  assert.notDeepEqual(pile(7, true, { seed: 1 }), pile(7))
})

test('a full tray takes no more', () => {
  const full = pile(60).length
  assert.ok(full < 60 && full >= 8, `${full}`)
  assert.equal(pile(60, false).length, pile(30, false).length)
})
