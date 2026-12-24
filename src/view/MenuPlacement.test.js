import { test } from 'node:test'
import assert from 'node:assert/strict'
import { menuPlacement } from './MenuPlacement.js'

const view = { w: 200, viewW: 800, viewH: 600 }

test('a menu lies inside the viewport wherever it is pressed, on both sides', () => {
  for (const below of [true, false]) for (const h of [80, 400, 900]) for (const x of [0, 400, 799]) for (const y of [0, 300, 599]) {
    const p = menuPlacement({ ...view, x, y, h, below })
    const shown = Math.min(h, p.maxHeight)
    assert.ok(p.left >= 0 && p.left + view.w <= view.viewW, `x ${x}`)
    assert.ok(p.top >= 40 && p.top + shown <= view.viewH, `y ${y} h ${h}`)
  }
})

test('above the press in 3D, under it for a row; the other side when there is no room', () => {
  assert.equal(menuPlacement({ ...view, x: 300, y: 300, h: 100 }).above, true)
  assert.equal(menuPlacement({ ...view, x: 300, y: 80, h: 100 }).above, false)
  assert.ok(menuPlacement({ ...view, x: 300, y: 300, h: 100, below: true }).top > 300)
  assert.equal(menuPlacement({ ...view, x: 300, y: 590, h: 100, below: true }).above, true)
})

test('a menu never covers the press, however little room there is', () => {
  // 375×667 is where a held finger near mid-screen pressed "Grab" as it lifted.
  for (const viewH of [320, 600, 667]) for (const below of [true, false]) for (const h of [80, 318, 900]) {
    for (let y = 48; y < viewH; y += 7) {
      const p = menuPlacement({ ...view, viewH, x: 160, y, h, below })
      const bottom = p.top + Math.min(h, p.maxHeight)
      assert.ok(p.top > y || bottom < y, `viewH ${viewH} below ${below} h ${h} y ${y}: ${p.top} to ${bottom}`)
      assert.ok(p.maxHeight >= Math.min(h, 100), `room for two entries: ${p.maxHeight}`)
    }
  }
})
