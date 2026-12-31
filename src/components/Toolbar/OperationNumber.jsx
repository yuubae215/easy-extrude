import { useState } from 'react'
import { useUIStore } from '../../store/uiStore.js'
import { BOTTOM_TIER, bottomEdgeOffset } from '../../view/EdgeOccupancy.js'
import { hasFinePointer } from '../../view/Viewport.js'
import { COLOR, Z } from '../../theme/tokens.js'
import { useBottomEdge } from '../Chrome/ChromePrimitives.jsx'

/**
 * OperationNumber — the exact number of a running Grab, Rotate or Extrude, for a hand without a
 * keyboard (#621). With one, digits typed anywhere go to the operation; a finger has nowhere to
 * type them. Same words, same input string, same Confirm.
 *
 * It stands above the operation row, over an open requirements panel and not over the 3D view
 * that is left, and above the screen keyboard while that is up.
 */
export function OperationNumber() {
  const number = useOperationNumber()
  if (!number) return null
  // Another operation, or another axis, starts from an empty field.
  return <Field key={number.label} {...number} />
}

/** The number the running operation takes from a finger, or null. */
export function useOperationNumber() {
  const number = useUIStore(s => s.toolbarNumber)
  return number && !hasFinePointer() ? number : null
}

const cell = { minHeight: '40px', boxSizing: 'border-box', borderRadius: '6px', border: `1px solid ${COLOR.border}`, background: COLOR.surfaceSunken, color: COLOR.textPrimary, fontFamily: 'inherit', fontSize: '16px' }

const keep = (/** @type {import('react').PointerEvent} */ e) => e.stopPropagation()

function Field({ label, unit, start, onText }) {
  const [text, setText] = useState(start)
  const edge = useBottomEdge()
  const put = (/** @type {string} */ next) => { setText(next); onText(next) }
  return (
    // A finger on the field is not a finger on the thing being moved.
    <div data-operation-number onPointerDown={keep} onPointerMove={keep} onPointerUp={keep} style={{
      position: 'fixed', left: '50%', transform: 'translateX(-50%)', bottom: `${bottomEdgeOffset({ ...edge, tier: BOTTOM_TIER.OPERATION })}px`,
      display: 'flex', alignItems: 'center', gap: '6px', padding: '4px 8px', zIndex: Z.edgePanel, whiteSpace: 'nowrap', pointerEvents: 'auto',
      background: COLOR.surface, border: `1px solid ${COLOR.border}`, borderRadius: '8px', color: COLOR.textPrimary, fontSize: '13px', fontFamily: 'system-ui, -apple-system, sans-serif',
    }}>
      <label htmlFor="ee-operation-number">{label}</label>
      {/* The number keyboard of some phones has no minus. */}
      <button type="button" aria-label="Turn the sign round" onClick={() => put(text.startsWith('-') ? text.slice(1) : `-${text}`)} style={{ ...cell, width: '40px' }}>±</button>
      <input id="ee-operation-number" inputMode="decimal" autoComplete="off" value={text} placeholder="0"
        onChange={e => put(e.target.value.replace(',', '.').replace(/[^\d.-]/g, ''))}
        onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }}
        style={{ ...cell, width: '84px', padding: '0 8px', textAlign: 'right' }} />
      <span>{unit}</span>
    </div>
  )
}
