/**
 * PackedShape — the triangles of an imported shape, small, as a saved project keeps them
 * (ADR-244). Nothing is rounded: opened, every number is the one that was saved.
 *
 * Zip finds little in floats as they lie. Written one axis at a time, with the bytes of
 * the same rank together, the ones that hardly change sit side by side; an index is
 * written as its step from the one before. The same shape then takes about a quarter.
 *
 * Pure: no DOM, no I/O.
 * @module context/PackedShape
 */
import { gzipSync, gunzipSync } from 'three/examples/jsm/libs/fflate.module.js'

/** How the bytes are laid out. A reader that does not know the word refuses the file. */
export const PACKING = 'axes-ranks-gzip'

const BUFFERS = Object.freeze(['positions', 'normals', 'indices'])

function toBase64(bytes) {
  let text = ''
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(text)
}

const fromBase64 = (text) => Uint8Array.from(atob(text), c => c.charCodeAt(0))

/** Four-byte numbers → their first bytes, then their second bytes, and so on; `back` undoes it. */
function byRank(bytes, back = false) {
  const n = bytes.length / 4, out = new Uint8Array(bytes.length)
  for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) {
    if (back) out[i * 4 + k] = bytes[k * n + i]
    else out[k * n + i] = bytes[i * 4 + k]
  }
  return out
}

/** x y z x y z … → all x, all y, all z. The words are moved as they are, never read as numbers. */
function byAxis(words, back = false) {
  const n = words.length / 3, out = new Uint32Array(words.length)
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) {
    if (back) out[i * 3 + k] = words[k * n + i]
    else out[k * n + i] = words[i * 3 + k]
  }
  return out
}

/** Each index as its step from the one before, small either way it goes. */
function bySteps(words) {
  let last = 0
  return words.map(v => { const d = (v - last) | 0; last = v; return (d << 1) ^ (d >> 31) })
}
function fromSteps(words) {
  let last = 0
  return words.map(z => (last = (last + ((z >>> 1) ^ -(z & 1))) >>> 0))
}

const wordsOf = (bytes) => new Uint32Array(bytes.buffer, 0, bytes.length / 4)
const bytesOf = (words) => new Uint8Array(words.buffer)

/** An `ImportedMesh` entry of a scene file, with its three buffers packed. Any other entry comes back as it is. */
export function packed(entry) {
  if (entry.type !== 'ImportedMesh' || !entry.positions) return entry
  const { positions, normals, indices, ...rest } = entry
  const pack = (name, text) => {
    if (!text) return null
    const words = wordsOf(fromBase64(text))
    // `mtime`: saving the same shape twice gives the same file.
    return toBase64(gzipSync(byRank(bytesOf(name === 'indices' ? bySteps(words) : byAxis(words))), { mtime: 0 }))
  }
  return { ...rest, shape: { packing: PACKING, positions: pack('positions', positions), normals: pack('normals', normals), indices: pack('indices', indices) } }
}

/** The entry `packed` was given. @throws {Error} on a packing it does not know, or bytes that are damaged */
export function unpacked(entry) {
  if (entry?.type !== 'ImportedMesh' || entry.shape === undefined) return entry
  const { shape, ...rest } = entry
  if (shape?.packing !== PACKING) throw new Error(`the shape of "${entry.name}" is packed in a way this version does not know ("${shape?.packing}")`)
  const out = { ...rest }
  for (const name of BUFFERS) {
    if (shape[name] == null) { out[name] = null; continue }
    let words
    try { words = wordsOf(byRank(gunzipSync(fromBase64(shape[name])), true)) } catch {
      throw new Error(`the shape of "${entry.name}" is damaged`)
    }
    out[name] = toBase64(bytesOf(name === 'indices' ? fromSteps(words) : byAxis(words, true)))
  }
  return out
}
