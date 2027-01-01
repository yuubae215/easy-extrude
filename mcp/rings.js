/**
 * From close up to far off (ADR-267): what is asked of the part and the hand alone comes first, then what the camera
 * sees, what the arm can do, and what stands around. A device that fails close up is not helped by anything farther out.
 * The groups are the bar's own (`AnswerGroups`): only their order is said here.
 */
import { ON_THE_WAY } from '../src/context/LayoutReferences.js'
import { ANSWER_GROUPS, answerGroups } from '../src/view/AnswerGroups.js'

/** A group of the bar that is missing here throws at the start. */
const RING_OF_GROUP = Object.freeze({ Hand: 'part and hand', Camera: 'camera', Arm: 'arm', Cell: 'surroundings' })
export const RINGS = Object.freeze(Object.values(RING_OF_GROUP))
/** Where a kind of device begins: what is nearer is not its doing. */
export const RING_OF_KIND = Object.freeze({ hand: RING_OF_GROUP.Hand, camera: RING_OF_GROUP.Camera, arm: RING_OF_GROUP.Arm })
for (const g of ANSWER_GROUPS) if (!RING_OF_GROUP[g]) throw new Error(`rings: the group "${g}" has no ring`)

/**
 * The ring of every answer. How the part is held on the way is asked of the arm's movement, not of a hand that stands still.
 * @param {{requirements: any[], checks: any[], open: string[]}} bar @returns {Map<string, string>}  by ref
 */
export const ringsOf = (bar) => new Map(answerGroups(bar).flatMap(g => g.answers.map(a => [a.ref, ON_THE_WAY.includes(a.kind) ? RING_OF_GROUP.Arm : RING_OF_GROUP[g.name]])))
