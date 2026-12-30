import { useUIStore } from '../../store/uiStore.js'
import { COLOR } from '../../theme/tokens.js'
import { checksNaming } from '../../context/SensingCheckOffers.js'
import { floorShowsContents } from '../../view/FloorSheet.js'
import { valueWords } from '../../view/RangeWords.js'
import { useBottomEdge, useIsNarrowViewport } from '../Chrome/ChromePrimitives.jsx'
import { Answers, BAR_WIDTH, NameButton, press, ValueBarShell } from './ValueBarShell.jsx'

/**
 * ApprovalBar — one proposed value with everything it is approved on: what it places in the
 * 3D view above, what the checks about that answer, why it was proposed and by whom (ADR-211).
 *
 * The way here used to land on the Matrix tab, which has no `Approve`; the Cluster tab has it.
 * Who may approve is that tab's rule, unchanged. After the last step the bar closes.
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
  const small     = { fontSize: '11px', color: COLOR.textSecondary }
  const show      = ref => callbacks.onShowTried?.(ref)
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
      <div style={{ flexShrink: 0, display: 'flex', alignItems: 'center', gap: '8px', padding: '6px 0 8px' }}>
        <button type="button" data-approve-value={bar.decision} onClick={() => callbacks.onApproveContextDecision?.(bar.decision)}
          style={{ ...press(true), flex: 1, borderColor: COLOR.factTone, fontWeight: 600 }}>Approve</button>
        <button type="button" onClick={() => callbacks.onShowApprovalSteps?.()} style={{ ...press(true), border: 'none', color: COLOR.textSecondary }}>All steps ▸</button>
      </div>
    </ValueBarShell>
  )
}
