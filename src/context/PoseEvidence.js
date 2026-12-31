/**
 * PoseEvidence — the arm pose an answer is shown with, asked of somebody else (ADR-259).
 * What the answer claims about that pose, the pose as a question of `@easy-extrude/proof-contract`,
 * and how what comes back stands to the claim. Pure; it knows no proof function.
 *
 * Nothing is judged here, and the answer of the check stays what it is: one pose that was looked at
 * twice says little about all the others the check has asked.
 *
 * @module context/PoseEvidence
 */

import { armCheckPose } from './SensingCheckOffers.js'
import { readAround, readRobot } from './ArmPreconditions.js'
import { AT, readHold } from './GripPreconditions.js'
import { tcpUnder } from './WristCamera.js'
import { readTarget } from './SensingPreconditions.js'
import { nearestStuck } from '../robotics/cannotMove.js'
import { heldInFlange, LEG } from '../robotics/cyclePath.js'
import { HELD_PART } from '../robotics/gripSurvey.js'
import { PHASE } from '../robotics/approachSurvey.js'
import { axesOf, isOwnPart, posedParts } from '../robotics/armBody.js'
import { partPutDown } from '../domain/putPlace.js'
import { handTipZ } from '../domain/robotHand.js'
import { quaternionFromBasis } from '../domain/visionCamera.js'

/** The version of `@easy-extrude/proof-contract` that is spoken here. */
export const PROOF_CONTRACT_VERSION = 1
const QUESTION = 'pose_is_clear'

/** How what was asked of somebody else stands to the answer; no evidence at all = nobody has asked. */
export const EVIDENCE = Object.freeze({ ASKING: 'asking', AGREES: 'agrees', DISAGREES: 'disagrees', CANNOT_TELL: 'cannot_tell' })

/**
 * @typedef {{touches: false}|{touches: true, moving: string, standing: string}} PoseClaim
 * @typedef {{name: 'gap', value: number, needed: number, unit: 'mm', between: {moving: string, standing: string}}} Gap
 * @typedef {{status: 'pass'|'fail', by: {id: string, version: string}, method: {kind: string, name: string, ref?: string}, numbers: Gap[], assumes: string[], leavesOut: string[]}} ProofAnswer
 * @typedef {{kind: 'asking'}
 *   |{kind: 'agrees'|'disagrees', answer: ProofAnswer, about: Gap|null, rounding: boolean, notHanded: string[]}
 *   |{kind: 'cannot_tell', reason: string}} Evidence
 *   `about` — the gap to be read: the one the claim is about, else the nearest; `rounding` — they differ by no more than the shapes here are drawn too large;
 *   `notHanded` — what was not in the question
 */

/**
 * What an answer says about touching, at the very pose the arm shows; null = nothing: it shows none, or it
 * says that the arm cannot get there or go on, or that it touches itself: only what stands around is asked.
 * @param {object} check  a row of `ContextService.rowsOfMany().checks`
 * @returns {PoseClaim|null}
 */
export function poseClaimOf(check) {
  const { kind, status, detail: d, violations } = check
  // Only an answer that looked at what is around says `within` (ArmPreconditions).
  if (!armCheckPose(check) || !d.within || !(kind === 'collision_free' || kind === 'camera_sees' || Number.isFinite(d.ways) || d.carry)) return null
  if (status === 'pass') return { touches: false }
  if (d.carry) return isOwnPart(violations[0].by) ? null : { touches: true, moving: violations[0].part, standing: violations[0].by }
  // The pose of a way that is stuck is shown before one that touches (`armCheckPose`).
  if (Number.isFinite(d.ways) && nearestStuck(d)?.joints) return null
  const s = d.nearest ?? d.stopped[0]
  // A held part that touches on its way out does so farther on than the pose that is shown.
  return s.by === null || isOwnPart(s.by) || s.part === HELD_PART ? null : { touches: true, moving: s.part, standing: s.by }
}

/**
 * The pose an answer is shown with, as a question anybody can answer.
 * @param {object} check  a row for which `poseClaimOf` is not null; its predicate's numbers are resolved
 * @param {object} layout  `layoutForChecks(doc)` with the values the answer is about
 * @param {(modelId: string) => import('./ArmPreconditions.js').Arm} armOf
 * @param {Array<{name: string, corners?: object[]}>} unseen  what only the screen shows
 * @returns {{question: object, notHanded: string[]}}
 */
export function poseQuestion(check, layout, armOf, unseen) {
  const { predicate: p, detail: d } = check
  const { joints } = armCheckPose(check)
  // Imported shapes are looked at as boxes, and only once the document alone gave a yes.
  const enclosed = d.asBox ? unseen.flatMap(b => (b.corners?.length ? [{ name: b.name, corners: b.corners }] : [])) : []
  const { r, arm, obstacles, part, held } = surroundingsOf(check, layout, armOf, enclosed)
  const posed = posedParts(arm.body, held ? [...r.tool, held] : r.tool, r.base, joints), last = posed.turning(0)
  const moving = [...posed.fixed, ...last.arm, ...last.tool]
  const keepAway = d.lookDistance === undefined ? p.clearance ?? 0 : 0
  const standing = obstacles.map(o => ({ ...solidOf(o.ref, o.box), keepAway: o.clearance ?? keepAway }))
  if (part) standing.push({ ...solidOf(p.target, part.box), keepAway: 0 })
  return {
    question: {
      contractVersion: PROOF_CONTRACT_VERSION, question: QUESTION, unit: 'mm',
      moving: moving.map(m => solidOf(m.part, m)), standing,
      mayTouch: part ? [...new Set(last.tool.map(t => t.part).filter(part.mayTouch))].map(name => ({ moving: name, standing: p.target })) : [],
    },
    notHanded: [...(Number.isFinite(d.ways) ? ['the part in the hand'] : []), ...(d.notJudged ?? [])],
  }
}

/** The arm, what stands around it, and the part it is about: standing somewhere (`part`), or in the hand (`held`). */
function surroundingsOf({ predicate: p, detail: d }, layout, armOf, enclosed) {
  const entities = layout.entities.filter(Boolean), byRef = new Map(entities.map(e => [e.ref, e]))
  if (p.kind === 'collision_free' || p.kind === 'camera_sees') {
    const wrist = p.kind === 'camera_sees', robot = wrist ? d.robot : p.robot
    const r = /** @type {any} */ (readRobot(byRef, entities, robot, p.kind)), arm = armOf(r.modelId)
    // To the camera the part is one more thing not to touch.
    const { obstacles } = readAround(entities, wrist ? null : p.target).of(wrist ? { robot } : p, r, arm, enclosed)
    if (wrist) return { r, arm, obstacles, part: null, held: null }
    const { target } = readTarget(byRef, p.target, p.kind)
    const onTheWay = d.ok === 0 && d.stopped[0].phase === PHASE.JOINT_MOVE
    return { r, arm, obstacles, held: null, part: { box: boxAt(target.center, target.rotation, target.size), mayTouch: () => !onTheWay } }
  }
  const { r, arm, obstacles, target, put } = /** @type {any} */ (readHold(p, layout, armOf, { enclosed }))
  if (d.carry) {
    const { held, size, pick, put: down, touch, legs } = d.carry.cycle, phase = touch ? legs[touch.leg].phase : LEG.CARRY
    if (phase === LEG.CARRY) return { r, arm, obstacles, part: null, held: heldInFlange(held, size, handTipZ(r.hand)) }
    const stand = phase === LEG.TO_PART ? pick : down
    return { r, arm, obstacles, held: null, part: { box: boxAt(stand.center, stand.rotation, size), mayTouch: () => false } }
  }
  const down = d.at === AT.PUT ? partPutDown(put.pose, target.size, d.turn) : null
  return { r, arm, obstacles, held: null, part: { box: boxAt(down?.position ?? target.center, down?.rotation ?? target.rotation, target.size), mayTouch: holds } }
}

const holds = (/** @type {string} */ part) => part === 'tool finger' || part === 'tool cup'
const boxAt = (c, rotation, size) => ({ center: [c.x, c.y, c.z], axes: axesOf(rotation), half: [size.x / 2, size.y / 2, size.z / 2], round: false })
const vec = ([x, y, z]) => ({ x, y, z })

function solidOf(name, { center, axes, half, round }) {
  return {
    name, position: vec(center), rotation: quaternionFromBasis(...axes.map(vec)),
    shape: round ? { kind: 'cylinder', radius: half[0], length: half[2] * 2 } : { kind: 'box', size: vec(half.map(h => h * 2)) },
  }
}

/** Shapes are taken a little too large here: a cylinder as a prism around it (mm), and what must stay `needed` away as a box grown by that, corners too. */
const PRISM_OVER = 1.5
const withinRounding = ({ value, needed }) => value > needed && value <= needed * Math.sqrt(3) + PRISM_OVER

/**
 * What a proof function sent back, against what the answer claims. Anything that is not an answer of
 * the contract is no answer: never a yes, never a no.
 * @param {PoseClaim} claim @param {any} reply @param {string[]} notHanded
 * @returns {Evidence}
 */
export function evidenceOf(claim, reply, notHanded) {
  const cannotTell = (/** @type {string} */ reason) => /** @type {Evidence} */ ({ kind: EVIDENCE.CANNOT_TELL, reason })
  if (!isAnswer(reply)) return cannotTell('what came back is not an answer')
  if (reply.status === 'blocked') return cannotTell(reply.reason)
  const ofClaim = claim.touches ? reply.numbers.find(n => n.between.moving === claim.moving && n.between.standing === claim.standing) : null
  const agrees = claim.touches ? reply.status === 'fail' && !!ofClaim && ofClaim.value <= ofClaim.needed : reply.status === 'pass'
  const about = ofClaim ?? (agrees ? null : reply.numbers.find(n => n.value <= n.needed)) ?? reply.numbers[0] ?? null
  return { kind: agrees ? EVIDENCE.AGREES : EVIDENCE.DISAGREES, answer: reply, about, rounding: !agrees && claim.touches && !!about && withinRounding(about), notHanded }
}

const isText = x => typeof x === 'string' && x !== ''
const areTexts = x => Array.isArray(x) && x.every(isText)
const isGap = n => n?.name === 'gap' && Number.isFinite(n.value) && Number.isFinite(n.needed) && n.unit === 'mm' && isText(n.between?.moving) && isText(n.between?.standing)

/** Is it an answer as `answer.schema.json` has it? By hand, for a schema validator would be loaded by everybody who opens the page. */
export function isAnswer(a) {
  if (a?.contractVersion !== PROOF_CONTRACT_VERSION || a.question !== QUESTION) return false
  if (!isText(a.by?.id) || !isText(a.by.version) || !isText(a.method?.name) || !isText(a.method.kind)) return false
  if (!Array.isArray(a.numbers) || !a.numbers.every(isGap) || !areTexts(a.assumes) || !areTexts(a.leavesOut)) return false
  if (a.status === 'blocked') return isText(a.reason)
  // The numbers have to say the same as the word before them.
  return a.status === 'pass' ? a.numbers.every(n => n.value > n.needed) : a.status === 'fail' && a.numbers.some(n => n.value <= n.needed)
}
