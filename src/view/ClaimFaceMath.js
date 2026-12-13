/**
 * ClaimFaceMath — the frame of the claimed-face cue (ADR-183 D4). Pure.
 *
 * Tier F (Fact, 原則 #30): "this is the relation you just claimed" — the face the
 * subject rests against lights in `infoTone` (a decision landed) and fades. Opacity rises on the
 * `fade` role (outQuad) and leaves on the `exit` role (inCubic), per
 * docs/motion/identity.md; lit within the 300ms response band.
 * Reduced motion: a static lit face, held for the same duration.
 *
 * @module view/ClaimFaceMath
 */
import { DURATION } from '../theme/tokens.js'
import { clamp01, easeOutQuad, easeInCubic } from './MotionMath.js'

/** Total seconds the cue lives. */
export const CLAIM_FACE_TOTAL = DURATION.claimFace / 1000
/** Seconds to full light — inside the response band. */
export const CLAIM_FACE_RISE = 0.09
/** The brightest the face is painted (it lies on a solid face — never opaque). */
export const CLAIM_FACE_PEAK = 0.55

/**
 * @param {number} elapsed  seconds since the claim landed
 * @param {boolean} [reduced]
 * @returns {{done: boolean, opacity: number}}
 */
export function claimFaceFrame(elapsed, reduced = false) {
  const e = Number.isFinite(elapsed) ? Math.max(0, elapsed) : 0
  const done = e >= CLAIM_FACE_TOTAL
  if (reduced) return { done, opacity: done ? 0 : CLAIM_FACE_PEAK * 0.7 }
  if (e < CLAIM_FACE_RISE) return { done, opacity: CLAIM_FACE_PEAK * easeOutQuad(e / CLAIM_FACE_RISE) }
  const p = clamp01((e - CLAIM_FACE_RISE) / (CLAIM_FACE_TOTAL - CLAIM_FACE_RISE))
  return { done, opacity: CLAIM_FACE_PEAK * (1 - easeInCubic(p)) }
}
