/**
 * SensingCheckOffers — the checks a selected part can be asked, joined with the
 * ones the document already asks (ADR-197 S1b). Pure.
 *
 * One row per camera, one per hand, and per robot its reach, what it touches, whether it takes
 * hold, and three for each place to put a part down: whether it can (ADR-214), the way there (ADR-222), and whether it stays in the hand on it (ADR-228).
 * Two boxes can also be asked how much room there is between them (ADR-262): a check about both, so it is a row of either.
 * A row whose check exists carries the verdict; one without it is an offer to add. A row is matched by what
 * the check NAMES (its predicate's refs), so a check written in the file by hand is
 * the same row as one added here — there is no "added from the screen" mark.
 *
 * Nothing is filled in: a new check asks only the relation. How many pixels are
 * enough (`minPixels`), how far off the part may be set down (`margin`), how deep the grip must be (`gripDepth`), how far before the
 * part the straight approach starts (`preGraspDistance`) and how far the arm must stay
 * away from things (`clearance`) and from people (`peopleClearance`) are the user's.
 */

import { MOVE_TO_REACH, PHASE } from '../robotics/approachSurvey.js'
import { LEG } from '../robotics/cyclePath.js'
import { HELD_PART } from '../robotics/gripSurvey.js'
import { nearestStuck } from '../robotics/cannotMove.js'
import { isOwnPart } from '../robotics/armBody.js'
import { noMoveWords } from './NoMoveWords.js'
import { ADDED_CHECKS, isAddedCheck } from './AddedChecks.js'

const PRE_GRASP = Object.freeze({ key: 'preGraspDistance', label: 'straight approach over (mm)' })

const AWAY = Object.freeze([{ key: 'clearance', label: 'stay away from things by (mm)' }, { key: 'peopleClearance', label: 'stay away from people by (mm)' }])
const HOLD_VALUES = Object.freeze([{ key: 'gripDepth', label: 'how deep the fingers hold (mm)', needed: true }, { key: 'preGraspDistance', label: 'straight in and out over (mm)' }, ...AWAY])

/** Per kind: the predicate key that names the device, the question, and the values it may ask.
 *  `aroundIt` = the answer is about everything that stands around, so all of it has to be in the document. */
const ROW_BY_KIND = Object.freeze({
  camera_sees: Object.freeze({ deviceKey: 'camera', refWord: 'seen', question: (l, part) => `Can “${l}” see ${part}?`, values: Object.freeze([{ key: 'minPixels', label: 'pixels needed across it' }, { key: 'margin', label: 'still in view when the part is off its spot by (mm)' }]),
    wristValues: Object.freeze([{ key: 'lookDistance', label: 'picture taken from (mm)', needed: true }]) }),
  hand_fits:   Object.freeze({ deviceKey: 'hand', refWord: 'grip', question: (l, part) => `Can the hand of “${l}” grip ${part}?`, values: Object.freeze([{ key: 'gripDepth', label: 'grip depth needed (mm)' }]) }),
  robot_reach: Object.freeze({ deviceKey: 'robot', refWord: 'reach', question: (l, part) => `Can “${l}” reach ${part}?`, values: Object.freeze([PRE_GRASP]) }),
  can_grip:    Object.freeze({ deviceKey: 'robot', refWord: 'hold', aroundIt: true, question: (l, part) => `Can “${l}” take hold of ${part} where it is?`, values: HOLD_VALUES }),
  can_place:   Object.freeze({ deviceKey: 'robot', refWord: 'put', aroundIt: true, question: (l, part, place) => `Can “${l}” put ${part} down at “${place}” without changing its hold?`, values: HOLD_VALUES }),
  can_carry:   Object.freeze({ deviceKey: 'robot', refWord: 'carry', aroundIt: true, question: (l, part, place) => `Can “${l}” carry ${part} to “${place}” without touching anything?`,
    values: Object.freeze([...HOLD_VALUES.map(v => (v.key === 'preGraspDistance' ? { ...v, needed: true } : v)), { key: 'maxTurn', label: 'no joint turns more than, in one move (°)' }]) }),
  stays_held:  Object.freeze({ deviceKey: 'robot', refWord: 'keep', question: (l, part, place) => `Can “${l}” keep ${part} in its hand all the way to “${place}”?`,
    values: Object.freeze([{ key: 'safety', label: 'press this many times as hard as needed', needed: true }]) }),
  joints_keep_up: Object.freeze({ deviceKey: 'robot', refWord: 'keep_up', question: (l, part, place) => `Can the joints of “${l}” keep up on the way with ${part} to “${place}”?`, values: Object.freeze([]) }),
  collision_free: Object.freeze({ aroundIt: true, deviceKey: 'robot', refWord: 'clear', question: (l, part) => `Can “${l}” get ${part === 'it' ? 'there' : `to ${part}`} without touching anything?`,
    values: Object.freeze([PRE_GRASP, ...AWAY]) }),
  gap_between: Object.freeze({ deviceKey: 'other', refWord: 'gap', question: (l, part) => `Is “${l}” far enough from ${part}?`, values: Object.freeze([{ key: 'gap', label: 'room needed between them (mm)', needed: true }]) }),
})

/** @param {string} kind */
function rowOf(kind) {
  const row = ROW_BY_KIND[kind]
  if (!row) throw new Error(`SensingCheckOffers: undeclared check kind "${kind}" — add a row to ROW_BY_KIND`)
  return row
}

/** Does the answer depend on everything that stands around? A camera's does once an arm carries it. @param {{kind: string, wrist?: boolean}} device */
export const asksWhatIsAround = ({ kind, wrist }) => rowOf(kind).aroundIt === true || wrist === true

/** The kinds a part can be offered. */
export const OFFERED_CHECK_KINDS = Object.freeze(Object.keys(ROW_BY_KIND))

/**
 * The check to write when an offer is taken.
 * @param {string} kind
 * @param {string} deviceRef
 * @param {string} partRef
 * @param {string|null} [placeRef]  where it is put down, for a check that asks it
 * @returns {{ref: string, predicate: object}}
 */
export function sensingCheckFor(kind, deviceRef, partRef, placeRef = null) {
  const { deviceKey, refWord } = rowOf(kind)
  return {
    ref: `a_${refWord}_${deviceRef}_${partRef}${placeRef === null ? '' : `_${placeRef}`}`,
    predicate: { kind, [deviceKey]: deviceRef, target: partRef, ...(placeRef === null ? {} : { place: placeRef }), ...(isAddedCheck({ kind }) ? { by: { ...ADDED_CHECKS[kind].by } } : {}) },
  }
}

const names = (check, deviceKey, device, part) => check.predicate?.[deviceKey] === device && check.predicate.target === part

/** A value the check asks with; one that waits for a decision is not a number yet. */
const numberOr = (value) => (typeof value === 'number' ? value : null)

/**
 * @typedef {{kind: string, id: string|null, ref: string|null, label: string, wrist?: boolean, place?: {ref: string, name: string}}} SensingDevice
 *   `wrist` = a camera the arm carries; `place` = where the part would be put down
 *   `id` is null for a camera the screen does not have yet: where it stands waits for a value
 * @param {{partId: string, partRef: string|null, devices: SensingDevice[]}} sensing
 * @param {object[]} checks  `ContextService.projectChecks()`
 * @returns {Array<SensingDevice & {question: string, check: object|null, values: Array<{key: string, label: string, value: number|null}>}>}
 */
export function sensingCheckRows(sensing, checks) {
  return sensing.devices.flatMap(d => {
    const { deviceKey, question, values: own, wristValues } = rowOf(d.kind)
    const values = d.wrist ? [...wristValues, ...own] : own
    const asked = d.ref == null || sensing.partRef == null ? [] : (checks ?? []).filter(c =>
      c.kind === d.kind && (c.predicate.place ?? null) === (d.place?.ref ?? null)
      && (names(c, deviceKey, d.ref, sensing.partRef) || (d.kind === 'gap_between' && names(c, deviceKey, sensing.partRef, d.ref))))
    const row = check => ({ ...d, question: question(d.label, 'it', d.place?.name), check,
      values: values.map(v => ({ ...v, value: numberOr(check?.predicate?.[v.key]) })) })
    // Two checks about the same pair (two pixel counts, say) are two rows.
    return asked.length ? asked.map(row) : [row(null)]
  })
}

/**
 * The checks that ask about one of these things — the device or the part it
 * names — each with its question written out (ADR-201 D5).
 * @param {object[]|null|undefined} checks  `ContextService.projectChecks()`
 * @param {string[]} refs  document refs
 * @returns {Array<{ref: string, kind: string, status: 'pass'|'fail'|'blocked', question: string, about: {ref: string, name: string}[], why: string[]}>}
 *   `about` — the device and the part, named as in the question; `why` — what is behind the answer: what is missing, or what was found and not looked at
 */
export function checksNaming(checks, refs) {
  return (checks ?? []).flatMap(c => {
    const row = ROW_BY_KIND[c.kind]
    if (!row) return []   // a check about regions or numbers names no device and part
    const device = c.predicate[row.deviceKey], part = c.predicate.target, says = ref => c.screenNames?.[ref] ?? ref
    return [device, part, c.predicate.place].some(r => refs.includes(r))
      ? [{ ref: c.ref, kind: c.kind, status: c.status, question: row.question(says(device), `“${c.placeName ?? says(part)}”`, c.putName ?? c.predicate.place),
          about: [{ ref: device, name: says(device) }, { ref: part, name: c.placeName ?? says(part) }, ...(c.putName == null ? [] : [{ ref: c.predicate.place, name: c.putName }])],
          why: c.status === 'blocked' ? c.needs : [...cameraCheckLines(c), ...gripCheckLines(c), ...gapCheckLines(c).slice(0, 2), ...(c.violations?.some(v => v.kind === 'no_direction_reaches') ? [c.detail?.toReach ? toReachLine(c.detail.toReach) : 'the arm reaches it from no direction'] : [])] }] : []
  })
}

/** What stands before the things an answer leaves out. Said of the answer, not of the part: beside a “yes”, “not looked at” read as a second verdict (Issue 614). */
export const NOT_COVERED = 'this answer leaves out'

/**
 * What a check asks, in the words of the screen, or null for one that names no device and part.
 * @param {object} check  a row of `ContextService.projectChecks()`
 * @returns {string|null}
 */
export function checkQuestion(check) {
  // Two of these kinds are also written with their measurements listed, which name neither (`robot_reach`, `collision_free`).
  const row = ROW_BY_KIND[check.kind], { [row?.deviceKey]: device, target } = check.predicate ?? {}
  return row && device && target ? checksNaming([check], [check.predicate[row.deviceKey]])[0].question : null
}

/**
 * How much room there is, who measured it, and what that leaves out (ADR-262). No line for a check that has no answer.
 * @param {object} check  a row of `ContextService.projectChecks()`
 * @returns {string[]}
 */
export function gapCheckLines({ kind, detail: d, predicate }) {
  if (kind !== 'gap_between' || !d) return []
  const { by, method } = d, asked = predicate?.by.version ?? by.version
  return [
    d.gap < 0 ? `one is ${-d.gap} mm inside the other, ${d.needed} mm of room needed` : `${d.gap} mm between them, ${d.needed} mm needed`,
    `measured by ${method.name}${by.version === asked ? '' : ` (${by.version} of the tool, first asked of ${asked})`}`,
    ...d.assumes.map(a => `it takes as given: ${a}`),
    ...d.leavesOut.map(l => `${NOT_COVERED}: ${l}`),
  ]
}

/** Why a camera does not see it, one sentence per thing found. */
const WHY_NOT_SEEN = Object.freeze({
  out_of_view:        (v, d) => `${v.cornersOutside} of its ${d.corners} corners ${d.margin === null ? 'are' : 'can fall'} outside the view`,
  faces_away:         () => 'it is turned away from the camera',
  too_few_pixels:     v => (v.pixels === null ? 'its pixels cannot be counted: some of it is behind the camera' : `${v.pixels} pixels across it, ${v.required} needed`),
  hand_in_the_picture: v => `the robot's own hand is in front of it (${v.part})`,
  arm_does_not_get_there: v => `the arm cannot hold the camera ${v.lookDistance} mm away from it`,
  arm_touches:        v => `with the camera there, the ${v.part.replaceAll('_', ' ')} touches ${touched(v.by)}`,
  depth_out_of_range: v => `it is ${v.depth.near} to ${v.depth.far} mm away, the camera measures ${v.range.near} to ${v.range.far} mm`,
})

/**
 * What a camera's check found, in words (ADR-208): why not, and what was not looked at.
 * No line for a check that judged nothing.
 * @param {object} check  a row of `ContextService.projectChecks()`
 * @returns {string[]}
 */
export function cameraCheckLines(check) {
  if (check.kind !== 'camera_sees' || !check.detail) return []
  const unseen = [
    ...(check.detail.pixels === undefined ? ['how many pixels are on it'] : []),
    ...(check.detail.margin === null ? ['a part that stands off its spot'] : []),
    ...(check.detail.lookDistance === undefined ? [] : [...check.detail.notJudged, 'the way to where the picture is taken']),
  ]
  return [
    ...check.violations.map(v => {
      const say = WHY_NOT_SEEN[v.kind]
      if (!say) throw new Error(`cameraCheckLines: undeclared violation "${v.kind}"`)
      return say(v, check.detail)
    }),
    ...(unseen.length ? [`${NOT_COVERED}: ${unseen.join(', ')}`] : []),
  ]
}

const PHASE_WORDS = Object.freeze({
  [PHASE.AT_PART]: 'at the part',
  [PHASE.LINE]: 'on the straight approach',
  [PHASE.JOINT_MOVE]: 'on the way from the rest pose',
})

/** Which way and how far the part would have to move, one sentence per way (ADR-197). */
const TO_REACH = Object.freeze({
  [MOVE_TO_REACH.NEARER]:      t => `too far: it is ${t.away} mm from the base and the arm gets there once it is ${t.mm} mm nearer`,
  [MOVE_TO_REACH.FURTHER]:     t => `too close: it is ${t.away} mm from the base and the arm gets there once it is ${t.mm} mm further out`,
  [MOVE_TO_REACH.TO_SHOULDER]: t => `too high or too low: the arm gets there once it is ${t.mm} mm nearer to the shoulder`,
  [MOVE_TO_REACH.NOWHERE]:     () => 'moving it straight at the arm does not help: the size of the part or the joint limits are in the way',
})

/** @param {{move: string, mm: number|null, away: number}} t */
function toReachLine(t) {
  const say = TO_REACH[t.move]
  if (!say) throw new Error(`toReachLine: undeclared move "${t.move}"`)
  return say(t)
}

/**
 * What an arm's check found, in words (ADR-197 D9): from how many of the directions,
 * what was asked, and what stopped the others. No line for a check that measured
 * nothing here. The share carries no colour: nobody has declared how small is too small.
 * @param {object} check  a row of `ContextService.projectChecks()`
 * @returns {string[]}
 */
export function armCheckLines(check) {
  const d = check.detail
  if (!Number.isFinite(d?.directions)) return []
  const lines = [`works from ${d.ok} of ${d.directions} directions around the part`
    + (d.ok < d.reached ? ` (${d.reached} reach it)` : '')]
  lines.push(`asked ${d.asked.map(p => PHASE_WORDS[p] ?? undeclaredPhase(p)).join(', ')}${d.asked.length === 1 ? ' only' : ''}`)
  if (d.toReach) lines.unshift(toReachLine(d.toReach))
  if (d.ok === 0) {
    // How far to move the part already says how much is missing (#615): not said twice.
    if (!d.toReach) lines.push(...unreachedLines(d))
    for (const s of d.stopped.slice(0, 3)) {
      lines.push(s.by === null ? `${s.directions}: ${noMoveWords(s.stuck)}`
        : `${s.directions}: ${meets(s, d)} ${PHASE_WORDS[s.phase]}`)
    }
  }
  if (d.obstacles?.length === 0) lines.push('there is nothing else in the requirements to touch')
  lines.push(...peopleLines(d))
  for (const n of d.asBox ?? []) lines.push(`“${n}” is imported: looked at as the box around it`)
  for (const n of d.notJudged ?? []) lines.push(`${NOT_COVERED}: ${n}`)
  return lines
}

/**
 * The arm pose an answer can be shown with (ADR-197 D10), or null when it has none:
 * a "yes" shows a pose that works, a "no" the one where the most directions stopped.
 * "Cannot tell yet" shows none, even where a pose was found on the way — it is no answer.
 * @param {object|null|undefined} check  a row of `ContextService.projectChecks()`
 * @returns {{robot: string, target: string, joints: number[], words: string, width?: number}|null}
 *   `robot` / `target` = the refs the check names
 */
export function armCheckPose(check) {
  const pose = poseOf(check)
  return pose && { ...pose, ...heldWidthOf(check) }
}
/** How wide the fingers stand apart in that pose, mm, of a hand that is another one then (ADR-266); none = it is open. @returns {{width?: number}} */
export function heldWidthOf({ status, detail: d }) {
  if (!d?.carry && !Number.isFinite(d?.ways)) return {}
  const shown = d.carry || status === 'pass' ? d.example : nearestStuck(d)?.joints ? nearestStuck(d) : d.nearest ?? d.stopped?.[0]
  return shown?.width === undefined ? {} : { width: shown.width }
}
function poseOf(check) {
  const d = check?.detail
  if (d?.carry) {
    const { robot, target } = check.predicate, [stop] = check.violations
    if (!d.example || check.status === 'blocked') return null
    return { robot, target, joints: d.example.joints, words: stop ? `where ${meets(stop, d)} ${MOVE_WORDS[stop.phase]}${stop.phase === LEG.CARRY ? ' (the part is drawn where it is picked)' : ''}` : 'the middle of the way across' }
  }
  if (d?.rates) return { robot: check.predicate.robot, target: check.predicate.target, joints: d.rates.tightest.joints, words: `where J${d.rates.tightest.joint + 1} is asked the most of what it can do, ${LEG_WORDS[d.rates.tightest.phase]}` }
  if (Number.isFinite(d?.ways)) return holdPose(check)
  if (d?.lookDistance !== undefined) {
    return check.status === 'pass' && d.example ? { robot: d.robot, target: check.predicate.target, joints: d.example.joints, words: 'a pose that takes the picture' } : null
  }
  if (!Number.isFinite(d?.directions)) return null
  const { robot, target } = check.predicate
  if (check.status === 'pass' && d.example) {
    return { robot, target, joints: d.example.joints, words: `one of the ${d.ok} directions that work` }
  }
  const s = check.status === 'fail' ? d.stopped?.[0] : null
  if (!s) return null
  return { robot, target, joints: s.joints, words: s.by === null ? `where ${noMoveWords(s.stuck)}`
    : `where the ${meets(s, d)} ${PHASE_WORDS[s.phase] ?? undeclaredPhase(s.phase)}` }
}

const HOLD_WORDS = Object.freeze({
  pick: Object.freeze({ [PHASE.AT_PART]: 'holding the part where it is', [PHASE.LINE]: 'on the straight way in and out' }),
  put:  Object.freeze({ [PHASE.AT_PART]: 'holding the part where it is put down', [PHASE.LINE]: 'on the straight way in and out where it is put down' }),
})

function holdPose({ status, detail: d, predicate: { robot, target } }) {
  if (status === 'pass' && d.example) {
    return { robot, target, joints: d.example.joints, words: d.at === 'put' ? 'a pose that puts the part down (the part is drawn where it is picked)' : 'a pose that holds the part' }
  }
  // A way that holds the part and only cannot go on came nearer than one that touches something.
  const near = status === 'fail' ? nearestStuck(d) : null
  if (near?.joints) return { robot, target, joints: near.joints, words: `where ${noMoveWords(near.stuck)}` }
  const s = status === 'fail' ? d.nearest ?? d.stopped[0] : null
  if (!s) return null
  return { robot, target, joints: s.joints, words: `where ${s.part === HELD_PART ? '' : 'the '}${lacks(s, d)} ${HOLD_WORDS[d.at][s.phase]}` }
}

/** The ways no pose of the arm does, under why. */
const unreachedLines = (/** @type {{unreached: {directions: number, stuck: import('./NoMoveWords.js').Stuck}[]}} */ { unreached }) => unreached.map(u => `${u.directions}: ${noMoveWords(u.stuck)}`)

/** Why there is no way to hold it, one sentence per thing found. */
const WHY_NOT_HELD = Object.freeze({
  no_side_fits_stroke: v => `no side of it fits between the fingers: its sides are ${v.widths.join(', ')} mm, the hand opens to ${v.stroke.max} mm and wants ${v.fingerClearance} mm to spare`,
  grip_too_shallow:    v => `the fingers cannot hold ${v.gripDepth} mm deep: they are ${v.fingerLength} mm long`,
  no_face_for_cups:    v => `no face of it takes all the cups (they need ${v.need.map(n => Math.round(n * 10) / 10).join(' × ')} mm)`,
  no_face_for_cup:     v => `no face of it is as wide as the cup (${v.cupDiameter} mm)`,
  no_way_to_hold_reaches: v => `the arm reaches no way to hold it ${v.at === 'put' ? 'where it is put down' : 'where it is'}`,
  no_room_to_put_down: v => `“${v.by}” is where the part would stand`,
  no_shared_grip:      v => `held as it is picked it cannot be put down: ${v.atPick} ways pick it up and ${v.atPlace} others would put it down, none does both`,
  touches:             null,   // said below, counted
  line_not_followed:   null,
})

/**
 * What a check about holding a part found, in words (ADR-214): in how many ways, how far the
 * hand leans, what stopped the others, and what was not looked at.
 * @param {object} check  a row of `ContextService.projectChecks()`
 * @returns {string[]}
 */
export function gripCheckLines(check) {
  const d = check.detail
  if (d?.carry) return carryLines(check)
  if (d?.held) return heldLines(d.held)
  if (d?.rates) return rateLines(check.violations, d.rates)
  const whyNot = () => check.violations.flatMap(v => {
    const say = WHY_NOT_HELD[v.kind]
    if (say === undefined) throw new Error(`gripCheckLines: undeclared violation "${v.kind}"`)
    return say === null ? [] : [say(v)]
  })
  if (check.kind === 'hand_fits') return whyNot()
  if (!Number.isFinite(d?.ways)) return []
  const putting = check.kind !== 'can_grip'
  const lines = whyNot()
  if (check.status === 'pass') {
    lines.push(putting ? `${d.ok} of the ${d.gripped} ways that pick it up also put it down${d.turn === 0 ? '' : `, turned ${d.turn}°`}` : `works in ${d.ok} of ${d.ways} ways to hold it`)
    if (!d.isCup) lines.push(d.example.lean === 0 ? 'the hand can go straight at a face' : `the hand has to lean ${d.example.lean}°`)
  } else {
    if (putting && d.at === 'pick') lines.unshift('it cannot be picked up to begin with:')
    // First those that hold the part and only cannot go on: they came nearest, and the arm is shown there (`holdPose`).
    const stuck = d.stopped.filter(s => s.stuck).sort((a, b) => b.stuck.along - a.stuck.along)
    if (d.nearest) lines.push(`nearest to working: ${d.nearest.lean === 0 ? 'straight at a face' : `leaning ${d.nearest.lean}°`}, ${lacks(d.nearest, d)}`)
    lines.push(...stuck.map(s => `${s.directions}: ${noMoveWords(s.stuck)}`), ...unreachedLines(d))
    for (const s of d.stopped.filter(s => !s.stuck).slice(0, 3)) lines.push(`${s.directions}: ${meets(s, d)} ${HOLD_WORDS[d.at][s.phase]}`)
  }
  if (putting && d.at === 'put' && !d.turnsSaid) lines.push('only the direction of the place is asked: nobody has said that another is fine')
  if (d.obstacles.length === 0) lines.push('there is nothing else in the requirements to touch')
  lines.push(...peopleLines(d))
  for (const n of d.asBox ?? []) lines.push(`“${n}” is imported: looked at as the box around it`)
  const unseen = [...d.notJudged, ...(d.asked.includes(PHASE.LINE) ? [] : ['the way in and out']), 'the way there', 'whether the part slips']
  return [...lines, `${NOT_COVERED}: ${unseen.join(', ')}`]
}

/** Which of the moves of a carrying, each on its own (原則 #31). */
const MOVE_WORDS = Object.freeze({ [LEG.TO_PART]: 'on the way to the part', [LEG.CARRY]: 'on the way across', [LEG.BACK]: 'on the way back' })

/** What the way between the two places came to (ADR-222), and the ways there and back (ADR-223). */
function carryLines({ violations, detail: d }) {
  const { maxTurn, from } = d.carry
  const lines = violations.map(v => {
    switch (v.kind) {
      case 'touches_on_the_way': return `${MOVE_WORDS[v.phase]}, ${meets(v, d)}`
      case 'changes_form': return 'every way crosses a singularity: it turns the shoulder, the elbow or the wrist over to its other side, and the arm would swing round'
      case 'turns_too_far': return `every way turns a joint ${v.turn}° or more, and ${v.maxTurn}° is allowed`
      default: throw new Error(`gripCheckLines: undeclared violation "${v.kind}"`)
    }
  })
  if (violations.length === 0) {
    lines.push(`${from ? 'one way there, across and back' : 'one way across'} touches nothing; the joint that turns most in one move turns ${d.example.turn}°`, d.example.lean === 0 ? 'the hand goes straight at a face' : `the hand leans ${d.example.lean}°`)
  } else if (maxTurn !== null && violations[0].kind === 'touches_on_the_way') lines.push(`ways that turn a joint more than ${maxTurn}° are not taken`)
  if (violations[0]?.kind !== 'changes_form') lines.push('shoulder, elbow and wrist stay on their side all the way, so the arm does not swing round')
  if (from) lines.push(`begins and ends where “${from}” takes the picture`)
  if (d.obstacles.length === 0) lines.push('there is nothing else in the requirements to touch')
  lines.push(...peopleLines(d))
  for (const n of d.asBox ?? []) lines.push(`“${n}” is imported: looked at as the box around it`)
  return [...lines, `${NOT_COVERED}: ${[...d.notJudged, ...(from ? [] : ['the way to the part and back']), 'a way round what is in the way', 'whether the part slips'].join(', ')}`]
}

/** Where on the way a grip is asked most. */
const HELD_WORDS = Object.freeze({ [LEG.LIFT]: 'lifting it', [LEG.CARRY]: 'carrying it across', [LEG.LOWER]: 'setting it down' })
const newtons = (/** @type {number} */ n) => `${n < 10 ? n.toFixed(1) : Math.round(n)} N`

/** What the way asks of the fingers (ADR-228). */
function heldLines({ cup, peels, given, wanted, force, safety, phase, slide, twist, slip, friction }) {
  const stands = slip === null ? given < wanted ? ['it is held, but with less than the margin asked for'] : []
    : slip.phase === LEG.LIFT ? [slip.by === 'weight' ? 'it is not lifted: its weight alone is too much for the grip' : 'it slips out as the lift speeds up; its weight alone would be held']
      : [`it drops ${HELD_WORDS[slip.phase]}, ${slip.at < 0.01 ? 'as it sets off' : `${Math.round(slip.at * 100)} % of the way`}: ${slip.by === 'weight' ? 'turned like that its weight alone is too much' : 'its weight alone would be held, the speeding up is too much'}`]
  if (cup) return [
    ...stands,
    `the cup sucks with ${newtons(given)}, and ${newtons(wanted)} is needed: ${newtons(force)} to just keep it, times ${safety}`,
    `most is asked while ${HELD_WORDS[phase]}, ${peels ? 'to keep the edge of the cup from peeling off, for the part hangs beside it or swings' : 'to keep the part from sliding on the cup'}`,
    peels ? 'a stronger vacuum, a wider cup, or taking hold nearer to the middle of its weight helps; friction does not' : frictionLine(friction, given),
    `${NOT_COVERED}: a leak, a face that is not flat or not clean, the give of the bellows, a jolt or an emergency stop`,
  ]
  return [
    ...stands,
    `each finger presses with ${newtons(given)}, and ${newtons(wanted)} is needed: ${newtons(force)} to just keep it, times ${safety}`,
    `most is asked while ${HELD_WORDS[phase]}, ${twist > slide ? 'more to keep it from turning between the fingers than from sliding' : 'more to keep it from sliding than from turning between the fingers'}`,
    frictionLine(friction, given),
    `${NOT_COVERED}: pressure that is not even, a jolt or an emergency stop, an oily face`,
  ]
}

/** How far the friction may go down at this grip. Rounded up: the friction that is written still does. */
function frictionLine({ given, safe, keeps, phase, lifts }, force) {
  if (!Number.isFinite(keeps)) return `pressing with ${newtons(force)}, no friction keeps it`
  const up = (/** @type {number} */ x) => (Math.ceil(x * 100 - 1e-9) / 100).toFixed(2)
  return `friction is ${given} now: ${Number.isFinite(safe) ? `the margin needs ${up(safe)}` : 'no friction gives the margin'}, under ${up(keeps)} it slips ${HELD_WORDS[phase]}, under ${up(lifts)} its weight alone keeps it from being lifted`
}

/** On which leg a joint is asked. */
const LEG_WORDS = Object.freeze({ [LEG.CARRY]: HELD_WORDS[LEG.CARRY], [LEG.TO_PART]: 'moving to the part', [LEG.DOWN]: 'going straight in to the part', [LEG.LIFT]: 'drawing the part straight back', [LEG.LOWER]: 'putting it straight down', [LEG.LEAVE]: 'drawing back from it', [LEG.BACK]: 'moving back' })
const RATE = Object.freeze({ speed: Object.freeze({ does: 'turn at', unit: '°/s' }), acceleration: Object.freeze({ does: 'speed up at', unit: '°/s²' }) })

/** What the way asks of the joints (ADR-255). @param {any[]} violations @param {import('./JointsKeepUp.js').JointRates} rates */
function rateLines([no], { tightest: t }) {
  const { does, unit } = RATE[t.what], value = Number.isFinite(t.value) ? `${Math.round(t.value)} ${unit}` : 'no end of it', others = (no?.joints ?? []).filter(j => j !== t.joint + 1)
  const spot = `${LEG_WORDS[t.phase]}${t.along === null ? '' : t.at < 0.01 ? ', as it sets off' : t.at > 0.99 ? ', as it stops' : `, ${Math.round(t.along)} mm along`}`
  return [
    no ? `J${t.joint + 1} would have to ${does} ${value} ${spot}, over its limit of ${t.limit} ${unit}: a real arm may stop there` : `the tightest is J${t.joint + 1}: it has to ${does} ${value} ${spot}, and its limit is ${t.limit} ${unit}`,
    ...(t.near ? [`${t.near.joint === 'elbow' ? `the elbow is only ${Math.round(t.near.off)}° from stretched out` : `the wrist is only ${Math.round(t.near.off)}° from lined up`} there, where joints turn much for a small step of the hand`] : []),
    ...(others.length ? [`over the limit too: ${others.map(j => `J${j}`).join(', ')}`] : []),
    ...(no ? [t.along === null ? 'a slower joint speed or acceleration helps' : 'a gentler straight way helps, or the arm less stretched out'] : []),
    'not looked at: the torque that takes with this load, how the controller rounds the speeding up',
  ]
}

/** How much room is missing where a way came near to working; else what is touched. `short`: `Nearly` of `gripSurvey`. */
function lacks(s, d) {
  if (s.short == null) return meets(s, d)
  const { part, people } = metBy(s, d)
  return `${part} needs ${missingRoom(s.short)} more room to “${s.by}”${people ? ', where people walk,' : ''}`
}
/** In whole mm, rounded up, for with less it is not enough; a hair over a whole one is how it was found. */
export const missingRoom = (/** @type {number} */ short) => `${Math.max(1, Math.ceil(short - 0.1))} mm`

/** A thing of the cell by its name, a part of the arm itself as what it is. */
export const touched = (/** @type {string} */ by) => (isOwnPart(by) ? by : `“${by}”`)

/** What stopped the arm: a thing it touches, or a place people walk. */
function meets(s, d) {
  const { part, people } = metBy(s, d)
  return people ? `${part} comes into “${s.by}”, where people walk,` : `${part} touches ${touched(s.by)}`
}

const metBy = (s, d) => ({ part: s.part === HELD_PART ? 'the part in the hand' : s.part.replaceAll('_', ' '), people: d.people?.routes.includes(s.by) ?? false })

const quoted = refs => refs.map(r => `“${r}”`).join(', ')

/**
 * What the answer says about people (ADR-197 D11) — also when it says nothing about them.
 * @param {object} d  a check's `detail`
 * @returns {string[]}
 */
export function peopleLines(d) {
  if (!d.people) return []
  const { routes, within } = d.people
  const far = routes.filter(r => !within.includes(r))
  return [
    ...(routes.length === 0 ? ['people are not looked at: no route says that people walk on it'] : []),
    ...(within.length ? [`looked at where people walk: ${quoted(within)}`] : []),
    ...(far.length ? [`no pose of the arm reaches ${quoted(far)}, where people walk`] : []),
    ...((d.unsaid ?? []).length ? [`not said whether people walk on ${quoted(d.unsaid)}`] : []),
    ...(routes.length ? ['only the way to the part is looked at — this is not a safety assessment'] : []),
  ]
}

function undeclaredPhase(p) { throw new Error(`armCheckLines: undeclared phase "${p}"`) }
