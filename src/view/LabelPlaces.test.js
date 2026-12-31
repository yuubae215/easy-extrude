import { test } from 'node:test'
import assert from 'node:assert/strict'
import { placeNames } from './LabelPlaces.js'

const VIEW = { left: 0, top: 40, right: 400, bottom: 600 }
const name = (x, y, w = 60, more = {}) => ({ box: { x: x + 6, y: y - 16, w, h: 14 }, point: { x, y }, first: false, slot: 0, ...more })
const boxes = (names, places) => names.map((n, i) => ({ ...n.box, x: n.box.x + places[i].shift.x, y: n.box.y + places[i].shift.y }))
const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
const clear = (all) => all.every((a, i) => all.slice(i + 1).every(b => !overlap(a, b)))
const STILL = { slot: 0, shift: { x: 0, y: 0 } }

test('a name that covers nothing stays on its own spot', () => {
  assert.deepEqual(placeNames([name(100, 200), name(100, 300)], [], VIEW), [STILL, STILL])
})

test('of two names at one point, the selected one stays and the other makes room, whichever was made first', () => {
  for (const selected of [0, 1]) {
    const names = [0, 1].map(i => name(100, 200, 60 + 20 * i, { first: i === selected }))
    const places = placeNames(names, [], VIEW)
    assert.deepEqual(places[selected], STILL)
    assert.ok(clear(boxes(names, places)))
  }
})

test('five names at one point can all be read', () => {
  const names = [50, 60, 70, 80, 90].map(w => name(200, 300, w))
  assert.ok(clear(boxes(names, placeNames(names, [], VIEW))))
})

test('a name does not stand under what is on the screen, nor is it moved under a panel', () => {
  const persp = { x: 256, y: 182, w: 128, h: 20 }
  const names = [name(250, 200)]
  const [box] = boxes(names, placeNames(names, [persp], VIEW))
  assert.ok(!overlap(box, persp))
  // No room to the right or above: every spot it takes is inside the view.
  const corner = [name(330, 58), name(330, 58, 60, { first: true })]
  const [moved] = boxes(corner, placeNames(corner, [], VIEW))
  assert.ok(moved.x >= VIEW.left && moved.x + moved.w <= VIEW.right && moved.y >= VIEW.top && moved.y + moved.h <= VIEW.bottom)
})

test('with no free spot a name is still there, and still clear of the other names', () => {
  const everywhere = { x: 0, y: 0, w: 400, h: 600 }
  const names = [name(100, 200), name(100, 200)]
  const places = placeNames(names, [everywhere], VIEW)
  assert.ok(clear(boxes(names, places)))
})

test('a name that moved goes back only when there is clearly room, so it does not flicker', () => {
  const at = (dy, slot) => {
    const names = [name(100, 200, 60, { first: true }), name(100, 200 + dy, 60, { slot })]
    return placeNames(names, [], VIEW)[1].slot
  }
  const moved = at(10, 0)
  assert.notEqual(moved, 0)
  assert.equal(at(17, 0), 0, 'just clear: a name on its own spot stays there')
  assert.notEqual(at(17, moved), 0, 'just clear: a name that moved does not come back yet')
  assert.equal(at(21, moved), 0)
})
