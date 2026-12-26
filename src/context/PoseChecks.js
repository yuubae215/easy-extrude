/**
 * PoseChecks — the one place that says which checks need an arm's pose, and who judges them
 * (ADR-214). Read by the validator, by the screen when it adds what only it can see, and by
 * the command line, so a kind added here is asked the same way in all three.
 *
 * @module context/PoseChecks
 */

import { isNamedArmPredicate, judgeArmPredicate } from './ArmPreconditions.js'
import { GRIP_PREDICATE_KINDS, judgeGripPredicate } from './GripPreconditions.js'
import { asksWristCamera, judgeWristCamera } from './WristCamera.js'

/**
 * @param {object} predicate
 * @param {object|null|undefined} layout
 * @param {((modelId: string) => import('./ArmPreconditions.js').Arm)|null} armOf
 * @param {{enclosed: Array<{name: string, corners: object[]}>, only: number[]|null}} [more]  as in `judgeArmPredicate`
 * @returns {{blockedBy?: string[], pass?: boolean, violations?: object[], detail?: object}|null}
 *   null = this check needs no arm's pose; its own judge answers it
 */
export function judgeInLayout(predicate, layout, armOf, more) {
  if (GRIP_PREDICATE_KINDS.includes(predicate.kind)) return judgeGripPredicate(predicate, layout, armOf, more)
  if (isNamedArmPredicate(predicate)) return judgeArmPredicate(predicate, layout, armOf, more)
  if (asksWristCamera(predicate, layout)) return judgeWristCamera(predicate, layout, armOf, more)
  return null
}
