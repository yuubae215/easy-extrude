/**
 * A box made from a sketch, drawn in each of the four directions (Issue 607): every side a
 * pointer meets is the side of that name, its light comes from outside, and a height pulled
 * by 50 changes the height alone.
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { Profile } from '../domain/Profile.js'
import { FACES, buildGeometry } from './CuboidModel.js'

const OUT = {
  'Front (+X)': [1, 0, 0], 'Back (-X)': [-1, 0, 0], 'Top (+Z)': [0, 0, 1],
  'Bottom (-Z)': [0, 0, -1], 'Left (+Y)': [0, 1, 0], 'Right (-Y)': [0, -1, 0],
}
const DRAWN = { 'to the upper right': [[0, 0], [80, 60]], 'to the upper left': [[80, 0], [0, 60]], 'to the lower right': [[0, 60], [80, 0]], 'to the lower left': [[80, 60], [0, 0]] }

const boxFrom = ([a, b]) => {
  const sketch = new Profile('p', 'Sketch', /** @type {any} */ ({}))
  sketch.setRect(new THREE.Vector3(...a, 0), new THREE.Vector3(...b, 0))
  return sketch.extrude(40)
}
const sizeOf = corners => new THREE.Box3().setFromPoints(corners).getSize(new THREE.Vector3()).toArray()

for (const [way, points] of Object.entries(DRAWN)) {
  test(`drawn ${way}: the side pointed at is the side of that name, lit from outside`, () => {
    const { corners } = boxFrom(points)
    assert.deepEqual(sizeOf(corners), [80, 60, 40])
    const geometry = buildGeometry(corners), mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial())
    const middle = new THREE.Box3().setFromPoints(corners).getCenter(new THREE.Vector3())
    for (const [name, dir] of Object.entries(OUT)) {
      const out = new THREE.Vector3(...dir)
      // The material is front-sided here: a side wound inwards would be missed, and drawn dark.
      const [hit] = new THREE.Raycaster(middle.clone().addScaledVector(out, 500), out.clone().negate()).intersectObject(mesh)
      const fi = Math.floor(hit.face.a / 4)   // as `HitTestService.hitFace` reads it
      assert.equal(FACES[fi].name, name)
      assert.deepEqual(new THREE.Vector3().fromBufferAttribute(geometry.getAttribute('normal'), hit.face.a).toArray().map(n => n + 0), dir, `${name} is lit from outside`)
    }
  })

  test(`drawn ${way}: the top pulled by 50 changes the height alone`, () => {
    const solid = boxFrom(points)
    const top = solid.faces.find(f => f.name === 'Top (+Z)')
    solid.extrudeFace(top, top.vertices.map(v => solid.localCorners[solid.vertices.indexOf(v)].clone()), new THREE.Vector3(0, 0, 1), 50)
    assert.deepEqual(sizeOf(solid.corners), [80, 60, 90])
  })
}
