import { CHECK_WORD } from '../ContextDemo/NegotiationClusterView.jsx'
import { COLOR } from '../../theme/tokens.js'

/**
 * What the value being typed does in the 3D view (ADR-206 D2 / D3), in two places:
 * `TrialAnswers` right above the value field, `TrialIn3D` under it.
 *
 * Every sentence carries the value it holds for, because the answers are not the
 * document's yet. A value nothing in 3D uses says so (原則 #31).
 *
 * @typedef {{words: string, drawn: string[], later: string[], nowhere: string[],
 *   checks: {ref: string, status: string, question: string}[]}} Trial
 */

/** The answer's mark, so that it is not told by colour alone. */
const MARK = Object.freeze({ pass: '✓', fail: '✕', blocked: '?' })

/**
 * The checks' answers: being inside a range does not say that the camera sees the whole
 * part. Right above the field, the one place on screen while typing on a phone — under it
 * "no" was below the fold, and above the ranges it scrolls away.
 * The line is there before a value is typed, so the first digit does not push the field.
 * @param {{places: string[], trial: Trial|null, touch: boolean}} props  `touch` — a phone's width, where an answer takes two lines
 */
export function TrialAnswers({ places, trial, touch }) {
  if (places.length === 0) return null
  return (
    <div data-trial-answers style={{ fontSize: '11px', lineHeight: 1.4, minHeight: touch ? '2.8em' : '1.4em', color: COLOR.textPrimary, marginTop: '4px' }}>
      {!trial ? <span style={{ color: COLOR.textSecondary }}>Enter a value to see in 3D where it puts: {places.join(', ')}.</span>
        : trial.checks.map(c => (
          <div key={c.ref} data-trial-check={c.status}>
            If {trial.words}: {c.question} <b style={{ whiteSpace: 'nowrap', color: CHECK_WORD[c.status].color }}>{MARK[c.status]} {CHECK_WORD[c.status].word}</b>
          </div>
        ))}
    </div>
  )
}

/** Which things are drawn see-through, and which are not. @param {{places: string[], trial: Trial|null}} props */
export function TrialIn3D({ places, trial }) {
  if (places.length > 0 && !trial) return null   // `TrialAnswers` says what to do
  return (
    <div data-trial-in-3d style={{ fontSize: '10px', lineHeight: 1.4, color: COLOR.textSecondary, marginTop: '4px' }}>
      {!trial ? 'Nothing in the 3D view uses this value.' : (
        <>
          {trial.drawn.length > 0 && <div>In 3D, see-through until you decide: {trial.drawn.join(', ')} at {trial.words}.</div>}
          {trial.later.length > 0 && <div>Drawn once you decide: {trial.later.join(', ')}.</div>}
          {trial.nowhere.length > 0 && <div>{trial.words} gives no position to: {trial.nowhere.join(', ')}.</div>}
        </>
      )}
    </div>
  )
}
