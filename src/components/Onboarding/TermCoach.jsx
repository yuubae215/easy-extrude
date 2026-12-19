import { useEffect, useState, useCallback } from 'react'
import { useUIStore } from '../../store/uiStore.js'
import { SCREEN_TIER, tierZIndex } from '../../view/ScreenClaim.js'
import { iconMarkup } from '../../view/IconMarkup.js'
import { COLOR } from '../../theme/tokens.js'
import { popoverEnterMotion } from '../../view/ChromeMath.js'
import { useReducedMotion } from '../Feedback/FeedbackPrimitives.jsx'
import { SEEN_KEY, coachTermFor, coachCard, coachToShow, parseSeen, serializeSeen } from '../../view/TermCoach.js'
import { FIGURE } from './TermFigures.js'

/**
 * TermCoach — the first time a coached word appears (its feature opens), the
 * screen dims and one card shows a figure, the word and its one-line meaning,
 * until "Got it" (#481 · ADR-188). A word is explained once; afterwards the ⓘ
 * next to it says the same line at any time.
 *
 * COACH tier (ADR-113), shared with the touch gesture hint: `coachToShow` gives
 * the hint the slot first and the word waits, so the tier holds 0..1.
 *
 * Motion tier: Affordance (PHILOSOPHY #30) — the card grows in from the centre;
 * none under reduced motion.
 */
function readSeen() {
  try { return parseSeen(localStorage.getItem(SEEN_KEY)) } catch { return new Set() }
}

export function TermCoach() {
  const active      = useUIStore(s => s.context.active)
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

  useEffect(() => {
    if (!term) return
    // Capture phase, so Esc closes the card and nothing under it.
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); dismiss() } }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [term, dismiss])

  if (!term) return null
  const card = coachCard(term)
  const figure = FIGURE[card.figure]   // one of a fixed set (TermFigures.js) — iconMarkup keeps it
  const headingId = `term-coach-${term}`

  return (
    <div
      data-term-coach={term}
      onPointerDown={(e) => { if (e.target === e.currentTarget) dismiss() }}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0,0,0,0.6)',
        zIndex: tierZIndex(SCREEN_TIER.COACH),
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        padding: 16,
        pointerEvents: 'auto',
        fontFamily: 'system-ui, -apple-system, sans-serif',
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        style={{
          width: 'min(320px, 100%)', boxSizing: 'border-box',
          background: COLOR.surfaceSunken, border: `1px solid ${COLOR.border}`, borderRadius: 10,
          padding: '16px 18px', color: COLOR.textPrimary,
          boxShadow: '0 8px 32px rgba(0,0,0,0.6)',
          ...popoverEnterMotion(reduced, 'center'),
        }}
      >
        <div style={{ fontSize: 10, letterSpacing: '0.06em', textTransform: 'uppercase', color: COLOR.textSecondary }}>
          New here
        </div>
        <div aria-hidden="true" style={{ display: 'flex', justifyContent: 'center', margin: '10px 0 6px' }}
          dangerouslySetInnerHTML={iconMarkup(figure)} />
        <h2 id={headingId} style={{ fontSize: 15, margin: '4px 0 6px' }}>{card.label}</h2>
        <p style={{ fontSize: 12, lineHeight: 1.5, margin: 0, color: COLOR.textPrimary }}>{card.explain}</p>
        <p style={{ fontSize: 11, lineHeight: 1.4, margin: '8px 0 0', color: COLOR.textSecondary }}>
          This shows once. The ⓘ at the top of the panel explains it again.
        </p>
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 12 }}>
          <button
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
