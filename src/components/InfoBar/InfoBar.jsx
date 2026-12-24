import { useUIStore } from '../../store/uiStore.js'
import { getInfoText, getTouchInfoText } from '../../utils/infoBarText.js'
import { enterMotion } from '../../view/ChromeMath.js'
import { useReducedMotion } from '../Feedback/FeedbackPrimitives.jsx'
import { hasFinePointer } from '../../view/Viewport.js'
import { useIsNarrowViewport } from '../Chrome/ChromePrimitives.jsx'

/**
 * InfoBar — the bottom line: what can be done now (Issue #490).
 *
 * Two separate questions decide it:
 * - which hints — the INPUT: keys for a fine pointer, gestures for a finger;
 * - whether the status is here too — the WIDTH: the narrow header has no room
 *   for it (`HeaderStatus` is drawn only in the wide one), so this bar is the
 *   only place a phone can read what a running Grab or Rotate is doing.
 */

export function InfoBar() {
  const mode        = useUIStore(s => s.mode)
  const editSubtype = useUIStore(s => s.editSubtype)
  const statusParts = useUIStore(s => s.statusParts)
  const extraHint   = useUIStore(s => s.extraHint)
  const exitRow     = useUIStore(s => s.toolbarExit)
  const selected    = useUIStore(s => s.selection.kind !== 'empty')
  const reduced     = useReducedMotion()

  const narrow = useIsNarrowViewport()
  const fine   = hasFinePointer()
  // On the narrow bar a running operation's status takes the whole line.
  const hints  = fine
    ? (narrow && exitRow ? [] : getInfoText(mode, editSubtype))
    : getTouchInfoText({ mode, selected, exitRow })
  // Keyed remount replays the entry slide-fade exactly when the hint set
  // changes (mode/substate switch) — Tier A "these shortcuts are new"
  // (ADR-065 Phase 3); reduced motion swaps the hints in place.
  const hintsKey = `${mode}/${editSubtype ?? ''}/${extraHint?.key ?? ''}/${hints.length}`

  return (
    <div data-testid="info-bar" style={{
      position: 'fixed',
      bottom: 0,
      left: 0,
      right: 0,
      height: '26px',
      background: '#1c1c1c',
      borderTop: '1px solid #111',
      display: 'flex',
      alignItems: 'center',
      padding: '0 12px',
      color: '#aaa',
      fontSize: '12px',
      fontFamily: 'sans-serif',
      pointerEvents: 'none',
      zIndex: 100,
      justifyContent: 'flex-start',
      gap: '10px',
      whiteSpace: 'nowrap',
      overflow: 'hidden',
    }}>
      {narrow && statusParts.length > 0 && (
        <div data-testid="info-bar-status" style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>
          <StatusContent parts={statusParts} />
        </div>
      )}
      {hints.length > 0 && (
        <div key={hintsKey} style={{ display: 'flex', alignItems: 'center', minWidth: 0, flexShrink: 0, ...enterMotion(reduced) }}>
          <HintsContent shortcuts={hints} extraHint={fine ? extraHint : null} />
        </div>
      )}
    </div>
  )
}

function StatusContent({ parts }) {
  return parts.filter(part => part.text).map((part, i) => (
    <span
      key={i}
      style={{
        color: part.color ?? '#c8c8c8',
        fontWeight: part.bold ? 'bold' : 'normal',
      }}
    >
      {i > 0 && <span style={{ color: '#555', margin: '0 4px' }}>·</span>}
      {part.text}
    </span>
  ))
}

function HintsContent({ shortcuts, extraHint }) {
  return (
    <>
      {shortcuts.map(([key, desc], i) => (
        <span key={i} style={{ display: 'flex', alignItems: 'center' }}>
          {i > 0 && <span style={{ color: '#555', padding: '0 5px' }}>|</span>}
          <span style={{
            background: '#444',
            border: '1px solid #666',
            borderRadius: '3px',
            padding: '0 4px',
            color: '#ddd',
            fontSize: '11px',
            marginRight: '3px',
            fontFamily: 'monospace',
          }}>
            {key}
          </span>
          <span>{desc}</span>
        </span>
      ))}
      {extraHint && (
        <span style={{ display: 'flex', alignItems: 'center' }}>
          <span style={{ color: '#555', padding: '0 5px' }}>|</span>
          <span style={{
            background: '#444',
            border: '1px solid #666',
            borderRadius: '3px',
            padding: '0 4px',
            color: '#ddd',
            fontSize: '11px',
            marginRight: '3px',
            fontFamily: 'monospace',
          }}>
            {extraHint.key}
          </span>
          <span>{extraHint.desc}</span>
        </span>
      )}
    </>
  )
}
