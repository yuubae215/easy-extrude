/**
 * stepImport — what a STEP file becomes on its way into the scene (ADR-217).
 *
 * Pure: no THREE, no DOM. The reading itself is `readStep`, which is handed the
 * library, so that the worker and the tests run the same lines.
 *
 * @module domain/stepImport
 */
import { fromBase64, toBase64 } from './base64.js'
import { solidsWritten } from '../step/stepSolids.js'
import { gzipSync, gunzipSync } from 'three/examples/jsm/libs/fflate.module.js'

/** Where one import stands. Only one runs at a time; none is `null` (STATE_TRANSITIONS §STEP import). */
export const STEP_PHASE = Object.freeze({ READING: 'reading', CHECKING: 'checking', FAILED: 'failed' })

/** Why nothing came out of the file. */
export const STEP_FAILURE = Object.freeze({
  UNREADABLE: 'unreadable',
  EMPTY:      'empty',
  NONE_READ:  'none-read',
  MEMORY:     'memory',
  READER:     'reader',
  FILE:       'file',
})

/** The axis of the file that points up. The person says which: it is never guessed from the shape. */
export const FILE_UP = Object.freeze({ Z: 'z', Y: 'y' })

/**
 * Which component of a file point goes to world x, y and z, and with what sign. Both are
 * turns, never mirrors, and x stays.
 */
const TO_WORLD = Object.freeze({
  [FILE_UP.Z]: Object.freeze([[0, 1], [1, 1], [2, 1]]),
  [FILE_UP.Y]: Object.freeze([[0, 1], [2, -1], [1, 1]]),
})

function toWorldOrThrow(up) {
  const axes = TO_WORLD[up]
  if (!axes) throw new Error(`stepImport: undeclared up axis "${up}"`)
  return axes
}

/**
 * Points (or normals) of a file as the world has them, in a new array.
 * @param {Float32Array} xyz  flat triples
 * @param {string} up  a `FILE_UP`
 * @returns {Float32Array}
 */
export function turnedUp(xyz, up) {
  const axes = toWorldOrThrow(up)
  const out = new Float32Array(xyz.length)
  for (let i = 0; i < xyz.length; i += 3) {
    for (let to = 0; to < 3; to++) out[i + to] = axes[to][1] * xyz[i + axes[to][0]]
  }
  return out
}

/** The turn `turnedUp` makes, as a quaternion. @param {string} up  a `FILE_UP` */
export function fileUpTurn(up) {
  toWorldOrThrow(up)
  return up === FILE_UP.Y ? { x: Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 } : { x: 0, y: 0, z: 0, w: 1 }
}

/**
 * The file a shape came from, kept so that it can go out again as it was drawn (ADR-246 D3).
 * @typedef {{up: 'z'|'y', file: string}} StepOriginal  `up` a `FILE_UP`; `file` its bytes, gzip, base64
 */

/** A file's bytes as `StepOriginal.file`. @param {Uint8Array} bytes */
export function keptFile(bytes) {
  return toBase64(gzipSync(bytes, { mtime: 0 }))
}

/** The file as it was, one char per byte. @param {{file: string}} original */
export function originalText({ file }) {
  const bytes = gunzipSync(fromBase64(file))
  let text = ''
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return text
}

/**
 * @typedef {{min: number[], max: number[]}} Bounds  `[x, y, z]`, mm
 * @param {Float32Array} xyz  flat triples, at least one
 * @returns {Bounds}
 */
export function boundsOfPoints(xyz) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < xyz.length; i++) {
    const axis = i % 3
    if (xyz[i] < min[axis]) min[axis] = xyz[i]
    if (xyz[i] > max[axis]) max[axis] = xyz[i]
  }
  return { min, max }
}

/** The file's bounds as the world has them. @param {Bounds} bounds @param {string} up  a `FILE_UP` @returns {Bounds} */
export function boundsTurnedUp({ min, max }, up) {
  const ends = toWorldOrThrow(up).map(([from, sign]) => [sign * min[from], sign * max[from]])
  return { min: ends.map(e => Math.min(...e)), max: ends.map(e => Math.max(...e)) }
}

/**
 * All meshes of a file as one: one file is one thing in the scene.
 *
 * @param {object[]} meshes  as `occt-import-js` returns them
 * @returns {{positions: Float32Array, normals: Float32Array|null, indices: Uint32Array}|null}
 *   null when no mesh has a triangle. Normals are null unless every mesh brings its own.
 */
export function mergedMesh(meshes) {
  const parts = meshes
    .map(m => ({ pos: m.attributes?.position?.array ?? [], nrm: m.attributes?.normal?.array ?? [], idx: m.index?.array ?? [] }))
    .filter(p => p.pos.length > 0 && p.idx.length > 0)
  if (parts.length === 0) return null
  const total = key => parts.reduce((n, p) => n + p[key].length, 0)
  const positions = new Float32Array(total('pos'))
  const normals   = parts.every(p => p.nrm.length === p.pos.length) ? new Float32Array(positions.length) : null
  const indices   = new Uint32Array(total('idx'))
  let at = 0, atIndex = 0
  for (const { pos, nrm, idx } of parts) {
    positions.set(pos, at)
    normals?.set(nrm, at)
    const firstVertex = at / 3
    for (let i = 0; i < idx.length; i++) indices[atIndex + i] = idx[i] + firstVertex
    at += pos.length
    atIndex += idx.length
  }
  return { positions, normals, indices }
}

/**
 * What the file holds and the reader did not bring, or null when nothing is known to be
 * missing. The reader calls such a reading a success (#623).
 * @typedef {{solids: number, written: number, faces: number, memory: boolean}} Missing
 *   `solids` of the `written` ones in the file did not come out; `faces` of the others have no surface;
 *   `memory`: the reader had all the memory it can get
 * @param {object[]} meshes  as `occt-import-js` returns them
 * @param {Uint8Array} bytes
 * @returns {Missing|null}
 */
export function missingFrom(meshes, bytes, memory = false) {
  const drawn = meshes.filter(m => m.index?.array?.length > 0)
  const faces = drawn.reduce((n, m) => n + (m.brep_faces ?? []).filter(f => f.last < f.first).length, 0)
  // A part that has faces and no triangle was there and was not read; one without faces may be only lines.
  const bare = meshes.filter(m => !(m.index?.array?.length > 0) && m.brep_faces?.length > 0).length
  let written = 0
  try { written = solidsWritten(new TextDecoder('latin1').decode(bytes)) } catch { /* a file too long to be one text, or one the reader is more lenient with: nothing is known */ }
  const solids = Math.max(bare, written - drawn.length)
  return solids || faces ? { solids, written: Math.max(written, drawn.length + bare), faces, memory } : null
}

/** The reader's memory grows up to 2 GB; near that, the next part does not fit. */
const MEMORY_FULL = 2 ** 31 * 0.95

/**
 * Read a STEP file. Lengths come out in mm whatever unit the file is written in.
 *
 * @param {{HEAPU8?: Uint8Array, ReadStepFile: (bytes: Uint8Array, params: object|null) => {success: boolean, meshes?: object[]}}} occt
 * @param {Uint8Array} bytes
 * @returns {{mesh: {positions: Float32Array, normals: Float32Array|null, indices: Uint32Array}, missing: Missing|null} | {failure: string}}
 */
export function readStep(occt, bytes) {
  try {
    const result = occt.ReadStepFile(bytes, { linearUnit: 'millimeter' })
    if (!result.success) return { failure: STEP_FAILURE.UNREADABLE }
    // Out of memory, the reader says success and hands back parts with nothing in them (#623).
    const memory = (occt.HEAPU8?.length ?? 0) >= MEMORY_FULL
    const mesh = mergedMesh(result.meshes ?? []), missing = missingFrom(result.meshes ?? [], bytes, memory)
    if (mesh) return { mesh, missing }
    return { failure: memory ? STEP_FAILURE.MEMORY : missing?.solids ? STEP_FAILURE.NONE_READ : STEP_FAILURE.EMPTY }
  } catch (err) {
    const outOfMemory = err instanceof RangeError || /out of memory|alloc|OOM|enlarge memory/i.test(String(err?.message ?? err))
    return { failure: outOfMemory ? STEP_FAILURE.MEMORY : STEP_FAILURE.UNREADABLE }
  }
}

/** The thing's name: the file's, without its ending. @param {string} filename */
export function nameFromFile(filename) {
  return filename.replace(/\.(step|stp)$/i, '').trim() || 'Imported'
}
