/**
 * relationBody — the one reader of "what shape a thing is read as" in a
 * relation (ADR-184). Offers and status both ask it; these cases pin each kind
 * of thing to its answer, including the ones that have none.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Vector3, Quaternion } from 'three'
import { Solid } from './Solid.js'
import { Vertex } from '../graph/Vertex.js'
import { CoordinateFrame } from './CoordinateFrame.js'
import { ImportedMesh } from './ImportedMesh.js'
import { relationBodyOf, relationFootprintOf, middleOfBody } from './relationBody.js'

function boxSolid(id, [x0, y0, z0], [x1, y1, z1]) {
  const pts = [
    [x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0],
    [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1],
  ]
  return new Solid(id, id, pts.map((p, i) => new Vertex(`${id}v${i}`, new Vector3(...p))), null)
}
const frame = (over = {}) => Object.assign(new CoordinateFrame('f', 'f', null, null), over)

test('a live Solid is read as its box: centre, size, orientation', () => {
  const b = relationBodyOf(boxSolid('bin', [100, 75, 800], [300, 225, 950]))
  assert.deepEqual(b.center, { x: 200, y: 150, z: 875 })
  assert.deepEqual(b.size, { x: 200, y: 150, z: 150 })
  assert.deepEqual(b.rotation, { x: 0, y: 0, z: 0, w: 1 })
  assert.equal(b.inner, null)
})

test('a pulled side moves the middle, not the origin: the body is read where it is drawn', () => {
  const box = boxSolid('b', [-50, -50, 0], [50, 50, 100])
  const pull = () => { const f = box.faces[0]; box.extrudeFace(f, f.vertices.map(v => box.localCorners[box.vertices.indexOf(v)].clone()), new Vector3(1, 0, 0), 80) }
  pull()
  assert.deepEqual({ ...box._position }, { x: 0, y: 0, z: 50 })
  const b = relationBodyOf(box)
  assert.deepEqual([b.center, b.size], [{ x: 40, y: 0, z: 50 }, { x: 180, y: 100, z: 100 }])
  // Turned a quarter about Z, the pulled side points along +Y, and so does the middle.
  box.restorePose(new Vector3(10, 0, 50), new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.PI / 2))
  const turned = middleOfBody(box._position, box)
  assert.ok(Math.abs(turned.x - 10) < 1e-9 && Math.abs(turned.y - 40) < 1e-9, JSON.stringify(turned))
})

test('a compiled Solid reads the same as the live one (offers and status share one reader — §1.1)', () => {
  const live = boxSolid('bin', [100, 75, 800], [300, 225, 950])
  const compiled = {
    type: 'Solid', position: { x: 200, y: 150, z: 875 }, orientation: { x: 0, y: 0, z: 0, w: 1 },
    localCorners: live.localCorners.map(c => ({ x: c.x, y: c.y, z: c.z })),
  }
  assert.deepEqual(relationBodyOf(compiled), relationBodyOf(live))
})

test('a world-parented robot base is one point: its origin (ADR-184 D2)', () => {
  const live = frame({ robotRole: 'base' }); live.translation.set(-120, 0, 920)
  const b = relationBodyOf(live)
  assert.deepEqual(b, { center: { x: -120, y: 0, z: 920 }, size: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0, w: 1 }, inner: null })
  const compiled = { type: 'CoordinateFrame', robotRole: 'base', parentId: null, translation: { x: -120, y: 0, z: 920 }, rotation: { x: 0, y: 0, z: 0, w: 1 } }
  assert.deepEqual(relationBodyOf(compiled), b)
})

test('no body: a TF-child base, a tcp, a plain frame, a viewer, an imported mesh, nothing (原則 #31 — null, not a default shape)', () => {
  assert.equal(relationBodyOf(frame({ robotRole: 'base', parentId: 's1' })), null)
  assert.equal(relationBodyOf(frame({ robotRole: 'tcp' })), null)
  assert.equal(relationBodyOf(frame()), null)
  assert.equal(relationBodyOf(frame({ frameRole: 'viewer' })), null)
  const mesh = new ImportedMesh('m', 'm', null)
  mesh.initCorners([new Vector3(0, 0, 0), new Vector3(1, 1, 1)])
  assert.equal(relationBodyOf(mesh), null, 'no name in the document yet — DEF-093')
  assert.equal(relationBodyOf(null), null)
})

test('the footprint for belonging: a Solid\'s corners, a robot base\'s one origin point', () => {
  const s = boxSolid('bin', [0, 0, 0], [1, 1, 1])
  assert.equal(relationFootprintOf(s).corners.length, 8)
  const base = frame({ robotRole: 'base' }); base.translation.set(5, 6, 0)
  assert.deepEqual(relationFootprintOf(base).corners, [{ x: 5, y: 6, z: 0 }])
  assert.equal(relationFootprintOf(frame()), null)
})
