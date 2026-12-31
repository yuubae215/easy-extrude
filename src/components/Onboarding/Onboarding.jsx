import { useEffect } from 'react'
import { useUIStore } from '../../store/uiStore.js'
import { SCREEN_TIER, tierZIndex } from '../../view/ScreenClaim.js'
import { iconMarkup } from '../../view/IconMarkup.js'

const HINTS = [
  {
    svg: `<svg width="44" height="44" viewBox="0 0 44 44" fill="none" stroke="#4fc3f7" stroke-width="2" stroke-linecap="round"><circle cx="22" cy="14" r="5"/><path d="M22 19 Q16 28 18 38"/><path d="M22 19 Q28 28 26 38"/></svg>`,
    text: 'Drag  →  Orbit view',
  },
  {
    svg: `<svg width="44" height="44" viewBox="0 0 44 44" fill="none" stroke="#4fc3f7" stroke-width="2" stroke-linecap="round"><circle cx="14" cy="14" r="4"/><circle cx="30" cy="14" r="4"/><path d="M14 18 Q14 32 14 36"/><path d="M30 18 Q30 32 30 36"/><path d="M10 24 L34 24" stroke-dasharray="3 3"/></svg>`,
    text: 'Two fingers  →  Zoom and pan',
  },
  {
    svg: `<svg width="44" height="44" viewBox="0 0 44 44" fill="none" stroke="#81c784" stroke-width="2" stroke-linecap="round"><circle cx="22" cy="22" r="7" stroke-dasharray="2 2"/><circle cx="22" cy="22" r="2" fill="#81c784" stroke="none"/><line x1="22" y1="6" x2="22" y2="14"/><line x1="22" y1="30" x2="22" y2="38"/><line x1="6" y1="22" x2="14" y2="22"/><line x1="30" y1="22" x2="38" y2="22"/></svg>`,
    text: 'Tap  →  Select object',
  },
  {
    svg: `<svg width="44" height="44" viewBox="0 0 44 44" fill="none" stroke="#ffb74d" stroke-width="2" stroke-linecap="round"><rect x="8" y="28" width="28" height="10" rx="2"/><circle cx="22" cy="14" r="5"/><line x1="22" y1="19" x2="22" y2="28"/></svg>`,
    text: 'Hold a selected object  →  Menu',
  },
  {
    svg: `<svg width="44" height="44" viewBox="0 0 44 44" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="6" y="24" width="32" height="14" rx="4"/><path d="M14 6h16v10h-6l-2 4-2-4h-6z"/></svg>`,
    text: 'Hold a button  →  What it does',
  },
]

/** Long enough to read four lines; a tap closes it sooner. */
const DISMISS_MS = 10_000

export function Onboarding() {
  // These are gestures on the 3D view, so they wait until it can be seen: at a
  // first launch the Home screen covers it, and the hint used to spend its few
  // seconds on top of Home and never come back (#490).
  const requested      = useUIStore(s => s.onboardingVisible)
  const stageClaimed   = useUIStore(s => s.stage != null)
  const visible        = requested && !stageClaimed
  const hideOnboarding = useUIStore(s => s.actions.hideOnboarding)

  const dismiss = () => {
    hideOnboarding()
    localStorage.setItem('ee_onboarded', '1')
  }

  useEffect(() => {
    if (!visible) return
    const timer = setTimeout(dismiss, DISMISS_MS)
    return () => clearTimeout(timer)
  }, [visible])  // eslint-disable-line react-hooks/exhaustive-deps

  if (!visible) return null

  return (
    <div
      onPointerDown={dismiss}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0,0,0,0.72)',
        // Coach tier (ADR-113): above the stage claim but below dialogs, and
        // deliberately NOT in the stage slot — it auto-dismisses, so
        // sharing the slot would eat the launch Home screen on mobile boot.
        zIndex: tierZIndex(SCREEN_TIER.COACH),
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        // A phone on its side is 390 px high: every line and the way out fit (Issue 618).
        gap: 'min(28px, 2.5vh)',
        padding: 'min(32px, 3vh) 32px',
        fontFamily: 'system-ui, -apple-system, sans-serif',
        color: '#e8e8e8',
        userSelect: 'none',
        WebkitUserSelect: 'none',
        pointerEvents: 'auto',
      }}
    >
      {HINTS.map(({ svg, text }) => (
        <div
          key={text}
          style={{ display: 'flex', alignItems: 'center', gap: 18, width: '100%', maxWidth: 280 }}
        >
          <div
            style={{ flexShrink: 0 }}
            dangerouslySetInnerHTML={iconMarkup(svg)}
          />
          <span style={{ fontSize: 15, lineHeight: 1.4 }}>{text}</span>
        </div>
      ))}
      <div style={{ marginTop: 8, fontSize: 13, color: '#888' }}>
        Tap to close
      </div>
    </div>
  )
}
