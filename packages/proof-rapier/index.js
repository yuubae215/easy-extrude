/**
 * proof-rapier — is this one pose clear, and is there room enough between two things? The solids of the
 * question are laid out in Rapier and the shortest distances are read.
 *
 * It knows `@easy-extrude/proof-contract` and nothing of the program that asks.
 */
import RAPIER from '@dimforge/rapier3d-compat'

const CONTRACT_VERSION = 2
/** Who answers, whatever is asked. */
const SAYS = Object.freeze({
  contractVersion: CONTRACT_VERSION,
  by: Object.freeze({ id: '@easy-extrude/proof-rapier', version: '0.2.0' }),
  method: Object.freeze({ kind: 'geometry', name: 'Rapier', ref: 'https://rapier.rs' }),
})
/** The questions answered here, by their name. */
const ANSWERS = Object.freeze({ pose_is_clear: poseIsClear, gap_between: gapBetween })

/** Rapier's tolerances are made for things some metres large, so it is asked in metres. */
const M = 0.001
/** How far apart two solids may be and still be measured, m: beyond the reach of any arm. */
const FAR = 100
/** Rapier's cylinder stands along Y, the contract's along Z: a quarter turn about X. */
const Z_FROM_Y = Object.freeze({ x: Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 })

/**
 * Loads the tool. After that every question is answered at once, so that one can be asked a hundred times in a row.
 * @returns {Promise<(question: object) => object>}  a question of the contract in, `answer.schema.json` out
 */
export async function load() {
  await RAPIER.init()
  return question => {
    const answer = question?.contractVersion === CONTRACT_VERSION && Object.hasOwn(ANSWERS, question.question) && ANSWERS[question.question]
    if (answer) return { ...SAYS, question: question.question, ...answer(question) }
    const asked = Object.keys(ANSWERS)
    return { ...SAYS, question: asked.includes(question?.question) ? question.question : asked[0], status: 'blocked',
      reason: `this function answers ${asked.map(q => `“${q}”`).join(' and ')} of version ${CONTRACT_VERSION} of the contract`, numbers: [], assumes: [], leavesOut: [] }
  }
}

/** Is every moving solid farther than asked from every standing one? */
function poseIsClear(question) {
  const moving = question.moving.map(solidOf), standing = question.standing.map(solidOf)
  /** By pair of names: the gap that is worst against what was asked. @type {Map<string, object>} */
  const pairs = new Map()
  for (const a of moving) for (const b of standing) {
    if (question.mayTouch.some(p => p.moving === a.name && p.standing === b.name)) continue
    const value = distance(a, b)
    const key = JSON.stringify([a.name, b.name]), before = pairs.get(key)
    if (!before || value - b.keepAway < before.value - before.needed) pairs.set(key, { name: 'gap', value, needed: b.keepAway, unit: 'mm', between: { moving: a.name, standing: b.name } })
  }
  const byGap = [...pairs.values()].sort((a, b) => a.value - b.value)
  const tooClose = byGap.filter(isTooClose)
  return {
    status: tooClose.length ? 'fail' : 'pass',
    numbers: byGap.filter((n, i) => i === 0 || isTooClose(n)),
    assumes: ['every thing is the box or the cylinder it was given as'],
    leavesOut: ['the way to this pose and from it', 'the moving parts against each other'],
  }
}

/**
 * The shortest distance, m, below 0 when one is in the other. Of two solids that all but graze, Rapier
 * says nothing about once in 30 000 (every case found lay within 0.3 mm of touching): they are then
 * 0 apart if it says they meet, and otherwise measured again 1 µm to the side.
 */
function gapOf(a, b) {
  const measure = at => a.shape.contactShape(at, a.turn, b.shape, b.at, b.turn, FAR)?.distance
  return measure(a.at) ?? (a.shape.intersectsShape(a.at, a.turn, b.shape, b.at, b.turn) ? 0 : measure({ ...a.at, x: a.at.x + 1e-6 }) ?? Infinity)
}

const isTooClose = ({ value, needed }) => value <= needed

/** Is the shortest distance between the two things at least what is needed? */
function gapBetween({ one, other, needed }) {
  const solids = thing => thing.solids.map(s => solidOf({ ...s, name: thing.name }))
  const mine = solids(one), theirs = solids(other)
  // Told to 0.01 mm: Rapier works in single precision, and 235 mm asked of 235 mm must not come out as a hair less.
  const value = Math.round(Math.min(...mine.flatMap(a => theirs.map(b => distance(a, b)))) * 100) / 100
  return {
    status: value >= needed ? 'pass' : 'fail',
    numbers: [{ name: 'gap', value, needed, unit: 'mm', between: { one: one.name, other: other.name } }],
    assumes: ['every thing is the boxes and the cylinders it was given as'],
    leavesOut: ['what else stands between them'],
  }
}

/** The shortest distance between two solids, mm; below 0 = how far one is in the other. */
function distance(a, b) {
  const value = gapOf(a, b) / M
  // Nothing to compare with is no answer: a pair passed over in silence would read as clear.
  if (!Number.isFinite(value)) throw new Error(`no distance between ${a.name} and ${b.name}`)
  return value
}

function solidOf({ name, shape, position, rotation, keepAway }) {
  const round = shape.kind === 'cylinder'
  return {
    name, keepAway,
    shape: round ? new RAPIER.Cylinder(shape.length / 2 * M, shape.radius * M) : new RAPIER.Cuboid(shape.size.x / 2 * M, shape.size.y / 2 * M, shape.size.z / 2 * M),
    at: { x: position.x * M, y: position.y * M, z: position.z * M },
    turn: round ? turned(rotation, Z_FROM_Y) : rotation,
  }
}

/** `b` first, then `a`. */
function turned(a, b) {
  return {
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
  }
}
