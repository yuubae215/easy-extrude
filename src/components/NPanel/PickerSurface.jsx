import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { COLOR } from '../../theme/tokens.js'
import { pickerPlacement } from '../../view/PickerPlacement.js'
import { useIsNarrowViewport } from '../Chrome/ChromePrimitives.jsx'

/**
 * The surface every N-panel picker opens on (Issue #498). Portalled to <body>:
 * the panel is a transformed, scrolling drawer, and a fixed child of it is
 * placed against — and clipped by — the drawer. Where it sits is
 * `pickerPlacement` alone: a floating window when wide, a bottom sheet when narrow.
 */
export function PickerSurface({ width, maxHeight, label, onClose, children }) {
  const narrow = useIsNarrowViewport()
  const { box } = pickerPlacement({ narrow, width, maxHeight })

  useEffect(() => {
    const handler = (e) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', handler)
    return () => document.removeEventListener('keydown', handler)
  }, [onClose])

  return createPortal(
    <>
      {/* Backdrop to close picker */}
      <div
        onClick={onClose}
        style={{ position: 'fixed', inset: '0', zIndex: '199', pointerEvents: 'auto', background: narrow ? 'rgba(0,0,0,0.4)' : 'transparent' }}
      />
      <div role="dialog" aria-label={label} data-testid="npanel-picker" style={{
        ...box,
        background: '#252525',
        border: '1px solid #555',
        zIndex: '200',
        display: 'flex',
        flexDirection: 'column',
        boxShadow: '0 4px 16px rgba(0,0,0,0.6)',
        overflow: 'hidden',
        pointerEvents: 'auto',
        paddingBottom: narrow ? 'env(safe-area-inset-bottom)' : undefined,
        // Portalled out of the panel, so its font is not inherited.
        fontFamily: 'sans-serif',
        color: '#e8e8e8',
      }}>
        {children}
      </div>
    </>,
    document.body,
  )
}

/** One choice: its label, with a swatch and a second line where it has them. Nothing is ellipsised. */
export function PickerRow({ row, color = null, title, titleColor = '#e0e0e0', sub = null, selected = false, onSelect }) {
  return (
    <div
      role="option"
      aria-selected={selected}
      onClick={onSelect}
      style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '4px 8px', minHeight: `${row.minHeight}px`, borderRadius: '3px', cursor: 'pointer' }}
      onMouseEnter={e => { e.currentTarget.style.background = 'rgba(255,255,255,0.07)' }}
      onMouseLeave={e => { e.currentTarget.style.background = 'transparent' }}
    >
      {color && <span style={{ width: '10px', height: '10px', borderRadius: '2px', background: color, flexShrink: '0', border: '1px solid rgba(255,255,255,0.15)', display: 'inline-block' }} />}
      <div style={{ flex: '1', minWidth: '0' }}>
        <div style={{ color: titleColor, fontSize: `${row.fontSize}px`, fontFamily: 'sans-serif', overflowWrap: 'anywhere' }}>{title}</div>
        {sub && <div style={{ color: '#888', fontSize: `${row.nameFontSize}px`, fontFamily: 'sans-serif', overflowWrap: 'anywhere' }}>{sub}</div>}
      </div>
    </div>
  )
}

/** The picker's search field. */
export function PickerSearch({ placeholder, value, onChange, onClose }) {
  const inputRef = useRef(null)
  const narrow = useIsNarrowViewport()

  // On a phone the on-screen keyboard would cover half the sheet: the list is
  // what a finger reaches for, so the search field waits for a tap.
  useEffect(() => { if (!narrow) inputRef.current?.focus() }, [narrow])

  return (
    <input
      ref={inputRef}
      type="text"
      placeholder={placeholder}
      value={value}
      onChange={e => onChange(e.target.value)}
      onKeyDown={e => { e.stopPropagation(); if (e.key === 'Escape') onClose() }}
      style={{
        margin: '8px', padding: narrow ? '8px 10px' : '4px 8px', flexShrink: '0',
        background: '#383838', border: '1px solid #555', borderRadius: '3px',
        color: '#e8e8e8', fontSize: narrow ? '16px' : '12px', fontFamily: 'sans-serif', outline: 'none',
      }}
      onFocus={e => { e.target.style.borderColor = COLOR.accent }}
      onBlur={e => { e.target.style.borderColor = '#555' }}
    />
  )
}
