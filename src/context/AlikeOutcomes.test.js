/** AlikeOutcomes — alike means that people cared about the same, and nothing more (ADR-257). */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ALIKE_WITHIN, byLikeness, pointsApart, projectsIn, sideBySide, standingOf, typeOfRatio } from './AlikeOutcomes.js'
import { MIX_ARCHETYPES } from './CriteriaCatalog.js'

const mix = (D, Q, C, S) => ({ D, Q, C, S }), SAFE = mix(15, 20, 15, 50)
const result = (ref, ...mixes) => ({ ref, on: '2026-12-31', stage: 'decided', project: ref, people: mixes.map((m, i) => ({ actor: `p${i}`, ...(m ? { mix: m } : {}) })), values: [], numbers: [] })
const refs = list => list.map(o => o.ref)

test('the distance is the points that have to move, whatever the ratio adds up to', () => {
  assert.equal(pointsApart(SAFE, mix(3, 4, 3, 10)), 0)
  assert.equal(pointsApart(SAFE, mix(20, 20, 15, 45)), 5)
  assert.equal(pointsApart(mix(1, 0, 0, 0), mix(0, 0, 0, 1)), 100)
})

test('a ratio with a blank, or of nothing, is at no distance from anything', () => {
  for (const m of [undefined, {}, { D: 20, Q: 20, C: 20 }, mix(0, 0, 0, 0)]) { assert.equal(pointsApart(m, SAFE), null); assert.equal(typeOfRatio(m), null) }
})

test('the named types are far enough from each other that a ratio leans to one of them', () => {
  for (const a of MIX_ARCHETYPES) for (const b of MIX_ARCHETYPES) if (a !== b) assert.ok(pointsApart(a.mix, b.mix) >= 2 * ALIKE_WITHIN, `${a.key} and ${b.key}`)
  assert.deepEqual(typeOfRatio(SAFE), { key: 'nobodyHurt', label: 'Nobody gets hurt', exact: true })
  assert.equal(typeOfRatio(mix(20, 20, 15, 45)).exact, false)
  assert.equal(typeOfRatio(mix(5, 5, 85, 5)), null, 'far from all of them it has no name')
})

test('own results first, the nearest alike next, and nothing is dropped', () => {
  const all = [result('far', mix(40, 25, 15, 20)), result('near', mix(20, 20, 15, 45)), result('silent', null), result('same', mix(40, 25, 15, 20), SAFE), result('own', SAFE)]
  const { mine, alike, rest } = byLikeness(all, [SAFE], ['own'])
  assert.deepEqual([refs(mine), refs(alike), refs(rest)], [['own'], ['same', 'near'], ['far', 'silent']], 'one of its people is enough')
  assert.deepEqual(refs(byLikeness(all, [undefined]).alike), [])
  assert.equal(projectsIn([result('a'), { ...result('a'), stage: 'ran' }, result('b')]), 2)
})

test('beside the open project: only values with the same name and unit, and what a person told holds only for the values it was told of', () => {
  const v = (variable, value, unit = 'mm') => ({ variable, value, unit }), takt = more => ({ element: 'takt', unit: 's', ...more }), cost = { element: 'equipmentCost', unit: 'JPY', actual: { value: 8, basis: 'declared' } }
  const now = { ...result('now', SAFE), values: [v('a', 1), v('b', 2)], numbers: [takt({ actual: { value: 5, basis: 'derived' } })] }
  const told = { ...result('own', SAFE), values: [v('b', 2), v('a', 1)], numbers: [takt({ actual: { value: 9, basis: 'declared' } }), cost] }
  const here = standingOf(now, [told])
  assert.deepEqual(here.numbers, [now.numbers[0], cost], 'what a check says now is not replaced')
  assert.deepEqual(standingOf(now, [{ ...told, values: [v('a', 1), v('b', 3)] }]).numbers, now.numbers)

  const side = sideBySide({ ...result('that', SAFE), values: [v('a', 4), v('b', 2, 'm'), v('c', 1)], numbers: [cost, { name: 'width', unit: 'mm' }] }, here)
  assert.deepEqual(side.values, [{ that: v('a', 4), here: v('a', 1) }])
  assert.deepEqual(side.onlyThere.map(x => x.variable), ['b', 'c'])
  assert.deepEqual(side.numbers.map(n => n.here), [cost, null])
})
