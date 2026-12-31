/**
 * DownloadName — a file name that keeps the name the person gave (#496).
 *
 * A requirements file is saved under its own `meta.name`, which may be in any
 * language ("セル配置案", "… — conflict & …"). Only what a file system refuses
 * is replaced: the separators and reserved signs `/ \ : * ? " < > |` and the
 * control characters, each run as one `_`. Letters and digits of every script,
 * spaces and dashes stay — folding them away would leave a Japanese name as the
 * bare fallback, and the person could no longer tell their files apart by name
 * (PR #516 review; 原則 #11).
 *
 * Leading and trailing spaces, dots and `_` are trimmed (Windows drops a
 * trailing dot or space itself). The length is counted in characters, so a cut
 * never splits a surrogate pair.
 *
 * Pure.
 */

/** The longest base name kept, in characters (the timestamp and extension come after it). */
export const MAX_BASE_LENGTH = 80

// The signs no common file system accepts in a name, and the C0/C1 controls.
const REFUSED = /[/\\:*?"<>|\u0000-\u001f\u007f-\u009f]+/gu
const EDGES   = /^[\s._]+|[\s._]+$/gu

/**
 * @param {string|null|undefined} name  a human name (any characters)
 * @param {string} fallback  used when nothing but refused signs is left
 * @returns {string} the name with refused signs as `_`, edges trimmed, at most MAX_BASE_LENGTH characters
 */
export function downloadBaseName(name, fallback) {
  const kept = String(name ?? '').replace(REFUSED, '_').replace(EDGES, '')
  const safe = Array.from(kept).slice(0, MAX_BASE_LENGTH).join('').replace(EDGES, '')
  return safe || fallback
}

/**
 * The time in a file's name, on the clock of the person who saves it: `2026-12-30T22-27-41`.
 * (`toISOString` is UTC, nine hours behind in Japan — Issue 610.)
 * @param {Date} [now]
 */
export function fileTimestamp(now = new Date()) {
  const two = (n) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}T${two(now.getHours())}-${two(now.getMinutes())}-${two(now.getSeconds())}`
}
