/**
 * NotOpenedWords — why a project file was not opened, and what to do about it (Issue 614). Pure.
 *
 * The checks of a file speak to whoever writes one by hand (`version must be one of …`).
 * Somebody who opens a file needs the next step first; the first thing found is said after it.
 */
import { SUPPORTED_VERSIONS } from '../context/ContextDslSchema.js'
import { toastReason } from './ToastReason.js'

/**
 * @param {object|null} doc  what was read from the file
 * @param {unknown} err      what stopped it; `errors` holds what the checks of the file found
 * @returns {string}
 */
export function notOpenedWords(doc, err) {
  const version = doc?.version
  if (!SUPPORTED_VERSIONS.includes(version)) {
    return typeof version === 'string' && version.startsWith('context/')
      ? `This project was saved by a newer version of the app (${version}). Reload the page to get the newest one, then open the file again.`
      : 'This file is not a project, so it was not opened. A saved project ends in .ctx.json. A model alone goes in with Open ▾ → Import a model.'
  }
  const errors = /** @type {{errors?: string[]}} */ (err)?.errors ?? []
  if (errors.length === 0) return `The project was not opened: ${toastReason(err)}`
  const first = toastReason(errors[0])
  return `The project was not opened: ${errors.length === 1 ? 'one thing' : `${errors.length} things`} in the file ${errors.length === 1 ? 'does' : 'do'} not fit together. `
    + `${errors.length === 1 ? 'It is' : 'The first is'}: ${first}. Correct it in the file, or open an earlier save.`
}
