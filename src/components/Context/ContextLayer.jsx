import { useUIStore } from '../../store/uiStore.js'
import { ConflictMatrix } from '../ContextDemo/ConflictMatrix.jsx'
import { NegotiationClusterView } from '../ContextDemo/NegotiationClusterView.jsx'
import { FormPanel } from './FormPanel.jsx'
import { AgendaPanel } from './AgendaPanel.jsx'
import { RaiseConflict } from './RaiseConflict.jsx'
import { openAgendaCount } from '../../context/Agenda.js'
import { WhyBreadcrumb } from './WhyBreadcrumb.jsx'
import { WhyTreeView } from './WhyTreeView.jsx'
import { FeedbackDefs, DeltaChip, LandingFlash, usePrevOnChange } from '../Feedback/FeedbackPrimitives.jsx'
import { CelebrationDefs, ContextCelebration } from '../Feedback/Celebration.jsx'
import { listDelta, settledRefs } from '../../view/FeedbackMath.js'
import { FLOOR_TAB, FLOOR_TABS } from '../../view/FloorTabs.js'
import { FLOOR_STANCE, SHEET, sheetIsBehind } from '../../view/FloorSheet.js'
import { settlementCensus, RESOLUTION } from '../../context/PersonaProjection.js'
import { settlementLine, nextStepAfterApproval } from '../../view/SettlementLine.js'
import { COLOR } from '../../theme/tokens.js'
import { useBottomEdge, useIsNarrowViewport } from '../Chrome/ChromePrimitives.jsx'
import { glossary, TERM } from '../../view/Glossary.js'
import { CounterLegend } from './CounterLegend.jsx'
import { useSheetDrag } from './useSheetDrag.js'
import { FloorSheetHandle } from './FloorSheetHandle.jsx'
import { TermHint } from '../Chrome/TermHint.jsx'
import { coachTermFor, SPOTLIGHT } from '../../view/TermCoach.js'
import { gapWords, unitOfVariable } from '../../view/RangeWords.js'
import { openVariableCount, standingsOf } from '../../view/VariableStanding.js'

/**
 * ContextLayer — the floor: where claims are settled, and where the record of
 * settling them lives (ADR-050, re-addressed by ADR-106).
 *
 * Reads the persistent `context` slice (driven by ContextController over the
 * canonical document owned by ContextService), in contrast to ContextDemoLayer
 * which reads the transient tutorial `demo` slice. The floor has three modes
 * (ADR-050 §4.3 / §6):
 *   - `negotiate` (Phase 2) — conflict matrix + resolution order; approval is
 *     undoable (`onApproveContextDecision` → createApproveDecisionCommand).
 *   - `author` (Phase 3) — live region-authoring readout: the 3-D widgets do the
 *     editing, this panel lists the live R6 conflicts (green when clear).
 *   - `ghost` (Phase 3) — actor-coloured footprint ghosts in 3-D; this panel shows
 *     the conflict matrix whose actor-column persona filter dims the ghosts.
 *
 * ## Why it is at the bottom (ADR-106 D1)
 *
 * The container used to be a 280px strip on the right edge, and its contents are
 * an `actor × variable` **table** — a wide thing in the narrowest possible frame.
 * The tabs were the visible symptom (`w_tab = 280/n − 4`; at n=10 that is 24px and
 * the word "Overview" needs ~45), but widening the strip would only have bought
 * time: the mismatch is between the container's shape and its contents' shape.
 *
 * The strip also had two other residents on the same edge (the N panel and the
 * tutorial Inspector), and the collision was being worked around in three mutually
 * unaware ways — shift, delete, and cover. The third is why opening the floor used
 * to hide the world gizmo and the projection toggle. Moving the address deletes
 * the reason all three were written (ADR-106 D2).
 *
 * It does **not** cover the 3-D view: `d_ref` is a spatial quantity, and a
 * negotiation whose subject is hidden is the failure this move exists to fix. The
 * bottom edge is a shared resource too, so the occupancy is computed by ONE owner
 * (`view/EdgeOccupancy.js`, 原則 #26 / D6) — the InfoBar keeps its position and
 * height, and everything else at that edge steps up rather than being deleted.
 *
 * ## What is in it, and what is not (ADR-106 D3)
 *
 * Two duties only: **resolution** (owners are plural — agreement is required) and
 * **its record**. Discovery (Checks / Grasp) and input (Assets / Wizard / Intake)
 * moved out to addresses named in `view/FloorTabs.js`; they were here because of
 * history, not design. The Matrix / Cluster presentational components are shared
 * with the demo (prop-driven, ADR-050 §4.4).
 */

const TITLE = {
  negotiate: glossary(TERM.RESOLVE_CONFLICTS).label,
  author:    glossary(TERM.ADJUST_RANGES).label,
  ghost:     glossary(TERM.UNDECIDED_RANGES).label,
}

export function ContextLayer() {
  const ctx       = useUIStore(s => s.context)
  const selection = useUIStore(s => s.selection)
  const callbacks = useUIStore(s => s.callbacks)
  const setTab    = useUIStore(s => s.actions.contextSetTab)
  const setFilter = useUIStore(s => s.actions.contextSetPersonaFilter)

  // Proof-feedback wiring (ADR-062 Phase 3): the header count gets a run-over-run
  // delta chip + a green flash when the last open step just settled. "Open" is
  // read through the ONE completion predicate (`settlementCensus` → `isSettled`,
  // #483): a Decision that is only proposed keeps its step open — `resolvedBy`
  // alone is never read as done. Hooks run before the active-guard (React rule);
  // history is component-local.
  const census          = ctx.active ? settlementCensus(ctx.resolutionOrder) : null
  const openRefs        = census ? census.openRefs : null
  const { prev: prevOpenRefs, tick: conflictTick } = usePrevOnChange(openRefs)
  const conflictDelta = listDelta(prevOpenRefs, openRefs)
  const clearedNow    = (settledRefs(prevOpenRefs, openRefs) ?? []).length > 0

  // Hooks run before the guard (React rule) — the bottom edge is read every render.
  const edge     = useBottomEdge()
  const isMobile = useIsNarrowViewport()
  const behind   = useUIStore(s => sheetIsBehind(s, SHEET.REQUIREMENTS, isMobile))
  const setSize  = useUIStore(s => s.actions.contextSetFloorSize)
  const sheet    = useSheetDrag({ edge, onSize: setSize })

  if (!ctx.active) return null

  const nextStep = ctx.mode === 'negotiate'
    ? nextStepAfterApproval(census, { questions: ctx.form?.length ?? 0, checks: ctx.checksSummary })
    : null
  const headline = settlementLine(census, ctx.conflictMatrix ? openVariableCount(standingsOf(ctx.conflictMatrix.variableSummary)) : undefined)
  // negotiate shows the resolution + record tabs (Questions only when the doc has
  // open ones); ghost shows matrix only (read-only persona filter); author has no
  // tabs at all — the 3-D widgets do the editing and the panel is a readout.
  const tabs =
    ctx.mode === 'negotiate'
      ? FLOOR_TABS.filter(t => t.when !== 'hasForm' || ctx.form?.length > 0)
    : ctx.mode === 'ghost' ? FLOOR_TABS.filter(t => t.id === FLOOR_TAB.MATRIX)
    : []

  const folded = edge.floor === FLOOR_STANCE.FOLDED && !sheet.dragging

  const title = <span style={{ color: '#c8c8c8' }}>{TITLE[ctx.mode] ?? 'Context'}</span>
  // One line on a phone — the full name is one press away in its title
  // (ADR-194 D2: the name took two of the panel's few lines).
  const docName = (
    <span data-floor-doc-name title={ctx.docMeta?.name ?? 'Context'} style={{
      marginLeft: '6px', fontWeight: 'normal', fontSize: '10px', color: '#888',
      ...(isMobile ? { flex: '1 1 0', minWidth: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' } : {}),
    }}>
      {ctx.docMeta?.name ?? 'Context'}
    </span>
  )
  const recordResult = ctx.mode === 'negotiate' && (
    <button type="button" onClick={() => callbacks.onRecordOutcome?.()}
      style={{ marginLeft: '8px', background: 'transparent', border: `1px solid ${COLOR.border}`, borderRadius: '3px', color: COLOR.textPrimary, padding: '2px 8px', fontSize: '11px', cursor: 'pointer', ...(isMobile ? { minHeight: '44px', padding: '2px 12px' } : {}) }}>
      Record result
    </button>
  )
  // On a phone, while something is still to be decided, it comes after what there is to do:
  // beside the line it pushed "Raise for a decision" out of the half-height panel (ADR-254).
  const recordLast = isMobile && !headline.settled
  const settlement = (
    <LandingFlash tick={conflictTick} active={clearedNow}
      style={{ padding: '4px 8px 0', fontSize: '10px', color: headline.settled ? '#22C55E' : '#cc6666' }}>
      <span data-settlement-line>{headline.text}</span>
      {' '}
      <DeltaChip value={conflictDelta} goodWhenPositive={false} label="resolution steps" />
      {nextStep && (
        <button data-next-step={nextStep.callback} onClick={() => callbacks[nextStep.callback]?.(...nextStep.args)}
          style={{ marginLeft: '8px', background: 'transparent', border: `1px solid ${COLOR.border}`, borderRadius: '3px', color: COLOR.textPrimary, padding: '2px 8px', fontSize: '11px', cursor: 'pointer', ...(isMobile ? { minHeight: '44px', padding: '2px 12px' } : {}) }}>
          {nextStep.text} ▸
        </button>
      )}
      {!recordLast && recordResult}
    </LandingFlash>
  )

  return (
    // `data-coach-target` — what the first-time coach lights up for this panel's word (ADR-188).
    <div data-coach-target={SPOTLIGHT.PANEL} style={{
      position:   'fixed',
      // 下部の展開パネル (ADR-106 D1)。3D を覆わず、常設しない。
      // 下端の占有量は EdgeOccupancy ただ 1 箇所が計算する (原則 #26 / D6) —
      // InfoBar は位置も高さも変えず、場はその上に開く (原則 #15 Fixed Slots)。
      left:       '0',
      right:      '0',
      ...sheet.style,
      background: 'rgba(30, 30, 30, 0.96)',
      borderTop:  '1px solid #3a3a3a',
      // Below the edge docks (Outliner / N panel, z:90 → they keep their own
      // width and step up instead of being covered) and below the gizmo tier,
      // because covering the subject of the negotiation is the defect this move
      // exists to remove. It used to be z:100 over everything at the right edge.
      zIndex:     85,
      // Behind Document intake on a phone: hidden, not dropped (ADR-202 D2).
      display:    behind ? 'none' : 'flex',
      flexDirection: 'column',
      fontFamily: 'system-ui, -apple-system, sans-serif',
      fontSize:   '12px',
      color:      '#e8e8e8',
      pointerEvents: 'auto',
      boxSizing:  'border-box',
    }}>
      <FeedbackDefs />
      <CelebrationDefs />
      {/* Celebration (ADR-065 Phase 4): ONE watcher at the overlay root — it
          sees all three fact lists regardless of the active tab (a panel-local
          watcher would lose its history on tab switch), and mounting exactly
          one enforces the budget of 1 concurrent celebration structurally. */}
      <ContextCelebration />
      {isMobile ? (
        <FloorSheetHandle stance={edge.floor} size={ctx.floorSize} onSize={setSize} grip={sheet.grip}
          onShow={() => callbacks.onShowRequirementsPanel?.()} onClose={() => callbacks.onContextExit?.()}>
          {title}
          {docName}
        </FloorSheetHandle>
      ) : (
        <div style={{ padding: '8px 10px 4px', fontWeight: 'bold', display: 'flex', flexWrap: 'wrap', alignItems: 'baseline' }}>
          {title}
          {/* The word this mode's first-time card explained (ADR-188), one tap away
              again — the card says so. */}
          {/* `order: 1` puts the opened line under the whole row, so the name and ✕ stay up. */}
          {coachTermFor(ctx) && <TermHint term={coachTermFor(ctx)} noteStyle={{ order: 1 }} />}
          {docName}
          <button
            onClick={() => callbacks.onContextExit?.()}
            title="Close"
            style={{
              marginLeft: 'auto', background: 'transparent', border: 'none',
              color: '#888', cursor: 'pointer', fontSize: '14px', lineHeight: '1',
              padding: '0 2px',
            }}
          >
            ✕
          </button>
        </div>
      )}
      {/* The header counters' legend, printed: touch cannot hover the counters, and
          tapping them opens this panel (#481). Static — the floor still does not
          count (ADR-105). */}
      {!isMobile && <CounterLegend />}

      {!folded && tabs.length > 1 && (
        // The row scrolls sideways when the tabs are wider than the screen — a
        // phone cut "Overview" off with no way to reach it (ADR-194 D2).
        <div data-floor-tabs style={{ display: 'flex', borderBottom: '1px solid #3a3a3a', overflowX: 'auto', flexShrink: 0, scrollbarWidth: 'thin' }}>
          {tabs.map(tab => {
            const active = ctx.inspectorTab === tab.id
            const badge =
              tab.id === FLOOR_TAB.MATRIX    ? (ctx.conflictMatrix ? openVariableCount(standingsOf(ctx.conflictMatrix.variableSummary)) : 0) :   // the Document tab's count too (ADR-193 D2)
              tab.id === FLOOR_TAB.CLUSTER   ? census.open :
              tab.id === FLOOR_TAB.QUESTIONS ? (ctx.form?.length ?? 0) :
              tab.id === FLOOR_TAB.AGENDA    ? openAgendaCount(ctx.agendaRows) :
              tab.id === FLOOR_TAB.WHY       ? (ctx.provenance?.gaps?.filter(g => !g.resolved).length ?? 0) : 0
            return (
              <button
                key={tab.id}
                onClick={() => setTab(tab.id)}
                style={{
                  // No `flex: 1`. The tab row does not have to divide a fixed
                  // 280px any more, so labels get the width they need — the
                  // container's shape is the fix, not a smaller font (D1).
                  padding: '6px 14px', background: 'transparent', border: 'none',
                  ...(isMobile ? { minHeight: '44px' } : {}),
                  borderBottom: active ? '2px solid #3a7bd5' : '2px solid transparent',
                  color: active ? '#5a9bf5' : '#999', cursor: 'pointer', fontSize: isMobile ? '13px' : '11px',
                  fontFamily: 'inherit', whiteSpace: 'nowrap',
                }}
              >
                {tab.label}
                {badge > 0 && (
                  <span style={{
                    marginLeft: '3px', background: '#7a3030', color: '#fff',
                    borderRadius: '7px', padding: '0 4px', fontSize: '9px',
                  }}>
                    {badge}
                  </span>
                )}
              </button>
            )
          })}
        </div>
      )}

      {/* On a phone the line scrolls with the contents, unless it offers what comes
          after everything is approved — after the last approval that button has to stay in reach (#483). */}
      {!folded && (!isMobile || nextStep?.stays) && settlement}

      {/* Folded, the contents stay mounted but hidden: a half-typed answer and the
          scroll position survive looking at the 3D view (ADR-200 D1). */}
      <div data-floor-contents data-touch-targets={isMobile || undefined}
        style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '6px 8px', visibility: folded ? 'hidden' : 'visible' }}>
        {/* On a phone the one-line status and the legend scroll with the contents:
            fixed, they took the lines the 44px rows above need (ADR-200 D4). The
            status comes first, the legend last (below). */}
        {isMobile && !nextStep?.stays && settlement}
        {/* Authoring is where a drag on someone else's claim becomes a proposal,
            so the floor is rendered here too — otherwise the proposal a gesture
            just created would have nowhere to appear (PHILOSOPHY #11). */}
        {ctx.mode === 'author' && <><AuthorConflicts conflicts={ctx.conflicts} order={ctx.resolutionOrder} /><AgendaPanel /></>}

        {ctx.mode === 'negotiate' && ctx.inspectorTab === FLOOR_TAB.AGENDA && <AgendaPanel />}

        {(ctx.mode === 'negotiate' || ctx.mode === 'ghost') && ctx.inspectorTab === FLOOR_TAB.MATRIX && (
          <ConflictMatrix
            matrix={ctx.conflictMatrix}
            filter={ctx.personaFilter}
            onSetFilter={setFilter}
            // The variable header is a WINDOW onto the one selection (ADR-107 D2):
            // it fires a verb and reads the display copy — it holds no selection
            // state of its own, which is what keeps the entrance count at five.
            selectedVariables={selection.kind === 'variables' ? selection.members : []}
            onSelectVariable={callbacks.onSelectVariable}
            // Raising writes the record, so only the deciding mode offers it —
            // the read-only persona view and the tutorial pass nothing (#483).
            onAwaiting={ctx.mode === 'negotiate' ? callbacks.onShowApprovalSteps : null}
            renderConflictAction={ctx.mode === 'negotiate' ? (ref => <RaiseConflict conflictRef={ref} />) : null}
          />
        )}
        {ctx.mode === 'negotiate' && ctx.inspectorTab === FLOOR_TAB.CLUSTER && (
          <NegotiationClusterView
            order={ctx.resolutionOrder}
            clusters={ctx.negotiationClusters}
            filter={ctx.personaFilter}
            onApprove={ref => callbacks.onApproveContextDecision?.(ref)}
            checks={ctx.checks}
            onSelectPlaced={id => callbacks.onSelectPlaced?.(id)}
          />
        )}
        {ctx.mode === 'negotiate' && ctx.inspectorTab === FLOOR_TAB.QUESTIONS && (
          <FormPanel />
        )}
        {ctx.mode === 'negotiate' && ctx.inspectorTab === FLOOR_TAB.WHY && (
          <WhyBreadcrumb />
        )}
        {ctx.mode === 'negotiate' && ctx.inspectorTab === FLOOR_TAB.TREE && (
          <WhyTreeView />
        )}
        {recordLast && recordResult}
        {/* The legend explains, so it comes after what there is to do: above it, at
            13px it pushed "Raise for a decision" out of the half-height panel (#483, #492). */}
        {isMobile && (
          <CounterLegend>
            {coachTermFor(ctx) && (
              <>
                <span style={{ fontSize: '10px', color: COLOR.textSecondary }}>About “{TITLE[ctx.mode]}”</span>
                <TermHint term={coachTermFor(ctx)} />
              </>
            )}
          </CounterLegend>
        )}
      </div>
    </div>
  )
}

/** Live R6 conflict list for the authoring overlay — the 3-D widgets do the edit. */
function AuthorConflicts({ conflicts = [], order = [] }) {
  const docVariables = useUIStore(s => s.context.variables)
  const unitOf = (ref) => unitOfVariable(docVariables, ref)
  // Each row's badge reads the step's projected resolution (the same gate the
  // header counts through), not `resolvedBy` — a proposal is not "resolved" (#483).
  const resolutionByRef = new Map((order ?? []).map(s => [s.ref, s.resolution]))
  const BADGE = {
    [RESOLUTION.UNRESOLVED]: { label: 'conflict',          tone: '#cc3333', bg: 'rgba(204,51,51,0.10)', border: '#cc333366' },
    [RESOLUTION.PROPOSED]:   { label: 'awaiting approval', tone: COLOR.cautionTone, bg: 'rgba(217,178,60,0.08)', border: `${COLOR.cautionTone}66` },
    [RESOLUTION.RESOLVED]:   { label: 'resolved',          tone: '#22C55E', bg: 'rgba(34,197,94,0.08)', border: '#22C55E55' },
  }
  return (
    <>
      <div style={{ color: '#999', marginBottom: '6px', fontSize: '11px', lineHeight: 1.5 }}>
        Drag each actor's admissible zone directly in 3D. Overlap clears the conflict (green); separation brings it back (red).
        Letting go saves the change to the requirements file; you can undo it.
      </div>
      {conflicts.length === 0 && (
        <div style={{ color: '#22C55E', fontSize: '11px' }}>✓ No conflicts — all admissible regions intersect</div>
      )}
      {conflicts.map(c => {
        // A row the order does not (yet) carry reads as the live conflict it is.
        const badge = BADGE[resolutionByRef.get(c.ref) ?? RESOLUTION.UNRESOLVED]
        return (
        <div key={c.ref} style={{
          padding: '6px 8px', marginBottom: '5px', borderRadius: '4px',
          background: badge.bg,
          border: `1px solid ${badge.border}`,
        }}>
          <div>
            <span style={{
              background: badge.tone, color: '#fff',
              borderRadius: '3px', padding: '0 5px', fontSize: '9px', fontWeight: 'bold',
            }}>
              {badge.label}
            </span>
            <span style={{ marginLeft: '5px' }}>{c.variable}</span>
          </div>
          <div style={{ fontFamily: 'monospace', fontSize: '11px', color: '#cc6666', marginTop: '2px' }}>
            {gapWords(c.gap, unitOf(c.variable))}
          </div>
          <div style={{ fontSize: '10px', color: '#888', marginTop: '2px' }}>{(c.between ?? []).join('  ×  ')}</div>
        </div>
        )
      })}
    </>
  )
}
