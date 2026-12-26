import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import occtimportjs from 'occt-import-js'
import {
  FILE_UP, STEP_FAILURE, boundsOfPoints, boundsTurnedUp, mergedMesh, nameFromFile, readStep, turnedUp,
} from './stepImport.js'

const occt = await occtimportjs({ print: () => {}, printErr: () => {} })
const read = name => readStep(occt, new Uint8Array(readFileSync(new URL(`../../fixtures/step/${name}`, import.meta.url))))
const near = (got, want, what) => got.forEach((v, i) => assert.ok(Math.abs(v - want[i]) < 1e-3, `${what}: ${got} is not ${want}`))

/** Volume by the divergence theorem: positive when every triangle faces outwards, negative for a mirrored shape. */
function volume({ positions: p, indices }) {
  let six = 0
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map(k => p.slice(indices[i + k] * 3, indices[i + k] * 3 + 3))
    six += a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0])
  }
  return six / 6
}
/** Where the bracket's post stands: the middle of every point above the plate, along the axis that points up. */
function postAt(positions) {
  const top = boundsOfPoints(positions).max[2]
  const high = []
  for (let i = 0; i < positions.length; i += 3) if (positions[i + 2] > top - 1e-3) high.push(...positions.slice(i, i + 3))
  const { min, max } = boundsOfPoints(high)
  return min.map((v, i) => (v + max[i]) / 2)
}

test('the same bracket written in mm, m and inches comes out the same size, in mm', () => {
  for (const unit of ['mm', 'm', 'inch']) {
    const { mesh } = read(`bracket-${unit}.step`)
    const { min, max } = boundsOfPoints(mesh.positions)
    near(min, [0, 0, 0], unit)
    near(max, [60, 40, 30], unit)
  }
})

test('either axis can be up: a turn, never a mirror (the bracket differs left from right)', () => {
  const { mesh } = read('bracket-mm.step')
  const solid = 60 * 40 * 10 + 10 * 25 * 20
  assert.ok(Math.abs(volume(mesh) - solid) < 1)
  near(postAt(turnedUp(mesh.positions, FILE_UP.Z)), [5, 12.5, 30], 'Z up')

  const lying = turnedUp(mesh.positions, FILE_UP.Y)
  assert.ok(Math.abs(volume({ ...mesh, positions: lying }) - solid) < 1, 'still faces outwards')
  near(boundsOfPoints(lying).min, [0, -30, 0], 'Y up')
  near(boundsOfPoints(lying).max, [60, 0, 40], 'Y up')
})

test('the bounds shown while checking are those of the shape that goes in', () => {
  const { mesh } = read('bracket-mm.step')
  for (const up of Object.values(FILE_UP)) {
    const shown = boundsTurnedUp(boundsOfPoints(mesh.positions), up), real = boundsOfPoints(turnedUp(mesh.positions, up))
    near(shown.min, real.min, up)
    near(shown.max, real.max, up)
  }
  assert.throws(() => turnedUp(mesh.positions, 'x'), /undeclared up axis/)
})

test('a file that gives no shape says why', () => {
  const bytes = text => new TextEncoder().encode(text)
  assert.deepEqual(readStep(occt, bytes('hello')), { failure: STEP_FAILURE.UNREADABLE })
  assert.deepEqual(readStep(occt, new Uint8Array(0)), { failure: STEP_FAILURE.UNREADABLE })
  const half = readFileSync(new URL('../../fixtures/step/bracket-mm.step', import.meta.url)).subarray(0, 5000)
  assert.ok(Object.values(STEP_FAILURE).includes(readStep(occt, new Uint8Array(half)).failure))

  const saying = answer => ({ ReadStepFile: answer })
  assert.deepEqual(readStep(saying(() => ({ success: true, meshes: [] })), bytes('')), { failure: STEP_FAILURE.EMPTY })
  for (const err of [new RangeError('Array buffer allocation failed'), new Error('Aborted(OOM)'), new Error('Cannot enlarge memory')]) {
    assert.deepEqual(readStep(saying(() => { throw err }), bytes('')), { failure: STEP_FAILURE.MEMORY })
  }
  assert.deepEqual(readStep(saying(() => { throw new Error('null function') }), bytes('')), { failure: STEP_FAILURE.UNREADABLE })
})

test('several parts become one mesh; normals only when every part brings them', () => {
  const part = (x, nrm) => ({
    attributes: { position: { array: [x, 0, 0, x, 1, 0, x, 0, 1] }, ...(nrm ? { normal: { array: [1, 0, 0, 1, 0, 0, 1, 0, 0] } } : {}) },
    index: { array: [0, 1, 2] },
  })
  const both = mergedMesh([part(0, true), part(5, true)])
  assert.deepEqual([...both.indices], [0, 1, 2, 3, 4, 5])
  assert.equal(both.positions[9], 5)
  assert.equal(both.normals.length, 18)
  assert.equal(mergedMesh([part(0, true), part(5, false)]).normals, null)
  assert.equal(mergedMesh([]), null)
})

test('the thing is named after the file', () => {
  assert.equal(nameFromFile('hand v2.STEP'), 'hand v2')
  assert.equal(nameFromFile('a.b.stp'), 'a.b')
  assert.equal(nameFromFile('.stp'), 'Imported')
})
