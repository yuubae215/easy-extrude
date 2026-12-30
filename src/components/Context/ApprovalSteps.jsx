import { useState } from 'react'
import { useUIStore } from '../../store/uiStore.js'
import { isSettled } from '../../context/PersonaProjection.js'
import { COLOR } from '../../theme/tokens.js'
import { isNarrowViewport } from '../../view/Viewport.js'
import { NegotiationClusterView } from '../ContextDemo/NegotiationClusterView.jsx'
import { ActorPicker, useActingActor } from './ActorPicker.jsx'
import { ConditionField } from './ApprovalFields.jsx'

/** The Cluster tab: the steps in order, and who approves them on what condition (ADR-256). */
export function ApprovalSteps() {
  const ctx       = useUIStore(s => s.context)
  const callbacks = useUIStore(s => s.callbacks)
  const actors    = ctx.actors ?? []
  const [by, setBy] = useActingActor(actors, ctx.keyring ?? [])
  const [condition, setCondition] = useState('')
  const waits = (ctx.resolutionOrder ?? []).some(s => s.resolvedBy && !isSettled(s))
  return (
    <>
      {waits && (
        <div data-approve-as-whom style={{ marginBottom: '8px', fontSize: '11px', color: COLOR.textPrimary }}>
          {actors.length > 0 && <ActorPicker actors={actors} value={by} onChange={setBy} label="Who approves" touch={isNarrowViewport()} />}
          <ConditionField value={condition} onChange={setCondition} />
        </div>
      )}
      <NegotiationClusterView
        order={ctx.resolutionOrder}
        clusters={ctx.negotiationClusters}
        filter={ctx.personaFilter}
        onApprove={ref => { callbacks.onApproveContextDecision?.(ref, { by: by || null, condition }); setCondition('') }}
        approveBlocked={actors.length > 0 && !by ? 'Choose who approves first' : null}
        checks={ctx.checks}
        onSelectPlaced={id => callbacks.onSelectPlaced?.(id)}
      />
    </>
  )
}
