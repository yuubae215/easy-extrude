import { useEffect, useLayoutEffect, useRef, useState, useCallback } from 'react'
import { useUIStore } from '../../store/uiStore.js'
import { SCREEN_TIER, tierZIndex } from '../../view/ScreenClaim.js'
import { COLOR } from '../../theme/tokens.js'
import { popoverEnterMotion } from '../../view/ChromeMath.js'
import { SHEET, sheetIsBehind } from '../../view/FloorSheet.js'
import { useIsNarrowViewport } from '../Chrome/ChromePrimitives.jsx'
import { useReducedMotion } from '../Feedback/FeedbackPrimitives.jsx'
import {
  SEEN_KEY, SPOTLIGHT, coachTermFor, coachCard, coachToShow, parseSeen, serializeSeen, placeCoachCard,
} from '../../view/TermCoach.js'

/**
 * TermCoach — the first time a coached word appears (its feature opens), the
 * screen dims except the real thing the word names — the requirements panel, or
 * the ranges in the 3D view — and a card beside it says the word and its
 * one-line meaning, until "Got it" (#481 · ADR-188). A word is explained once;
 * afterwards the ⓘ next to it says the same line at any time.
 *
 * The light is re-measured every frame: the panel from its element
 * (`data-coach-target`), the ranges from the controller's projection
 * (`onCoachRegionsRect`), so it follows the camera and the layout. When the
 * ranges are out of view, the whole screen dims and the card is centred.
 *
 * COACH tier (ADR-113), shared with the touch gesture hint: `coachToShow` gives
 * the hint the slot first and the word waits, so the tier holds 0..1.
 *
 * Motion tier: Affordance (PHILOSOPHY #30) — the card grows in; none under
 * reduced motion. The light itself has no tween: it is where the thing is (Fact).
 */
const DIM = 'rgba(0,0,0,0.6)'
const PAD = 6
const GAP = 12

function sameRect(a, b) {
  if (!a || !b) return a === b
  return a.left === b.left && a.top === b.top && a.width === b.width && a.height === b.height
}

/**
 * The lit rectangle for `target`, padded and kept on screen (null = nothing to light);
 * re-read every frame while `on`. `undefined` until the first read, so the card does
 * not open centred and then jump beside the light.
 */
function useLight(target, on) {
  const callbacks = useUIStore(s => s.callbacks)
  const [light, setLight] = useState(undefined)
  useEffect(() => {
    if (!on) { setLight(undefined); return }
    let raf = 0
    const read = () => {
      let r = null
      const panel = document.querySelector(`[data-coach-target="${SPOTLIGHT.PANEL}"]`)?.getBoundingClientRect()
      if (target === SPOTLIGHT.PANEL) {
        if (panel && panel.width > 0 && panel.height > 0) r = panel
      } else {
        r = callbacks?.onCoachRegionsRect?.() ?? null
        // The canvas runs on under the panel; only the part above it is seen.
        if (r && panel && panel.height > 0) {
          const bottom = Math.min(r.top + r.height, panel.top - PAD)
          r = bottom > r.top ? { ...r, height: bottom - r.top } : null
        }
      }
      let next = null
      if (r) {
        const left = Math.max(0, Math.round(r.left - PAD))
        const top  = Math.max(0, Math.round(r.top - PAD))
        const right  = Math.min(window.innerWidth,  Math.round(r.left + r.width + PAD))
        const bottom = Math.min(window.innerHeight, Math.round(r.top + r.height + PAD))
        if (right > left && bottom > top) next = { left, top, width: right - left, height: bottom - top }
      }
      setLight(prev => (sameRect(prev, next) ? prev : next))
      raf = requestAnimationFrame(read)
    }
    read()
    return () => cancelAnimationFrame(raf)
  }, [target, on, callbacks])
  return light
}

function readSeen() {
  try { return parseSeen(localStorage.getItem(SEEN_KEY)) } catch { return new Set() }
}

export function TermCoach() {
  // Behind Document intake the panel is not on screen, so its word waits (ADR-202).
  const narrow      = useIsNarrowViewport()
  const active      = useUIStore(s => s.context.active && !sheetIsBehind(s, SHEET.REQUIREMENTS, narrow))
  const mode        = useUIStore(s => s.context.mode)
  const gestureHint = useUIStore(s => s.onboardingVisible)
  const reduced     = useReducedMotion()
  const [seen, setSeen] = useState(readSeen)

  const show = coachToShow({ term: coachTermFor({ active, mode }), seen, gestureHintVisible: gestureHint })
  const term = show?.kind === 'term' ? show.term : null

  const dismiss = useCallback(() => {
    if (!term) return
    const next = new Set(seen).add(term)
    setSeen(next)
    // Storage denied: the word is still seen for this session.
    try { localStorage.setItem(SEEN_KEY, serializeSeen(next)) } catch { /* session only */ }
  }, [term, seen])
  const gotItRef = useRef(null)

  useEffect(() => {
    if (!term) return
    // Capture phase, so Esc closes the card and nothing under it. The card says
    // aria-modal, so Tab stays in it too: its one control is "Got it" — focus
    // cannot walk out to the dimmed panel or the 3D buttons behind it.
    const onKey = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); dismiss() }
      else if (e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); gotItRef.current?.focus() }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [term, dismiss])

  const card = term ? coachCard(term) : null
  const light = useLight(card?.target, !!term)
  const cardRef = useRef(null)
  const [cardSize, setCardSize] = useState({ width: 300, height: 180 })
  useLayoutEffect(() => {
    const el = cardRef.current
    if (!el) return
    const next = { width: el.offsetWidth, height: el.offsetHeight }
    if (next.width !== cardSize.width || next.height !== cardSize.height) setCardSize(next)
  })

  if (!term || light === undefined) return null
  const at = placeCoachCard(light, { width: window.innerWidth, height: window.innerHeight }, cardSize, GAP)
  const headingId = `term-coach-${term}`

  return (
    <div
      data-term-coach={term}
      onPointerDown={(e) => { if (e.target === e.currentTarget) dismiss() }}
      style={{
        position: 'fixed',
        inset: 0,
        // With a light, its shadow dims the rest; without one, this layer does.
        background: light ? 'transparent' : DIM,
        zIndex: tierZIndex(SCREEN_TIER.COACH),
        pointerEvents: 'auto',
        fontFamily: 'system-ui, -apple-system, sans-serif',
      }}
    >
      {light && (
        <div
          data-coach-light={card.target}
          aria-hidden="true"
          style={{
            position: 'fixed', left: light.left, top: light.top, width: light.width, height: light.height,
            borderRadius: 8, pointerEvents: 'none',
            // The ring says "this one"; the spread shadow dims everything else.
            boxShadow: `0 0 0 2px ${COLOR.revealTone}, 0 0 0 200vmax ${DIM}`,
          }}
        />
      )}
      <div
        ref={cardRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        style={{
          position: 'fixed', left: at.left, top: at.top,
          width: `min(300px, calc(100vw - ${2 * GAP}px))`, boxSizing: 'border-box',
          background: COLOR.surfaceSunken, border: `1px solid ${COLOR.border}`, borderRadius: 10,
          padding: '14px 16px', color: COLOR.textPrimary,
          boxShadow: '0 8px 32px rgba(0,0,0,0.6)',
          ...popoverEnterMotion(reduced, 'center'),
        }}
      >
        <div style={{ fontSize: 10, letterSpacing: '0.06em', textTransform: 'uppercase', color: COLOR.textSecondary }}>
          New here
        </div>
        <h2 id={headingId} style={{ fontSize: 15, margin: '4px 0 6px' }}>{card.label}</h2>
        <p style={{ fontSize: 12, lineHeight: 1.5, margin: 0, color: COLOR.textPrimary }}>{card.explain}</p>
        <p style={{ fontSize: 11, lineHeight: 1.4, margin: '8px 0 0', color: COLOR.textSecondary }}>
          {light ? 'It is lit up on your screen. ' : ''}This shows once. The ⓘ at the {narrow ? 'end' : 'top'} of the panel explains it again.
        </p>
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 12 }}>
          <button
            ref={gotItRef}
            type="button"
            autoFocus
            onClick={dismiss}
            style={{
              background: COLOR.surfaceRaised, color: COLOR.textPrimary, border: `1px solid ${COLOR.border}`, borderRadius: 6,
              padding: '8px 16px', fontSize: 13, fontWeight: 'bold', cursor: 'pointer', fontFamily: 'inherit',
            }}
          >
            Got it
          </button>
        </div>
      </div>
    </div>
  )
}
