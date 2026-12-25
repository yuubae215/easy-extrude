import { useState, useEffect, useSyncExternalStore } from 'react'
import { CHROME_CSS } from '../../view/ChromeMath.js'
import { isNarrowViewport, hasFinePointer, NARROW_MEDIA_QUERY } from '../../view/Viewport.js'
import { keyboardOcclusion, leftDockWidth } from '../../view/EdgeOccupancy.js'
import { toolbarPresence } from '../../view/ToolbarPresence.js'
import { useUIStore } from '../../store/uiStore.js'
import { floorStance, floorShowsContents } from '../../view/FloorSheet.js'

/**
 * ChromePrimitives — the shared Tier A (affordance-motion) vocabulary for the
 * chrome layer (ADR-065 Phase 3), sibling of Feedback/FeedbackPrimitives.jsx
 * (Tier F). Style *shapes* are derived by the pure `ChromeMath`; this file
 * holds only the React-side plumbing (keyframe mount, interaction-state hook).
 *
 * Tier A discipline (PHILOSOPHY #30): everything here speaks about capability
 * ("pressable / engaged / locked"), never about a result; it is stateless with
 * respect to the domain — interaction state lives in component-local hooks.
 */

/** Keyframes shared by every Tier A chrome surface. Mount once per React root. */
export function ChromeDefs() {
  return <style>{CHROME_CSS}</style>
}

/**
 * Component-local hover/press interaction state + the pointer handlers that
 * drive it. Spread `handlers` onto the interactive element and feed
 * `hovered`/`pressed` (with `useReducedMotion()`) into `tierAMotion`.
 */
export function useHoverPress() {
  const [hovered, setHovered] = useState(false)
  const [pressed, setPressed] = useState(false)
  const handlers = {
    onPointerEnter:  () => setHovered(true),
    onPointerLeave:  () => { setHovered(false); setPressed(false) },
    onPointerDown:   () => setPressed(true),
    onPointerUp:     () => setPressed(false),
    onPointerCancel: () => setPressed(false),
  }
  return { hovered, pressed, handlers }
}

/**
 * 「この画面は狭いレイアウトか」— **React 側の唯一の購読口** (ADR-114)。
 *
 * 同じ実装が `Header` / `NPanel` / `MobileToolbar` に各自コピーされていた。
 * 判定そのものは `view/Viewport.js` が持ち、ここはその購読だけを持つ
 * (述語を 2 度書かない — §1.1)。
 */
export function useIsNarrowViewport() {
  const [narrow, setNarrow] = useState(isNarrowViewport)
  useEffect(() => {
    const mq = window.matchMedia(NARROW_MEDIA_QUERY)
    const handler = (e) => setNarrow(e.matches)
    mq.addEventListener('change', handler)
    // 購読を張るまでのあいだに幅が変わっていることがある (初期化は render 時)。
    setNarrow(mq.matches)
    return () => mq.removeEventListener('change', handler)
  }, [])
  return narrow
}

/** The left panel's width on screen — the one React reader of the store's choice and the window. */
export function useLeftDockWidth() {
  const chosen = useUIStore(s => s.outlinerWidth)
  return leftDockWidth({ chosen, viewport: useWindowSize('innerWidth') })
}

/** One side of the window, kept current. @param {'innerWidth'|'innerHeight'} side */
function useWindowSize(side) {
  const [px, setPx] = useState(() => window[side])
  useEffect(() => {
    const onResize = () => setPx(window[side])
    window.addEventListener('resize', onResize)
    onResize()
    return () => window.removeEventListener('resize', onResize)
  }, [side])
  return px
}

/**
 * 操作ツールバーが今どう出ているか (`TOOLBAR`) — **React 側の唯一の購読口**。
 * 描く側 (`MobileToolbar`) と下端の住人 (`bottomEdgeOffset({ toolbar })`) が同じ答えを
 * 読む (原則 #26 — 下端は共有資源。Issue #491 / PR #500 指摘 1)。
 */
export function useToolbarPresence() {
  const narrow  = useIsNarrowViewport()
  const exitRow = useUIStore(s => s.toolbarExit)
  // The requirements panel takes the row's height on a narrow layout (ADR-194 D1)
  // — while it shows its contents; folded, the row is back (ADR-200 D2).
  const floorOpen = useUIStore(s => floorShowsContents(floorStance(s, narrow)))
  return toolbarPresence({ narrow, finePointer: hasFinePointer(), exitRow, floorOpen })
}

let keyboardNow = null
/** The same object until the answer changes — what `useSyncExternalStore` asks for. */
function readKeyboard() {
  const next = keyboardOcclusion({ layoutHeight: window.innerHeight, visual: window.visualViewport })
  if (next?.inset !== keyboardNow?.inset || next?.top !== keyboardNow?.top) keyboardNow = next
  return keyboardNow
}
function onKeyboardChange(notify) {
  const visual = window.visualViewport
  window.addEventListener('resize', notify)
  visual?.addEventListener('resize', notify)
  visual?.addEventListener('scroll', notify)   // the browser pans the screen to show a field
  return () => {
    window.removeEventListener('resize', notify)
    visual?.removeEventListener('resize', notify)
    visual?.removeEventListener('scroll', notify)
  }
}

/** What a phone's own keyboard hides, or null (ADR-202 D5). @returns {{inset: number, top: number}|null} */
const useKeyboard = () => useSyncExternalStore(onKeyboardChange, readKeyboard)

/**
 * Keeps the field being typed in on screen once the panels have moved above the
 * keyboard: they get shorter, so the field can end up below their edge. Mount once.
 */
export function FieldAboveKeyboard() {
  const keyboard = useKeyboard()
  const visible  = keyboard ? window.innerHeight - keyboard.inset - keyboard.top : null
  useEffect(() => {
    if (visible === null) return
    const field = document.activeElement
    if (field?.matches('input, textarea, select')) field.scrollIntoView({ block: 'nearest' })
  }, [visible])
  return null
}

/**
 * Everything `bottomEdgeOffset` / `floorHeight` ask about the bottom edge, from one
 * subscription: `bottomEdgeOffset({ ...useBottomEdge(), tier })`. The residents of
 * that edge cannot then disagree about how tall the requirements panel stands (原則 #26).
 * @returns {{toolbar: string, floor: string, viewportHeight: number, keyboard: {inset: number, top: number}|null}}
 */
export function useBottomEdge() {
  const narrow = useIsNarrowViewport()
  return {
    toolbar:        useToolbarPresence(),
    floor:          useUIStore(s => floorStance(s, narrow)),
    viewportHeight: useWindowSize('innerHeight'),
    keyboard:       useKeyboard(),
  }
}

/**
 * An icon with its word under it, for a phone header button (#498): a finger has
 * no hover, so a bare glyph never says what it opens. The size of the word is the
 * toolbar's (`ToolbarButton`); its width is in `TOP_EDGE_OCCUPANTS`.
 *
 * @param {{ markup: {__html: string}, word?: string|null }} props
 */
export function IconWord({ markup, word = null }) {
  return (
    <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '2px' }}>
      <span dangerouslySetInnerHTML={markup} style={{ display: 'flex' }} />
      {word && <span data-icon-word style={{ fontSize: '9px', lineHeight: '1', fontWeight: '500', whiteSpace: 'nowrap' }}>{word}</span>}
    </span>
  )
}
