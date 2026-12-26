import { test } from 'node:test'
import assert from 'node:assert/strict'
import { labelPlace } from './MeasureLineView.js'

test('the label covers neither end, wherever the line runs on a phone screen, and stays on it', () => {
  const size = { w: 170, h: 52 }, width = 386
  for (let turn = 0; turn < 360; turn += 5) for (const long of [10, 60, 120]) for (const cx of [120, 200, 280]) {
    const d = { x: Math.cos(turn * Math.PI / 180) * long / 2, y: Math.sin(turn * Math.PI / 180) * long / 2 }
    const ends = [{ x: cx - d.x, y: 340 - d.y }, { x: cx + d.x, y: 340 + d.y }]
    const { x, y } = labelPlace(ends, size, width)
    assert.ok(x >= 0 && x + size.w <= width, `${turn}° ${long} ${cx}`)
    for (const p of ends) assert.ok(p.x <= x || p.x >= x + size.w || p.y <= y || p.y >= y + size.h, `${turn}° ${long} ${cx}`)
  }
})
