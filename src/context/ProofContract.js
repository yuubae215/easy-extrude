/**
 * ProofContract — what is spoken with a proof function (ADR-259, ADR-262): a solid as
 * `@easy-extrude/proof-contract` writes it, and whether what came back is an answer. Pure; it knows no function.
 *
 * @module context/ProofContract
 */

import { quaternionFromBasis } from '../domain/visionCamera.js'

/** The version of `@easy-extrude/proof-contract` that is spoken here. */
export const PROOF_CONTRACT_VERSION = 2

/** The questions that are asked from here, by the names of the contract. */
export const PROOF_QUESTION = Object.freeze({ POSE_IS_CLEAR: 'pose_is_clear', GAP_BETWEEN: 'gap_between' })

/**
 * @typedef {{name: 'gap', value: number, needed: number, unit: 'mm', between: Record<string, string>}} Gap
 *   `between` — `moving` and `standing` of a pose, `one` and `other` of a gap
 * @typedef {{question: string, status: 'pass'|'fail'|'blocked', reason?: string, by: {id: string, version: string}, method: {kind: string, name: string, ref?: string}, numbers: Gap[], assumes: string[], leavesOut: string[]}} ProofAnswer
 */

const vec = (/** @type {number[]} */ [x, y, z]) => ({ x, y, z })

/** A box of `ArmPreconditions` or a link of `armBody`, as a solid of the contract. @param {{center: number[], axes: number[][], half: number[], round?: boolean}} body */
export const solidOf = ({ center, axes, half, round }) => ({
  position: vec(center), rotation: quaternionFromBasis(...axes.map(vec)),
  shape: round ? { kind: 'cylinder', radius: half[0], length: half[2] * 2 } : { kind: 'box', size: vec(half.map(h => h * 2)) },
})

/** Per question: how its two things are called, and whether a gap is as it was asked for. */
const BY_QUESTION = Object.freeze({
  [PROOF_QUESTION.POSE_IS_CLEAR]: Object.freeze({ between: ['moving', 'standing'], enough: n => n.value > n.needed }),
  [PROOF_QUESTION.GAP_BETWEEN]:   Object.freeze({ between: ['one', 'other'], enough: n => n.value >= n.needed }),
})

const isText = x => typeof x === 'string' && x !== ''
const areTexts = x => Array.isArray(x) && x.every(isText)

/**
 * Is it an answer to this question, as `answer.schema.json` has it? By hand, for a schema validator would be loaded by everybody who opens the page.
 * @param {any} a @param {string} question  one of `PROOF_QUESTION`
 * @returns {a is ProofAnswer}
 */
export function isAnswer(a, question) {
  const { between, enough } = BY_QUESTION[question]
  if (a?.contractVersion !== PROOF_CONTRACT_VERSION || a.question !== question) return false
  if (!isText(a.by?.id) || !isText(a.by.version) || !isText(a.method?.name) || !isText(a.method.kind)) return false
  const isGap = n => n?.name === 'gap' && Number.isFinite(n.value) && Number.isFinite(n.needed) && n.unit === 'mm' && between.every(k => isText(n.between?.[k]))
  if (!Array.isArray(a.numbers) || !a.numbers.every(isGap) || !areTexts(a.assumes) || !areTexts(a.leavesOut)) return false
  if (a.status === 'blocked') return isText(a.reason)
  // One gap was asked for, so an answer has it.
  if (question === PROOF_QUESTION.GAP_BETWEEN && a.numbers.length !== 1) return false
  // The numbers have to say the same as the word before them.
  return a.status === 'pass' ? a.numbers.every(enough) : a.status === 'fail' && !a.numbers.every(enough)
}
