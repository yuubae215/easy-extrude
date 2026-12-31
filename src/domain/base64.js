/**
 * base64 — bytes as text and back. The browser's own does a big imported shape at once;
 * what stands in for it where there is none held the screen for seconds when saving (#624).
 *
 * Pure: no DOM, no I/O.
 * @module domain/base64
 */

const PIECE = 0x2000

/** @param {ArrayBufferView} view @returns {string} */
export function toBase64(view) {
  const bytes = /** @type {any} */ (new Uint8Array(view.buffer, view.byteOffset, view.byteLength))
  if (bytes.toBase64) return bytes.toBase64()
  const texts = []
  for (let i = 0; i < bytes.length; i += PIECE) texts.push(String.fromCharCode.apply(null, bytes.subarray(i, i + PIECE)))
  return btoa(texts.join(''))
}

/** @param {string} text @returns {Uint8Array} */
export function fromBase64(text) {
  const native = /** @type {any} */ (Uint8Array).fromBase64
  if (native) return native.call(Uint8Array, text)
  const chars = atob(text), bytes = new Uint8Array(chars.length)
  for (let i = 0; i < chars.length; i++) bytes[i] = chars.charCodeAt(i)
  return bytes
}
