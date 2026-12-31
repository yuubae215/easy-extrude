import { useUIStore } from '../../store/uiStore.js'
import { isNarrowViewport } from '../../view/Viewport.js'
import { COLOR } from '../../theme/tokens.js'

/**
 * The offer banner after a drop (ADR-041 → ADR-183). Renders the model
 * `OfferBannerController` writes — this component holds no state of its own.
 *
 * Up to 3 offers as chips (1/2/3 pick, ←/→ step), each with why it was offered;
 * the selected one is taken with Enter or the button. With nobody speaking, a
 * relation asks who speaks first (no default). No timer: it waits for the person
 * (Issue #477 S2); Esc / × closes it.
 */

// A claim is a decision about to land (`infoTone`); a link keeps its type's colour.
const LINK_COLOR = '#8B5CF6'   // contains (the link palette — LINK_TYPE_COLORS)
const colorOf = (o) => (o.kind === 'arrangement' ? COLOR.infoTone : LINK_COLOR)

// レイアウトの寸法は**幅**の問い (ADR-114) — 入力の粗さで答えない
const isMobile = () => isNarrowViewport()

const kbd = {
  background: COLOR.surfaceRaised, padding: '1px 5px', borderRadius: '4px', fontSize: '10px', fontFamily: 'monospace', color: COLOR.textPrimary,
}

export function SemanticSuggestion() {
  const banner = useUIStore(s => s.offerBanner)
  if (!banner) return null

  const { offers, selected, phase, speaker, speakerChoices, onPick, onTake, onDismiss, onChooseSpeaker } = banner
  const current = offers[selected]
  const color   = colorOf(current)
  const bottom  = isMobile() ? '104px' : '72px'

  return (
    <div data-testid="offer-banner" data-phase={phase} style={{
      position: 'fixed',
      bottom,
      left: '50%',
      transform: 'translateX(-50%)',
      background: 'rgba(24,24,28,0.93)',
      backdropFilter: 'blur(12px)',
      borderLeft: `3px solid ${color}`,
      borderRadius: '10px',
      padding: '8px 12px',
      display: 'flex',
      flexDirection: 'column',
      gap: '6px',
      boxShadow: '0 6px 24px rgba(0,0,0,0.5)',
      zIndex: 9998,
      fontSize: '12px',
      pointerEvents: 'auto',
      maxWidth: 'calc(100vw - 24px)',
    }}>
      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
        {offers.map((o, i) => (
          <button
            key={o.key}
            data-testid={`offer-chip-${i + 1}`}
            aria-pressed={i === selected}
            onClick={() => onPick(i)}
            style={{
              display: 'flex', alignItems: 'center', gap: '6px',
              background: i === selected ? COLOR.surfaceRaised : 'transparent',
              border: `1px solid ${i === selected ? colorOf(o) : COLOR.border}`,
              borderRadius: '7px',
              padding: '3px 8px',
              color: '#aaa',
              fontSize: '12px',
              cursor: 'pointer',
              whiteSpace: 'nowrap',
            }}
          >
            {offers.length > 1 && <kbd style={kbd}>{i + 1}</kbd>}
            <span>
              <span style={{ fontWeight: 600, color: '#e8e8e8' }}>{o.sourceName}</span>
              {' '}{o.label.toLowerCase()}{' '}
              <span style={{ fontWeight: 600, color: '#e8e8e8' }}>{o.targetName}</span>
            </span>
            {o.seen && <span data-testid={`offer-seen-${i + 1}`} style={{ color: COLOR.textSecondary }}>({o.seen})</span>}
            {o.because && <span style={{ color: COLOR.textSecondary }}>· {o.because}</span>}
          </button>
        ))}
      </div>
      <div data-offer-question style={{ color: COLOR.textSecondary, fontSize: '11px' }}>
        {current.kind === 'arrangement'
          ? 'Should it stay like this? Claim it, and the app says so when it no longer holds. Close this if it does not matter.'
          : 'Link them, and it stays with that place when the place moves. Close this if it does not matter.'}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', justifyContent: 'flex-end' }}>
        {current.kind === 'arrangement' && (
          <label style={{ color: COLOR.textSecondary, display: 'flex', alignItems: 'center', gap: '4px' }}>
            {phase === 'needs-speaker' ? 'Who wants it?' : 'as'}
            <select
              data-testid="offer-speaker"
              value={speaker ?? ''}
              onChange={e => e.target.value && onChooseSpeaker(e.target.value)}
              style={{ background: COLOR.surfaceSunken, color: COLOR.textPrimary, border: `1px solid ${COLOR.border}`, borderRadius: '5px', fontSize: '11px' }}
            >
              {!speaker && <option value="">Choose…</option>}
              {speakerChoices.map(c => <option key={c.ref} value={c.ref}>{c.label}</option>)}
            </select>
          </label>
        )}
        <button
          data-testid="offer-take"
          onClick={onTake}
          disabled={phase !== 'ready'}
          style={{
            background: phase === 'ready' ? color : COLOR.border,
            color: '#fff',
            border: 'none',
            borderRadius: '6px',
            padding: '4px 10px',
            fontWeight: 600,
            fontSize: '11px',
            cursor: phase === 'ready' ? 'pointer' : 'not-allowed',
          }}
        >
          {current.kind === 'arrangement'
            ? (speaker ? `Claim as ${speaker}` : 'Claim')
            : `Link (${current.label})`}
        </button>
        <kbd style={kbd}>↵</kbd>
        <button
          data-testid="offer-dismiss"
          aria-label="Close — do not offer these again until they are moved apart"
          onClick={onDismiss}
          style={{ background: 'none', border: 'none', color: COLOR.textSecondary, fontSize: '16px', cursor: 'pointer', padding: '0 2px', lineHeight: 1 }}
        >
          ×
        </button>
      </div>
    </div>
  )
}
