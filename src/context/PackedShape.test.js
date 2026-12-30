/** A saved shape is small, and the same shape to the last bit (ADR-244). */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { TorusKnotGeometry } from 'three'
import { packed, unpacked } from './PackedShape.js'

const text = (a) => Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString('base64')
const g = new TorusKnotGeometry(10, 3, 200, 16)
const entry = { type: 'ImportedMesh', id: 'm', name: 'Knot', positions: text(g.attributes.position.array),
  normals: text(g.attributes.normal.array), indices: text(new Uint32Array(g.index.array)), offset: { x: 1, y: 2, z: 3 } }

test('a curved shape takes less than half, and comes back to the last bit', () => {
  const small = packed(entry)
  assert.deepEqual(unpacked(JSON.parse(JSON.stringify(small))), entry)
  assert.ok(JSON.stringify(small).length < JSON.stringify(entry).length / 2, `${JSON.stringify(small).length} of ${JSON.stringify(entry).length}`)
  assert.deepEqual(packed(entry), small, 'saving twice gives the same file')
})

test('a shape without normals, odd numbers and far indices come back too', () => {
  const odd = { ...entry, normals: null, positions: text(new Float32Array([-0, 1e-38, 3.4e38, NaN, 0.1, -0.1])), indices: text(new Uint32Array([0xffffffff, 0, 5, 4, 0x80000000, 1])) }
  assert.deepEqual(unpacked(packed(odd)), odd)
})

test('what is not packed is left alone; what cannot be unpacked says which shape', () => {
  const box = { type: 'Solid', id: 'b' }
  assert.strictEqual(packed(box), box)
  assert.strictEqual(unpacked(entry), entry, 'a file from before')
  assert.throws(() => unpacked({ ...entry, shape: { packing: 'later' } }), /"Knot" is packed in a way this version does not know/)
  assert.throws(() => unpacked({ ...packed(entry), shape: { ...packed(entry).shape, positions: 'AAAA' } }), /"Knot" is damaged/)
})
