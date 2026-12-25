import { useRef } from 'react'
import { useUIStore } from '../../store/uiStore.js'
import { FLOOR_SIZE, FLOOR_STANCE, steppedSize, toggledSize } from '../../view/FloorSheet.js'
import { COLOR } from '../../theme/tokens.js'

/** How far a finger travels before it is a drag, not a tap (px). */
const DRAG_PX = 8

/**
 * FloorSheetHandle — the title row of a bottom sheet on a narrow layout (the
 * requirements panel, or Document intake — ADR-202),
 * and the ways to change the panel's height from it (ADR-200): tap the row, drag it
 * up or down (the sheet's edge goes with the finger — `useSheetDrag`), or press ▾ / ▴. The buttons say what the gestures do, for people who
 * do not find a gesture on their own.
 *
 * While a drawer covers the 3D view the panel stands folded whatever size was
 * picked; every way here then closes the drawer, which is what brings the panel back.
 *
 * @param {{ stance: string, size: string, onSize: (size: string) => void, onShow: () => void,
 *   grip: ReturnType<typeof import('./useSheetDrag.js').useSheetDrag>['grip'], children: React.ReactNode, onClose: () => void }} props  `size` is the picked one, `stance`
 *   what is on screen; `onShow` clears the drawer that lies over the sheet
 */
export function FloorSheetHandle({ stance, size, onSize, onShow, grip, children, onClose }) {
  const drawerOpen = useUIStore(s => s.nPanelVisible || s.outlinerDrawerOpen)
  const startY     = useRef(null)
  const startTime  = useRef(0)
  const dragged    = useRef(false)

  const resize = (next) => {
    if (drawerOpen) onShow()
    else onSize(next)
  }

  const onPointerDown = (e) => {
    dragged.current = false
    startY.current  = e.target.closest('button') ? null : e.clientY
    startTime.current = e.timeStamp
    if (startY.current !== null) e.currentTarget.setPointerCapture?.(e.pointerId)
  }
  const onPointerMove = (e) => {
    if (startY.current === null) return
    if (!dragged.current) {
      if (Math.abs(e.clientY - startY.current) < DRAG_PX) return
      dragged.current = true   // the click that follows is not a tap
      if (!drawerOpen) grip.start(startY.current, startTime.current)
    }
    grip.follow(e.clientY, e.timeStamp)
  }
  const onPointerUp = (e) => {
    if (startY.current === null) return
    startY.current = null
    if (!dragged.current) return
    if (drawerOpen) onShow()
    else grip.end(e.timeStamp)
  }
  const onClick = (e) => {
    if (dragged.current || e.target.closest('button')) return
    resize(toggledSize(size))
  }

  const folded = stance === FLOOR_STANCE.FOLDED
  return (
    <div
      data-floor-handle
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => { startY.current = null; grip.cancel() }}
      onClick={onClick}
      style={{
        position: 'relative', display: 'flex', alignItems: 'center', flexShrink: 0,
        minHeight: '44px', paddingLeft: '10px', fontWeight: 'bold', fontSize: '13px',
        cursor: 'pointer', touchAction: 'none', userSelect: 'none', WebkitUserSelect: 'none',
      }}
    >
      <span aria-hidden="true" style={{
        position: 'absolute', top: '4px', left: '50%', transform: 'translateX(-50%)',
        width: '36px', height: '3px', borderRadius: '2px', background: COLOR.textSecondary, opacity: 0.5,
      }} />
      {children}
      <SheetButton label="Make the panel smaller" glyph="▾" disabled={folded}
        onClick={() => resize(steppedSize(size, -1))} />
      <SheetButton label="Make the panel larger" glyph="▴" disabled={!folded && size === FLOOR_SIZE.LARGE}
        onClick={() => resize(steppedSize(size, 1))} />
      <SheetButton label="Close" glyph="✕" onClick={onClose} />
    </div>
  )
}

function SheetButton({ label, glyph, onClick, disabled = false }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      style={{
        width: '44px', height: '44px', flexShrink: 0, padding: 0,
        background: 'transparent', border: 'none', fontSize: '16px', lineHeight: '1',
        color: COLOR.textSecondary, opacity: disabled ? 0.35 : 1,
        cursor: disabled ? 'default' : 'pointer',
      }}
    >
      {glyph}
    </button>
  )
}
