/**
 * DownloadName — a file name the browser keeps (#496).
 *
 * A requirements file is saved under its own `meta.name`, and example names
 * carry an em dash ("… — conflict & …"). Chromium drops a blob download's name
 * that holds such a character and saves it as "download", without `.json` —
 * so the file could not be found or reopened by its type. Keep ASCII letters,
 * digits, `.`, `-`, `_` and fold every other run into one `_`.
 *
 * Pure.
 */

/** The longest base name kept (the timestamp and extension come after it). */
export const MAX_BASE_LENGTH = 80

/**
 * @param {string|null|undefined} name  a human name (any characters)
 * @param {string} fallback  used when nothing printable is left
 * @returns {string} ASCII `[A-Za-z0-9._-]`, no leading/trailing `_`, at most MAX_BASE_LENGTH
 */
export function downloadBaseName(name, fallback) {
  const safe = String(name ?? '')
    .replace(/[^A-Za-z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, MAX_BASE_LENGTH)
    .replace(/_+$/, '')
  return safe || fallback
}
