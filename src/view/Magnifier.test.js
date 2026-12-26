import { test } from 'node:test'
import assert from 'node:assert/strict'
import { glassAt } from './Magnifier.js'

test('the glass stays on a phone screen, below the header, and never covers the finger', () => {
  const [width, height, r] = [386, 684, 66]
  for (let x = 0; x <= width; x += 6) for (let y = 40; y <= height; y += 6) {
    const g = glassAt({ x, y }, width)
    assert.ok(g.x >= r && g.x <= width - r && g.y >= 52 + r, `${x},${y}`)
    assert.ok(Math.hypot(g.x - x, g.y - y) > r + 20, `${x},${y} is under the glass`)
  }
})
