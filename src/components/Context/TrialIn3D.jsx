import { CHECK_WORD } from '../ContextDemo/NegotiationClusterView.jsx'
import { COLOR } from '../../theme/tokens.js'

/**
 * TrialIn3D — what the value being typed does in the 3D view (ADR-206 D2 / D3).
 *
 * Every sentence carries the value it holds for, because the answers are not the
 * document's yet. A value nothing in 3D uses says so (原則 #31).
 *
 * @param {{places: string[], trial: {words: string, drawn: string[], later: string[], nowhere: string[],
 *   checks: {ref: string, status: string, question: string}[]}|null}} props
 */
export function TrialIn3D({ places, trial }) {
  return (
    <div data-trial-in-3d={trial ? 'shown' : 'none'} style={{ fontSize: '10px', lineHeight: 1.4, color: COLOR.textSecondary, marginTop: '4px' }}>
      {places.length === 0 ? 'Nothing in the 3D view uses this value.'
        : !trial ? `Enter a value to see in 3D where it puts: ${places.join(', ')}.`
        : (
          <>
            {trial.drawn.length > 0 && <div>In 3D, see-through until you decide: {trial.drawn.join(', ')} at {trial.words}.</div>}
            {trial.later.length > 0 && <div>Drawn once you decide: {trial.later.join(', ')}.</div>}
            {trial.nowhere.length > 0 && <div>{trial.words} gives no position to: {trial.nowhere.join(', ')}.</div>}
            {trial.checks.map(c => (
              <div key={c.ref} data-trial-check={c.status}>
                If {trial.words}: {c.question} <b style={{ color: CHECK_WORD[c.status].color }}>{CHECK_WORD[c.status].word}</b>
              </div>
            ))}
          </>
        )}
    </div>
  )
}
