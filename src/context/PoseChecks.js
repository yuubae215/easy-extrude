/**
 * PoseChecks — the one place that says which checks need an arm's pose, and who judges them
 * (ADR-214). Read by the validator, by the screen when it adds what only it can see, and by
 * the command line, so a kind added here is asked the same way in all three.
 *
 * @module context/PoseChecks
 */

import { isNamedArmPredicate, judgeArmPredicate } from './ArmPreconditions.js'
import { GRIP_PREDICATE_KINDS, judgeHolds } from './GripPreconditions.js'
import { judgeCarry } from './CarryPreconditions.js'
import { judgeStaysHeld } from './CycleLoad.js'
import { judgeJointsKeepUp } from './JointsKeepUp.js'
import { asksWristCamera, judgeWristCamera } from './WristCamera.js'
import { SENSING_PREDICATE_KINDS, resolveSensingOperands } from './SensingPreconditions.js'
import { isAddedCheck, judgeAdded } from './AddedChecks.js'
import { evaluatePredicate } from './PredicateEngine.js'
import { ON_THE_WAY, undecidedVariableIn } from './LayoutReferences.js'

/** A check on the way of a carrying, answered on that carrying's answer. */
const judgeOnTheWay = (/** @type {any} */ predicate, layout, armOf, /** @type {import('./ManyTrial.js').Answer|null} */ carried) =>
  (predicate.kind === 'stays_held' ? judgeStaysHeld : judgeJointsKeepUp)(predicate, layout, armOf, carried)

/** Does a check need an arm's pose? @param {object} predicate @param {object|null|undefined} layout  resolved or not */
export const needsAnArm = (predicate, layout) =>
  GRIP_PREDICATE_KINDS.includes(predicate.kind) || isNamedArmPredicate(predicate) || asksWristCamera(predicate, layout)

/**
 * @param {object} predicate
 * @param {object|null|undefined} layout
 * @param {((modelId: string) => import('./ArmPreconditions.js').Arm)|null} armOf
 * @param {{enclosed: Array<{name: string, corners: object[]}>, only: number[]|null}} [more]  as in `judgeArmPredicate`
 * @returns {{blockedBy?: string[], waitsForYes?: boolean, pass?: boolean, violations?: object[], detail?: object}|null}
 *   null = this check needs no arm's pose; its own judge answers it
 */
export function judgeInLayout(predicate, layout, armOf, more) {
  if (ON_THE_WAY.includes(predicate.kind)) return judgeOnTheWay(predicate, layout, armOf, predicate.carry ? answerCheck(predicate.carry, layout, armOf) : null)
  if (predicate.kind === 'can_carry') return judgeCarry(predicate, layout, armOf, more)
  if (GRIP_PREDICATE_KINDS.includes(predicate.kind)) return judgeHolds(predicate, layout, armOf, more)
  if (isNamedArmPredicate(predicate)) return judgeArmPredicate(predicate, layout, armOf, more)
  if (asksWristCamera(predicate, layout)) return judgeWristCamera(predicate, layout, armOf, more)
  return null
}

/**
 * One check's answer, whoever its judge is. Read by the validator for the document, and by
 * the trials for the document with other values in it, so that both say the same.
 * @param {object} predicate  its numbers resolved (`predicateForChecks`)
 * @param {object|null|undefined} layout  `layoutForChecks(doc)`
 * @param {((modelId: string) => import('./ArmPreconditions.js').Arm)|null} armOf
 * @param {import('./ManyTrial.js').Answer|null} [carried]  for a check `ON_THE_WAY`: the answer to its `can_carry`, where it is known already
 * @returns {import('../types/one-of').OneOf<{status: 'pass'|'fail', violations: object[], detail?: object}|{status: 'blocked', needs: string[], waitsForYes?: true}>}
 * @throws {Error} `MalformedPredicate` / `MalformedSensingPredicate`
 */
export function answerCheck(predicate, layout, armOf, carried = null) {
  const variable = undecidedVariableIn(predicate)
  if (variable) return { status: 'blocked', needs: [`the value of ${variable}, which this check asks with, and nobody has decided it`] }
  /** @type {ReturnType<typeof judgeInLayout>} */
  const posed = ON_THE_WAY.includes(predicate.kind) && carried ? judgeOnTheWay(predicate, layout, armOf, carried) : isAddedCheck(predicate) ? judgeAdded(predicate, layout) : judgeInLayout(predicate, layout, armOf)
  if (posed?.blockedBy) return { status: 'blocked', needs: posed.blockedBy, ...(posed.waitsForYes ? { waitsForYes: true } : {}) }
  let asked = predicate
  if (!posed && SENSING_PREDICATE_KINDS.includes(predicate.kind)) {
    const { blockedBy, operands } = resolveSensingOperands(predicate, layout)
    if (blockedBy) return { status: 'blocked', needs: blockedBy }
    asked = { ...predicate, resolved: operands }
  }
  const { pass, violations, detail } = posed ?? evaluatePredicate(asked)
  return { status: pass ? 'pass' : 'fail', violations, ...(detail ? { detail } : {}) }
}
