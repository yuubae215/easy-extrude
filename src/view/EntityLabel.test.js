import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'

// Minimal DOM: EntityLabel only creates one div and appends it.
globalThis.document ??= {
  createElement: () => ({ style: {}, set textContent(v) { this._t = v }, get textContent() { return this._t } }),
}
const { EntityLabel, placeEntityLabels } = await import('./EntityLabel.js')

function setup() {
  const container = { appendChild() {} }
  const renderer = {
    domElement: {
      clientWidth: 200, clientHeight: 100,
      getBoundingClientRect: () => ({ width: 200, height: 100, left: 0, top: 0 }),
    },
  }
  const label = new EntityLabel(renderer, container)
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10)
  cam.position.set(0, 0, 5)
  cam.updateMatrixWorld()
  label.setWanted(true)
  label.updatePosition(cam, new THREE.Vector3(0, 0, 0))
  return { label, cam }
}

test('highlighting a label keeps its position (ADR-166 M3b — one writer of transform)', () => {
  // The defect: setHighlighted wrote `transform: scale(1.18)` and erased the
  // translate3d — the label jumped to the corner, and with a still camera the
  // dead-zone filter never rewrote it.
  const { label, cam } = setup()
  const placed = label._el.style.transform
  assert.match(placed, /^translate3d\(/)
  label.setHighlighted(true)
  assert.match(label._el.style.transform, /^translate3d\(106px,34px,0\) scale\(1\.18\)$/)
  // A still camera: the dead-zone filter skips the rewrite — the position must survive.
  label.updatePosition(cam, new THREE.Vector3(0, 0, 0))
  assert.match(label._el.style.transform, /^translate3d\(106px,34px,0\) scale/)
  label.setHighlighted(false)
  assert.equal(label._el.style.transform, placed)
  label._el.remove = () => {}
  label.dispose()
})

test('highlighting before the first projection writes no transform', () => {
  const label = new EntityLabel({ domElement: {} }, { appendChild() {} })
  label.setHighlighted(true)
  assert.equal(label._el.style.transform, undefined)
})

test('two labels at one point stand apart, and each keeps its place when highlighted', () => {
  const a = setup(), b = setup()
  for (const { label } of [a, b]) Object.assign(label._el, { offsetWidth: 40, offsetHeight: 14, remove() {} })
  const view = { left: 0, top: 0, right: 200, bottom: 100 }
  const at = ({ label }) => label._el.style.transform
  a.label.setHighlighted(true)
  placeEntityLabels([], view)
  assert.equal(at(a), 'translate3d(106px,34px,0) scale(1.18)')
  const apart = at(b)
  assert.notEqual(apart, 'translate3d(106px,34px,0)')
  // A still camera, and the next frame: nothing moves.
  b.label.updatePosition(b.cam, new THREE.Vector3(0, 0, 0))
  placeEntityLabels([], view)
  assert.equal(at(b), apart)
  // The other one goes: the place is free again.
  a.label.setWanted(false)
  placeEntityLabels([], view)
  assert.equal(at(b), 'translate3d(106px,34px,0)')
  a.label.dispose(); b.label.dispose()
})
