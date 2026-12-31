import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fromBase64, toBase64 } from './base64.js'

test('bytes come back as they were, across the pieces and out of a part of a buffer', () => {
  for (const n of [0, 1, 2, 3, 0x2000 - 1, 0x2000, 0x4001]) {
    const bytes = Uint8Array.from({ length: n }, (_, i) => (i * 31) & 255)
    assert.equal(toBase64(bytes), Buffer.from(bytes).toString('base64'))
    assert.deepEqual(fromBase64(toBase64(bytes)), bytes)
  }
  const part = new Float32Array([1, 2, 3, 4]).subarray(1, 3)
  assert.deepEqual([...new Float32Array(fromBase64(toBase64(part)).buffer)], [2, 3])
})
