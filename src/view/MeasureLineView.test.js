import { test } from 'node:test'
import assert from 'node:assert/strict'
import { labelPlace } from './MeasureLineView.js'

const size = { w: 170, h: 52 }, width = 386
const free = ({ x, y }, p) => p.x <= x || p.x >= x + size.w || p.y <= y || p.y >= y + size.h

test('the label covers neither end nor the way along the axes, and stays on a phone screen', () => {
  for (let turn = 0; turn < 360; turn += 5) for (const long of [10, 60, 120]) for (const cx of [120, 200, 280]) for (const cy of [90, 340]) {
    const d = { x: Math.cos(turn * Math.PI / 180) * long / 2, y: Math.sin(turn * Math.PI / 180) * long / 2 }
    const ends = [{ x: cx - d.x, y: cy - d.y }, { x: cx + d.x, y: cy + d.y }]
    const corner = { x: ends[1].x, y: ends[0].y }
    for (const lines of [[ends], [ends, [ends[0], corner], [corner, ends[1]]]]) {
      const at = labelPlace(lines, size, width), where = `${turn}° ${long} ${cx},${cy} ${lines.length}`
      assert.ok(at.x >= 0 && at.x + size.w <= width && at.y >= 48, where)
      for (const line of lines) for (const p of line) assert.ok(free(at, p), where)
    }
  }
})
