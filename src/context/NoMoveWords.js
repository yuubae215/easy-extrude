/** NoMoveWords: why the arm cannot be somewhere, or cannot go on along a straight way, in words (ADR-255 D6). Pure. */
import { NO_MOVE } from '../robotics/cannotMove.js'

const mm = (/** @type {number} */ x) => `${x < 1 ? 'less than 1' : Math.round(x)} mm`
const undeclared = (/** @type {string} */ why) => new Error(`NoMoveWords: undeclared reason "${why}"`)

/** @typedef {import('../robotics/gripSurvey.js').Stuck} Stuck */

/** One sentence, without its first capital and its full stop. @param {Stuck} s */
export function noMoveWords({ why, short, joint, along, of }) {
  if (along === null) {
    switch (why) {
      case NO_MOVE.FAR: return `the arm does not reach${short === null ? '' : `, it is ${mm(short)} too short at best`}`
      case NO_MOVE.NEAR: return `it is too near to the arm${short === null ? '' : `, by ${mm(short)} at best`}`
      case NO_MOVE.LIMIT: return `J${joint + 1} would be past the end of its range`
      default: throw undeclared(why)
    }
  }
  const after = `after ${mm(along)} of the ${mm(of)} straight way`
  switch (why) {
    case NO_MOVE.FAR: return `the arm is stretched out ${after}`
    case NO_MOVE.NEAR: return `the arm is folded up ${after}`
    case NO_MOVE.LIMIT: return `J${joint + 1} is at the end of its range ${after}`
    case NO_MOVE.FLIPS: return `there is a singularity ${after}, and the arm would have to turn over to go on`
    default: throw undeclared(why)
  }
}

/** The same beside its place in the 3D view: how far from the part that is, for `181 of 200` beside a count of ways reads as ways (yuki, 2026-12-31). @param {Stuck} s */
export function noMoveShort({ why, short, joint, along }) {
  const at = along === null ? '' : ` ${Math.round(along)} mm from the part`
  switch (why) {
    case NO_MOVE.FAR: return along === null ? `${short === null ? '' : `${mm(short)} `}out of reach` : `stretched out${at}`
    case NO_MOVE.NEAR: return along === null ? 'too near to the arm' : `folded up${at}`
    case NO_MOVE.LIMIT: return along === null ? `J${joint + 1} past its range` : `J${joint + 1} at its end${at}`
    case NO_MOVE.FLIPS: if (along !== null) return `singularity${at}`   // falls through
    default: throw undeclared(why)
  }
}
