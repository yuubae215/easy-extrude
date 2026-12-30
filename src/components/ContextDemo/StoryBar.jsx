import { useUIStore } from '../../store/uiStore.js'

/**
 * StoryBar — the story's words and its Back / Next (ADR-047), at the left of the story's
 * panel at the bottom. It used to float over the middle of the 3D view, where the step's
 * change happens, and to jump when the panel under it opened (#611): here it covers
 * nothing, and Next stands in the panel's corner at every step.
 *
 * Next is disabled at step ④ until the interval Decision is approved — the
 * UI expression of "intervals never collapse silently" (controller double-guards).
 */
/** @param {{alone: boolean}} props  `alone` = nothing stands beside it (a phone) */
export function StoryBar({ alone }) {
  const demo      = useUIStore(s => s.demo)
  const callbacks = useUIStore(s => s.callbacks)

  const last     = demo.steps.length - 1
  const stepInfo = demo.steps[demo.step] ?? { title: '', narration: '' }

  // Gate: leaving step ④ requires the interval decision to be approved.
  const intervalDecision = demo.decisions.find(d => {
    const fact = demo.facts.find(f => f.ref === d.resolves)
    return Array.isArray(fact?.quantity?.interval)
  })
  const gated = demo.step === 3 && intervalDecision && !demo.approvedDecisions[intervalDecision.ref]
  const nextDisabled = demo.step >= last || gated

  return (
    <div data-story-bar style={{ ...(alone ? { flex: 1 } : { width: '400px', flexShrink: 0, borderRight: '1px solid #3a3a3a' }), minWidth: 0, display: 'flex', flexDirection: 'column', padding: '8px 14px', boxSizing: 'border-box' }}>
      {/* Step dots + exit */}
      <div style={{ display: 'flex', alignItems: 'center', marginBottom: '6px', flexShrink: 0 }}>
        <div style={{ display: 'flex', gap: '6px', flex: 1 }}>
          {demo.steps.map((_, i) => (
            <div key={i} style={{
              width: '8px', height: '8px', borderRadius: '50%',
              background: i === demo.step ? '#3a7bd5' : i < demo.step ? '#2a5a9a' : '#3a3a3a',
            }} />
          ))}
        </div>
        <span style={{ fontSize: '10px', color: '#777', marginRight: '10px', fontFamily: 'monospace' }}>
          {demo.step + 1}/{demo.steps.length}
        </span>
        <button
          aria-label="Close the guided story"
          onClick={() => callbacks.onDemoExit?.()}
          style={{
            background: 'transparent', border: 'none', color: '#888', cursor: 'pointer',
            fontSize: '16px', lineHeight: '1', padding: '2px 4px',
          }}
        >
          ✕
        </button>
      </div>

      <div data-story-words style={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
        <div style={{ fontWeight: 'bold', fontSize: '13px', marginBottom: '3px' }}>
          {stepInfo.title}
        </div>
        <div style={{ fontSize: '12px', color: '#b8b8b8', lineHeight: '1.6' }}>
          {stepInfo.narration}
        </div>
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '8px', flexShrink: 0 }}>
        <NavBtn
          disabled={demo.step === 0}
          onClick={() => callbacks.onDemoStepChange?.(demo.step - 1)}
        >
          ← Back
        </NavBtn>
        {gated && (
          <span style={{ alignSelf: 'center', fontSize: '11px', color: '#f59e0b' }}>
            Approve the decision first
          </span>
        )}
        <NavBtn
          primary
          disabled={nextDisabled}
          onClick={() => callbacks.onDemoStepChange?.(demo.step + 1)}
        >
          Next →
        </NavBtn>
      </div>
    </div>
  )
}

function NavBtn({ onClick, disabled, primary = false, children }) {
  return (
    <button
      onClick={disabled ? undefined : onClick}
      disabled={disabled}
      style={{
        padding:      '6px 16px',
        background:   primary && !disabled ? '#3a7bd5' : 'transparent',
        border:       `1px solid ${primary && !disabled ? '#3a7bd5' : '#3a3a3a'}`,
        borderRadius: '5px',
        color:        disabled ? '#555' : primary ? '#fff' : '#bbb',
        cursor:       disabled ? 'default' : 'pointer',
        fontSize:     '12px',
        fontFamily:   'inherit',
        opacity:      disabled ? 0.6 : 1,
      }}
    >
      {children}
    </button>
  )
}
