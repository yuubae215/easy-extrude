import { useUIStore } from '../../../store/uiStore.js'
import { COLOR } from '../../../theme/tokens.js'
import { PUT_TURNS } from '../../../domain/putPlace.js'
import { Section } from '../npanelShared.jsx'

/**
 * PutPlaceDeclarations — a part is put down at this frame (ADR-214). The frame's own Location
 * and Rotation say where and in which direction, so what is declared here is only which OTHER
 * directions the next step accepts. Nothing is filled in: with none ticked, only the frame's
 * own direction is asked, and the check says that nobody allowed another.
 *
 * `place` is null when the frame is a plain one; the checkbox makes it a place.
 */
export function PutPlaceDeclarations({ place, frameId }) {
  const callbacks = useUIStore(s => s.callbacks)
  if (!frameId) return null
  const set = (next) => callbacks.onSetPutPlace?.(frameId, next)
  const turns = place?.turns ?? []
  const withTurn = (turn, on) => {
    const next = PUT_TURNS.filter(t => (t === turn ? on : turns.includes(t)))
    set(next.length ? { turns: next } : {})
  }
  const row = { display: 'flex', alignItems: 'center', gap: '5px', minHeight: '24px' }
  return (
    <Section title="Place to put down">
      <div data-declaration="putPlace" style={{ fontSize: '10px', color: COLOR.textSecondary, lineHeight: 1.45 }}>
        <label style={row}>
          <input type="checkbox" checked={place !== null} onChange={e => set(e.target.checked ? {} : null)} />
          a part is put down here
        </label>
        {place !== null && (
          <>
            <div>The part stands on this point, its X along the frame&apos;s X. Also fine when turned by:</div>
            {PUT_TURNS.map(t => (
              <label key={t} style={row}>
                <input type="checkbox" checked={turns.includes(t)} onChange={e => withTurn(t, e.target.checked)} />
                {t}°
              </label>
            ))}
            <div>Select a part to ask whether a robot can put it down here.</div>
          </>
        )}
      </div>
    </Section>
  )
}
