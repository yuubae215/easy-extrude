/** ADR-208 D4 — what is drawn of the places to look at, for the selected thing. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { LookPlaceController } from './LookPlaceController.js'

test('the places of the selected part are drawn, follow it, and are redrawn only when they differ', () => {
  const shown = []
  let selected = null, x = 0
  let places = [
    { ref: 'a', id: 'fa', partRef: 'box', size: [20, 10], margin: null },
    { ref: 'b', id: 'fb', partRef: 'box', size: null, margin: null },
    { ref: 'c', id: 'fc', partRef: 'other', size: [5, 5], margin: null },
  ]
  let doc = {}, trying = false
  const ctrl = new LookPlaceController({
    selectedId: () => selected,
    ctxService: { getDoc: () => doc, refForSceneId: id => ({ solid: 'box', plain: null })[id] ?? null, lookPlaces: () => places },
    worldPoseOf: () => ({ position: { x, y: 0, z: 0 }, quaternion: { x: 0, y: 0, z: 0, w: 1 } }),
    isTrying: () => trying,
    createView: () => ({ show: d => shown.push(d) }),
  })
  ctrl.tick()
  assert.equal(shown.length, 0, 'nothing selected, nothing made')

  selected = 'solid'
  ctrl.tick(); ctrl.tick()
  assert.equal(shown.length, 1)
  assert.equal(shown[0].length, 1, 'the one with no size and the other part\'s are not drawn')
  assert.equal(shown[0][0].margin, null)

  for (x of [100, 200]) ctrl.tick()
  assert.equal(shown.at(-1)[0].frame[0].x, 190)

  places = places.map(p => ({ ...p, margin: 10 }))
  selected = 'fb'   // a place shows its part's places too
  ctrl.tick()
  assert.equal(shown.at(-1)[0].margin[0].x, 180)

  selected = 'plain'
  ctrl.tick()
  assert.deepEqual(shown.at(-1), [])
  selected = 'solid'; trying = true; ctrl.tick()
  assert.deepEqual(shown.at(-1), [], 'a tried value draws them itself')
  trying = false; ctrl.tick()
  assert.equal(shown.at(-1).length, 1)
  doc = null; ctrl.tick()
  assert.deepEqual(shown.at(-1), [])
})
