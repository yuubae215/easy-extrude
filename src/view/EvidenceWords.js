/** EvidenceWords: what another tool says about the pose an answer is shown with (ADR-259). Pure. */
import { EVIDENCE } from '../context/PoseEvidence.js'
import { panelNumber } from './PanelNumbers.js'

const mm = (/** @type {number} */ n) => `${panelNumber(Math.round(n * 10) / 10)} mm`
const named = (/** @type {string} */ part) => (part === 'held part' ? 'the part in the hand' : part.replace(/^tool /, '').replaceAll('_', ' '))
const listed = (/** @type {string[]} */ names) => names.map(n => n.trim()).join(', ')

/**
 * @param {import('../context/PoseEvidence.js').Evidence} evidence
 * @returns {{says: string, by?: string, tone: 'plain'|'caution', more: string[]}}  `says`, `by` (whose word it is, and of how much) and the first of `more` (what it leaves out) are a line each on a phone, so they are read together
 */
export function evidenceWords(evidence) {
  switch (evidence.kind) {
    case EVIDENCE.ASKING: return { says: 'Checking this pose with another tool…', tone: 'plain', more: [] }
    case EVIDENCE.CANNOT_TELL: return { says: `Not checked: ${evidence.reason}. The answer below stands as it was.`, tone: 'caution', more: [] }
    case EVIDENCE.AGREES:
    case EVIDENCE.DISAGREES: return told(evidence)
    default: throw new Error(`EvidenceWords: undeclared evidence "${/** @type {any} */ (evidence).kind}"`)
  }
}

/** @param {Extract<import('../context/PoseEvidence.js').Evidence, {answer: object}>} evidence */
function told({ kind, answer, about, rounding, notHanded }) {
  const agrees = kind === EVIDENCE.AGREES
  return {
    says: gapWords(about),
    by: `${answer.method.name} ${agrees ? 'agrees' : 'disagrees'}, for this pose only.`,
    tone: agrees ? 'plain' : 'caution',
    more: [
      `Not looked at: ${listed([...notHanded, ...answer.leavesOut])}.`,
      ...(about ? ['The gap is the smallest there is in this pose.'] : []),
      ...(rounding ? ['The app takes shapes a little too large, so it says “touches” slightly early. That can explain the difference.'] : []),
      ...(agrees ? [] : ['The count of answers that say yes is not changed by this.']),
      ...(answer.assumes.length ? [`Taken as given: ${listed(answer.assumes)}.`] : []),
      `Checked by ${answer.by.id} ${answer.by.version}.`,
    ],
  }
}

/** @param {import('../context/PoseEvidence.js').Gap|null} gap */
function gapWords(gap) {
  if (!gap) return 'Nothing stands around the arm'
  const { value, needed, between: { moving, standing } } = gap
  const pair = `${named(moving)} to “${standing}”`
  if (value > needed) return `Gap ${mm(value)}: ${pair}`
  return value > 0 ? `Gap ${mm(value)}, ${panelNumber(needed)} asked: ${pair}` : `${named(moving)} touches “${standing}”`
}
