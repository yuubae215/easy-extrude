import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EXPECTATION_SCALE, SCALED_ELEMENTS, expectationScaleOf, sliderRest, WEIGHT_SLIDER } from './CriteriaScale.js'
import { CRITERIA_ELEMENTS } from '../context/CriteriaCatalog.js'

test('every catalog element has exactly one scale, and the table names nothing else (原則 #31)', () => {
  assert.deepEqual(SCALED_ELEMENTS, CRITERIA_ELEMENTS.map(e => e.key))
  assert.deepEqual(Object.keys(EXPECTATION_SCALE).sort(), CRITERIA_ELEMENTS.map(e => e.key).sort())
  assert.throws(() => expectationScaleOf('nope'))
  for (const s of Object.values(EXPECTATION_SCALE)) assert.ok(s.max > s.min && s.step > 0)
})

test('the weight slider is 0〜10 in whole steps (ADR-196 D2)', () => {
  assert.deepEqual({ ...WEIGHT_SLIDER }, { min: 0, max: 10, step: 1 })
})

test('a typed value past the slider rests at its end and says which end', () => {
  assert.deepEqual(sliderRest(14, WEIGHT_SLIDER), { at: 10, beyond: 'above' })
  assert.deepEqual(sliderRest(3, WEIGHT_SLIDER), { at: 3, beyond: null })
  assert.deepEqual(sliderRest(0.5, expectationScaleOf('takt')), { at: 1, beyond: 'below' })
})
