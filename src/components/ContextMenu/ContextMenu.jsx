import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { isInsideDropdown } from '../../view/DropdownContainment.js'
import { menuPlacement } from '../../view/MenuPlacement.js'
import { hasFinePointer } from '../../view/Viewport.js'
import { useUIStore } from '../../store/uiStore.js'
import { useReducedMotion } from '../Feedback/FeedbackPrimitives.jsx'
import { RowFact } from '../Outliner/RowGlyphs.jsx'
import { popoverEnterMotion, itemEnterMotion } from '../../view/ChromeMath.js'
import { COLOR, DURATION, EASING } from '../../theme/tokens.js'

/** The menu of one object: opened in the 3D view, or on its row in the left panel
 *  (then `head` says what the row's marks mean — #495). `note` is why something a
 *  user would look for is not offered. */
export function ContextMenu() {
  const contextMenu    = useUIStore(s => s.contextMenu)
  const hideContextMenu = useUIStore(s => s.actions.hideContextMenu)
  const reduced = useReducedMotion()
  const ref = useRef(null)
  const [place, setPlace] = useState(null)
  // Whether a press began in this menu. The finger that held to open it is still down.
  const pressedHere = useRef(false)

  // Placed by its measured size: the head and the notes wrap, so no count of items gives it.
  useLayoutEffect(() => {
    pressedHere.current = false
    if (!contextMenu) { setPlace(null); return }
    ref.current.scrollTop = 0   // "Change parent…" puts a new list in the same element
    const { x, y, below } = contextMenu
    setPlace(menuPlacement({
      x, y, below, w: ref.current.offsetWidth, h: ref.current.scrollHeight + 2,
      viewW: window.innerWidth, viewH: window.innerHeight,
    }))
    if (contextMenu.focus) ref.current.querySelector('button:not(:disabled)')?.focus()
  }, [contextMenu])

  useEffect(() => {
    if (!contextMenu) return
    const onDown = (e) => {
      // These popups have no separate trigger element — the whole popup IS the
      // surface — but "does this click belong to me?" is still the ONE predicate
      // (ADR-113), so a fourth hand-rolled copy cannot drift the way the header's
      // two copies did.
      if (!isInsideDropdown(e.target, { trigger: null, surface: ref.current })) {
        hideContextMenu()
      }
    }
    // Escape closes the menu and nothing under it (the app's own Escape deselects).
    const onKey = (e) => {
      if (e.key !== 'Escape') return
      e.preventDefault(); e.stopPropagation()
      hideContextMenu()
    }
    const arm = setTimeout(() => document.addEventListener('pointerdown', onDown), 0)
    document.addEventListener('keydown', onKey, true)
    return () => {
      clearTimeout(arm)
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey, true)
    }
  }, [contextMenu])

  if (!contextMenu) return null
  const { head, note, items } = contextMenu
  const dense = hasFinePointer()

  return (
    <div
      ref={ref}
      role="menu"
      aria-label={head?.title}
      onContextMenu={e => e.preventDefault()}
      onPointerDownCapture={() => { pressedHere.current = true }}
      // Lifting the finger that opened the menu chooses nothing. `detail` is 0 for a
      // click with no pointer (the keyboard, a screen reader).
      onClickCapture={e => { if (e.detail !== 0 && !pressedHere.current) e.stopPropagation() }}
      style={{
        position: 'fixed',
        left: place?.left ?? 0,
        top: place?.top ?? 0,
        maxHeight: place?.maxHeight,
        visibility: place ? 'visible' : 'hidden',
        background: '#2b2b2b',
        border: '1px solid #555',
        borderRadius: '8px',
        boxShadow: '0 8px 24px rgba(0,0,0,0.6)',
        minWidth: '160px',
        maxWidth: 'min(280px, calc(100vw - 16px))',
        boxSizing: 'border-box',
        overflowX: 'hidden',
        overflowY: 'auto',
        overscrollBehavior: 'contain',
        fontFamily: 'sans-serif',
        zIndex: 400,
        paddingTop: '4px',
        paddingBottom: '4px',
        pointerEvents: 'auto',
        // Grows toward the pressed entity: flipped above the press point the
        // origin is the bottom edge, below it the top (Tier A, ADR-080)
        ...popoverEnterMotion(reduced, place?.above ? 'center bottom' : 'center top'),
      }}
    >
      {(head || note) && (
        <div style={{ padding: '4px 12px 6px', borderBottom: `1px solid ${COLOR.border}`, marginBottom: 4 }}>
          {head && <div style={{ color: COLOR.textPrimary, fontSize: 12, fontWeight: 'bold', overflowWrap: 'anywhere', marginBottom: 2 }}>{head.title}</div>}
          {head?.facts?.map(fact => <RowFact key={fact.text} fact={fact} />)}
          {note && <div data-menu-note style={{ color: COLOR.textSecondary, fontSize: 11, lineHeight: '15px', paddingTop: 2, overflowWrap: 'anywhere' }}>{note}</div>}
        </div>
      )}
      {items.map((item, i) => (
        <button
          key={i}
          role="menuitem"
          disabled={item.disabled}
          onClick={() => {
            hideContextMenu()
            item.onClick()
          }}
          style={{
            display: 'flex',
            alignItems: 'baseline',
            gap: 12,
            width: '100%',
            minHeight: dense ? 0 : 44,
            padding: dense ? '6px 12px' : '12px 16px',
            background: 'transparent',
            border: 'none',
            textAlign: 'left',
            fontFamily: 'inherit',
            color: item.disabled ? COLOR.textSecondary : item.danger ? '#e74c3c' : '#e8e8e8',
            fontSize: dense ? '12px' : '14px',
            cursor: item.disabled ? 'default' : 'pointer',
            transition: `background ${DURATION.hover}ms ${EASING.fade}`,
            // A long list (the parents a frame can have) does not wait for its own cascade.
            ...itemEnterMotion(Math.min(i, 8), reduced),
          }}
          onPointerEnter={e => { if (!item.disabled) e.currentTarget.style.background = '#3a3a3a' }}
          onPointerLeave={e => { e.currentTarget.style.background = 'transparent' }}
        >
          <span style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>{item.label}</span>
          {item.hint && <span style={{ color: COLOR.textSecondary, fontSize: 10, flexShrink: 0 }}>{item.hint}</span>}
          {item.shortcut && dense && <kbd style={{ color: COLOR.textSecondary, fontSize: 10, fontFamily: 'monospace', flexShrink: 0 }}>{item.shortcut}</kbd>}
        </button>
      ))}
    </div>
  )
}
