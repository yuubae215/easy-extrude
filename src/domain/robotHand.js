/**
 * robotHand (domain) — WHAT the robot grasps with: the hand's kind, its gate
 * parameters and its SHAPE, declared once on the robot's tcp entity (ADR-152 D3).
 *
 * ## Why the tcp
 *
 * ADR-151 left the tcp as the one entity the robot and the gripper share (its
 * transform IS the tool mount). The hand is the gripper's other fact, so it lives
 * beside the mount on the same entity. Three readers derive from it (§1.1):
 *
 *   - the wire `gripper` (kind + gate params + body/fingers/cupHeight, in m);
 *   - the arm's drawn tool (`robotTool.toolParts`) — the housing and fingers
 *     the viewer sees are the ones core/ judges;
 *   - the hand preview on the object (ADR-152 D6).
 *
 * ## Three states (原則 #31)
 *
 *   undeclared — no `hand` on the tcp (a pre-ADR-152 scene). Never filled in with
 *                a default on read: "nobody said" stays visible, the grasp gate has
 *                no hand, and the arm draws a bare flange→TCP rod (a shape nobody
 *                judged is not drawn — ADR-152 D3).
 *   declared   — readable. Its SHAPE may itself be absent (`body` omitted): then
 *                core/ judges the flange→TCP segment and the arm draws the rod.
 *   malformed  — a hand is there but cannot be read; printable reasons.
 *
 * ## The mount is not derived from the shape
 *
 * `toolLength` (the mount, ADR-151) and the shape are separate facts. Neither is
 * computed from the other; `handMountGap` only says when they CONTRADICT (the
 * TCP outside the fingers, or off the cup face), and the search stops with that
 * reason instead of quietly correcting one of them.
 *
 * Units: the scene's (mm, ADR-136). Pure (no THREE) — node --test and the view
 * read the same numbers.
 *
 * @module domain/robotHand
 */

import { GRIPPER_KIND, DECLARED_GRIPPER_KINDS } from '../context/GraspDeclarationCatalog.js'
import { mmToM } from './worldUnits.js'
import { isFlangeMountedTcp } from './robotFrames.js'

/** Resolved state of a tcp's hand declaration. */
export const HAND_STATE = Object.freeze({
  UNDECLARED: 'undeclared',
  DECLARED:   'declared',
  MALFORMED:  'malformed',
})

/** What closes a jaw (ADR-228): air behind a piston, or a motor. What a cup has is a vacuum that comes up (ADR-234). */
export const DRIVE = Object.freeze({ PNEUMATIC: 'pneumatic', ELECTRIC: 'electric', VACUUM: 'vacuum' })
/** @type {readonly string[]} */
export const JAW_DRIVES = Object.freeze([DRIVE.PNEUMATIC, DRIVE.ELECTRIC])

/** How the housing of a jaw is drawn (ADR-265), a picture only. Any other name is drawn as a rail and kept as it is. */
export const HAND_LOOK = Object.freeze({ RAIL: 'rail', LINKS: 'links' })

/**
 * Cups in rows (ADR-266): `x` of them along the flange's X and `y` along its Y, their middles this far apart, about the flange's axis.
 * @typedef {{x: number, y: number, pitchX?: number, pitchY?: number}} CupRows
 */

/** Housing shapes — a closed union; a mesh would be a new kind (ADR-152 案 C). */
export const HAND_BODY_KIND = Object.freeze({ CYLINDER: 'cylinder', BOX: 'box' })

/**
 * The hand a newly added robot is born with, per kind, in mm — numbers, not
 * fractions of the tool length (the `0.21 * L` formulas this replaces made the
 * drawn hand a function of the mount, so a longer mount drew a fatter gripper).
 * Both agree with the default 150 mm mount (`DEFAULT_TOOL_MOUNT`): the jaw's
 * fingertips end at 78 + 72 = 150, the cup face at 130 + 20 = 150.
 */
export const DEFAULT_HAND_BY_KIND = Object.freeze({
  [GRIPPER_KIND.PARALLEL_JAW]: Object.freeze({
    kind: GRIPPER_KIND.PARALLEL_JAW,
    maxOpening: 60,
    fingerClearance: 10,
    body:    Object.freeze({ kind: HAND_BODY_KIND.CYLINDER, radius: 32, length: 78 }),
    fingers: Object.freeze({ length: 72, thickness: 12, width: 21 }),
  }),
  [GRIPPER_KIND.SUCTION]: Object.freeze({
    kind: GRIPPER_KIND.SUCTION,
    cupDiameter: 40,
    sealTiltTolerance: 0.35,
    body:      Object.freeze({ kind: HAND_BODY_KIND.CYLINDER, radius: 32, length: 130 }),
    cupHeight: 20,
  }),
})

/** The default hand for a kind. Throws on an undeclared kind (原則 #31). */
export function defaultHandFor(kind) {
  const h = DEFAULT_HAND_BY_KIND[kind]
  if (!h) throw new Error(`robotHand: 未宣言のハンド種別 "${kind}" — DEFAULT_HAND_BY_KIND に行を足すこと`)
  return h
}

const isPos = (v) => typeof v === 'number' && Number.isFinite(v) && v > 0
const isNonNeg = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0

function readBody(body, errors) {
  if (body === undefined || body === null) return null
  if (body.kind === HAND_BODY_KIND.CYLINDER) {
    if (!isPos(body.radius) || !isPos(body.length)) errors.push('hand.body: a cylinder needs radius > 0 and length > 0 (mm)')
    return { kind: body.kind, radius: body.radius, length: body.length }
  }
  if (body.kind === HAND_BODY_KIND.BOX) {
    const ok = Array.isArray(body.size) && body.size.length === 3 && body.size.every(isPos)
    if (!ok) errors.push('hand.body: a box needs size [x, y, z] > 0 (mm)')
    return { kind: body.kind, size: ok ? [...body.size] : body.size }
  }
  errors.push(`hand.body.kind must be one of ${Object.values(HAND_BODY_KIND).join(' / ')}`)
  return null
}

/**
 * The hand's holding capability (ADR-156 D1): of a cup, or of a jaw, where `force` is what EACH
 * finger presses with (ADR-228) — ONE bundle `{force (N), friction}`,
 * both required inside it so "force but no friction" cannot be said. Absent is
 * UNDECLARED and stays so: no default hold is ever filled in, because a default
 * would score every suction candidate as if somebody had measured the hand.
 */
function readHold(hold, errors) {
  if (hold === undefined || hold === null) return null
  if (!isPos(hold.force) || !isPos(hold.friction)) {
    errors.push('hand.hold needs force > 0 (N) and friction > 0 together')
    return null
  }
  return { force: hold.force, friction: hold.friction }
}

/**
 * What closes a jaw and how quickly (ADR-228): air behind a piston or a motor, each a lag with one
 * time constant. All four together, or the drive is not declared; none is filled in.
 */
function readDrive(drive, errors) {
  if (drive === undefined || drive === null) return null
  if (!JAW_DRIVES.includes(drive.kind)) errors.push(`hand.drive.kind must be one of ${JAW_DRIVES.join(' / ')}`)
  if (!isPos(drive.timeConstant) || !isPos(drive.speed) || !isNonNeg(drive.delay)) {
    errors.push('hand.drive needs timeConstant > 0 (s), delay ≥ 0 (s) and speed > 0 (mm/s of one finger) together')
    return null
  }
  return { kind: drive.kind, timeConstant: drive.timeConstant, delay: drive.delay, speed: drive.speed }
}

/** How quickly a cup sucks: the valve's delay, then the vacuum in the hose and the cup with one time constant. Nothing travels, so it has no speed. */
function readVacuum(drive, errors) {
  if (drive === undefined || drive === null) return null
  if (drive.kind !== DRIVE.VACUUM || !isPos(drive.timeConstant) || !isNonNeg(drive.delay) || drive.speed !== undefined) {
    errors.push('hand.drive of a cup needs kind vacuum, timeConstant > 0 (s) and delay ≥ 0 (s), and no speed')
    return null
  }
  return { kind: drive.kind, timeConstant: drive.timeConstant, delay: drive.delay }
}

/**
 * What differs from pick to pick (ADR-230): how far the hand comes beside the part (`place` mm, `turn` degrees)
 * and how much the friction changes, each a standard deviation, and how far a finger's face
 * gives way to a crooked part (`give`, mm). All four together; none is filled in, and 0 is said, not left out.
 */
function readSpread(spread, errors) {
  if (spread === undefined || spread === null) return null
  const { place, turn, friction, give } = spread
  if (![place, turn, friction, give].every(isNonNeg)) {
    errors.push('hand.spread needs place ≥ 0 (mm), turn ≥ 0 (degrees), friction ≥ 0 and give ≥ 0 (mm) together')
    return null
  }
  return { place, turn, friction, give }
}

/**
 * Fingers that swing on links (ADR-266): how long the link is, and how much further out the tips come from wide open to closed.
 * Both together; without them the tips stay where they are, as on a rail.
 */
function readSwing(swing, raw, errors) {
  if (swing === undefined || swing === null) return null
  const { link, travel } = swing, half = (raw.maxOpening - (raw.minOpening ?? 0)) / 2
  if (!isPos(link) || !isPos(travel)) errors.push('hand.swing needs link > 0 and travel > 0 together (mm)')
  else if (raw.fingers == null) errors.push('hand.swing needs the housing and the fingers')
  else if (!(half > 0) || Math.hypot(half, travel) > 2 * link) errors.push('hand.swing: a link this short cannot bring the fingers from wide open to closed')
  return { link, travel }
}

function readCups(cups, diameter, errors) {
  if (cups === undefined || cups === null) return null
  const counts = [cups.x, cups.y].every(n => Number.isInteger(n) && n >= 1)
  const apart = [[cups.x, cups.pitchX], [cups.y, cups.pitchY]].every(([n, pitch]) => (pitch === undefined ? n === 1 : isPos(pitch) && pitch >= diameter))
  if (!counts || !apart) errors.push('hand.cups needs how many along x and y, and how far apart their middles are (mm), no less than the cup is wide')
  return { x: cups.x, y: cups.y, ...(cups.pitchX !== undefined ? { pitchX: cups.pitchX } : {}), ...(cups.pitchY !== undefined ? { pitchY: cups.pitchY } : {}) }
}

/**
 * **The single resolution point** for "which hand does this tcp carry" (§1.1).
 * Never throws on stored content — a broken hand comes back MALFORMED with
 * reasons (原則 #11).
 *
 * @param {any} raw  the tcp entity's `hand`
 * @returns {{state: string, hand: object|null, errors: string[]}}
 */
export function resolveHand(raw) {
  if (raw === undefined || raw === null) return { state: HAND_STATE.UNDECLARED, hand: null, errors: [] }
  if (typeof raw !== 'object') return { state: HAND_STATE.MALFORMED, hand: null, errors: ['hand must be an object'] }
  const errors = []
  if (!DECLARED_GRIPPER_KINDS.includes(raw.kind)) {
    return { state: HAND_STATE.MALFORMED, hand: null, errors: [`hand.kind must be one of ${DECLARED_GRIPPER_KINDS.join(' / ')}`] }
  }
  const body = readBody(raw.body, errors)
  let hand
  if (raw.kind === GRIPPER_KIND.PARALLEL_JAW) {
    if (!isNonNeg(raw.maxOpening)) errors.push('hand.maxOpening must be a number ≥ 0 (mm)')
    if (raw.fingerClearance != null && !isNonNeg(raw.fingerClearance)) errors.push('hand.fingerClearance must be a number ≥ 0 (mm)')
    // ADR-197 D2: the stroke is minOpening..maxOpening. Absent = undeclared: the
    // "can it grip" check then does not ask the lower bound and says it did not
    // (it is never read as 0 — that would be a filled-in default).
    if (raw.minOpening != null && (!isNonNeg(raw.minOpening) || (isNonNeg(raw.maxOpening) && raw.minOpening > raw.maxOpening))) {
      errors.push('hand.minOpening must be a number ≥ 0 and ≤ maxOpening (mm)')
    }
    let fingers = null
    if (raw.fingers != null) {
      const f = raw.fingers
      if (!isPos(f.length) || !isPos(f.thickness) || !isPos(f.width)) errors.push('hand.fingers needs length, thickness, width > 0 (mm)')
      fingers = { length: f.length, thickness: f.thickness, width: f.width }
    }
    if ((body === null) !== (fingers === null)) errors.push('hand: declare body and fingers together (or neither) — half a shape cannot be placed')
    if (raw.look != null && (typeof raw.look !== 'string' || raw.look === '')) errors.push('hand.look must be a name')
    const hold = readHold(raw.hold, errors), drive = readDrive(raw.drive, errors), spread = readSpread(raw.spread, errors), swing = readSwing(raw.swing, raw, errors)
    hand = { kind: raw.kind, maxOpening: raw.maxOpening, ...(raw.minOpening != null ? { minOpening: raw.minOpening } : {}),
      ...(raw.fingerClearance != null ? { fingerClearance: raw.fingerClearance } : {}), ...(raw.look != null ? { look: raw.look } : {}), ...(swing ? { swing } : {}),
      ...(body ? { body } : {}), ...(fingers ? { fingers } : {}), ...(hold ? { hold } : {}), ...(drive ? { drive } : {}), ...(spread ? { spread } : {}) }
  } else {
    if (!isPos(raw.cupDiameter)) errors.push('hand.cupDiameter must be a number > 0 (mm)')
    if (raw.sealTiltTolerance != null && !isNonNeg(raw.sealTiltTolerance)) errors.push('hand.sealTiltTolerance must be a number ≥ 0 (rad)')
    if (raw.cupHeight != null && !isPos(raw.cupHeight)) errors.push('hand.cupHeight must be a number > 0 (mm)')
    if ((body === null) !== (raw.cupHeight == null)) errors.push('hand: declare body and cupHeight together (or neither)')
    const hold = readHold(raw.hold, errors), drive = readVacuum(raw.drive, errors), cups = readCups(raw.cups, raw.cupDiameter, errors)
    hand = { kind: raw.kind, cupDiameter: raw.cupDiameter, ...(cups ? { cups } : {}),
      ...(raw.sealTiltTolerance != null ? { sealTiltTolerance: raw.sealTiltTolerance } : {}),
      ...(body ? { body } : {}), ...(raw.cupHeight != null ? { cupHeight: raw.cupHeight } : {}),
      ...(hold ? { hold } : {}), ...(drive ? { drive } : {}) }
  }
  if (errors.length) return { state: HAND_STATE.MALFORMED, hand: null, errors }
  return { state: HAND_STATE.DECLARED, hand, errors: [] }
}

/** True when the declared hand carries a SHAPE (housing + fingers / cup). */
export function hasShape(hand) {
  return !!hand?.body
}

/**
 * Does a side this wide go between the jaws, with room to come down over it?
 * @param {object} hand   a resolved parallel jaw
 * @param {number} width  mm
 */
export function strokeTakes(hand, width) {
  return width + (hand.fingerClearance ?? 0) <= hand.maxOpening && width >= (hand.minOpening ?? 0)
}

/** Length of the housing along the flange +Z (mm): flange face → palm. */
export function bodyLength(body) {
  return body.kind === HAND_BODY_KIND.CYLINDER ? body.length : body.size[2]
}

/** Where the hand ends along the flange +Z (mm): the fingertips, or the cup face. */
export function handTipZ(hand) {
  const palm = bodyLength(hand.body)
  return hand.kind === GRIPPER_KIND.SUCTION ? palm + hand.cupHeight : palm + hand.fingers.length
}

/** The links' turn: how far from straight out each stands, closed and wide open. One link of a parallelogram carries the fingertip round a circle. */
function turnsOf({ swing: { link, travel }, maxOpening, minOpening = 0 }) {
  const half = (maxOpening - minOpening) / 2, way = Math.atan2(travel, half), turn = Math.asin(Math.hypot(half, travel) / 2 / link)
  return { closed: way - turn, open: way + turn }
}

/**
 * How much further out the fingertips are with the fingers this far apart than wide open, mm (ADR-266). 0 for a jaw on a rail.
 * @param {object} hand  a resolved parallel jaw @param {number} opening  mm
 */
export function tipShift(hand, opening) {
  if (!hand.swing) return 0
  const { link } = hand.swing, { closed, open } = turnsOf(hand)
  const beside = link * Math.sin(closed) + (opening - (hand.minOpening ?? 0)) / 2
  return Math.sqrt(link ** 2 - beside ** 2) - link * Math.cos(open)
}

/** The furthest out the fingertips come between these two openings, mm: a link that passes straight out on the way is furthest there. */
export function furthestShift(hand, wider, narrower) {
  if (!hand.swing) return 0
  const straight = (hand.minOpening ?? 0) - 2 * hand.swing.link * Math.sin(turnsOf(hand).closed)
  return Math.max(tipShift(hand, wider), tipShift(hand, narrower), straight < wider && straight > narrower ? tipShift(hand, straight) : 0)
}

/** The middles of the cups from the flange's axis, mm. @returns {{x: number, y: number}[]} */
export function cupMiddles({ cups }) {
  if (!cups) return [{ x: 0, y: 0 }]
  const along = (/** @type {number} */ n, pitch = 0) => Array.from({ length: n }, (_, i) => (i - (n - 1) / 2) * pitch)
  return along(cups.x, cups.pitchX).flatMap(x => along(cups.y, cups.pitchY).map(y => ({ x, y })))
}

/**
 * How far out cups in rows hold, as the radius of one cup that would hold as much with the same force in all, mm (ADR-266). `tip`: tipped over the
 * side they stand nearer to, the outermost row pulls the hardest: x_max / Σx² of the moment each; `twist`: how far they are from the middle on average.
 */
export function cupsReach(hand) {
  if (!hand.cups) return null
  const middles = cupMiddles(hand), r = hand.cupDiameter / 2, mean = (/** @type {number[]} */ of) => of.reduce((sum, v) => sum + v, 0) / of.length
  const over = ['x', 'y'].map(a => { const most = Math.max(...middles.map(m => m[a])); return most > 0 ? 2 * mean(middles.map(m => m[a] ** 2)) / most : 0 })
  return { twist: Math.max(r, mean(middles.map(m => Math.hypot(m.x, m.y)))), tip: Math.max(r, Math.min(...over)) }
}

/** The rectangle the cups take up, mm. @returns {[number, number]} */
export function cupsSpan(hand) {
  const middles = cupMiddles(hand)
  return /** @type {[number, number]} */ (['x', 'y'].map(a => 2 * Math.max(...middles.map(m => m[a])) + hand.cupDiameter))
}

/** Relative tolerance for "the mount agrees with the shape" — the same number core/ uses. */
const MOUNT_REL_TOL = 1e-6

/**
 * Why this hand's shape contradicts the tool mount, or null when it does not
 * (ADR-152 D3). Jaw: the TCP must lie on the fingers,
 * `body.length ≤ toolLength ≤ body.length + fingers.length`. Cup: the TCP is the
 * cup face, `toolLength = body.length + cupHeight`. Stops the search with the
 * reason; never corrects either fact.
 *
 * @param {object|null} hand  a resolved hand
 * @param {number|null} toolLengthMm  the mount's axial length (mm), or null when not axial
 * @returns {string|null}
 */
export function handMountGap(hand, toolLengthMm) {
  if (!hasShape(hand) || toolLengthMm == null) return null
  const palm = bodyLength(hand.body)
  const tip  = handTipZ(hand)
  const tol  = MOUNT_REL_TOL * Math.max(1, Math.abs(toolLengthMm))
  if (hand.kind === GRIPPER_KIND.SUCTION) {
    if (Math.abs(toolLengthMm - tip) > tol) {
      return `The TCP (${round(toolLengthMm)} mm from the flange) is not on the cup face (${round(tip)} mm = housing ${round(palm)} + cup ${round(hand.cupHeight)}). Change the cup height or the tool mount.`
    }
    return null
  }
  if (toolLengthMm < palm - tol || toolLengthMm > tip + tol) {
    return `The TCP (${round(toolLengthMm)} mm from the flange) is off the fingers (${round(palm)}–${round(tip)} mm). Change the finger length, the housing or the tool mount.`
  }
  return null
}

const round = (v) => Math.round(v * 10) / 10

/**
 * The wire `gripper` for a declared hand (contract v7), mm → m. Shape keys ride
 * only when declared — an undeclared shape stays absent and core/ judges the
 * segment, exactly as before (ADR-084 §3: behaviour changes only where a
 * declaration appears).
 *
 * @param {object} hand  a resolved (DECLARED) hand
 * @returns {object}
 */
export function wireGripperFromHand(hand) {
  const body = hand.body
    ? (hand.body.kind === HAND_BODY_KIND.CYLINDER
      ? { kind: 'cylinder', radius: mmToM(hand.body.radius), length: mmToM(hand.body.length) }
      : { kind: 'box', size: hand.body.size.map(mmToM) })
    : null
  if (hand.kind === GRIPPER_KIND.PARALLEL_JAW) {
    return {
      kind: hand.kind,
      maxOpening: mmToM(hand.maxOpening),
      ...(hand.fingerClearance != null ? { fingerClearance: mmToM(hand.fingerClearance) } : {}),
      ...(body ? {
        body,
        fingers: {
          length: mmToM(hand.fingers.length),
          thickness: mmToM(hand.fingers.thickness),
          width: mmToM(hand.fingers.width),
        },
      } : {}),
    }
  }
  return {
    kind: hand.kind,
    // The contract knows one cup: of several it gets the circle round them all, which asks too much room, never too little (ADR-266).
    cupDiameter: mmToM(2 * Math.max(...cupMiddles(hand).map(m => Math.hypot(m.x, m.y))) + hand.cupDiameter),
    ...(hand.sealTiltTolerance != null ? { sealTiltTolerance: hand.sealTiltTolerance } : {}),
    ...(body ? { body, cupHeight: mmToM(hand.cupHeight) } : {}),
    // N and a ratio — no length in either, so nothing to convert (ADR-156 D2).
    ...(hand.hold ? { hold: { force: hand.hold.force, friction: hand.hold.friction } } : {}),
  }
}

/**
 * The hand a robot declares — its flange-mounted tcp's `hand`, resolved — the ONE
 * reader shared by the grasp request, the arm's drawn tool and the panel (§1.1),
 * the twin of `robotTool.toolMountOf`. A robot with no tcp has no hand
 * (UNDECLARED): there is no interface to carry one.
 *
 * @param {{tcpFrame?: object|null}|null|undefined} robot
 * @returns {{state: string, hand: object|null, errors: string[]}}
 */
export function handOf(robot) {
  const tcp = robot?.tcpFrame ?? null
  return resolveHand(isFlangeMountedTcp(tcp) ? tcp.hand : undefined)
}
