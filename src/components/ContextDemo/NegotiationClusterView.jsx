import { Badge, Ref } from './ContextInspector.jsx'
import { DeltaChip, LandingFlash, usePrevOnChange } from '../Feedback/FeedbackPrimitives.jsx'
import { listDelta, settledRefs } from '../../view/FeedbackMath.js'
import { COLOR } from '../../theme/tokens.js'
import { checksNaming } from '../../context/SensingCheckOffers.js'
import { isSettled, settlementCensus } from '../../context/PersonaProjection.js'
import { NOTHING_TO_RESOLVE } from '../../view/SettlementLine.js'

/**
 * NegotiationClusterView — resolution-order ("meeting design") visualization
 * (ADR-049 Phase 4, §R7 / §8 Phase 4).
 *
 * Read-only. Renders projectResolutionOrder() as a numbered vertical list:
 * each step is either a single-variable conflict (single Decision) or a
 * negotiation cluster (n-ary Decision), shown with the variables, involved
 * actors, upstream dependencies ("← after"), and the Decision that resolves it.
 * Contracting clusters makes the dependency graph a DAG; the order is its
 * topological sort (DSM partitioning). The persona filter dims steps the
 * selected actor is not part of.
 *
 * Prop-driven (ADR-050 §4.4): slice-independent so the same presentational
 * component serves both the demo (`demo` slice) and the production ContextLayer
 * (`context` slice).
 *
 * @param {object}   props
 * @param {Array}    props.order    — projectResolutionOrder() result
 * @param {Array}    props.clusters — negotiationClusters (R7 output)
 * @param {string|null} props.filter — selected actor ref (persona filter)
 * @param {(decisionRef:string)=>void} props.onApprove — approve handler
 * @param {string|null} [props.approveBlocked] — why no step can be approved yet (who approves is not said)
 * @param {object[]|null} [props.checks] — the document's checks with their verdicts
 * @param {(sceneId:string)=>void} [props.onSelectPlaced] — select a thing the step's value places.
 *   A step carries `placed` only where a 3D scene is behind it; without it nothing is said.
 */

const shortActor = (ref) => ref.split('_')[0]

export function NegotiationClusterView({ order, clusters, filter, onApprove, approveBlocked = null, checks = null, onSelectPlaced }) {
  // Proof-feedback wiring (ADR-062 Phase 3): approval flows through the
  // CommandStack and re-projects this order; the flash on a freshly-settled
  // step and the unsettled-count delta chip only display that fact. Hooks run
  // before the empty-guard (React rule); previous snapshot is component-local.
  const openSteps = Array.isArray(order) ? settlementCensus(order).openRefs : null
  const { prev: prevOpenSteps, tick } = usePrevOnChange(openSteps)
  const openDelta    = listDelta(prevOpenSteps, openSteps)
  const settledSteps = settledRefs(prevOpenSteps, openSteps) ?? []

  if (!order || order.length === 0) {
    return <div style={{ color: '#22C55E', fontSize: '11px' }}>{NOTHING_TO_RESOLVE}</div>
  }

  // A step can only be approved once every upstream step it depends on is
  // approved — the n-ary cluster waits for its single-variable conflicts to
  // settle first (ADR-049 invariant 8, DSM partitioning order).
  const approvedByRef = Object.fromEntries(order.map(s => [s.ref, isSettled(s)]))
  const allApproved   = order.every(isSettled)
  // A step is named by what it decides, not by its derived id.
  const names = (ref) => order.find(s => s.ref === ref)?.variables.join(' + ') ?? ref
  const approve = (ref) => onApprove?.(ref)

  return (
    <>
      <div style={{ color: '#999', marginBottom: '8px', fontSize: '11px' }}>
        What to resolve, in order — work from the top down. A step with one variable is decided on its own;
        a joint step decides several variables at once, because changing one affects the others.
        <DeltaChip value={openDelta} goodWhenPositive={false} label="open" />
      </div>

      {allApproved && (
        <LandingFlash tick={tick} active={settledSteps.length > 0} style={{
          color: '#22C55E', fontSize: '11px', marginBottom: '8px',
          padding: '5px 7px', background: '#16341f', border: '1px solid #225c34', borderRadius: '4px',
        }}>
          ✓ Every step is approved
        </LandingFlash>
      )}

      {order.map((step, i) => {
        const dim = filter && !step.actors.includes(filter)
        const isCluster = step.kind === 'cluster'
        return (
          <div key={step.ref} style={{ opacity: dim ? 0.35 : 1 }}>
            {i > 0 && (
              <div style={{ textAlign: 'center', color: '#555', fontSize: '11px', lineHeight: '1' }}>↓</div>
            )}
            {/* A step that just settled replays the green landing flash. */}
            <LandingFlash tick={tick} active={settledSteps.includes(step.ref)} style={{
              padding: '7px 8px', marginBottom: '2px', borderRadius: '4px',
              background: '#262626',
              border: `1px solid ${isCluster ? '#a86a30' : '#3a4a5e'}`,
              lineHeight: '1.5',
            }}>
              <div>
                <span style={{
                  display: 'inline-block', width: '16px', height: '16px', borderRadius: '50%',
                  background: '#3a3a3a', color: '#c8c8c8', textAlign: 'center',
                  fontSize: '10px', lineHeight: '16px', marginRight: '6px',
                }}>
                  {step.order + 1}
                </span>
                <Badge color={isCluster ? '#d5a23a' : '#5a9bf5'}>
                  {isCluster ? 'joint' : 'one variable'}
                </Badge>
                <span style={{ marginLeft: '5px', fontFamily: 'monospace', fontSize: '10px' }}>
                  {step.variables.join(' + ')}
                </span>
              </div>

              <div style={{ fontSize: '10px', color: '#888', marginTop: '2px' }}>
                {step.actors.map(shortActor).join('  ·  ')}
              </div>

              {step.dependsOn.length > 0 && (
                <div style={{ fontSize: '10px', color: '#7a7a7a' }}>
                  ← after: {step.dependsOn.map(names).join(', ')}
                </div>
              )}

              {step.placed && step.resolvedBy && (
                <PlacedBy placed={step.placed} checks={checks} onSelect={onSelectPlaced} />
              )}

              <div style={{ marginTop: '3px' }}>
                {isSettled(step) ? (
                  <Badge color="#22C55E">resolved · {step.resolvedBy} ✓</Badge>
                ) : step.resolvedBy ? (
                  (() => {
                    const unmet = step.dependsOn.filter(d => !approvedByRef[d])
                    const ready = unmet.length === 0 && !approveBlocked
                    return (
                      <>
                        <button
                          onClick={() => ready && approve(step.resolvedBy)}
                          disabled={!ready}
                          title={ready
                            ? `Approve ${step.resolvedBy} — it decides ${step.variables.join(' + ')}`
                            : unmet.length ? `Approve ${unmet.map(names).join(', ')} first` : approveBlocked}
                          style={{
                            padding: '3px 9px', borderRadius: '4px', fontSize: '10px',
                            fontFamily: 'inherit', cursor: ready ? 'pointer' : 'not-allowed',
                            color: ready ? '#fff' : '#777',
                            background: ready ? (isCluster ? '#a86a30' : '#3a6abf') : '#2a2a2a',
                            border: `1px solid ${ready ? (isCluster ? '#d5a23a' : '#5a9bf5') : '#3a3a3a'}`,
                          }}
                        >
                          {isCluster ? 'Approve jointly' : 'Approve'} · {step.resolvedBy}
                        </button>
                        {!ready && (
                          <div style={{ fontSize: '10px', color: '#c8923a', marginTop: '2px' }}>
                            {unmet.length ? <>← Approve {unmet.map(names).join(', ')} first</> : approveBlocked}
                          </div>
                        )}
                      </>
                    )
                  })()
                ) : (
                  <Badge color="#f59e0b" pulse={step.ref}>in conflict — no decision proposed yet</Badge>
                )}
              </div>
              <Ref>{step.ref}</Ref>
            </LandingFlash>
          </div>
        )
      })}

      <div style={{ color: '#999', margin: '10px 0 4px', fontSize: '11px' }}>
        Requirements that must be decided together: {clusters?.length ?? 0}
      </div>
      {(clusters ?? []).map(nc => {
        const dim = filter && !nc.actors?.includes(filter)
        return (
          <div key={nc.ref} style={{
            padding: '6px 7px', marginBottom: '4px', borderRadius: '4px',
            background: '#262626', border: '1px solid #333', lineHeight: '1.5',
            opacity: dim ? 0.35 : 1,
          }}>
            <div style={{ fontSize: '10px', color: '#aaa' }}>
              {nc.requirements.join('  ×  ')}
            </div>
            <Ref>{nc.ref}</Ref>
          </div>
        )
      })}
    </>
  )
}

export const CHECK_WORD = Object.freeze({
  pass:    Object.freeze({ word: 'yes', color: COLOR.factTone }),
  fail:    Object.freeze({ word: 'no', color: COLOR.cautionTone }),
  blocked: Object.freeze({ word: 'cannot tell yet', color: COLOR.cautionTone }),
})

/**
 * What the step's value does in the 3D view: the things it places, and what the
 * checks about them answer (ADR-201 D5). A value nothing uses says so.
 */
function PlacedBy({ placed, checks, onSelect }) {
  if (placed.length === 0) {
    return <div data-placed="0" style={{ fontSize: '10px', color: COLOR.textSecondary, marginTop: '3px' }}>Nothing in the 3D view uses this value.</div>
  }
  return (
    <div data-placed={placed.length} style={{ fontSize: '10px', color: COLOR.textSecondary, marginTop: '3px' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', alignItems: 'center' }}>
        <span>This value places:</span>
        {placed.map(p => (
          <button
            key={p.ref}
            type="button"
            disabled={!p.sceneId}
            title={p.sceneId ? `Select ${p.name} in the 3D view` : `${p.name} is not in the 3D view`}
            onClick={() => onSelect?.(p.sceneId)}
            style={{
              padding: '3px 7px', borderRadius: '4px', background: 'transparent', border: `1px solid ${COLOR.border}`,
              color: COLOR.textPrimary, fontSize: '10px', fontFamily: 'inherit', cursor: p.sceneId ? 'pointer' : 'default',
            }}
          >
            {p.name}
          </button>
        ))}
      </div>
      {checksNaming(checks, placed.map(p => p.ref)).map(c => (
        <div key={c.ref} data-placed-check={c.status}>
          {c.question} <b style={{ color: CHECK_WORD[c.status].color }}>{CHECK_WORD[c.status].word}</b>
        </div>
      ))}
    </div>
  )
}
