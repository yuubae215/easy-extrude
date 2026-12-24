import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { COLOR } from '../../theme/tokens.js'
import { LONG_PRESS } from '../../view/LongPress.js'
import { SCREEN_TIER, tierZIndex } from '../../view/ScreenClaim.js'
import { TIP_GESTURE, tipFor, tipPlacement } from '../../view/TouchTip.js'

/** Ancestors a tap acts on. A row that acts by `onClick` alone shows it by its cursor. */
const PRESSABLE = 'button, a[href], input, select, textarea, label, summary, [role="button"]'

/** A held finger in a field belongs to the browser: the caret, select, paste. */
const inField = (press) => !!press.target.closest('input, textarea, select')

function factsOf(el, target) {
  const control = target.closest(PRESSABLE)
  return {
    // A button that shows only an icon has its name in `aria-label`.
    title:     el.title || el.getAttribute('aria-label') || '',
    text:      el.textContent,
    clipped:   el.scrollWidth > el.clientWidth,
    disabled:  !!control?.disabled,
    // The 3D view writes its own cursor on <body>, which texts inherit — not theirs.
    pressable: !!control || (getComputedStyle(target).cursor === 'pointer' && document.body.style.cursor !== 'pointer'),
    ownHold:   !!target.closest('[data-own-hold]'),
  }
}

/**
 * TouchTip — shows any element's `title`, or an icon button's name, to a
 * finger (Issue #490). The rule is
 * `view/TouchTip.js`; this reads the DOM and draws the one bubble (0..1).
 *
 * Touch events, not pointer events: a disabled button swallows mouse and pointer
 * events in some browsers, and its reason is the title most worth reading.
 *
 * The bubble goes away at the next touch. It takes no touches itself.
 */
export function TouchTip() {
  const [tip, setTip] = useState(null)   // { text, anchor } | null
  const [at, setAt]   = useState(null)
  const bubble = useRef(null)

  useEffect(() => {
    let press = null   // { el, target, x, y, timer, held }
    const show = (gesture) => {
      const text = tipFor({ gesture, ...factsOf(press.el, press.target) })
      if (!text) return false
      const { left, top, bottom, width } = press.el.getBoundingClientRect()
      setAt(null)
      setTip({ text, anchor: { left, top, bottom, width } })
      return true
    }
    const end = () => { if (press) clearTimeout(press.timer); press = null }
    const onStart = (e) => {
      end()
      setTip(null)
      const target = e.target
      const el = e.touches.length === 1 && target instanceof Element ? target.closest('[title]:not([title=""]), button[aria-label]') : null
      if (!el) return
      const { clientX: x, clientY: y } = e.touches[0]
      press = { el, target, x, y, held: false, timer: setTimeout(() => { press.held = show(TIP_GESTURE.HOLD) }, LONG_PRESS.ms) }
    }
    const onMove = (e) => {
      if (!press || press.held) return
      const { clientX, clientY } = e.touches[0]
      if (Math.hypot(clientX - press.x, clientY - press.y) > LONG_PRESS.slop) end()
    }
    const onEnd = (e) => {
      if (!press) return
      // No click follows: the hold was for reading, not for pressing.
      if (press.held) { if (e.cancelable && !inField(press)) e.preventDefault() }
      else show(TIP_GESTURE.TAP)
      end()
    }
    // Android opens its own menu on a held finger, which would cancel the touch.
    const onContextMenu = (e) => { if (press?.held && !inField(press)) e.preventDefault() }
    const passive = { capture: true, passive: true }
    const active  = { capture: true, passive: false }
    document.addEventListener('touchstart', onStart, passive)
    document.addEventListener('touchmove', onMove, passive)
    document.addEventListener('touchend', onEnd, active)
    document.addEventListener('touchcancel', end, passive)
    document.addEventListener('contextmenu', onContextMenu, true)
    return () => {
      end()
      document.removeEventListener('touchstart', onStart, passive)
      document.removeEventListener('touchmove', onMove, passive)
      document.removeEventListener('touchend', onEnd, active)
      document.removeEventListener('touchcancel', end, passive)
      document.removeEventListener('contextmenu', onContextMenu, true)
    }
  }, [])

  // Measured before it is painted, so the bubble never jumps.
  useLayoutEffect(() => {
    if (!tip || !bubble.current) return
    const { width, height } = bubble.current.getBoundingClientRect()
    setAt(tipPlacement(tip.anchor, { width, height }, { width: innerWidth, height: innerHeight }))
  }, [tip])

  if (!tip) return null
  return (
    <div
      ref={bubble}
      role="status"
      data-touch-tip
      style={{
        position: 'fixed', left: at?.left ?? 0, top: at?.top ?? 0, visibility: at ? 'visible' : 'hidden',
        width: 'max-content', maxWidth: 'min(300px, calc(100vw - 16px))', boxSizing: 'border-box',
        // It explains what is under the finger, dialogs included.
        zIndex: tierZIndex(SCREEN_TIER.DIALOG) + 1,
        pointerEvents: 'none', padding: '8px 10px', borderRadius: 6,
        background: COLOR.surfaceRaised, border: `1px solid ${COLOR.border}`, color: COLOR.textPrimary,
        boxShadow: '0 4px 16px rgba(0,0,0,0.5)', fontFamily: 'sans-serif', fontSize: 13, lineHeight: 1.45,
        whiteSpace: 'pre-line', overflowWrap: 'anywhere',
      }}
    >
      {tip.text}
    </div>
  )
}
