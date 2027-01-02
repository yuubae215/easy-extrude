/** ADR-271 — a tray is judged as it was measured, and held where it is pushed against. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { judgedSizes, measureLines, notMeasured, offDrawing, stopPoints, trayRecordGap, trayRecordIssues, widthAtStops } from './trayRecord.js'

const drawing = { outer: { x: 420, y: 320, z: 140 }, inner: { x: 400, y: 300, z: 130 } }

test('outside the widest place, inside the narrowest; where nobody measured, the drawing', () => {
  assert.deepEqual(judgedSizes({ drawing }), drawing)
  const bowed = { drawing, measured: { outer: { x: { low: 418, middle: 421, high: 419 } }, inner: { y: { low: 299, middle: 294, high: 300 }, z: { low: 130, middle: 127, high: 129 } } } }
  assert.deepEqual(judgedSizes(bowed), { outer: { x: 421, y: 320, z: 140 }, inner: { x: 400, y: 294, z: 127 } })
  assert.deepEqual(notMeasured(bowed), ['outer D', 'outer H', 'inner W'])
  assert.deepEqual(notMeasured({ drawing, measured: { inner: { x: { low: 399, high: 399 } } } }).filter(w => w.startsWith('inner W')), ['inner W in the middle'])
  assert.ok(notMeasured({ drawing, measured: { inner: { x: { middle: 399 } } } }).includes('inner W at the ends'))
})

test('two stops touch the long side near its ends, one the short side in the middle', () => {
  const measured = { outer: { x: { low: 418, middle: 416, high: 418 }, y: { low: 318, middle: 310, high: 319 } } }
  assert.equal(widthAtStops({ drawing, measured }, 'y'), 318.5)
  assert.equal(widthAtStops({ drawing, measured }, 'x'), 416)
  // What touches was not measured: the nearest that was, else the drawing.
  assert.equal(widthAtStops({ drawing, measured: { outer: { y: { middle: 310 } } } }, 'y'), 310)
  assert.equal(widthAtStops({ drawing }, 'x'), 420)
  assert.deepEqual(offDrawing({ drawing, measured, stops: { x: 'low', y: 'high' } }), { x: -2, y: 0.75, z: 0 })
  assert.deepEqual(offDrawing({ drawing, measured }), { x: 0, y: 0, z: 0 })
  const held = stopPoints({ drawing, measured, stops: { x: 'low', y: 'high' } })
  assert.deepEqual([held.bottom, held.long, held.short].map(p => p.length), [3, 2, 1])
  assert.ok(held.long.every(p => p.y === 159.25) && held.short[0].x === -208)
  assert.equal(stopPoints({ drawing, measured }), null)
})

test('sizes that are no tray are told in words, and a file whose sizes are not the measured ones is refused', () => {
  assert.match(trayRecordGap({ drawing, measured: { inner: { x: { low: 425 } } } }), /As measured, the inner W \(425 mm\) has to be less than the outer W \(420 mm\)/)
  assert.match(trayRecordGap({ drawing, measured: { outer: { x: { low: 310 } }, inner: { x: { low: 290 } } } }), /W is the longer side/)
  const record = { drawing, measured: { inner: { y: { middle: 294 } } } }
  assert.deepEqual(trayRecordIssues(record, drawing.outer, { ...drawing.inner, y: 294 }), [])
  assert.match(trayRecordIssues(record, drawing.outer, drawing.inner)[0], /inner W 400 × D 294 × H 130/)
  assert.match(trayRecordIssues({ drawing, measured: { inner: { y: { edge: 3 } } } }, drawing.outer, drawing.inner)[0], /low, middle, high/)
  assert.match(trayRecordIssues({ drawing, stops: { x: 'left' } }, drawing.outer, drawing.inner)[0], /"low" or "high"/)
})

test('a size is measured along three lines, each as long as it was measured there', () => {
  const record = { drawing, measured: { outer: { x: { middle: drawing.outer.x - 4 } }, inner: { z: { low: drawing.inner.z - 1 } } } }
  const long = ({ from, to }) => Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z)
  const wide = measureLines(record, 'outer', 'x')
  assert.deepEqual(wide.map(l => l.place), ['low', 'middle', 'high'])
  assert.equal(long(wide[1]), drawing.outer.x - 4)
  assert.ok(wide[0].from.y < 0 && wide[2].from.y > 0)
  // The inner height hangs from the rim.
  const deep = measureLines(record, 'inner', 'z')[0]
  assert.equal(deep.from.z, drawing.outer.z / 2)
  assert.equal(long(deep), drawing.inner.z - 1)
})
