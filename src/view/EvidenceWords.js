/** EvidenceWords: what another tool says about the pose an answer is shown with (ADR-259). Pure. */
import { EVIDENCE } from '../context/PoseEvidence.js'
import { panelNumber } from './PanelNumbers.js'

const mm = (/** @type {number} */ n) => `${panelNumber(Math.round(n * 10) / 10)} mm`
const named = (/** @type {string} */ part) => (part === 'held part' ? 'the part in the hand' : part.replaceAll('_', ' '))
const listed = (/** @type {string[]} */ names) => names.map(n => n.trim()).join(', ')

/**
 * @param {import('../context/PoseEvidence.js').Evidence} evidence
 * @returns {{says: string, tone: 'plain'|'caution', more: string[]}}  `more` — what it rests on and leaves out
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
    says: `${answer.method.name} ${agrees ? 'agrees' : 'disagrees'}, for this pose only: ${gapWords(about)}`,
    tone: agrees ? 'plain' : 'caution',
    more: [
      ...(rounding ? ['The app takes shapes a little too large, so it says “touches” slightly early. That can explain the difference.'] : []),
      ...(agrees ? [] : ['The count of answers that say yes is not changed by this.']),
      `Not looked at: ${listed([...notHanded, ...answer.leavesOut])}.`,
      ...(answer.assumes.length ? [`Taken as given: ${listed(answer.assumes)}.`] : []),
      `Checked by ${answer.by.id} ${answer.by.version}.`,
    ],
  }
}

/** @param {import('../context/PoseEvidence.js').Gap|null} gap */
function gapWords(gap) {
  if (!gap) return 'nothing stands around the arm.'
  const { value, needed, between: { moving, standing } } = gap
  const asked = needed > 0 ? `, and ${mm(needed)} is asked` : ''
  if (value > needed) return `the nearest is ${named(moving)} to “${standing}”, ${mm(value)}.`
  return value > 0 ? `${named(moving)} is only ${mm(value)} from “${standing}”${asked}.` : `${named(moving)} touches “${standing}”.`
}
