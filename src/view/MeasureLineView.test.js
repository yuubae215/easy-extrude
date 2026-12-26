import { test } from 'node:test'
import assert from 'node:assert/strict'
import { labelPlace, legPlaces, tagPlaces } from './MeasureLineView.js'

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

test('each leg has its number on or beside it; they cover neither an end nor each other, and the main label keeps clear', () => {
  const small = { w: 44, h: 16 }, hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
  let placed = 0, asked = 0
  for (let turn = 0; turn < 360; turn += 5) for (const long of [10, 60, 120]) for (const cy of [200, 340]) {
    const a = { x: 190, y: cy }, r = turn * Math.PI / 180
    const b = { x: a.x + Math.cos(r) * long, y: a.y + Math.sin(r) * long * 0.4 }
    const c = { x: b.x - Math.sin(r) * long, y: b.y + Math.cos(r) * long * 0.4 }
    const d = { x: c.x, y: c.y - long }
    const legs = [[a, b], [b, c], [c, d]], where = `${turn}° ${long} ${cy}`
    const places = legPlaces(legs, [small, small, small], [a, d], width), boxes = places.filter(Boolean)
    places.forEach((box, i) => {
      if (!box) return
      const mid = { x: (legs[i][0].x + legs[i][1].x) / 2, y: (legs[i][0].y + legs[i][1].y) / 2 }
      assert.ok(Math.hypot(box.x + box.w / 2 - mid.x, box.y + box.h / 2 - mid.y) < 45, where)
      for (const end of [a, d]) assert.ok(!hit(box, { ...end, w: 0, h: 0 }), where)
      assert.ok(boxes.every(other => other === box || !hit(box, other)), where)
    })
    const at = labelPlace([[a, d], ...legs], size, width, boxes)
    assert.ok(boxes.every(box => !hit(box, { ...at, ...size })), where)
    if (long === 120) { asked += 3; placed += boxes.length }
    if (long === 10) assert.deepEqual(places, [null, null, null], where)
  }
  assert.ok(placed / asked > 0.8, `${placed} of ${asked} long legs have their number`)
})

test('what the ends are on stands beside them: on the screen, on no point, and not on each other', () => {
  const sizes = [{ w: 50, h: 16 }, { w: 112, h: 16 }], hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
  for (let turn = 0; turn < 360; turn += 5) for (const long of [20, 60, 120]) for (const cx of [20, 193, 370]) for (const cy of [90, 340]) {
    const r = turn * Math.PI / 180, ends = [{ x: cx, y: cy }, { x: cx + Math.cos(r) * long, y: cy + Math.sin(r) * long }]
    const elbow = { x: ends[1].x, y: ends[0].y }, where = `${turn}° ${long} ${cx},${cy}`
    if (ends[1].x < 0 || ends[1].x > width || ends[1].y < 48) continue
    const tags = tagPlaces(ends, sizes, [ends, [ends[0], elbow], [elbow, ends[1]]], width)
    assert.ok(!hit(tags[0], tags[1]), where)
    tags.forEach((tag, i) => {
      assert.ok(tag.x >= 0 && tag.x + tag.w <= width && tag.y >= 48, where)
      for (const end of ends) assert.ok(!hit(tag, { ...end, w: 0, h: 0 }), where)
      const near = { x: Math.max(tag.x, Math.min(tag.x + tag.w, ends[i].x)), y: Math.max(tag.y, Math.min(tag.y + tag.h, ends[i].y)) }
      assert.ok(Math.hypot(near.x - ends[i].x, near.y - ends[i].y) < 40, where)
    })
  }
  assert.equal(tagPlaces([{ x: 100, y: 100 }], [sizes[0]], [], width).length, 1)
})
