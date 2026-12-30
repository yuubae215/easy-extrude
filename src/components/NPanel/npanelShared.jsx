import { COLOR } from '../../theme/tokens.js'
import { useRef } from 'react'
import { hasFinePointer } from '../../view/Viewport.js'
import { panelNumber } from '../../view/PanelNumbers.js'

// ── Shared building blocks for NPanel components ──────────────────────────

/**
 * A heading's unit is set apart from the uppercase title, so "mm" never reads
 * "MM" (#496): "Location (World" + ", mm" + ")" or "Size" + " (mm)".
 */
function SectionTitle({ title, unit }) {
  if (!unit) return title
  const closes = typeof title === 'string' && title.endsWith(')')
  return (
    <>
      {closes ? title.slice(0, -1) : title}
      <span data-section-unit={unit} style={{ textTransform: 'none' }}>{closes ? `, ${unit}` : ` (${unit})`}</span>
      {closes ? ')' : null}
    </>
  )
}

export function Section({ title, unit, children, noBorder = false }) {
  return (
    <div data-section-title={typeof title === 'string' ? title : undefined} style={{
      padding: '8px 10px 6px',
      borderBottom: noBorder ? 'none' : '1px solid #3a3a3a',
    }}>
      <div style={{
        color: '#aaa',
        fontSize: '11px',
        textTransform: 'uppercase',
        letterSpacing: '0.05em',
        marginBottom: '6px',
      }}>
        <SectionTitle title={title} unit={unit} />
      </div>
      {children}
    </div>
  )
}

// Read-only XYZ row
export function NumRow({ axis, color, value }) {
  return (
    <div style={{
      display: 'grid',
      gridTemplateColumns: '18px 1fr',
      gap: '2px 4px',
      padding: '1px 0',
      alignItems: 'center',
    }}>
      <span style={{ color, fontWeight: 'bold', fontSize: '11px' }}>{axis}</span>
      <span style={{
        background: '#2a2a2a',
        border: '1px solid #333',
        borderRadius: '3px',
        padding: '2px 6px',
        color: '#888',
        fontSize: '12px',
        textAlign: 'right',
        fontFamily: 'monospace',
      }}>
        {panelNumber(value)}
      </span>
    </div>
  )
}

// Editable XYZ row — calls onChange(value: number) on blur/Enter. A finger needs 44px and a gap
// between two of them (#621), and 16px text, or a phone zooms the page into the field.
export function EditRow({ axis, color, value, onChange }) {
  const finger = !hasFinePointer()
  const inputRef = useRef(null)

  function handleBlur() {
    const input = inputRef.current
    const v = parseFloat(input.value)
    // The field shows the number rounded, so writing back what it shows is an edit
    // nobody made: a field left as it was does nothing (Issue 609).
    if (!isNaN(v) && v !== Number(panelNumber(value))) onChange(v)
    // A number that was not taken goes back to the one that holds. A taken one
    // comes back as a new `value`, which remounts the field (`key`).
    input.value = panelNumber(value)
    input.style.borderColor = '#444'
  }

  function handleKeyDown(e) {
    if (e.key === 'Enter') { inputRef.current.blur(); e.stopPropagation() }
    if (e.key === 'Escape') { inputRef.current.value = panelNumber(value); inputRef.current.blur(); e.stopPropagation() }
    e.stopPropagation()
  }

  return (
    <div style={{
      display: 'grid',
      gridTemplateColumns: '18px 1fr',
      gap: '2px 4px',
      padding: finger ? '4px 0' : '1px 0',
      alignItems: 'center',
    }}>
      <span style={{ color, fontWeight: 'bold', fontSize: '11px' }}>{axis}</span>
      <input
        ref={inputRef}
        type="number"
        step="0.001"
        defaultValue={panelNumber(value)}
        key={value}
        onFocus={e => { e.target.style.borderColor = COLOR.accent }}
        onBlur={handleBlur}
        onKeyDown={handleKeyDown}
        style={{
          width: '100%',
          boxSizing: 'border-box',
          minHeight: finger ? '44px' : undefined,
          background: '#383838',
          border: '1px solid #444',
          borderRadius: '3px',
          padding: '2px 6px',
          color: '#e8e8e8',
          fontSize: finger ? '16px' : '12px',
          textAlign: 'right',
          fontFamily: 'monospace',
          outline: 'none',
        }}
      />
    </div>
  )
}

// Controlled name input that fires callback on blur/Enter
export function NameInput({ name, onCommit }) {
  const inputRef = useRef(null)

  function handleBlur() {
    const val = inputRef.current.value.trim() || name
    if (val !== name) onCommit?.(val)
    inputRef.current.style.borderColor = '#444'
  }

  function handleKeyDown(e) {
    if (e.key === 'Enter') { inputRef.current.blur(); e.stopPropagation() }
    if (e.key === 'Escape') { inputRef.current.value = name; inputRef.current.blur(); e.stopPropagation() }
    e.stopPropagation()
  }

  return (
    <input
      ref={inputRef}
      type="text"
      key={name}
      defaultValue={name}
      onFocus={e => { e.target.style.borderColor = COLOR.accent }}
      onBlur={handleBlur}
      onKeyDown={handleKeyDown}
      style={{
        width: '100%',
        boxSizing: 'border-box',
        background: '#383838',
        border: '1px solid #444',
        borderRadius: '3px',
        padding: '3px 6px',
        color: '#e8e8e8',
        fontSize: '12px',
        fontFamily: 'sans-serif',
        outline: 'none',
      }}
    />
  )
}

export const AXIS_COLORS = { X: '#e05252', Y: '#6ab04c', Z: '#4a9eed' }

export const LINK_COLORS = {
  mounts:     '#22C55E',
  fastened:   '#10B981',
  aligned:    '#14B8A6',
  contains:   '#8B5CF6',
  connects:   '#06B6D4',
  references: '#F59E0B',
  represents: '#F43F5E',
  bounded_by: '#EF4444',
}
