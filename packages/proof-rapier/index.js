/**
 * proof-rapier — is this one pose clear, and what is nearest? The solids of the question are laid
 * out in Rapier and the shortest distance of each pair is read.
 *
 * It knows `@easy-extrude/proof-contract` and nothing of the program that asks.
 */
import RAPIER from '@dimforge/rapier3d-compat'

const CONTRACT_VERSION = 1
const QUESTION = 'pose_is_clear'
const SAYS = Object.freeze({
  contractVersion: CONTRACT_VERSION,
  question: QUESTION,
  by: Object.freeze({ id: '@easy-extrude/proof-rapier', version: '0.1.0' }),
  method: Object.freeze({ kind: 'geometry', name: 'Rapier', ref: 'https://rapier.rs' }),
})

/** Rapier's tolerances are made for things some metres large, so it is asked in metres. */
const M = 0.001
/** How far apart two solids may be and still be measured, m: beyond the reach of any arm. */
const FAR = 100
/** Rapier's cylinder stands along Y, the contract's along Z: a quarter turn about X. */
const Z_FROM_Y = Object.freeze({ x: Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 })

/**
 * @param {object} question  `pose-is-clear-question.schema.json`
 * @returns {Promise<object>}  `answer.schema.json`
 */
export async function answer(question) {
  if (question?.contractVersion !== CONTRACT_VERSION || question.question !== QUESTION) {
    return { ...SAYS, status: 'blocked', reason: `this function answers “${QUESTION}” of version ${CONTRACT_VERSION} of the contract`, numbers: [], assumes: [], leavesOut: [] }
  }
  await RAPIER.init()
  const moving = question.moving.map(solidOf), standing = question.standing.map(solidOf)
  /** By pair of names: the gap that is worst against what was asked. @type {Map<string, object>} */
  const pairs = new Map()
  for (const a of moving) for (const b of standing) {
    if (question.mayTouch.some(p => p.moving === a.name && p.standing === b.name)) continue
    const value = gapOf(a, b) / M
    // Nothing to compare with is no answer: a pair passed over in silence would read as clear.
    if (!Number.isFinite(value)) throw new Error(`no distance between ${a.name} and ${b.name}`)
    const key = JSON.stringify([a.name, b.name]), before = pairs.get(key)
    if (!before || value - b.keepAway < before.value - before.needed) pairs.set(key, { name: 'gap', value, needed: b.keepAway, unit: 'mm', between: { moving: a.name, standing: b.name } })
  }
  const byGap = [...pairs.values()].sort((a, b) => a.value - b.value)
  const tooClose = byGap.filter(isTooClose)
  return {
    ...SAYS,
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
