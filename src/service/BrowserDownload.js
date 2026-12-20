/**
 * BrowserDownload — the one place the app hands a file to the browser (#496).
 *
 * Side-effectful (DOM). The name passes through `downloadBaseName` here, so no
 * caller hands the browser a name a file system refuses (`/`, `:` …). The name
 * keeps every script — a Japanese `meta.name` is saved under that name.
 * `src/service/DownloadName.test.js` asks that no other module assigns an
 * anchor's `download`.
 */
import { downloadBaseName } from './DownloadName.js'

/**
 * @param {Blob} blob
 * @param {string} baseName  a human name; refused signs replaced by `downloadBaseName`
 * @param {string} suffix    appended as is, e.g. "-2026-12-20T09-40-00.ctx.json"
 * @param {string} fallback  base used when nothing of `baseName` is left
 * @returns {string} the file name the browser was given
 */
export function downloadBlob(blob, baseName, suffix, fallback) {
  const filename = `${downloadBaseName(baseName, fallback)}${suffix}`
  const url = URL.createObjectURL(blob)
  const a   = document.createElement('a')
  a.href     = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
  return filename
}
