import { useState } from 'react'
import { useUIStore } from '../../store/uiStore.js'
import { COLOR } from '../../theme/tokens.js'
import { approvedWords, beforeWords, timeWords } from '../../view/ApprovalWords.js'
import { isNarrowViewport } from '../../view/Viewport.js'
import { ActorPicker, useActingActor } from './ActorPicker.jsx'
import { ConditionField } from './ApprovalFields.jsx'

const small = { fontSize: '10px', lineHeight: 1.5, color: COLOR.textSecondary }
const press = (touch) => ({ background: 'transparent', border: `1px solid ${COLOR.border}`, color: COLOR.textPrimary, borderRadius: '3px', padding: touch ? '2px 14px' : '2px 8px', fontSize: '11px', cursor: 'pointer', ...(touch ? { minHeight: '44px' } : {}) })

/**
 * ApprovalRecord — every approval of the document: of what, by whom, when, on what condition (ADR-256).
 * An approval from before dates were kept is named and said to have no date.
 */
export function ApprovalRecord() {
  const entries   = useUIStore(s => s.context.approvals)
  const variables = useUIStore(s => s.context.variables) ?? []
  const [adding, setAdding] = useState(/** @type {string|null} */ (null))
  if (entries.length === 0) return null
  const touch = isNarrowViewport()
  return (
    <div data-approval-record style={{ padding: '8px 10px', borderBottom: `1px solid ${COLOR.border}` }}>
      <div style={{ fontSize: '11px', color: COLOR.textPrimary, marginBottom: '4px' }}>Approvals on record</div>
      {entries.map(e => {
        const key = `${e.of.kind}:${e.of.ref ?? e.of.version}`
        return (
          <div key={key} data-approved={e.of.ref ?? e.of.kind} style={{ marginBottom: '8px' }}>
            <div style={{ fontSize: '11px', color: COLOR.textPrimary }}>{approvedWords(e, variables)}</div>
            {e.rows.map(r => (
              <div key={r.ref} data-approval={r.ref} data-stands={r.stands} style={{ ...small, opacity: r.stands ? 1 : 0.7 }}>
                <b style={{ color: r.stands ? COLOR.factTone : COLOR.textSecondary }}>{r.by ?? 'Nobody named'}</b> · {timeWords(r.at)}
                {!r.stands && <> · {beforeWords(r, variables)}</>}
                {r.condition && <div style={{ color: COLOR.textPrimary, paddingLeft: '8px' }}>Condition: {r.condition}</div>}
              </div>
            ))}
            {e.undated.length > 0 && <div data-undated style={small}>Named in the file, with no date: {e.undated.join(', ')}</div>}
            {e.rows.length === 0 && e.undated.length === 0 && <div data-undated style={small}>Approved. By whom and when is not in the file.</div>}
            {e.canAdd && (adding === key
              ? <AddApproval decision={e.of.ref} touch={touch} onDone={() => setAdding(null)} />
              : <button type="button" data-add-approval={e.of.ref} onClick={() => setAdding(key)} style={{ ...press(touch), marginTop: '3px' }}>Add an approval</button>)}
          </div>
        )
      })}
    </div>
  )
}

/** One more person approves the same value. */
function AddApproval({ decision, touch, onDone }) {
  const actors    = useUIStore(s => s.context.actors) ?? []
  const keyring   = useUIStore(s => s.context.keyring) ?? []
  const callbacks = useUIStore(s => s.callbacks)
  const [by, setBy] = useActingActor(actors, keyring)
  const [condition, setCondition] = useState('')
  return (
    <div data-adding-approval style={{ marginTop: '4px' }}>
      <ActorPicker actors={actors} value={by} onChange={setBy} label="Who approves" touch={touch} />
      <ConditionField value={condition} onChange={setCondition} />
      <div style={{ display: 'flex', gap: '6px', marginTop: '6px' }}>
        <button type="button" data-add-approval-now disabled={!by} title={by ? undefined : 'Choose who approves. The record names them.'}
          onClick={() => { callbacks.onAddApproval?.(decision, { by, condition }); onDone() }}
          style={{ ...press(touch), borderColor: by ? COLOR.factTone : COLOR.border, color: by ? COLOR.factTone : COLOR.textSecondary, cursor: by ? 'pointer' : 'not-allowed' }}>Approve as {by || '…'}</button>
        <button type="button" onClick={onDone} style={press(touch)}>Cancel</button>
      </div>
    </div>
  )
}
