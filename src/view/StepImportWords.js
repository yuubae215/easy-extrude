/**
 * StepImportWords — what the import bar says (ADR-217). Pure.
 * @module view/StepImportWords
 */
import { STEP_FAILURE } from '../domain/stepImport.js'

const FAILURE_WORDS = Object.freeze({
  [STEP_FAILURE.UNREADABLE]: 'This file could not be read as STEP. It may be another kind of file, or damaged.',
  [STEP_FAILURE.EMPTY]:      'This file was read, but there is no solid or surface in it.',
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
