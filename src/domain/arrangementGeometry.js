/**
 * arrangementGeometry (domain) — the STATE of a relation: what the layout itself
 * says about two bodies (ADR-168 D4 — 「state は対象の主張」).
 *
 * Derived, never stored: storing it would be a second copy of the poses (§1.1).
 * Pure and THREE-free (runs under bare `node --test`). Closed-form geometry only
 * — the interval of a box's corners on three axes and the sign of a coordinate
 * (CLAUDE.md §AI 向けガード axis 3). It decides no cost: how badly a relation is
 * broken is a graded quantity and belongs to `core/` (ADR-146 axis 1).
 *
 * ## The three readings (frames of reference — ADR-168 力学 3)
 *
 *   contact   touching | apart | overlapping, read in the PARTNER's body frame.
 *   face      when touching: which side of the partner's touched surface the
 *             subject is on, as the partner's local face word (ADR-152 `+x … -z`).
 *             A surface's word is the direction FROM it TO the subject, so the
 *             top of a workbench and the inner floor of a bin both say `+z` — the
 *             subject rests on the +z side of both. (Inside vs outside a cavity is
 *             a separate fact that has no word yet — docs/SPATIAL_RELATION_MODEL.md.)
 *   face side when apart: which of the partner's faces look toward the subject
 *             (the subject lies past the face's plane),
 *             in the partner's own frame (intrinsic — "on its +x side, at a
 *             distance"). The same face words as touching (ADR-168 改訂 2026-10-25).
 *   vertical  when apart: above | below in the WORLD (gravity, +Z), or null.
 *   relative  when apart: front | back | left | right as seen by a declared
 *             viewer (domain/viewerFrame.js), by the bodies' centres.
 *
 * ## Approximation, said not hidden
 *
 * A rotated subject is read through the bounding interval of its 8 corners in
 * the partner's frame. That interval contains the body, so the reading is
 * conservative toward `touching` near an edge: a corner gap smaller than the
 * box's own tilt may read as touching. Exact box-box distance is a search
 * (GJK), which this module does not do.
 *
 * Units: the scene's (mm — ADR-136).
 *
 * @module domain/arrangementGeometry
 */
import { rotateVec3 } from './rotateVec3.js'
import { isContainer, shellParts } from './hollowBody.js'

/**
 * Two surfaces this close (mm) are touching. The ONE contact tolerance of the
 * relation vocabulary (ADR-168 D1). Declared in mm on purpose: the older
 * `SemanticInferencer.CONTACT_THRESHOLD` (0.15 "units") predates the mm world
 * (ADR-136) and moves onto this constant in ADR-168 S2.
 */
export const CONTACT_TOLERANCE_MM = 1

/**
 * Two positions closer than this (mm) along an axis are neither in front nor
 * behind, neither left nor right, neither above nor below. A dead band, so a
 * relation does not flip sign on a rounding error.
 */
export const DIRECTION_DEADBAND_MM = 1

/** Observed contact values. `overlapping` is observable but not declarable. */
export const OBSERVED_CONTACT = Object.freeze({
  TOUCHING:    'touching',
  APART:       'apart',
  OVERLAPPING: 'overlapping',
})

const IDENTITY = Object.freeze({ x: 0, y: 0, z: 0, w: 1 })
const AXES = Object.freeze(['x', 'y', 'z'])

/**
 * @typedef {{x:number,y:number,z:number}} Vec3
 * @typedef {{x:number,y:number,z:number,w:number}} Quat
 * @typedef {{center: Vec3, size: Vec3, rotation?: Quat, inner?: Vec3|null}} Body
 *          A box body: centre and full size in mm, orientation, and (for a
 *          container — ADR-155) its cavity size.
 * @typedef {{position: Vec3, rotation?: Quat}} Viewer
 */

const conj = (q) => ({ x: -q.x, y: -q.y, z: -q.z, w: q.w })
const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z })

/** The 8 world corners of a body. */
export function worldCorners(body) {
  const q = body.rotation ?? IDENTITY
  const corners = []
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
    const local = { x: sx * body.size.x / 2, y: sy * body.size.y / 2, z: sz * body.size.z / 2 }
    const r = rotateVec3(local, q)
    corners.push({ x: body.center.x + r.x, y: body.center.y + r.y, z: body.center.z + r.z })
  }
  return corners
}

/** Per-axis [min, max] of a set of points. */
function intervals(points) {
  const out = {}
  for (const a of AXES) {
    let lo = Infinity, hi = -Infinity
    for (const p of points) { lo = Math.min(lo, p[a]); hi = Math.max(hi, p[a]) }
    out[a] = { min: lo, max: hi }
  }
  return out
}

/**
 * The boxes a partner is made of, in its own body frame: one box for a solid,
 * the floor and four walls for a container (derived by `hollowBody.shellParts`
 * — the same shell the mesh draws and the solver judges, §1.1).
 */
function partnerParts(partner) {
  if (isContainer({ innerDimensions: partner.inner })) {
    return shellParts(partner.size, partner.inner).map(p => ({ center: p.center, half: p.half }))
  }
  return [{ center: { x: 0, y: 0, z: 0 },
            half: { x: partner.size.x / 2, y: partner.size.y / 2, z: partner.size.z / 2 } }]
}

/**
 * The one reading `observeContact` and `contactPatches` share: the subject's
 * corner interval in the partner's frame and, per partner box and axis a, the
 * signed separation
 *   d_a = max(s_a.min − (c_a + h_a),  (c_a − h_a) − s_a.max)
 * (> 0: a gap along a; < 0: the intervals overlap along a), with the side of the
 * box the subject lies on. Kept in one place so the drawn patch and the read
 * contact can never disagree about what "touching" means (§1.1).
 */
function partReadings(subject, partner) {
  const inv = conj(partner.rotation ?? IDENTITY)
  const local = worldCorners(subject).map(c => rotateVec3(sub(c, partner.center), inv))
  const s = intervals(local)
  const parts = partnerParts(partner).map(part => {
    const d = {}
    const side = {}
    for (const a of AXES) {
      const above = s[a].min - (part.center[a] + part.half[a])
      const below = (part.center[a] - part.half[a]) - s[a].max
      d[a] = Math.max(above, below)
      side[a] = above >= below ? '+' : '-'
    }
    return { part, d, side, worst: Math.max(d.x, d.y, d.z) }
  })
  return { s, parts }
}

/**
 * Contact between `subject` and `partner`, read in the partner's frame.
 *
 * Per partner box (separations as in `partReadings`), the box is touched when
 * max_a d_a ∈ [−ε, ε], penetrated when max_a d_a < −ε, and apart otherwise.
 * The touched faces are the axes with |d_a| ≤ ε, signed by which side the
 * subject lies on.
 *
 * @param {Body} subject
 * @param {Body} partner
 * @returns {{contact: 'touching'|'apart'|'overlapping', faces: string[], gap: number|null}}
 *          `gap` (mm) when apart: the largest separation along one of the
 *          partner's axes — a LOWER bound of the true distance. Declaring a
 *          gap is 未実装 until the true distance is measured (DEF-072).
 */
export function observeContact(subject, partner) {
  const eps = CONTACT_TOLERANCE_MM
  let overlapping = false
  let gap = Infinity
  const faces = new Set()
  for (const { d, side, worst } of partReadings(subject, partner).parts) {
    if (worst < -eps) { overlapping = true; continue }
    if (worst > eps) { gap = Math.min(gap, worst); continue }
    for (const a of AXES) if (Math.abs(d[a]) <= eps) faces.add(`${side[a]}${a}`)
  }
  if (overlapping) return { contact: OBSERVED_CONTACT.OVERLAPPING, faces: [], gap: null }
  if (faces.size > 0) return { contact: OBSERVED_CONTACT.TOUCHING, faces: [...faces].sort(), gap: null }
  return { contact: OBSERVED_CONTACT.APART, faces: [], gap }
}

/**
 * WHERE the subject touches the partner (ADR-168 S1b — the picture of the word
 * `touching`): one rectangle per touched face of a partner box, lying on that
 * face, covering the overlap of the face with the subject's interval. World
 * coordinates (mm), 4 corners in loop order. Empty unless `observeContact` says
 * touching — overlapping and apart have no patch.
 *
 * For a container the rectangle lies on the part that is touched (the inner
 * floor, a wall), not on the outer box — the same shell `observeContact` reads.
 *
 * @param {Body} subject
 * @param {Body} partner
 * @returns {Array<{face: string, corners: Vec3[]}>}
 */
export function contactPatches(subject, partner) {
  if (observeContact(subject, partner).contact !== OBSERVED_CONTACT.TOUCHING) return []
  const eps = CONTACT_TOLERANCE_MM
  const q = partner.rotation ?? IDENTITY
  const toWorld = (p) => {
    const r = rotateVec3(p, q)
    return { x: partner.center.x + r.x, y: partner.center.y + r.y, z: partner.center.z + r.z }
  }
  const { s, parts } = partReadings(subject, partner)
  const out = []
  for (const { part, d, side, worst } of parts) {
    if (worst < -eps || worst > eps) continue
    for (const a of AXES) {
      if (Math.abs(d[a]) > eps) continue
      const plane = part.center[a] + (side[a] === '+' ? part.half[a] : -part.half[a])
      const [b, c] = AXES.filter(k => k !== a)
      const span = (k) => {
        const lo = Math.max(s[k].min, part.center[k] - part.half[k])
        const hi = Math.min(s[k].max, part.center[k] + part.half[k])
        return lo <= hi ? [lo, hi] : [hi, lo]   // an edge contact within ε: a sliver, never a negative span
      }
      const [b0, b1] = span(b)
      const [c0, c1] = span(c)
      const at = (vb, vc) => toWorld({ [a]: plane, [b]: vb, [c]: vc })
      out.push({ face: `${side[a]}${a}`, corners: [at(b0, c0), at(b1, c0), at(b1, c1), at(b0, c1)] })
    }
  }
  return out
}

/**
 * Above / below in the world (gravity — the absolute frame), or null when the
 * two bodies' height ranges are not separated by more than the dead band.
 * @param {Body} subject
 * @param {Body} partner
 * @returns {'above'|'below'|null}
 */
export function observeVertical(subject, partner) {
  const s = intervals(worldCorners(subject)).z
  const p = intervals(worldCorners(partner)).z
  if (s.min - p.max > DIRECTION_DEADBAND_MM) return 'above'
  if (p.min - s.max > DIRECTION_DEADBAND_MM) return 'below'
  return null
}

/**
 * When apart: the partner's faces the subject lies BEYOND, as the partner's
 * local face words (intrinsic — "on the robot's +x side, at a distance").
 * Read on the partner's outer box in its own frame: face `+a` holds when the
 * subject's whole interval on a is past the face plane by more than the dead
 * band, `-a` likewise on the other side. Several can hold (a diagonal); none
 * holds while the intervals overlap on every axis (touching, overlapping, or
 * inside a cavity — the touched face is `observeContact`'s word there).
 *
 *   +a  ⇔  s_a.min − h_a > δ        −a  ⇔  −h_a − s_a.max > δ
 *
 * @param {Body} subject
 * @param {Body} partner
 * @returns {string[]}  sorted face words
 */
export function observeFaceSides(subject, partner) {
  const inv = conj(partner.rotation ?? IDENTITY)
  const s = intervals(worldCorners(subject).map(c => rotateVec3(sub(c, partner.center), inv)))
  const out = []
  for (const a of AXES) {
    const h = partner.size[a] / 2
    if (s[a].min - h > DIRECTION_DEADBAND_MM) out.push(`+${a}`)
    if (-h - s[a].max > DIRECTION_DEADBAND_MM) out.push(`-${a}`)
  }
  return out.sort()
}

/**
 * The relative directions that hold for `subject` against `partner`, as seen
 * by `viewer` (+X the way the viewer faces, +Y the viewer's left — REP-103).
 * Read by the bodies' centres in the viewer's frame: `front` = nearer to the
 * viewer, `back` = farther, `left` / `right` = the viewer's sides. Several can
 * hold at once (front AND left); none holds inside the dead band.
 *
 * @param {Body} subject
 * @param {Body} partner
 * @param {Viewer} viewer
 * @returns {Array<'front'|'back'|'left'|'right'>}
 */
export function observeRelative(subject, partner, viewer) {
  const inv = conj(viewer.rotation ?? IDENTITY)
  const s = rotateVec3(sub(subject.center, viewer.position), inv)
  const p = rotateVec3(sub(partner.center, viewer.position), inv)
  /** @type {Array<'front'|'back'|'left'|'right'>} */
  const out = []
  const db = DIRECTION_DEADBAND_MM
  if (s.x < p.x - db) out.push('front')
  if (s.x > p.x + db) out.push('back')
  if (s.y > p.y + db) out.push('left')
  if (s.y < p.y - db) out.push('right')
  return out
}

// ── Face snap (ADR-185 — Issue #477 S4) ─────────────────────────────────────

/**
 * How near a face must come for the snap to take it (ADR-185 D2 — 原則 #27): a
 * reach on screen, capped in the world so a zoomed-out view does not pull from
 * across the room.
 */
export const FACE_SNAP_REACH_PX = 12
export const FACE_SNAP_CAP_MM = 50

/**
 * The capture distance (mm) for a view where one screen pixel spans
 * `mmPerPixel` at the moved thing's depth.
 * @param {number} mmPerPixel
 * @returns {number}
 */
export function faceSnapCapture(mmPerPixel) {
  if (!(mmPerPixel > 0)) return 0
  return Math.min(FACE_SNAP_REACH_PX * mmPerPixel, FACE_SNAP_CAP_MM)
}

/** Faces the snap aligns: the partner's side faces, in its own frame (ADR-185 D3). */
const SNAP_AXES = Object.freeze(['x', 'y'])

/** cos 1° — two axes this close are parallel for the snap (ADR-185 D3). */
const PARALLEL_COS = Math.cos(Math.PI / 180)

const AXIS_UNIT = Object.freeze({
  x: Object.freeze({ x: 1, y: 0, z: 0 }),
  y: Object.freeze({ x: 0, y: 1, z: 0 }),
  z: Object.freeze({ x: 0, y: 0, z: 1 }),
})

const qmul = (a, b) => ({
  w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
  x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
  y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
  z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
})

/**
 * Are the subject's box axes parallel to the partner's (each subject axis lies
 * along one partner axis within 1°)? Only then do two faces lie flat on each
 * other — a tilted box would meet the face with an edge, and sliding it does
 * not make a face contact (ADR-185 D3).
 */
function axesParallel(subjectRot, partnerRot) {
  const rel = qmul(conj(partnerRot), subjectRot)
  for (const a of AXES) {
    const v = rotateVec3(AXIS_UNIT[a], rel)
    if (Math.max(Math.abs(v.x), Math.abs(v.y), Math.abs(v.z)) < PARALLEL_COS) return false
  }
  return true
}

/**
 * Does candidate `c` beat `best`? Smaller gap, where gaps within `eps` are the
 * same plane; then the larger facing area; then the smaller partner id (the
 * last resort — an id is not something a person sees). ADR-185 D6.
 */
function isBetterSnap(c, best, eps) {
  if (Math.abs(c.gap - best.gap) > eps) return c.gap < best.gap
  if (c.area !== best.area) return c.area > best.area
  return c.id < best.partnerId
}

/**
 * The face snap (ADR-185): the translation that puts the subject's facing side
 * flat on the nearest partner side face within `capture` mm, or null.
 *
 * Read with the SAME separations `observeContact` reads (`partReadings`), so a
 * snapped subject is `touching` on exactly the face named here — the snap and
 * the contact cannot disagree about where the face is (§1.1). A partner is read
 * as its outer box (`inner: null`): a container's inner walls are not snapped to
 * (ADR-185 D3).
 *
 * Per partner and side axis a ∈ {x, y} of the partner's frame, a face qualifies when
 *   - the subject's axes are parallel to the partner's,
 *   - the other two axes overlap by more than ε (a face meets a face, not an edge),
 *   - the subject's centre lies outside the face's plane (a thing inside a box
 *     is not pushed out through its wall), and
 *   - |d_a| ≤ capture, and
 *   - the move APPROACHED it: d_a is smaller now than where the gesture started
 *     (`from`, the subject's centre at the segment start, on the same side). A
 *     face already within reach when the thing was grabbed is not taken — just
 *     grabbing and letting go must not move anything (ADR-185 D2).
 * The correction moves the subject along the partner's axis a by −d_a toward the
 * face (signed by the side it is on). With `along` (an axis-constrained grab),
 * only a face whose normal is that axis qualifies. Among qualifying faces the
 * smallest |d_a| wins; gaps within ε of each other count as equal (two partners
 * whose faces line up in one plane), and then the LARGER FACING AREA wins — the
 * partner the box mostly faces — with the partner id only as the last resort
 * (ADR-185 D6 revised). One snap, never two (0..1).
 *
 * @param {Body} subject            the moved body where the request puts it
 * @param {Iterable<{id: string, body: Body}>} partners
 * @param {{capture: number, from: Vec3, along?: Vec3|null}} opts  `from` is required:
 *        "approached" has no meaning without where the move began (原則 #31)
 * @returns {{delta: Vec3, outward: Vec3, partnerId: string, face: string, gap: number, area: number}|null}
 *          `delta` is the world correction to add to the request; `outward` the
 *          face's world normal (from the partner toward the subject); `face` the
 *          partner's face word (the same word `observeContact` will say).
 */
export function faceSnapDelta(subject, partners, { capture, from, along = null }) {
  if (!from || ![from.x, from.y, from.z].every(Number.isFinite)) {
    throw new TypeError('faceSnapDelta: `from` (the centre where the gesture started) is required')
  }
  if (!(capture > 0)) return null
  const hasExtent = (b) => b.size.x > 0 && b.size.y > 0 && b.size.z > 0
  if (!hasExtent(subject)) return null   // a point has no face to lay flat
  const eps = CONTACT_TOLERANCE_MM
  const sRot = subject.rotation ?? IDENTITY
  let best = null
  for (const { id, body } of partners) {
    if (!body || !hasExtent(body)) continue
    const pRot = body.rotation ?? IDENTITY
    if (!axesParallel(sRot, pRot)) continue
    const outer = { center: body.center, size: body.size, rotation: pRot, inner: null }
    const { s: span, parts: [{ d, side, part }] } = partReadings(subject, outer)
    const [atStart] = partReadings({ ...subject, center: from }, outer).parts
    const local = rotateVec3(sub(subject.center, body.center), conj(pRot))
    for (const a of SNAP_AXES) {
      if (!AXES.every(b => b === a || d[b] < -eps)) continue
      if (Math.abs(local[a]) <= part.half[a]) continue
      if (Math.abs(d[a]) > capture) continue
      if (atStart.side[a] !== side[a] || !(d[a] < atStart.d[a])) continue   // approached, not merely near
      const normal = rotateVec3(AXIS_UNIT[a], pRot)
      if (along) {
        const dot = normal.x * along.x + normal.y * along.y + normal.z * along.z
        if (Math.abs(dot) < PARALLEL_COS) continue
      }
      const gap = Math.abs(d[a])
      // The facing area: the overlap of the two boxes on the face's plane.
      let area = 1
      for (const b of AXES) {
        if (b === a) continue
        area *= Math.max(0, Math.min(span[b].max, part.center[b] + part.half[b]) - Math.max(span[b].min, part.center[b] - part.half[b]))
      }
      if (best && !isBetterSnap({ gap, area, id }, best, eps)) continue
      const k = side[a] === '+' ? -d[a] : d[a]
      const out = side[a] === '+' ? 1 : -1
      best = {
        delta: { x: normal.x * k, y: normal.y * k, z: normal.z * k },
        outward: { x: normal.x * out, y: normal.y * out, z: normal.z * out },
        partnerId: id, face: `${side[a]}${a}`, gap, area,
      }
    }
  }
  return best
}
