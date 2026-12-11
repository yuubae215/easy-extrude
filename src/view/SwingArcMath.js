/**
 * SwingArcMath — the swing a transfer makes, as a picture on the base's plane
 * (ADR-178 S3b).
 *
 * Tier F (原則 #30 — declared before the code, owner 2026-12-11 Q1): the arc
 * says the one fact the throughput estimate read — the angle the base turns
 * through from the `from` end to the `to` end. It is drawn from `swingOf`, the
 * same function the estimate reads, so the arc and the number can never be two
 * angles (§1.1). Where the estimate has no angle (an end on the base's axis, an
 * end that is gone), there is no arc — never a default one (原則 #31).
 *
 * The picture, in the base frame's XY plane (z = 0 — the plane the base turns
 * in), mapped to world by the base pose:
 *
 *   - two spokes from the axis to each end's radius, at each end's azimuth —
 *     so a big difference of radii (where the azimuth stops being J1's swing,
 *     ADR-178 D3) is visible as two spokes of different length;
 *   - an arc at r_arc = ARC_RADIUS_FRACTION · min(r_from, r_to), from the
 *     `from` azimuth through the signed sweep (the short way round);
 *   - a caption "swing N°" just outside the arc's middle.
 *
 * It appears and goes with the selection's cue (`SELECTION_CUE` — the arc is
 * shown while its robot is selected, Q2), so it adds no new duration and no
 * new curve; reduced motion lands on the target at once (the cue's rule).
 *
 * Pure and THREE-free (bare `node --test`).
 */
import { swingOf } from '../domain/throughputEstimate.js'
import { SELECTION_CUE } from './CueFollowMath.js'

/** The arc's radius as a share of the nearer end's radius (inside both spokes). */
export const ARC_RADIUS_FRACTION = 0.45
/** Arc segments per 180° (a polyline; at least 2 for any non-zero sweep). */
export const ARC_SEGMENTS_PER_HALF_TURN = 48
/** How far the caption sits outside the arc, as a share of the arc's radius. */
export const CAPTION_OUTSET = 0.18
/** The cue the arc rides — the selection's, because the arc shows with it (Q2). */
export const SWING_ARC_CUE = SELECTION_CUE

/** Rotate `v` by unit quaternion `q` (base axes → world axes). */
function rotate(q, v) {
  const x = q.x, y = q.y, z = q.z, w = q.w
  const tx = 2 * (y * v.z - z * v.y)
  const ty = 2 * (z * v.x - x * v.z)
  const tz = 2 * (x * v.y - y * v.x)
  return {
    x: v.x + w * tx + (y * tz - z * ty),
    y: v.y + w * ty + (z * tx - x * tz),
    z: v.z + w * tz + (x * ty - y * tx),
  }
}

/**
 * @param {{position: {x:number,y:number,z:number}, quaternion?: {x:number,y:number,z:number,w:number}|null}} basePose
 * @param {{x:number,y:number,z:number}|null} from  world position of the `from` end (null = gone)
 * @param {{x:number,y:number,z:number}|null} to    world position of the `to` end (null = gone)
 * @returns {null|Readonly<{
 *   swingDeg: number, sweepDeg: number, caption: string,
 *   center: number[], arc: number[][], spokes: number[][][], captionAt: number[],
 * }>} world points as [x, y, z]; null when the estimate has no angle either
 */
export function swingArcPicture(basePose, from, to) {
  if (!basePose || !from || !to) return null
  const s = swingOf(basePose, from, to)
  if (s === null) return null
  const q = basePose.quaternion ?? { x: 0, y: 0, z: 0, w: 1 }
  const o = basePose.position
  const world = (lx, ly) => {
    const v = rotate(q, { x: lx, y: ly, z: 0 })
    return [o.x + v.x, o.y + v.y, o.z + v.z]
  }
  const rad = Math.PI / 180
  const a0 = s.fromAzimuthDeg * rad
  const sweep = s.sweepDeg * rad
  const a1 = a0 + sweep
  const r = ARC_RADIUS_FRACTION * Math.min(s.fromRadius, s.toRadius)
  const n = Math.max(2, Math.ceil(Math.abs(s.sweepDeg) / 180 * ARC_SEGMENTS_PER_HALF_TURN))
  const arc = []
  for (let i = 0; i <= n; i++) {
    const a = a0 + sweep * (i / n)
    arc.push(world(r * Math.cos(a), r * Math.sin(a)))
  }
  const mid = a0 + sweep / 2
  const rc = r * (1 + CAPTION_OUTSET)
  const swingDeg = Math.abs(s.sweepDeg)
  return Object.freeze({
    swingDeg,
    sweepDeg: s.sweepDeg,
    caption: `swing ${Math.round(swingDeg)}°`,
    center: world(0, 0),
    arc,
    spokes: [
      [world(0, 0), world(s.fromRadius * Math.cos(a0), s.fromRadius * Math.sin(a0))],
      [world(0, 0), world(s.toRadius * Math.cos(a1), s.toRadius * Math.sin(a1))],
    ],
    captionAt: world(rc * Math.cos(mid), rc * Math.sin(mid)),
  })
}

/**
 * A short string that changes exactly when the picture would — what the
 * per-frame reader compares before it redraws anything (so a drag that does
 * not move an end redraws nothing). Rounded to 1e-3 of the length unit.
 * @param {ReturnType<typeof swingArcPicture>} pic
 */
export function swingArcSignature(pic) {
  if (!pic) return '-'
  const f = (p) => p.map(v => Math.round(v * 1000)).join(',')
  return `${f(pic.center)}|${f(pic.arc[0])}|${f(pic.arc[pic.arc.length - 1])}|${f(pic.spokes[0][1])}|${f(pic.spokes[1][1])}|${pic.arc.length}`
}
