/**
 * SensingPreconditions — "can it be seen" and "can it be gripped", asked of the
 * cell as PRECONDITIONS of sensing and holding (ADR-197).
 *
 * These are not the grasp search's gates. The search (`core/`) asks, per grasp
 * candidate, whether that grasp point is occluded and whether the jaws open wide
 * enough at that pose. These checks ask the question before it: is the camera /
 * the hand even capable of this part, here?
 *
 *   camera_sees — the part is inside the camera's field of view (all 8 corners of
 *                 its box), and it is imaged by enough pixels (the box's apparent
 *                 size on the image ≥ `minPixels` across its short side) and/or
 *                 its depth can be measured (every corner's depth along the line
 *                 of sight is inside the camera's `depthRange`). A check that asks for no
 *                 pixels is still answered, and `detail.pixels` stays absent: the screen
 *                 says that they were not looked at (ADR-209 D3).
 *                 When the target is a place to look at (ADR-208) the same is asked of
 *                 its rectangle instead of a whole part, and that it is turned to the
 *                 camera. With a `margin` the view must also hold it when the part is set
 *                 down that far off: a place grows by the margin in its own plane, a
 *                 whole part slides on the floor.
 *   hand_fits   — a jaw: some side of the part fits the stroke
 *                 (minOpening ≤ width and width + fingerClearance ≤ maxOpening),
 *                 and, if the check asks a `gripDepth`, the fingers are at least
 *                 that long and the part extends that far along the approach.
 *                 A cup: some face of the part is at least as wide as the cup.
 *
 * The check names things of the document's layout by ref (`camera`, `hand` — a tcp
 * carrying a hand — and `target`). Their poses are the ones the layout holds: a
 * confirmed move writes there (ADR-129), so the answer follows the scene without a
 * stored measurement that could go stale.
 *
 * Two layers, both pure:
 *   - `resolveSensingOperands(predicate, layout)` reads the layout. A missing
 *     DECLARATION (no field of view, no resolution, no hand…) is not a failure and
 *     not filled in: it returns `blockedBy` — sentences saying what to declare —
 *     and the check is `blocked` (the state a check already has for "cannot be
 *     judged yet"). A ref that names nothing is a malformed document → throws.
 *   - `judgeCameraSees` / `judgeHandFits` collapse resolved operands to
 *     `{pass, violations, detail}` (called through `PredicateEngine`).
 *
 * Not judged here (said in ADR-197): lens distortion, lighting, the part's colour
 * or reflection, occlusion by other things (the search's visibility gate), a camera
 * that rides on a frame other than a robot's tcp (one on the tcp is judged by
 * `WristCamera`, which finds the arm's pose and asks `judgeCameraSees` there),
 * a part that is not a box.
 *
 * Units: the layout's (mm, radians, px).
 *
 * @module context/SensingPreconditions
 */

import { cameraDeclarationOf, cameraSensingOf, CAMERA_STATE } from '../domain/visionCamera.js'
import { resolveHand, HAND_STATE, cupsSpan, strokeTakes } from '../domain/robotHand.js'
import { GRIPPER_KIND } from './GraspDeclarationCatalog.js'
import { undecidedVariableIn } from './LayoutReferences.js'
import { rotateVec3 } from '../domain/rotateVec3.js'
import { isLookPlace, lookAreaIssues, layoutWorldPose, lookRectangle } from '../domain/lookPlace.js'

/** The two kinds this module judges. */
export const SENSING_PREDICATE_KINDS = Object.freeze(['camera_sees', 'hand_fits'])

/** Thrown for a structurally broken predicate or a ref that names nothing. */
export class MalformedSensingPredicate extends Error {
  constructor(message) {
    super(message)
    this.name = 'MalformedSensingPredicate'
  }
}

const IDENTITY = Object.freeze({ x: 0, y: 0, z: 0, w: 1 })
const AXES = Object.freeze(['x', 'y', 'z'])
const isNum = (v) => typeof v === 'number' && Number.isFinite(v)
const isPos = (v) => isNum(v) && v > 0
const isVec = (v) => !!v && isNum(v.x) && isNum(v.y) && isNum(v.z)
const isQuat = (q) => !!q && isNum(q.x) && isNum(q.y) && isNum(q.z) && isNum(q.w)
const conj = (q) => ({ x: -q.x, y: -q.y, z: -q.z, w: q.w })

/**
 * Why a thing has no position to judge at, when it waits for a decision (ADR-206);
 * null when the reason is another. The sentence names what to decide.
 */
export function waitsForValue(name, position) {
  const variable = undecidedVariableIn(position)
  return variable && `${name} has no place yet — it stands where the value of ${variable} puts it, and nobody has decided that value`
}

/**
 * The undecided variable a check cannot be judged without (ADR-209), or null: the one that
 * places a thing the check names, or what that thing hangs from.
 * @param {object|null|undefined} predicate
 * @param {object|null|undefined} layout  `layoutForChecks(doc)`
 * @returns {string|null}
 */
export function variableWaitedFor(predicate, layout) {
  const byRef = new Map((layout?.entities ?? []).map(e => [e.ref, e]))
  for (const named of Object.values(predicate ?? {})) {
    for (let e = byRef.get(named); e; e = byRef.get(e.parentRef)) {
      const variable = undecidedVariableIn(e.position)
      if (variable) return variable
    }
  }
  return null
}

/**
 * The part: a Solid with box `dimensions`. Returns its 8 world corners, its size
 * and its pose, or a blocking sentence. Read by the arm's checks too
 * (`ArmPreconditions`).
 */
export function readTarget(byRef, ref, kind) {
  if (typeof ref !== 'string' || ref === '') throw new MalformedSensingPredicate(`${kind}: target must name a thing of specification.layout`)
  const e = byRef.get(ref)
  if (!e) throw new MalformedSensingPredicate(`${kind}: target "${ref}" is not an entity of specification.layout`)
  if (e.type !== 'Solid') throw new MalformedSensingPredicate(`${kind}: target "${ref}" is a ${e.type}, not a Solid — only a body can be seen, gripped or reached`)
  const d = e.dimensions
  if (!d || !isPos(d.x) || !isPos(d.y) || !isPos(d.z)) {
    return { blocked: `"${ref}" has no box size (dimensions x, y, z in mm) — only a box part is judged yet` }
  }
  if (!isVec(e.position)) return { blocked: waitsForValue(`"${ref}"`, e.position) ?? `"${ref}" has no position written in the layout (the arrangement strategy places it) — move it once, or write its position` }
  const rot = e.rotation == null ? IDENTITY : e.rotation
  if (!isQuat(rot)) return { blocked: `"${ref}" has a rotation that is not a quaternion` }
  const corners = []
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
    const local = { x: sx * d.x / 2, y: sy * d.y / 2, z: sz * d.z / 2 }
    const r = rotateVec3(local, rot)
    corners.push({ x: e.position.x + r.x, y: e.position.y + r.y, z: e.position.z + r.z })
  }
  return { target: { ref, size: { x: d.x, y: d.y, z: d.z }, center: { ...e.position }, rotation: { ...rot }, corners } }
}

/**
 * Resolve a camera_sees / hand_fits predicate against the layout.
 *
 * @param {object} predicate  `{kind:'camera_sees', camera, target, margin?, minPixels?}` or
 *                            `{kind:'hand_fits', hand, target, gripDepth?}`
 * @param {object|null|undefined} layout  `specification.layout`
 * @returns {import('../types/one-of').OneOf<{blockedBy: string[]}|{operands: object}>}
 * @throws {MalformedSensingPredicate}
 */
export function resolveSensingOperands(predicate, layout) {
  const kind = predicate?.kind
  if (!SENSING_PREDICATE_KINDS.includes(kind)) {
    throw new MalformedSensingPredicate(`not a sensing predicate kind: "${kind}" — use one of ${SENSING_PREDICATE_KINDS.join(', ')}`)
  }
  const entities = Array.isArray(layout?.entities) ? layout.entities : []
  const byRef = new Map(entities.filter(e => e && typeof e.ref === 'string').map(e => [e.ref, e]))
  return kind === 'camera_sees' ? resolveCameraSees(predicate, byRef) : resolveHandFits(predicate, byRef)
}

function resolveCameraSees(p, byRef) {
  // The predicate's `camera` is a REF (a string), not a camera declaration — the
  // identity test is `cameraDeclarationOf` below, on the entity it names.
  const cameraRef = p['camera']
  if (typeof cameraRef !== 'string' || cameraRef === '') throw new MalformedSensingPredicate('camera_sees: camera must name a camera of specification.layout')
  if (p.minPixels != null && !isPos(p.minPixels)) throw new MalformedSensingPredicate(`camera_sees: minPixels must be a number > 0 — got ${JSON.stringify(p.minPixels)}`)
  if (p.margin != null && !isPos(p.margin)) throw new MalformedSensingPredicate(`camera_sees: margin must be a number > 0 (mm) — got ${JSON.stringify(p.margin)}`)
  const cam = byRef.get(cameraRef)
  if (!cam) throw new MalformedSensingPredicate(`camera_sees: camera "${cameraRef}" is not an entity of specification.layout`)
  const decl = cameraDeclarationOf(cam)
  if (!decl) throw new MalformedSensingPredicate(`camera_sees: "${cameraRef}" is not a camera (no camera declaration)`)

  const blockedBy = []
  const t = isLookPlace(byRef.get(p.target)) ? readLookPlace(byRef, p.target, p.margin ?? 0) : readTarget(byRef, p.target, 'camera_sees')
  if (t.blocked) blockedBy.push(t.blocked)
  if (decl.state !== CAMERA_STATE.DECLARED) blockedBy.push(`camera "${cameraRef}": ${decl.errors.join('; ')}`)
  else if (decl.fov === null) blockedBy.push(`camera "${cameraRef}" declares no field of view`)
  const sensing = cameraSensingOf(cam)
  if (sensing.state !== CAMERA_STATE.DECLARED) blockedBy.push(`camera "${cameraRef}": ${sensing.errors.join('; ')}`)
  const pixelsAsked = p.minPixels != null
  if (pixelsAsked && sensing.state === CAMERA_STATE.DECLARED && sensing.resolution === null) {
    blockedBy.push(`camera "${cameraRef}" declares no resolution (width × height px) — needed to count the pixels on "${p.target}"`)
  }
  if (cam.parentRef != null) {
    blockedBy.push(`camera "${cameraRef}" rides on "${cam.parentRef}" — a camera is judged where it stands in the world, or on a robot's flange or tcp`)
  }
  if (p.lookDistance != null) blockedBy.push(`the check asks a distance to look from (${p.lookDistance} mm), but camera "${cameraRef}" stands still — take lookDistance off the check, or put the camera on a robot's flange`)
  if (!isVec(cam.position)) blockedBy.push(waitsForValue(`camera "${cameraRef}"`, cam.position) ?? `camera "${cameraRef}" has no position written in the layout`)
  const rot = cam.rotation == null ? IDENTITY : cam.rotation
  if (!isQuat(rot)) blockedBy.push(`camera "${cameraRef}" has a rotation that is not a quaternion`)
  if (blockedBy.length) return { blockedBy }

  return {
    operands: {
      camera: {
        ref: cameraRef,
        position: { ...cam.position },
        rotation: { ...rot },
        fov: decl.fov,
        resolution: sensing.resolution,
        depthRange: sensing.depthRange,
      },
      target: t.target,
      margin: p.margin ?? null,
      minPixels: pixelsAsked ? p.minPixels : null,
    },
  }
}

/** A place to look at (ADR-208): its rectangle in the world, and that rectangle with the margin around it. */
function readLookPlace(byRef, ref, margin) {
  const place = byRef.get(ref)
  const issues = lookAreaIssues(place.lookArea)
  if (issues.length) return { blocked: `"${ref}": ${issues.join('; ')}` }
  const { size } = place.lookArea
  if (!size) return { blocked: `“${place.name}” has no size — say how big a rectangle has to be seen (mm)` }
  const at = layoutWorldPose(byRef, place)
  if (at.stops) {
    return { blocked: waitsForValue(`"${at.stops.ref}"`, at.stops.position)
      ?? `“${place.name}” hangs from "${at.stops.ref}", which has no place in the world written in the layout` }
  }
  const { corners, normal } = lookRectangle(size, at.pose)
  return { target: { ref, corners, normal, reach: lookRectangle(size, at.pose, margin).corners } }
}

function resolveHandFits(p, byRef) {
  // Asked of a hand it would be dropped without a word (原則 #11).
  if (p.margin != null) throw new MalformedSensingPredicate('hand_fits: margin is asked of a camera (camera_sees)')
  if (typeof p.hand !== 'string' || p.hand === '') throw new MalformedSensingPredicate('hand_fits: hand must name the tcp that carries the hand')
  if (p.gripDepth != null && !isPos(p.gripDepth)) throw new MalformedSensingPredicate(`hand_fits: gripDepth must be a number > 0 (mm) — got ${JSON.stringify(p.gripDepth)}`)
  const tcp = byRef.get(p.hand)
  if (!tcp) throw new MalformedSensingPredicate(`hand_fits: hand "${p.hand}" is not an entity of specification.layout`)
  const blockedBy = []
  const t = readTarget(byRef, p.target, 'hand_fits')
  if (t.blocked) blockedBy.push(t.blocked)
  const r = resolveHand(tcp.hand)
  if (r.state === HAND_STATE.UNDECLARED) blockedBy.push(`"${p.hand}" declares no hand`)
  else if (r.state === HAND_STATE.MALFORMED) blockedBy.push(`the hand on "${p.hand}": ${r.errors.join('; ')}`)
  else if (p.gripDepth != null && r.hand.kind === GRIPPER_KIND.PARALLEL_JAW && !r.hand.fingers) {
    blockedBy.push(`the hand on "${p.hand}" declares no fingers — the grip depth (${p.gripDepth} mm) cannot be judged without their length`)
  }
  else if (p.gripDepth != null && r.hand.kind === GRIPPER_KIND.SUCTION) {
    // Never drop a question silently (原則 #11): a cup has no depth to answer with.
    blockedBy.push(`the check asks a grip depth (${p.gripDepth} mm), but the hand on "${p.hand}" is a suction cup — take gripDepth off the check, or use a jaw`)
  }
  if (blockedBy.length) return { blockedBy }
  return { operands: { hand: { ref: p.hand, ...r.hand }, target: t.target, gripDepth: p.gripDepth ?? null } }
}

// ── judges ───────────────────────────────────────────────────────────────────

const round1 = (v) => Math.round(v * 10) / 10

/**
 * Everywhere each corner may be when the part is set down up to `margin` off: a place has
 * its grown rectangle, a whole part slides on the floor.
 */
function mayBeAt(target, margin) {
  if (target.reach) return target.reach.map(c => [c])
  const by = margin === null ? [0] : [-margin, margin]
  return target.corners.map(c => by.flatMap(dx => by.map(dy => ({ x: c.x + dx, y: c.y + dy, z: c.z }))))
}

/**
 * @param {{camera: object, target: object, margin?: number|null, minPixels: number|null}} o  resolved
 *   operands; a target with a `normal` is a place to look at (`readLookPlace`)
 * @returns {{pass: boolean, violations: object[], detail: object}}
 */
export function judgeCameraSees({ camera, target, margin = null, minPixels }) {
  const inv = conj(camera.rotation)
  // Each corner in the camera's optical frame: +Z line of sight, +X image-right, +Y image-down.
  const toCamera = c => rotateVec3({ x: c.x - camera.position.x, y: c.y - camera.position.y, z: c.z - camera.position.z }, inv)
  const pts = target.corners.map(toCamera)
  const th = Math.tan(camera.fov.horizontal)
  const tv = Math.tan(camera.fov.vertical)
  const violations = []

  const isIn = q => q.z > 0 && Math.abs(q.x / q.z) <= th && Math.abs(q.y / q.z) <= tv
  const outside = mayBeAt(target, margin).filter(spots => !spots.map(toCamera).every(isIn)).length
  const inView = outside === 0
  if (!inView) violations.push({ kind: 'out_of_view', camera: camera.ref, target: target.ref, cornersOutside: outside })

  const detail = { inView, cornersOutside: outside, corners: pts.length, margin }
  if (target.normal) {
    // One plane, so every corner gives the same answer.
    const [c] = target.corners
    detail.facesCamera = AXES.reduce((s, a) => s + target.normal[a] * (camera.position[a] - c[a]), 0) > 0
    if (!detail.facesCamera) violations.push({ kind: 'faces_away', camera: camera.ref, target: target.ref })
  }
  if (minPixels != null) {
    if (pts.every(q => q.z > 0)) {
      const us = pts.map(q => (q.x / q.z) / th * (camera.resolution.width / 2))
      const vs = pts.map(q => (q.y / q.z) / tv * (camera.resolution.height / 2))
      // A rectangle: its shorter side as imaged, however it is turned on the image.
      const across = target.normal
        ? Math.min(...pts.map((_, i) => Math.hypot(us[i] - us[(i + 1) % 4], vs[i] - vs[(i + 1) % 4])))
        : Math.min(Math.max(...us) - Math.min(...us), Math.max(...vs) - Math.min(...vs))
      detail.pixels = round1(across)
      if (across < minPixels) violations.push({ kind: 'too_few_pixels', camera: camera.ref, target: target.ref, pixels: round1(across), required: minPixels })
    } else {
      detail.pixels = null
      violations.push({ kind: 'too_few_pixels', camera: camera.ref, target: target.ref, pixels: null, required: minPixels })
    }
  }
  if (camera.depthRange) {
    const zs = pts.map(q => q.z)
    const near = Math.min(...zs)
    const far = Math.max(...zs)
    detail.depth = { near: round1(near), far: round1(far) }
    if (near < camera.depthRange.near || far > camera.depthRange.far) {
      violations.push({ kind: 'depth_out_of_range', camera: camera.ref, target: target.ref,
        depth: { near: round1(near), far: round1(far) }, range: { ...camera.depthRange } })
    }
  }
  return { pass: violations.length === 0, violations, detail }
}

/**
 * The ways a jaw takes hold of a box: closing across one side, coming along another. THE one place that says
 * which sides do; the answer and its picture (ADR-226) both read it.
 * @param {object} hand  a resolved parallel jaw
 * @param {{x: number, y: number, z: number}} size  mm
 * @param {number|null} gripDepth  how deep the fingers must hold, mm; null = not asked
 * @returns {{across: 'x'|'y'|'z', along: 'x'|'y'|'z'}[]}
 */
export function jawWaysOf(hand, size, gripDepth) {
  const AXES = /** @type {const} */ (['x', 'y', 'z'])
  return AXES.filter(across => strokeTakes(hand, size[across])).flatMap(across => AXES
    .filter(along => along !== across && (gripDepth == null || (hand.fingers.length >= gripDepth && size[along] >= gripDepth)))
    .map(along => ({ across, along })))
}

/** Do cups in rows all sit on one face, along its sides either way? (ADR-266) */
function judgeRowsFit(hand, { ref, size }) {
  const need = cupsSpan(hand).sort((a, b) => b - a), faces = [['x', 'y'], ['x', 'z'], ['y', 'z']].map(([a, b]) => ({ face: `${a}${b}`, sides: [size[a], size[b]].sort((m, n) => n - m) }))
  const on = faces.find(f => f.sides.every((side, i) => side >= need[i]))
  return { pass: !!on, violations: on ? [] : [{ kind: 'no_face_for_cups', hand: hand.ref, target: ref, need }], detail: { face: on?.face ?? null, need, cupDiameter: hand.cupDiameter } }
}

/**
 * @param {{hand: object, target: object, gripDepth: number|null}} o  resolved operands
 * @returns {{pass: boolean, violations: object[], detail: object}}
 */
export function judgeHandFits({ hand, target, gripDepth }) {
  const size = target.size
  if (hand.kind === GRIPPER_KIND.SUCTION) {
    if (hand.cups) return judgeRowsFit(hand, target)
    // The faces of a box, each by its short side; the widest one is the best seat.
    const faces = [['x', 'y'], ['x', 'z'], ['y', 'z']].map(([a, b]) => ({ face: `${a}${b}`, short: Math.min(size[a], size[b]) }))
    const best = faces.reduce((m, f) => (f.short > m.short ? f : m))
    const pass = best.short >= hand.cupDiameter
    return {
      pass,
      violations: pass ? [] : [{ kind: 'no_face_for_cup', hand: hand.ref, target: target.ref, widestFaceShortSide: best.short, cupDiameter: hand.cupDiameter }],
      detail: { face: best.face, faceShortSide: best.short, cupDiameter: hand.cupDiameter },
    }
  }
  // A jaw: close across one axis of the part, approach along another.
  const clearance = hand.fingerClearance ?? 0
  const min = hand.minOpening ?? null
  const ways = jawWaysOf(hand, size, gripDepth)
  const detail = {
    stroke: { min, max: hand.maxOpening },
    minOpeningAsked: min !== null,
    fingerClearance: clearance,
    ...(ways.length ? { across: ways[0].across, along: ways[0].along, width: size[ways[0].across] } : {}),
  }
  if (ways.length) return { pass: true, violations: [], detail }
  const widths = AXES.map(a => size[a])
  const strokeOk = AXES.some(a => strokeTakes(hand, size[a]))
  return {
    pass: false,
    violations: [strokeOk
      ? { kind: 'grip_too_shallow', hand: hand.ref, target: target.ref, gripDepth, fingerLength: hand.fingers.length, sizes: { ...size } }
      : { kind: 'no_side_fits_stroke', hand: hand.ref, target: target.ref, widths, stroke: { min, max: hand.maxOpening }, fingerClearance: clearance }],
    detail,
  }
}
