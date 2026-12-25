import test from 'node:test'
import assert from 'node:assert/strict'
import { rangePictures } from './RangePictureMath.js'
import { kpiWords } from './RangeWords.js'
import { kpiAt } from '../context/AdmissiblePromotion.js'

const SETS = { r_vision: [100, 350], r_robot: [400, 600] }

test('no value yet: the ranges stand on one scale and nobody is judged', () => {
  for (const none of [null, undefined, NaN]) {
    const [p] = rangePictures(SETS, none)
    assert.equal(p.axis, null)
    assert.equal(p.mark, null)
    assert.deepEqual(p.bars.map(b => b.inside), [null, null])
    assert.deepEqual(p.ends.map(e => e.value), [100, 600])
    assert.ok(p.bars[0].to < p.bars[1].from, 'the gap between them is visible')
  }
})

test('a value is judged by each range, and the upper end is excluded', () => {
  const inside = (v) => rangePictures(SETS, v)[0].bars.map(b => b.inside)
  assert.deepEqual(inside(200), [true, false])
  assert.deepEqual(inside(350), [false, false])
  assert.deepEqual(inside(400), [false, true])
  assert.deepEqual(inside(600), [false, false])
})

test('the scale does not move with the value; past its ends the mark stays at the edge', () => {
  const [near] = rangePictures(SETS, 400)
  const [far]  = rangePictures(SETS, 4000)
  const [low]  = rangePictures(SETS, 4)
  assert.deepEqual(near.ends, far.ends)
  assert.deepEqual(near.bars.map(b => b.from), far.bars.map(b => b.from))
  assert.deepEqual([near.mark.beyond, far.mark.beyond, low.mark.beyond], [null, 'high', 'low'])
  assert.deepEqual([far.mark.at, low.mark.at], [1, 0])
})

test('a range without an end reaches the edge', () => {
  const [p] = rangePictures({ a: [null, 100], b: [200, Infinity] }, 150)
  assert.equal(p.bars[0].from, 0)
  assert.equal(p.bars[1].to, 1)
  assert.deepEqual(p.bars.map(b => b.inside), [false, false])
})

test('a region has one picture per axis; an axis still empty has no mark', () => {
  const sets = { a: { x: [600, 1200], y: [-300, 300] }, b: { x: [1300, 1800], y: [-100, 100] } }
  const [x, y] = rangePictures(sets, { x: 1250, y: NaN })
  assert.deepEqual([x.axis, y.axis], ['x', 'y'])
  assert.deepEqual(x.bars.map(b => b.inside), [false, false])
  assert.equal(y.mark, null)
  assert.deepEqual(y.bars.map(b => b.inside), [null, null])
})

test('an axis nobody limits is drawn full, not divided by zero', () => {
  const [p] = rangePictures({ a: [null, null], b: [null, null] }, 7)
  assert.deepEqual(p.ends, [])
  assert.deepEqual(p.bars.map(b => [b.from, b.to, b.inside]), [[0, 1, true], [0, 1, true]])
})

const RESOLUTION = {
  constrains: ['v'], kpi: { name: 'resolution', expr: '3500 / v', unit: 'px/mm' }, criterion: { op: '>=', value: 10 },
}

test('the KPI at a value reads against what is needed', () => {
  assert.equal(kpiAt(RESOLUTION, 400, []), 8.75)
  assert.equal(kpiWords(RESOLUTION, 8.75), 'resolution would be 8.75 px/mm — needs at least 10')
})

test('a KPI that cannot be computed is null, never a guess', () => {
  const withExpr = (expr, extra = {}) => ({ ...RESOLUTION, kpi: { name: 'k', expr }, ...extra })
  assert.equal(kpiAt({ constrains: ['v'] }, 400, []), null)                       // no KPI
  assert.equal(kpiAt(withExpr('fov_width(v)'), 400, []), null)                    // opaque function
  assert.equal(kpiAt(withExpr('f_cam.px / v'), 400, []), null)                    // unknown fact
  assert.equal(kpiAt(withExpr('f_cam.px / v'), 400, [{ ref: 'f_cam', px: 4000 }]), 10)
  assert.equal(kpiAt(RESOLUTION, 0, []), null)                                    // divides by zero
  assert.equal(kpiAt(withExpr('v', { constrains: ['v', 'w'] }), 400, []), null)   // two variables
  assert.equal(kpiAt(RESOLUTION, NaN, []), null)                                  // no value
})
