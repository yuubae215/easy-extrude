/**
 * GraspGhostMath — pure client-side derivations for the stage-1 grasp candidate
 * ghost (ADR-059 §A/§B, PHILOSOPHY #29 "Rigor on the Wire, Play in the Client").
 *
 * Everything here derives *presentation* facts (approach direction, ghost colour,
 * line style, target proximity) from the *wire* facts the contract commits to —
 * the `pose.kind:'endEffector'` cartesian frame and the `score` breakdown. Nothing
 * here is ever demanded back as a new wire field.
 *
 * Pure: no THREE, no DOM, no I/O, input-immutable — loads under bare `node --test`
 * (the `test:context` lane runs without node_modules).
 *
 * @module view/GraspGhostMath
 */
import { easeOutExpo, easeOutQuad } from './MotionMath.js'

/**
 * The capability gate (ADR-059 §A-1): a candidate earns a spatial ghost only when
 * its pose is the typed `endEffector` branch AND the frame passes a shape check —
 * `position` a length-3 number array, `orientation` a length-4 number array.
 * Anything else (opaque, `jointSpace`, malformed) returns null and the UI shows an
 * honest "spatial view unavailable" caption instead (PHILOSOPHY #11 — never
 * fabricate a pose; heuristic interpretation of opaque poses is forbidden).
 *
 * @param {object|null|undefined} pose — `candidate.pose` straight off the wire
 * @returns {{position: number[], orientation: number[]}|null}
 */
export function renderableEndEffectorFrame(pose) {
  if (!pose || typeof pose !== 'object' || pose.kind !== 'endEffector') return null
  const f = pose.frame
  if (!f || typeof f !== 'object') return null
  const p = f.position
  const q = f.orientation
  const allNum = (a, n) => Array.isArray(a) && a.length === n && a.every(v => typeof v === 'number' && Number.isFinite(v))
  if (!allNum(p, 3) || !allNum(q, 4)) return null
  return { position: p, orientation: q }
}

/**
 * Rotate a vector by a quaternion [x, y, z, w] (wire order — the contract's
 * `cartesianFrame.orientation`). Standard v' = q·v·q⁻¹ expansion.
 *
 * @param {number[]} q — [x, y, z, w]
 * @param {number[]} v — [x, y, z]
 * @returns {number[]}
 */
export function quatRotate(q, v) {
  const [qx, qy, qz, qw] = q
  const [vx, vy, vz] = v
  // t = 2 * cross(q.xyz, v)
  const tx = 2 * (qy * vz - qz * vy)
  const ty = 2 * (qz * vx - qx * vz)
  const tz = 2 * (qx * vy - qy * vx)
  // v' = v + qw * t + cross(q.xyz, t)
  return [
    vx + qw * tx + (qy * tz - qz * ty),
    vy + qw * ty + (qz * tx - qx * tz),
    vz + qw * tz + (qx * ty - qy * tx),
  ]
}

/**
 * The approach direction, derived by *convention* (ADR-059 §A-3): the −Z axis of
 * the end-effector frame (gripper TCP convention). This is documented as a
 * convention, not requested as an `approachVector` wire field — if a real solver
 * disagrees, this convention constant is what changes; the contract does not
 * (PHILOSOPHY #29 growth governor).
 *
 * @param {number[]} orientation — frame quaternion [x, y, z, w]
 * @returns {number[]} unit vector pointing from the gripper toward the target
 */
export function approachVector(orientation) {
  return quatRotate(orientation, [0, 0, -1])
}

/**
 * Score → ghost hue (ADR-059 §B-2): totalScore maps low→amber, high→teal.
 * Presentation only — ranking stays owned by the score bars (score-first,
 * ADR-057); the ghost never re-orders anything.
 *
 * @param {number} totalScore — clamped into [0, 1]
 * @returns {number} 0xRRGGBB
 */
export function scoreColor(totalScore) {
  const t = Math.max(0, Math.min(1, Number.isFinite(totalScore) ? totalScore : 0))
  // Lerp amber (0xe0a030) → teal (0x18c0a8) in RGB — monotone, cheap, and the two
  // endpoints match the app's existing warn/ok palette.
  const lerp = (a, b) => Math.round(a + (b - a) * t)
  const r = lerp(0xe0, 0x18), g = lerp(0xa0, 0xc0), b = lerp(0x30, 0xa8)
  return (r << 16) | (g << 8) | b
}

/**
 * Candidate → ghost line style (ADR-059 §B-2, re-read under contract v13 —
 * ADR-172 D5). A returned candidate passed every stage — that is what being in
 * `candidates[]` means — so it is drawn solid. The per-candidate stage booleans
 * this used to read were always true on the wire and are gone. Dashed is kept for
 * a score that is not a returned candidate's (no total score): drawn, but not
 * claimed.
 *
 * @param {{totalScore?: number}|null|undefined} score
 * @returns {'solid'|'dashed'}
 */
export function ghostLineStyle(score) {
  return typeof score?.totalScore === 'number' && Number.isFinite(score.totalScore) ? 'solid' : 'dashed'
}

/**
 * Three-beat reveal timeline for a committed candidate select (ADR-065 Phase 5):
 * beat 1 the approach slide, beat 2 the finger close, beat 3 the score reveal
 * (neutral glyph floods to the score colour + the caption appears). Total
 * 900 ms — under the ~1 s information-delay cap (ADR-065 Consequences §7: the
 * choreography must never make the user wait for the fact; the panel's score
 * bars show the numbers instantly regardless).
 */
export const REVEAL_TIMELINE = Object.freeze({ approachMs: 400, closeMs: 240, scoreMs: 260 })

/**
 * Stage progress of the three-beat reveal at `elapsedMs` since the select.
 * Sequential beats; `approach`/`close` drive position, so they land
 * (`easeOutExpo`); `score` drives a colour ramp, so it fades (`easeOutQuad`).
 *
 * Reduced motion — and any non-finite elapsed (the hover path passes Infinity;
 * a malformed clock must not hide facts, PHILOSOPHY #11) — jumps to the final
 * stage: everything the animation would eventually show is shown immediately.
 *
 * @param {number} elapsedMs — ms since the select landed
 * @param {boolean} [reduced=false] — prefers-reduced-motion (single boundary)
 * @returns {{approach: number, close: number, score: number}} each ∈ [0,1]
 */
export function revealFrame(elapsedMs, reduced = false) {
  if (reduced || !Number.isFinite(elapsedMs)) return { approach: 1, close: 1, score: 1 }
  const { approachMs, closeMs, scoreMs } = REVEAL_TIMELINE
  const seg = (t0, dur) => Math.min(1, Math.max(0, (elapsedMs - t0) / dur))
  // The motion identity's curves by role (docs/motion/identity.md §モーション・アイデンティティ,
  // ADR-158 R2 / DEF-069): position = `land`, colour = `fade`.
  return {
    approach: easeOutExpo(seg(0, approachMs)),
    close:    easeOutExpo(seg(approachMs, closeMs)),
    score:    easeOutQuad(seg(approachMs + closeMs, scoreMs)),
  }
}

/** Neutral glyph colour shown before the score beat floods in (beat 3). */
export const NEUTRAL_GLYPH_COLOR = 0x8a94a0

/**
 * Per-channel linear mix of two 0xRRGGBB colours. t is clamped to [0,1];
 * NaN clamps to 0 (stay on the first colour rather than fabricate one).
 *
 * @param {number} a — 0xRRGGBB
 * @param {number} b — 0xRRGGBB
 * @param {number} t
 * @returns {number} 0xRRGGBB
 */
export function mixHex(a, b, t) {
  const p = Number.isFinite(t) ? Math.min(1, Math.max(0, t)) : 0
  const ch = (shift) => {
    const ca = (a >> shift) & 0xff, cb = (b >> shift) & 0xff
    return Math.round(ca + (cb - ca) * p)
  }
  return (ch(16) << 16) | (ch(8) << 8) | ch(0)
}

/**
 * Nearest-target pick for the grasped-object highlight: index of the centre
 * closest to the TCP position, or null when `centers` is empty or the closest
 * one is farther than `maxDist`. Display-only proximity heuristic (permitted by
 * CODE_CONTRACTS "Centroid Is Validation-Only" for display) — never feeds back
 * into any state-mutating computation.
 *
 * @param {number[]} tcp — [x, y, z]
 * @param {number[][]} centers — candidate target centres, [x, y, z] each
 * @param {number} [maxDist=Infinity]
 * @returns {number|null}
 */
export function nearestTargetIndex(tcp, centers, maxDist = Infinity) {
  let best = null
  let bestD2 = maxDist * maxDist
  for (let i = 0; i < centers.length; i++) {
    const c = centers[i]
    const dx = c[0] - tcp[0], dy = c[1] - tcp[1], dz = c[2] - tcp[2]
    const d2 = dx * dx + dy * dy + dz * dz
    if (d2 <= bestD2) { bestD2 = d2; best = i }
  }
  return best
}
