import { test } from 'node:test'
import assert from 'node:assert/strict'
import { openingRange, jawsFor, openingFit, openingWords, OPENING_FIT, JAW_THICKNESS_MM, againstInView, againstMissingWords } from './OpeningMath.js'

test('the slider runs from closed to well past the thing', () => {
  assert.deepEqual(openingRange(40), { min: 0, max: 90, step: 1 })     // 40 + 50
  assert.deepEqual(openingRange(80), { min: 0, max: 160, step: 1 })    // 80 × 2
  assert.throws(() => openingRange(0))
})

test('the jaws stand on each side of the axis, their inner faces `opening` apart', () => {
  const jaws = jawsFor({ size: { x: 80, y: 40, z: 60 }, axis: 'y', opening: 52 })
  assert.equal(jaws.length, 2)
  const inner = jaws.map(j => Math.abs(j.offset.y) - j.dims.y / 2)
  assert.deepEqual(inner, [26, 26])                 // 52 / 2 from the centre
  assert.deepEqual(jaws[0].dims, { x: 80, y: JAW_THICKNESS_MM, z: 60 })
  assert.equal(jaws[0].offset.x, 0)
  assert.throws(() => jawsFor({ size: { x: 1, y: 1, z: 1 }, axis: 'w', opening: 1 }))
})

test('wider / exact / narrower each have their own words', () => {
  assert.equal(openingFit(52, 40), OPENING_FIT.WIDER)
  assert.equal(openingFit(40, 40), OPENING_FIT.EXACT)
  assert.equal(openingFit(32, 40), OPENING_FIT.NARROWER)
  const w = openingWords({ opening: 52, across: 40, name: 'Workpiece', axis: 'y' })
  assert.equal(w.thing, 'Workpiece is 40 mm across (y)')
  assert.equal(w.compare, 'Opening 52 mm — 12 mm wider than the workpiece')
  assert.match(openingWords({ opening: 32, across: 40, name: 'Workpiece', axis: 'y' }).compare, /8 mm narrower: it cannot open around/)
  assert.match(openingWords({ opening: 40, across: 40, name: 'Workpiece', axis: 'y' }).compare, /exactly as wide/)
})

test('the slider is offered only while the thing is in 3D (PR #520 review)', () => {
  const against = { objectId: 'solid_workpiece' }
  assert.equal(againstInView(against, [{ id: 'solid_table' }, { id: 'solid_workpiece' }]), true)
  assert.equal(againstInView(against, [{ id: 'solid_table' }]), false)
  assert.equal(againstInView(against, []), false)                  // an emptied scene (ADR-189)
  assert.throws(() => againstInView({}, []))                       // no id → not silently "missing"
  assert.match(againstMissingWords('Workpiece'), /^Workpiece is not in the 3D view.*type the value/)
})
