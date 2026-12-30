import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import occtimportjs from 'occt-import-js'
import { stepFile } from '../step/stepFile.js'
import { missingWords } from '../view/StepImportWords.js'
import {
  FILE_UP, STEP_FAILURE, boundsOfPoints, boundsTurnedUp, mergedMesh, missingFrom, nameFromFile, readStep, turnedUp,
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

test('a file whose solids did not all come out says how many are missing (#623)', () => {
  const id = { x: 0, y: 0, z: 0, w: 1 }
  const post = { name: 'post', center: [0, 0, 0], axis: [0, 0, 1], across: [1, 0, 0], radius: 5, length: 20 }
  const original = readFileSync(new URL('../../fixtures/step/bracket-mm.step', import.meta.url), 'latin1')
  // The bracket stands twice: it is written once in the file, and used by two parts.
  const things = [
    { name: 'two posts', position: [0, 0, 0], rotation: id, bodies: [post, { ...post, center: [50, 0, 0] }] },
    { name: 'a', position: [100, 0, 0], rotation: id, original }, { name: 'b', position: [200, 0, 0], rotation: id, original },
  ]
  const bytes = new Uint8Array(Buffer.from(stepFile('cell', things).text, 'latin1'))
  assert.equal(readStep(occt, bytes).missing, null, 'all four came out')

  const { meshes } = occt.ReadStepFile(bytes, { linearUnit: 'millimeter' })
  assert.equal(meshes.length, 4)
  assert.deepEqual(missingFrom(meshes.slice(1), bytes), { solids: 1, written: 4, faces: 0, memory: false })
  assert.deepEqual(missingFrom([{ ...meshes[0], index: { array: [] } }, ...meshes.slice(1)], bytes), { solids: 1, written: 4, faces: 0, memory: false })
  assert.deepEqual(missingFrom([{ ...meshes[0], brep_faces: [{ first: 0, last: -1 }] }, ...meshes.slice(1)], bytes), { solids: 0, written: 4, faces: 1, memory: false })
  assert.match(missingWords({ solids: 1, written: 4, faces: 1, memory: false }), /^1 of the 4 solids in this file could not be read, and 1 face could not be drawn\./)
  for (const name of ['bracket-mm', 'bracket-m', 'bracket-inch']) assert.equal(read(`${name}.step`).missing, null)
})

test('a solid the reader cannot make is noticed on a real reading, which itself says all went well (#623)', () => {
  const id = { x: 0, y: 0, z: 0, w: 1 }
  const bodies = ['good', 'broken'].map((name, i) => ({ name, center: [i * 50, 0, 0], axis: [0, 0, 1], across: [1, 0, 0], radius: 5, length: 20 }))
  const { text } = stepFile('two', [{ name: 'two', position: [0, 0, 0], rotation: id, bodies }])
  const broken = text.replace(/MANIFOLD_SOLID_BREP\('broken',#\d+\)/, "MANIFOLD_SOLID_BREP('broken',#999999)")
  assert.notEqual(broken, text)
  const answer = readStep(occt, new TextEncoder().encode(broken))
  assert.ok(answer.mesh, 'the reader calls it a success')
  assert.deepEqual(answer.missing, { solids: 1, written: 2, faces: 0, memory: false })
})

test('parts with nothing in them are told apart: out of memory, not read, and nothing there (#623)', () => {
  const triangle = { attributes: { position: { array: [0, 0, 0, 1, 0, 0, 0, 1, 0] } }, index: { array: [0, 1, 2] }, brep_faces: [{ first: 0, last: 0 }] }
  const unread = { attributes: { position: { array: [] } }, index: { array: [] }, brep_faces: [{ first: 0, last: -1 }] }
  const lines = { ...unread, brep_faces: [] }
  const answer = (meshes, heap = 1000) => readStep({ HEAPU8: { length: heap }, ReadStepFile: () => ({ success: true, meshes }) }, new Uint8Array())
  assert.deepEqual(answer([triangle, unread, unread]).missing, { solids: 2, written: 3, faces: 0, memory: false })
  assert.equal(answer([triangle, lines]).missing, null, 'a part of lines only had no surface to begin with')
  assert.match(missingWords(answer([triangle, unread], 2 ** 31).missing), /ran out of memory/)
  assert.equal(answer([unread], 2 ** 31).failure, STEP_FAILURE.MEMORY)
  assert.equal(answer([unread]).failure, STEP_FAILURE.NONE_READ)
  assert.equal(answer([lines]).failure, STEP_FAILURE.EMPTY)
})
