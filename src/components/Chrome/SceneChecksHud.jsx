import { useEffect, useState } from 'react'
import { useUIStore } from '../../store/uiStore.js'
import { COLOR, Z, rgba } from '../../theme/tokens.js'
import { CHECKS_KIND, checksDeclaration } from '../../context/DiscoverySummary.js'
import { leftEdgeOffset, belowHeaderOffset } from '../../view/EdgeOccupancy.js'
import { hasFinePointer } from '../../view/Viewport.js'
import { TryTogetherButton } from '../Context/ManyBar.jsx'
import { TryValueButton } from '../Context/TryValueButton.jsx'
import { ChecksPanel } from '../Context/ChecksPanel.jsx'
import { ChecksExits } from './ChecksExits.jsx'
import { useLeftDockWidth, useIsNarrowViewport } from './ChromePrimitives.jsx'

/**
 * SceneChecksHud — scene-scope acceptance verdicts, on the 3-D view (ADR-105 D1 / D3).
 *
 * ## What moved, and why it had to
 *
 * The shared KPI used to be the `Checks` tab of `ContextLayer`, and that tab only
 * *existed* when `ctx.checks?.length > 0` — i.e. the most widely-shared fact in the
 * app was in the most document-bound place on screen (`02-grouping-criteria.md`).
 * A document with no acceptance checks made the whole thing vanish, which reads
 * exactly like a document whose checks all passed.
 *
 * ## Four states, four different next moves (D3)
 *
 * | kind            | what happened                       | next move          |
 * |-----------------|-------------------------------------|--------------------|
 * | `unexamined`    | no document adopted                 | start one here, or from a template |
 * | `none-declared` | document adopted, no checks in it   | pick a box, add a check on it |
 * | `all-pass`      | checks exist and all passed         | nothing            |
 * | `failing`       | some check did not pass             | open the floor     |
 *
 * `all-pass` is the **only** branch allowed to say "✓". Saying it for
 * `none-declared` is a lie; saying nothing at all is a Fixed-Slots violation
 * (PHILOSOPHY #15). The slot is always here; what changes is the sentence in it.
 *
 * Reads the union's `kind` — never `ctx.active`, never `checks.length` (ADR-105 D1,
 * enforced by `DiscoveryOutsideTheFloor.test.js`).
 *
 * ## The detail lives here too (ADR-106 D3)
 *
 * ADR-105 moved the *aggregate* out of the floor and left the per-check verdicts
 * behind in the `Checks` tab. That tab is retired, so the detail comes with the
 * headline: click it and `ChecksPanel` (verdicts, delta chip, near-miss meters —
 * ADR-062 Phase 4) expands underneath. Moving a summary without its detail would
 * have made the detail unreachable, and "it disappeared" is not a relocation
 * (原則 #11 / #16 — the evidence of a move is ARRIVING, not vanishing).
 */

const TONE = {
  quiet:    COLOR.textSecondary,
  settled:  COLOR.factTone,
  caution:  COLOR.cautionTone,
}

const GLYPH = {
  [CHECKS_KIND.UNEXAMINED]:    '◌',
  [CHECKS_KIND.NONE_DECLARED]: '◌',
  [CHECKS_KIND.ALL_PASS]:      '✓',
  [CHECKS_KIND.PASS_AWAITING]: '◐',   // the mark `awaiting approval` has everywhere (VariableStanding)
  [CHECKS_KIND.FAILING]:       '!',
}

const checkCount = (/** @type {number} */ n) => `${n} check${n === 1 ? '' : 's'}`

export function SceneChecksHud() {
  const summary   = useUIStore(s => s.context.checksSummary)
  const checks    = useUIStore(s => s.context.checks)
  const isMobile  = useIsNarrowViewport()
  const dockWidth = useLeftDockWidth()
  // Expansion is presentation history, so it is component-local, never a store
  // field (ADR-062 §2). Only kinds that HAVE verdicts can expand — an
  // `unexamined` HUD has nothing to show, and offering an empty drawer is the
  // silent no-op #11 forbids.
  const [expanded, setExpanded] = useState(false)
  // "Show what did not pass", pressed here or in Properties, lands on this
  // drawer — the one place the failing checks and their reasons are drawn
  // (ADR-194 D4). The request is a tick; the open/closed stays local (ADR-062 §2).
  const revealTick = useUIStore(s => s.context.checksReveal?.tick)
  useEffect(() => { if (revealTick) setExpanded(true) }, [revealTick])

  // "Add a check" with no box selected asks which box, here (ADR-201 D2). Closed by
  // choosing one or by pressing the button again; gone once a check exists.
  const askTick = useUIStore(s => s.context.checkPartAsk?.tick)
  const [picking, setPicking] = useState(false)
  useEffect(() => { if (askTick) setPicking(v => !v) }, [askTick])
  useEffect(() => { if (summary.kind !== CHECKS_KIND.NONE_DECLARED) setPicking(false) }, [summary.kind])

  // Throws on an undeclared kind (PHILOSOPHY #31) — the declaration table is the
  // single place that decides what each branch says and where it points.
  const decl  = checksDeclaration(summary)
  const glyph = GLYPH[summary.kind]
  if (!glyph) {
    throw new Error(`SceneChecksHud: 未宣言の種 "${summary.kind}" — GLYPH に行を足すこと (原則 #31)`)
  }

  const tone = TONE[decl.tone] ?? TONE.quiet
  const hasDetail = [CHECKS_KIND.ALL_PASS, CHECKS_KIND.PASS_AWAITING, CHECKS_KIND.FAILING].includes(summary.kind)
  const open = expanded && hasDetail

  // The document's answers beside the ones being tried read as a contradiction (ADR-215): the bar speaks alone.
  const together = useUIStore(s => s.context.valueBar?.kind === 'many')
  // The guided story has its own document, whose checks it shows itself: “No checks yet” beside them is false (#611).
  const story = useUIStore(s => s.demo.active)
  // While a finger has an operation under way, only the answer stays: the ways on lead out of the operation, and
  // 44px each they lay over the very thing being measured, drawn on or moved.
  const underWay = useUIStore(s => s.toolbarExit) && !hasFinePointer()
  if (together || story) return null

  // The values some check waits for, each once: the way on is a press here (ADR-209 D1).
  const waitsFor = [...new Map((checks ?? []).filter(c => c.waitsFor).map(c => [c.waitsFor.ref, c.waitsFor])).values()]

  return (
    <div
      data-checks-hud
      style={{
        position:      'fixed',
        // The left edge's occupancy is computed by ONE owner (原則 #26 / D6):
        // desktop sits beside the Outliner, mobile owns the edge (drawer).
        top:           `${belowHeaderOffset()}px`,
        left:          `${leftEdgeOffset({ isMobile, dockWidth })}px`,
        maxWidth:      open ? '340px' : '244px',
        maxHeight:     open ? '52vh' : undefined,
        overflowY:     open ? 'auto' : undefined,
        padding:       '5px 9px',
        background:    rgba(COLOR.surface, 0.86),
        border:        `1px solid ${COLOR.border}`,
        borderRadius:  '5px',
        color:         COLOR.textPrimary,
        fontFamily:    'system-ui, -apple-system, sans-serif',
        fontSize:      '11px',
        lineHeight:    '1.35',
        zIndex:        Z.gizmo,
        pointerEvents: 'auto',
      }}
      title={decl.detail}
    >
      <div
        style={{
          display: 'flex', alignItems: 'baseline', gap: '6px',
          cursor: hasDetail ? 'pointer' : 'default',
        }}
        onClick={() => hasDetail && setExpanded(v => !v)}
        title={hasDetail ? (open ? 'Hide the per-check verdicts' : 'Show the per-check verdicts') : decl.detail}
      >
        <span style={{ color: tone, fontWeight: 'bold' }}>{glyph}</span>
        <span style={{ color: tone, fontWeight: 'bold' }}>{decl.headline}</span>
        {summary.kind === CHECKS_KIND.ALL_PASS && (
          <span style={{ color: TONE.quiet }}>{checkCount(summary.total)}</span>
        )}
        {summary.kind === CHECKS_KIND.PASS_AWAITING && (
          <span style={{ color: TONE.quiet }}>{checkCount(summary.total)} · {summary.awaiting} awaiting approval</span>
        )}
        {summary.kind === CHECKS_KIND.FAILING && (
          <span style={{ color: TONE.quiet }}>
            {summary.failed} failed · {summary.blocked} blocked · {summary.passed}/{summary.total} pass
          </span>
        )}
        {/* Fixed slot (原則 #15): the caret is present whenever there is detail,
            so "there is more here" does not depend on hovering to discover. */}
        {hasDetail && <span style={{ marginLeft: 'auto', color: TONE.quiet }}>{open ? '▾' : '▸'}</span>}
      </div>

      {!underWay && waitsFor.map(v => <TryValueButton key={v.ref} waitsFor={v} named={waitsFor.length > 1} />)}
      {!underWay && <TryTogetherButton />}

      {/* The per-check verdicts that used to be the floor's `Checks` tab. */}
      {open && (
        <div style={{ marginTop: '5px', borderTop: `1px solid ${COLOR.border}`, paddingTop: '5px' }}>
          <ChecksPanel />
        </div>
      )}

      {/* A stated zero always names its exit — never a silent dead end (#11). */}
      {!underWay && <div style={{ marginTop: '3px', fontSize: '10px' }}><ChecksExits decl={decl} /></div>}
      {picking && <PartPicker onDone={() => setPicking(false)} />}
    </div>
  )
}

/** Which box to check — the boxes of the scene, by name. */
function PartPicker({ onDone }) {
  const items = useUIStore(s => s.outlinerItems)
  const parts = items.filter(i => i.type === 'cuboid')
  const callbacks = useUIStore(s => s.callbacks)
  return (
    <div data-check-part-picker style={{ marginTop: '5px', borderTop: `1px solid ${COLOR.border}`, paddingTop: '5px' }}>
      <div style={{ color: TONE.quiet, fontSize: '10px', marginBottom: '3px' }}>Which part do you want to check?</div>
      <div style={{ maxHeight: '30vh', overflowY: 'auto' }}>
        {parts.map(p => (
          <button
            key={p.id}
            type="button"
            onClick={() => { onDone(); callbacks.onAddCheck?.(p.id) }}
            style={{
              display: 'block', width: '100%', padding: '6px 8px', marginBottom: '3px', textAlign: 'left',
              background: 'transparent', border: `1px solid ${COLOR.border}`, borderRadius: '3px',
              color: COLOR.textPrimary, fontFamily: 'inherit', fontSize: '11px', cursor: 'pointer',
            }}
          >
            {p.name}
          </button>
        ))}
      </div>
    </div>
  )
}

// `useIsMobile()` はここに在った — 判定は `view/Viewport.js`、購読は
// `useIsNarrowViewport()` ただ 1 つ (ADR-114 / §1.1)。resize 購読ではなく
// matchMedia なので、幅が閾値を跨いだときだけ再描画する。
