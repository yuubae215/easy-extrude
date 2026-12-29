/** ADR-236: what the hand does to those beside the part. The turns are worked out by hand. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ASIDE, contactOf, pushAside } from './pushAside.js'
import { meanRadius } from './gripLoad.js'

const AXES = [[1, 0, 0], [0, 1, 0], [0, 0, 1]], DEG = Math.PI / 180
const box = (x, y, z, sx, sy, sz) => ({ center: [x, y, z], axes: AXES, half: [sx / 2, sy / 2, sz / 2] })
const finger = (x, y, z) => ({ ...box(x, y, z, 10, 20, 60), part: 'tool finger', round: false })
/** The part at the middle, 60 × 60 × 60; another of them beside it with its near face at `gap`. */
const part = box(0, 0, 30, 60, 60, 60), beside = (gap, y = 0) => ({ other: 1, box: box(30 + gap + 30, y, 30, 60, 60, 60) })
const come = (more) => pushAside({ hand: [finger(45, 0, 60)], approach: [0, 0, -1], straight: 100, part, others: [beside(25)], room: { x: 400, y: 400 }, friction: 0.3, rubbing: 0.3, ...more })
/** Coming from the left and above, so that the finger goes to the right as it comes down. */
const leaning = (degrees) => [Math.sin(degrees * DEG), 0, -Math.cos(degrees * DEG)]

test('room enough: it touches nothing', () => {
  assert.deepEqual(come({}), { is: ASIDE.CLEARS, by: null, moved: [] })
})

test('straight down onto another part: the hand stands on it, however slippery', () => {
  const told = come({ others: [beside(15)], friction: 0.01 })
  assert.deepEqual([told.is, told.by, told.moved], [ASIDE.LANDS, 1, []])
})

test('leaning, its side pushes the other away, by as much as they would go into each other', () => {
  // The finger ends 50 mm from the middle; the other begins at 45. Coming 45° it passes the top edge 30 mm above its end, 30 mm to the left.
  const told = come({ others: [beside(15)], approach: leaning(45), hand: [finger(45, 0, 55)] })
  assert.equal(told.is, ASIDE.PUSHES)
  assert.equal(told.moved.length, 1)
  assert.ok(Math.abs(told.moved[0].far - 5) < 0.1 && told.moved[0].turn < 1e-6, JSON.stringify(told.moved))
})

test('pushed beside its middle it turns as the ellipsoid says', () => {
  const told = come({ others: [beside(15, 20)], approach: leaning(45), hand: [finger(45, 0, 55)] }), [m] = told.moved
  // Pushed by a flat finger 20 beside its middle; as it turns away the push goes over to the finger's corner, 10 beside it.
  const c = meanRadius(60, 60), perMm = m.turn * DEG / m.far, at = (/** @type {number} */ r) => r / c ** 2
  assert.ok(perMm > at(10) && perMm < at(20), `${at(10)} ${perMm} ${at(20)}`)
  assert.ok(m.far < 5 / (1 + (10 / c) ** 2) && m.far > 5 / (1 + (20 / c) ** 2), String(m.far))
})

test('a floor that holds, against a hand that rubs: it does not move, the hand stands on it', () => {
  const push = { others: [beside(15)], approach: leaning(45), hand: [finger(45, 0, 55)] }
  assert.equal(come({ ...push, friction: 0.9, rubbing: 1.2 }).is, ASIDE.LANDS)
  assert.equal(come({ ...push, friction: 0.9, rubbing: 1.0 }).is, ASIDE.PUSHES)
})

test('what is behind it goes along; a wall does not', () => {
  const push = { others: [beside(15), { other: 2, box: box(107, 0, 30, 60, 60, 60) }], approach: leaning(45), hand: [finger(45, 0, 55)] }
  const told = come({ ...push, others: [push.others[0], { other: 2, box: box(75 + 60 + 2, 0, 30, 60, 60, 60) }] })
  assert.deepEqual([told.is, told.moved.map(m => [m.other, Math.round(m.far)])], [ASIDE.PUSHES, [[1, 5], [2, 3]]])
  assert.deepEqual([come({ ...push, others: [beside(15)], room: { x: 214, y: 400 } })].map(t => [t.is, t.by]), [[ASIDE.JAMS, 1]])
})

test('pushed into the part, the part would move', () => {
  // The finger comes from the right and holds the part there: what lies in its way is swept against the part.
  const told = come({ others: [{ other: 1, box: box(42, 0, 30, 20, 60, 60) }], approach: [-Math.SQRT1_2, 0, -Math.SQRT1_2], hand: [finger(50, 0, 55)] })
  assert.deepEqual([told.is, told.by], [ASIDE.SHIFTS, 1])
})

test('two boxes touch in the middle of what they share', () => {
  const { normal, deep, point } = contactOf(box(0, 0, 0, 10, 10, 10), box(9, 4, 0, 10, 10, 10))
  assert.deepEqual(normal, [1, 0, 0])
  assert.ok(Math.abs(deep - 1) < 1e-9)
  assert.ok(Math.abs(point[0] - 4.5) < 1e-9 && Math.abs(point[1] - 2) < 1e-9 && Math.abs(point[2]) < 1e-9, String(point))
})
