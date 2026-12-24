import { useUIStore } from '../../store/uiStore.js'
import { COLOR } from '../../theme/tokens.js'
import { FLOOR_TAB } from '../../view/FloorTabs.js'
import { glossary, TERM } from '../../view/Glossary.js'
import { TermHint } from '../Chrome/TermHint.jsx'
import { ActorPicker, useActingActor } from './ActorPicker.jsx'

/** Marks a raise button on screen, so the Floor tab's empty state can land on it. */
export const RAISE_ANCHOR = 'data-raise-conflict'

/**
 * RaiseConflict — the one way on screen to put a conflict up for a decision
 * (#483; the act itself is ADR-104 D4). Sits on the conflict's card in the
 * Matrix, where `Resolve conflicts ▸` lands (ADR-193).
 *
 * The answer to "can it be raised?" is asked every render, never cached
 * (PHILOSOPHY #23): undo or a close on the Floor tab changes it.
 */
export function RaiseConflict({ conflictRef }) {
  const callbacks = useUIStore(s => s.callbacks)
  const actors    = useUIStore(s => s.context.actors) ?? []
  const keyring   = useUIStore(s => s.context.keyring) ?? []
  const setTab    = useUIStore(s => s.actions.contextSetTab)
  const [by, setBy] = useActingActor(actors, keyring)

  const guards = callbacks.onRaiseGuards?.(conflictRef)
  if (!guards || guards.settled) return null   // the card already says "resolved"

  const button = (enabled) => ({
    background: 'transparent', border: `1px solid ${COLOR.border}`, borderRadius: '3px',
    color: enabled ? COLOR.textPrimary : COLOR.textSecondary,
    padding: '2px 8px', fontSize: '11px', cursor: enabled ? 'pointer' : 'not-allowed',
  })

  if (guards.openItem) {
    return (
      <button data-raised-conflict={conflictRef} onClick={() => setTab(FLOOR_TAB.AGENDA)} style={{ ...button(true), display: 'block', marginTop: '4px' }}>
        {glossary(TERM.AWAITING_DECISION).label} — open Floor ▸
      </button>
    )
  }

  const ready = guards.ok && !!by
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px', marginTop: '4px' }}>
      <ActorPicker actors={actors} value={by} onChange={setBy} label="Who raises it" />
      <button
        {...{ [RAISE_ANCHOR]: conflictRef }}
        disabled={!ready}
        onClick={() => callbacks.onConflictTable?.(conflictRef, by)}
        title={guards.ok ? (by ? `Raise as ${by}` : 'Choose who raises it — the record names them.') : guards.reasons.join(' ')}
        style={button(ready)}
      >
        {guards.supersedes ? 'Raise again for a decision' : 'Raise for a decision'}
      </button>
      <TermHint term={TERM.RAISE} />
      {!guards.ok && <span style={{ fontSize: '10px', color: COLOR.cautionTone }}>{guards.reasons.join(' ')}</span>}
    </div>
  )
}
