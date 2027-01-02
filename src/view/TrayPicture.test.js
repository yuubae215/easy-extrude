/** ADR-271 — the sides of a tray are told by the robot, and the picture shows which way it bends. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cutAlong, fromAbove, PICTURE, robotAt, sideWords } from './TrayPicture.js'

const drawing = { outer: { x: 420, y: 320, z: 140 }, inner: { x: 400, y: 300, z: 130 } }

test('a side is called as the robot sees it, from wherever it stands', () => {
  // Looking along +x its left is +y; turned a quarter at a time, the words turn with it.
  const ahead = sideWords({ x: -1, y: 0.1 })
  assert.match(ahead.x.low, /next to the robot/); assert.match(ahead.x.high, /away from/); assert.match(ahead.y.high, /left/); assert.match(ahead.y.low, /right/)
  const back = sideWords({ x: 1, y: 0 })
  assert.match(back.x.high, /next to/); assert.match(back.y.low, /left/)
  const below = sideWords({ x: 0, y: -1 })
  assert.match(below.y.low, /next to/); assert.match(below.x.low, /left/)
  const over = sideWords({ x: 0, y: 1 })
  assert.match(over.y.high, /next to/); assert.match(over.x.high, /left/)
  for (const robot of [{ x: 1, y: 0 }, null]) assert.doesNotMatch(JSON.stringify(Object.values(sideWords(robot)).flatMap(s => Object.values(s))), /\b[XYZxyz]\b/)
})

test('the robot is drawn beside the tray, never on it', () => {
  const { height, tray } = fromAbove({ drawing })
  for (let i = 0; i < 24; i++) {
    const { x, y } = robotAt({ x: Math.cos(i * Math.PI / 12), y: Math.sin(i * Math.PI / 12) }, height)
    assert.ok(x < tray.x || x > tray.x + tray.width || y < tray.y || y > tray.y + tray.height, `at ${i * 15}°`)
    assert.ok(x > 0 && x < PICTURE.width && y > 0 && y < height)
  }
})

test('a place measured narrower is drawn narrower, and walls never cross', () => {
  const long = ({ from, to }) => Math.hypot(to.x - from.x, to.y - from.y)
  const record = { drawing, measured: { outer: { x: { low: 420, middle: 416 } }, inner: { x: { middle: 404 } } } }
  const outer = fromAbove(record).lines('outer', 'x').map(long), inner = fromAbove(record).lines('inner', 'x').map(long)
  assert.ok(outer[1] < outer[0])
  assert.ok(inner[1] > inner[0] && inner[1] < outer[1])
  const floor = cutAlong({ drawing, measured: { inner: { z: { middle: 128 } } } }).lines('inner').map(long)
  assert.ok(floor[1] < floor[0])
})
