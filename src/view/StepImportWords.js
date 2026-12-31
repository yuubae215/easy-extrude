/**
 * StepImportWords — what the import bar says (ADR-217). Pure.
 * @module view/StepImportWords
 */
import { STEP_FAILURE, STEP_PHASE } from '../domain/stepImport.js'

const FAILURE_WORDS = Object.freeze({
  [STEP_FAILURE.UNREADABLE]: 'This file could not be read as STEP. It may be another kind of file, or damaged.',
  [STEP_FAILURE.EMPTY]:      'This file was read, but there is no solid or surface in it.',
  [STEP_FAILURE.NONE_READ]:  'There are solids in this file, but none of them could be read. Saved from the CAD program again, in fewer parts, it may open.',
  [STEP_FAILURE.MEMORY]:     'This file needs more memory than this device could give. A computer may open it, or a file with fewer parts.',
  [STEP_FAILURE.READER]:     'The STEP reader could not be loaded. Check the connection and try again.',
  [STEP_FAILURE.FILE]:       'This file could not be opened on this device.',
})

/** @param {string} failure  a `STEP_FAILURE` */
export function failureWords(failure) {
  const words = FAILURE_WORDS[failure]
  if (!words) throw new Error(`StepImportWords: undeclared failure "${failure}"`)
  return words
}

/** Whole millimetres, one decimal under 10. */
const length = mm => String(mm < 10 ? Math.round(mm * 10) / 10 : Math.round(mm))

/** @param {number[]} size  `[x, y, z]` in world axes, mm */
export function sizeWords([x, y, z]) {
  return `${length(z)} mm high, ${length(x)} × ${length(y)} mm across`
}

/**
 * What did not come out of the file, said before it is imported (#623).
 * @param {import('../domain/stepImport.js').Missing} missing
 */
export function missingWords({ solids, written, faces, memory }) {
  const count = (/** @type {number} */ n, /** @type {string} */ one) => `${n} ${one}${n === 1 ? '' : 's'}`
  const what = [
    ...(solids ? [`${solids} of the ${written} solids in this file could not be read`] : []),
    ...(faces ? [`${count(faces, 'face')} could not be drawn`] : []),
  ].join(', and ')
  const why = memory ? 'This device ran out of memory for it.' : 'What you see is not the whole file.'
  return `${what}. ${why} A file with fewer parts, or a computer with more memory, may bring the rest.`
}

/** What Import STEP says when it is pressed while a file is in the way (#624). @param {{phase: string, filename: string}} job */
export function busyWords({ phase, filename }) {
  return phase === STEP_PHASE.READING ? `Still reading ${filename}. Wait for it, or press Cancel to choose another file.`
    : `${filename} waits below: import it or cancel it first.`
}
