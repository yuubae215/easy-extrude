/**
 * AddedChecks — the checks that a proof function answers (ADR-262). The document names the things, the number and
 * the function; here they become a question of the contract, and the answer becomes an answer of a check.
 * A function that is missing, broken or silent gives "cannot tell", never a yes and never a no.
 *
 * @module context/AddedChecks
 */

import { bodiesOf } from './ArmPreconditions.js'
import { MalformedSensingPredicate, readTarget } from './SensingPreconditions.js'
import { askProof } from './ProofFunctions.js'
import { isAnswer, PROOF_CONTRACT_VERSION, PROOF_QUESTION, solidOf } from './ProofContract.js'

/** Per kind: who is asked when it is added here. The version is the one it was first asked of; a newer one answers too, and says so. */
export const ADDED_CHECKS = Object.freeze({
  gap_between: Object.freeze({ by: Object.freeze({ id: '@easy-extrude/proof-rapier', version: '0.2.0' }) }),
})

export const isAddedCheck = (/** @type {{kind: string}} */ { kind }) => Object.hasOwn(ADDED_CHECKS, kind)

/**
 * @param {any} p  `gap_between`: `{target, other, gap, by}`, the number resolved
 * @param {object|null|undefined} layout  `layoutForChecks(doc)`
 * @returns {import('../types/one-of').OneOf<{blockedBy: string[]}|{pass: boolean, violations: object[], detail: AddedDetail}>}
 * @throws {MalformedSensingPredicate}
 *
 * @typedef {{gap: number, needed: number, by: {id: string, version: string}, method: {name: string}, assumes: string[], leavesOut: string[]}} AddedDetail
 */
export function judgeAdded(p, layout) {
  const { kind, target, other, gap, by } = p
  if (typeof by?.id !== 'string' || typeof by.version !== 'string') throw new MalformedSensingPredicate(`${kind}: by must name the function that answers it ({id, version})`)
  if (gap != null && !(gap > 0)) throw new MalformedSensingPredicate(`${kind}: gap must be a number above 0 (got ${gap})`)
  const entities = (layout?.entities ?? []).filter(Boolean), byRef = new Map(entities.map(e => [e.ref, e]))
  const ends = [target, other].map(ref => readTarget(byRef, ref, kind))
  if (target === other) throw new MalformedSensingPredicate(`${kind}: target and other are the same thing, "${target}"`)
  const things = [target, other].map((ref, i) => (ends[i].blocked ? { blockedBy: [ends[i].blocked] } : thingOf(byRef.get(ref), ends[i].target)))
  const blockedBy = [...(gap == null ? ['how much room there has to be between them (mm)'] : []), ...things.flatMap(t => t.blockedBy ?? [])]
  if (blockedBy.length) return { blockedBy }
  const { reply, lacks } = askProof(by.id, { contractVersion: PROOF_CONTRACT_VERSION, question: PROOF_QUESTION.GAP_BETWEEN, unit: 'mm', one: things[0].thing, other: things[1].thing, needed: gap })
  if (lacks !== undefined) return { blockedBy: [lacks] }
  if (!isAnswer(reply, PROOF_QUESTION.GAP_BETWEEN)) return { blockedBy: [`an answer from the tool “${by.id}”: what came back is not one`] }
  if (reply.status === 'blocked') return { blockedBy: [/** @type {string} */ (reply.reason)] }
  const [{ value }] = reply.numbers, pass = reply.status === 'pass'
  return {
    pass, violations: pass ? [] : [{ kind: 'too_near', gap: value, needed: gap }],
    detail: { gap: value, needed: gap, by: reply.by, method: reply.method, assumes: reply.assumes, leavesOut: reply.leavesOut },
  }
}

/** One thing of the layout as the solids it is made of: a tray is its floor and its walls. */
function thingOf(entity, { ref }) {
  const { obstacles, blockedBy } = bodiesOf([entity], null)
  return blockedBy.length ? { blockedBy } : { thing: { name: ref, solids: obstacles.map(o => solidOf(o.box)) } }
}
