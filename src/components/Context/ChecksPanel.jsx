import { useUIStore } from '../../store/uiStore.js'
import { DeltaChip, LandingFlash, usePrevOnChange, useReducedMotion } from '../Feedback/FeedbackPrimitives.jsx'
import { barMotion } from '../../view/ChromeMath.js'
import { FLOOR_TAB } from '../../view/FloorTabs.js'
import { COLOR } from '../../theme/tokens.js'
import { SENSING_PREDICATE_KINDS } from '../../context/SensingPreconditions.js'
import { GRIP_PREDICATE_KINDS } from '../../context/GripPreconditions.js'
import { armCheckLines, cameraCheckLines, checkQuestion, gripCheckLines } from '../../context/SensingCheckOffers.js'
import { checkShort } from '../../view/ManyTrialWords.js'
import { TryValueButton } from './TryValueButton.jsx'
import { checkStatusKeys, checkTransitions, unsettledCount, checkMeter } from '../../view/CheckFeedbackMath.js'

/** Kinds whose missing declarations are set on a thing's own panel. */
const SETS_IN_PROPERTIES = [...SENSING_PREDICATE_KINDS, ...GRIP_PREDICATE_KINDS]

/**
 * ChecksPanel — acceptance-check verdicts with measurement feedback
 * (ADR-062 Phase 4, the `'checks'` tab of the negotiate overlay).
 *
 * Reads `context.checks` (ContextService.projectChecks(): the validator's
 * pass / fail / blocked verdicts joined with each check's baked predicate).
 * The panel derives, never judges (PHILOSOPHY #29):
 *   - a run-over-run unsettled-count delta chip (fewer is better),
 *   - a green landing flash on any check whose status just flipped to pass
 *     (a measurement bake or an answered question unblocking it),
 *   - the worst-margin near-miss meter for robotics predicates — the fill is
 *     the shared ADR-061 curve, the raw numbers (geometry length unit) are
 *     always printed next to it (ADR-061 discipline).
 * A blocked check shows its blocking question refs (answerable on the
 * Questions tab) and no meter — its operands were never evaluated (#11).
 * The previous snapshot is component-local (`usePrevOnChange`), never a store
 * field (ADR-062 §2).
 */

const STATUS_STYLE = {
  pass:    { label: 'pass',    color: '#22C55E', bg: 'rgba(34,197,94,0.08)',  border: '#22C55E55' },
  fail:    { label: 'fail',    color: '#cc3333', bg: 'rgba(204,51,51,0.10)',  border: '#cc333366' },
  blocked: { label: 'blocked', color: '#d5a23a', bg: 'rgba(213,162,58,0.08)', border: '#d5a23a55' },
}

export function ChecksPanel() {
  const checks = useUIStore(s => s.context.checks)

  // Status-aware snapshot: the refs signature alone would miss a status flip
  // on an unchanged check set, so the keys encode ref:status (CheckFeedbackMath).
  const keys = checkStatusKeys(checks)
  const { prev: prevKeys, tick } = usePrevOnChange(keys)
  const transitions = checkTransitions(prevKeys, keys) ?? []
  const passedNow   = new Set(transitions.filter(t => t.to === 'pass').map(t => t.ref))
  const unsettled   = unsettledCount(keys)
  const prevCount   = unsettledCount(prevKeys)
  const delta       = unsettled != null && prevCount != null ? unsettled - prevCount : null

  if (!checks || checks.length === 0) {
    return (
      <div style={{ padding: '12px 8px', textAlign: 'center', color: '#888', fontSize: '11px' }}>
        This requirements file declares no checks.
      </div>
    )
  }

  return (
    <div>
      <div style={{ padding: '4px 0 8px', fontSize: '10px', color: '#999', lineHeight: 1.5 }}>
        Each check is judged on measured values (reach margins, clearances) or on the layout.
        A blocked check waits for an answer on the Questions tab, or for a value
        on the camera, hand, part or check itself, or for something its “needs” line names.
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', paddingBottom: '6px', fontSize: '10px', color: '#c8c8c8' }}>
        <span>
          {unsettled === 0
            ? '✓ All checks pass'
            : `${unsettled} check${unsettled > 1 ? 's' : ''} not passing`}
        </span>
        {/* fewer unsettled checks = progress → goodWhenPositive: false */}
        <DeltaChip value={delta} goodWhenPositive={false} label="open" />
      </div>
      {checks.map(c => (
        <CheckCard key={c.ref} check={c} tick={tick} flash={passedNow.has(c.ref)} />
      ))}
    </div>
  )
}

function CheckCard({ check, tick, flash }) {
  const callbacks = useUIStore(s => s.callbacks)
  const armLines = [...armCheckLines(check), ...cameraCheckLines(check), ...gripCheckLines(check)]
  const s = STATUS_STYLE[check.status] ?? STATUS_STYLE.blocked
  // No meter while blocked — the operands were never evaluated (#11).
  const meter = check.status === 'blocked' ? null : checkMeter(check.kind, check.predicate)

  return (
    <LandingFlash tick={tick} active={flash} style={{ borderRadius: '4px', marginBottom: '6px' }}>
      <div style={{
        padding: '6px 8px', borderRadius: '4px',
        background: s.bg, border: `1px solid ${s.border}`,
      }}>
        <div>
          <span style={{
            background: s.color, color: '#fff', borderRadius: '3px',
            padding: '0 5px', fontSize: '9px', fontWeight: 'bold',
          }}>
            {s.label}
          </span>
          {/* What it asks, as Properties words it. Its name in the file is for whoever edits the file. */}
          <span data-check-card={check.ref} title={`In the file: ${check.ref}`} style={{ marginLeft: '6px', fontSize: '11px', color: '#c8c8c8' }}>
            {checkQuestion(check) ?? (check.kind ? `${check.ref} (${checkShort(check)})` : check.ref)}
          </span>
        </div>

        {check.status === 'blocked' && check.blockedBy.length > 0 && (
          <div style={{ fontSize: '10px', color: '#d5a23a', marginTop: '3px' }}>
            waiting on {check.blockedBy.join(', ')}
            {' '}
            {/* The question it waits on is on the Questions tab — one press,
                from any state of the panel (ADR-194 D4). */}
            <button
              data-answer-blocking={check.ref}
              onClick={() => callbacks.onOpenRequirementsTab?.(FLOOR_TAB.QUESTIONS)}
              style={{
                padding: 0, background: 'transparent', border: 'none', color: COLOR.cautionTone,
                fontSize: '10px', fontFamily: 'inherit', cursor: 'pointer', textDecoration: 'underline dotted',
              }}
            >
              Answer it on the Questions tab ▸
            </button>
          </div>
        )}

        {/* ADR-197 D4: a declaration the check needs is set on the camera / hand /
            part itself — not a question, so no Questions-tab button here. Only the
            camera's and the hand's checks are set in Properties; the arm's say in
            their own line where to go (ADR-197 D8, 原則 #34), with the press that
            does it when there is one (D9). */}
        {check.status === 'blocked' && (check.needs?.length ?? 0) > 0 && (
          <div data-check-needs={check.ref} style={{ fontSize: '10px', color: COLOR.cautionTone, marginTop: '3px' }}>
            {check.needs.map((n, i) => <div key={i}>needs: {n}</div>)}
            {check.waitsFor && <TryValueButton waitsFor={check.waitsFor} />}
            {!check.waitsFor && SETS_IN_PROPERTIES.includes(check.kind) && (
              <div style={{ color: '#999' }}>Select the camera, the hand or the part, and set it in Properties.</div>
            )}
            {check.takeIn && (
              <button
                onClick={() => callbacks.onTakeInScreenBodies?.()}
                style={{ padding: 0, background: 'transparent', border: 'none', color: COLOR.textPrimary, font: 'inherit', cursor: 'pointer', textDecoration: 'underline dotted' }}
              >Add what is on the screen to the requirements</button>
            )}
          </div>
        )}

        {check.status === 'fail' && armLines.length === 0 && check.violations.map((v, i) => (
          <div key={i} style={{ fontFamily: 'monospace', fontSize: '10px', color: '#cc6666', marginTop: '2px' }}>
            {violationLine(v)}
          </div>
        ))}

        {armLines.map((l, i) => <div key={i} style={{ fontSize: '10px', color: COLOR.textSecondary }}>{l}</div>)}

        {meter && <MarginMeter meter={meter} status={check.status} />}
      </div>
    </LandingFlash>
  )
}

/**
 * Worst-margin near-miss meter: the fill is the shared ADR-061 curve; the raw
 * worst / required numbers (geometry length unit) are always printed beside it.
 */
function MarginMeter({ meter, status }) {
  const reduced = useReducedMotion()
  const color = status === 'pass' ? '#22C55E' : '#cc6666'
  return (
    <div style={{ marginTop: '4px' }}>
      <div style={{ height: '4px', borderRadius: '2px', background: '#333', overflow: 'hidden' }}>
        <div style={{
          width: `${Math.round(meter.closeness * 100)}%`, height: '100%',
          background: color, transition: barMotion(reduced),
        }} />
      </div>
      <div style={{ fontSize: '9px', color: '#999', marginTop: '2px', fontFamily: 'monospace' }}>
        worst {fmt(meter.worst)} / required {fmt(meter.required)}
        {' '}({meter.headroom >= 0 ? `+${fmt(meter.headroom)} headroom` : `${fmt(-meter.headroom)} short`})
      </div>
    </div>
  )
}

/** Render one PredicateEngine violation record verbatim (facts, not prose). */
function violationLine(v) {
  if (v == null || typeof v !== 'object') return String(v)
  const { kind, ...rest } = v
  const detail = Object.entries(rest)
    .map(([k, val]) => `${k}=${typeof val === 'object' ? JSON.stringify(val) : val}`)
    .join(' ')
  return `${kind ?? 'violation'} ${detail}`
}

function fmt(n) {
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100)
}
