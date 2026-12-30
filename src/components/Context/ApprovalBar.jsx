import { useState } from 'react'
import { useUIStore } from '../../store/uiStore.js'
import { COLOR } from '../../theme/tokens.js'
import { checksNaming } from '../../context/SensingCheckOffers.js'
import { floorShowsContents } from '../../view/FloorSheet.js'
import { valueWords } from '../../view/RangeWords.js'
import { useBottomEdge, useIsNarrowViewport } from '../Chrome/ChromePrimitives.jsx'
import { useActingActor } from './ActorPicker.jsx'
import { ConditionField } from './ApprovalFields.jsx'
import { Answers, BAR_WIDTH, NameButton, press, ValueBarShell } from './ValueBarShell.jsx'

/**
 * ApprovalBar — one proposed value with everything it is approved on: what it places in the
 * 3D view above, what the checks about that answer, why it was proposed and by whom (ADR-211).
 *
 * The way here used to land on the Matrix tab, which has no `Approve`; the Cluster tab has it.
 * The record names who approves, so it is asked before `Approve` shows, once for all the steps
 * (ADR-256). After the last step the bar closes.
 *
 * Presentation only: which step is next is `ContextService.approvalOf`.
 */
export function ApprovalBar() {
  const bar = useUIStore(s => (s.stepImport ? null : s.context.valueBar))
  return bar?.kind === 'approve' && <Bar bar={bar} />
}

function Bar({ bar }) {
  const checks    = useUIStore(s => s.context.checks)
  const callbacks = useUIStore(s => s.callbacks)
  const edge      = useBottomEdge()
  const narrow    = useIsNarrowViewport()
  const actors    = useUIStore(s => s.context.actors) ?? []
  const keyring   = useUIStore(s => s.context.keyring) ?? []
  const [by, setBy] = useActingActor(actors, keyring)
  const small     = { fontSize: '11px', color: COLOR.textSecondary }
  const show      = ref => callbacks.onShowTried?.(ref)
  const onSteps   = () => callbacks.onShowApprovalSteps?.()
  const asked     = checksNaming(checks, bar.placed.map(p => p.ref))
  return (
    <ValueBarShell width={BAR_WIDTH.ONE_VALUE} mark={{ 'data-approval-bar': bar.decision }} open={floorShowsContents(edge.floor)} edge={edge} title={
      <>
        <b>Approve {bar.values.length === 1 ? 'a value' : `${bar.values.length} values together`}</b>
        {bar.left > 0 && <span data-approvals-left={bar.left} style={{ ...small, marginLeft: '8px' }}>then {bar.left} more</span>}
      </>
    }>
      <div key={bar.decision} style={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
        {bar.values.map(v => (
          <div key={v.ref} data-to-approve={v.ref} style={{ marginBottom: '4px' }}>
            {v.ref} = <b style={{ fontSize: '16px' }}>{valueWords(v.nominal, v.unit ?? undefined)}</b>
            {v.description && <div style={small}>{v.description}</div>}
          </div>
        ))}
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '4px 5px', marginBottom: '4px' }}>
          {bar.placed.length === 0 ? <span style={small}>Nothing in the 3D view uses this value.</span> : <span>Places</span>}
          {bar.placed.map(p => p.sceneId
            ? <NameButton key={p.ref} thing={p} narrow={narrow} onShow={show} />
            : <span key={p.ref} style={small}>{p.name} (not in the 3D view)</span>)}
        </div>
        {asked.length > 0 && <Answers checks={asked} narrow={narrow} onShow={show} />}
        <div style={small}>
          {bar.by.length > 0 && <>Proposed by {bar.by.join(', ')}. </>}{bar.rationale}
        </div>
      </div>
      {actors.length > 0 && !by
        ? (
          <div style={{ flexShrink: 0, display: 'flex', alignItems: 'center', gap: '8px', padding: '6px 0 8px' }}>
            <div data-approve-who style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: '5px', overflowX: 'auto', scrollbarWidth: 'none' }}>
              <span style={{ flexShrink: 0, fontSize: '12px' }}>Who approves?</span>
              {actors.map(a => <button key={a.ref} type="button" data-approve-as={a.ref} onClick={() => setBy(a.ref)} style={{ ...press(true), flexShrink: 0, padding: '4px 8px', fontSize: '12px' }}>{a.ref}</button>)}
            </div>
            <StepsButton onSteps={onSteps} />
          </div>
        )
        : <Approve key={`approve ${bar.decision}`} by={by} onApprove={condition => callbacks.onApproveContextDecision?.(bar.decision, { by: by || null, condition })} decision={bar.decision} onSteps={onSteps} />}
    </ValueBarShell>
  )
}

/** The condition is of one value: the next step begins with none. */
function Approve({ by, decision, onApprove, onSteps }) {
  const [condition, setCondition] = useState('')
  return (
    <div style={{ flexShrink: 0, padding: '2px 0 8px' }}>
      <ConditionField value={condition} onChange={setCondition} />
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', paddingTop: '6px' }}>
        <button type="button" data-approve-value={decision} onClick={() => onApprove(condition)}
          style={{ ...press(true), flex: 1, minWidth: 0, borderColor: COLOR.factTone, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{by ? `Approve as ${by}` : 'Approve'}</button>
        <StepsButton onSteps={onSteps} />
      </div>
    </div>
  )
}

const StepsButton = ({ onSteps }) => <button type="button" onClick={onSteps} style={{ ...press(true), flexShrink: 0, border: 'none', color: COLOR.textSecondary }}>All steps ▸</button>
