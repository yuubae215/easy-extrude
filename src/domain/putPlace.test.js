/** ADR-214 — a frame that says parts are put down there. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isPutPlace, partPutDown, putPlaceIssues } from './putPlace.js'
import { rotateVec3 } from './rotateVec3.js'

const S = Math.SQRT1_2
const close = (a, b) => { for (const k of Object.keys(b)) assert.ok(Math.abs(a[k] - b[k]) < 1e-9, `${k}: ${a[k]} ≠ ${b[k]}`) }

test('the part stands on the frame along its +Z, whichever way the frame faces', () => {
  const size = { x: 100, y: 60, z: 40 }
  const flat = partPutDown({ position: { x: 1, y: 2, z: 3 }, rotation: { x: 0, y: 0, z: 0, w: 1 } }, size, 0)
  close(flat.position, { x: 1, y: 2, z: 23 })
  close(flat.rotation, { x: 0, y: 0, z: 0, w: 1 })
  // Turned about the place's own +Z: the middle stays, the part's X goes round.
  const turned = partPutDown({ position: { x: 1, y: 2, z: 3 }, rotation: { x: 0, y: 0, z: 0, w: 1 } }, size, 90)
  close(turned.position, { x: 1, y: 2, z: 23 })
  close(rotateVec3({ x: 1, y: 0, z: 0 }, turned.rotation), { x: 0, y: 1, z: 0 })
  // A frame lying on its side (+Z along −Y): the part stands out sideways.
  close(partPutDown({ position: { x: 0, y: 0, z: 0 }, rotation: { x: S, y: 0, z: 0, w: S } }, size, 0).position, { x: 0, y: -20, z: 0 })
})

test('only square turns, each once; saying nothing is readable', () => {
  assert.deepEqual(putPlaceIssues({}), [])
  assert.deepEqual(putPlaceIssues({ turns: [180, 90] }), [])
  for (const bad of [{ turns: [45] }, { turns: [0] }, { turns: [90, 90] }, { turns: 90 }, { turns: null }, [], 'yes']) assert.equal(putPlaceIssues(bad).length, 1, JSON.stringify(bad))
  assert.equal(isPutPlace({ type: 'CoordinateFrame', putPlace: {} }), true)
  assert.equal(isPutPlace({ type: 'Solid', putPlace: {} }), false)
  assert.equal(isPutPlace({ type: 'CoordinateFrame' }), false)
})
