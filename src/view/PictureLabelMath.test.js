import { test } from 'node:test'
import assert from 'node:assert/strict'
import { labelBeside } from './PictureLabelMath.js'

const RING = 9   // its radius with the line
const label = { width: 218, height: 24 }, phone = { top: 270, right: 364, bottom: 420 }
const covers = (p, at) => at.x + RING > p.x && at.x - RING < p.x + label.width && at.y + RING > p.y && at.y - RING < p.y + label.height

test('beside the ring where a side has room', () => {
  assert.deepEqual(labelBeside({ x: 60, y: 340 }, label, phone), { x: 74, y: 328 })
  assert.deepEqual(labelBeside({ x: 300, y: 340 }, label, phone), { x: 68, y: 328 })
})

test('in the middle of a phone neither side has room: over the ring, and under it where a plate stands over it', () => {
  assert.deepEqual(labelBeside({ x: 172, y: 347 }, label, phone), { x: 63, y: 309 })
  assert.equal(labelBeside({ x: 172, y: 290 }, label, phone).y, 304)
})

test('nowhere across a phone do the words lie on the ring or leave the screen', () => {
  for (let x = 10; x <= 360; x += 5) for (let y = 280; y <= 400; y += 5) {
    const p = labelBeside({ x, y }, label, phone)
    assert.ok(!covers(p, { x, y }), `covers the ring at ${x}, ${y}`)
    assert.ok(p.x >= 0 && p.x + label.width <= phone.right, `off the screen at ${x}, ${y}`)
  }
})
