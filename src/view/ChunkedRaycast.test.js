import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DoubleSide, Mesh, MeshBasicMaterial, Raycaster, PlaneGeometry, SphereGeometry, Vector3 } from 'three'
import { CHUNK, chunkBoxes, raycastInChunks } from './ChunkedRaycast.js'

function sphere(indexed) {
  const g = new SphereGeometry(50, 64, 48)
  const mesh = new Mesh(indexed ? g : g.toNonIndexed(), new MeshBasicMaterial({ side: DoubleSide }))
  mesh.position.set(10, -20, 30)
  mesh.rotation.set(0.3, 0.7, 1.1)
  mesh.updateMatrixWorld()
  return mesh
}

for (const indexed of [true, false]) {
  test(`the hits are three.js's own — ${indexed ? 'indexed' : 'plain'} triangles, moved and turned (#624)`, () => {
    const mesh = sphere(indexed), boxes = chunkBoxes(mesh.geometry)
    assert.ok(boxes.length > 10)
    let hits = 0
    for (let i = 0; i < 200; i++) {
      const from = new Vector3(Math.sin(i) * 200, Math.cos(i * 1.7) * 200, Math.sin(i * 0.3) * 200)
      const to = new Vector3(10 + Math.sin(i * 5) * 60, -20 + Math.cos(i * 3) * 60, 30)
      const caster = new Raycaster(from, to.sub(from).normalize())
      const plain = [], chunked = []
      Mesh.prototype.raycast.call(mesh, caster, plain)
      raycastInChunks(mesh, boxes, caster, chunked)
      assert.deepEqual(chunked.map(h => [h.faceIndex, h.distance]), plain.map(h => [h.faceIndex, h.distance]))
      hits += plain.length
    }
    assert.ok(hits > 50, 'some rays hit')
    assert.deepEqual([mesh.geometry.drawRange.start, mesh.geometry.drawRange.count], [0, Infinity], 'all of it is still drawn')
  })
}

test('a ray asks a small part of a big shape', () => {
  const mesh = new Mesh(new PlaneGeometry(100, 100, 100, 100), new MeshBasicMaterial())
  const boxes = chunkBoxes(mesh.geometry)
  const asked = []
  const setDrawRange = mesh.geometry.setDrawRange.bind(mesh.geometry)
  mesh.geometry.setDrawRange = (s, c) => { if (Number.isFinite(c)) asked.push(c); setDrawRange(s, c) }
  raycastInChunks(mesh, boxes, new Raycaster(new Vector3(10.3, -20.3, 300), new Vector3(0, 0, -1)), [])
  assert.ok(asked.reduce((a, b) => a + b, 0) < boxes.length * CHUNK * 3 / 2)
})
