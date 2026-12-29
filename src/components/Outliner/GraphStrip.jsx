import { COLOR } from '../../theme/tokens.js'
import { hasFinePointer } from '../../view/Viewport.js'
import { rowMetrics } from '../../view/OutlinerRowMath.js'
import { PartnerName } from './PartnerName.jsx'
import { relationsOfNode, linkWords, parentCanChange } from '../../view/GraphRelations.js'

/**
 * GraphStrip — what can be done to what is pressed in the left panel's Graph (ADR-207).
 *
 * It stands under the graph in both layouts, so a finger has the same operations as a
 * mouse. Every line that is a link carries its own Disconnect: on a phone a line in the
 * picture is thin, and a selected name lists all of them.
 *
 * Holds no state: the selection, the link mode and the pressed line are its props.
 */
export function GraphStrip({ byId, relations, nodeId, linkId, linkFrom, callbacks }) {
  const size = rowMetrics(hasFinePointer())
  const height = Math.max(24, size.minHeight)
  const button = {
    minHeight: height, padding: '0 8px', borderRadius: 3, border: `1px solid ${COLOR.border}`, background: COLOR.surfaceRaised,
    color: COLOR.textPrimary, fontSize: 11, fontFamily: 'inherit', cursor: 'pointer', whiteSpace: 'nowrap',
  }
  const disconnect = (id) => (
    <button type="button" style={{ ...button, marginLeft: 'auto', flexShrink: 0 }} onClick={() => callbacks.outlinerOnDisconnect?.(id)}>Disconnect</button>
  )
  const line = { display: 'flex', alignItems: 'center', gap: 6, minHeight: height, overflowWrap: 'anywhere' }
  const link = linkWords(byId, relations, linkId)
  const node = byId.get(nodeId)

  let body
  if (linkFrom != null) {
    body = (
      <div style={line}>
        <span>Press what to connect “{byId.get(linkFrom)?.name}” to</span>
        <button type="button" style={{ ...button, marginLeft: 'auto', flexShrink: 0 }} onClick={() => callbacks.outlinerOnStopLink?.()}>Cancel</button>
      </div>
    )
  } else if (link) {
    body = <div data-graph-relation style={line}><span>{link}</span>{disconnect(linkId)}</div>
  } else if (node) {
    body = (
      <>
        <div style={{ ...line, flexWrap: 'wrap' }}>
          <span style={{ fontWeight: 'bold', flex: '1 1 70px' }}>{node.name}</span>
          <button type="button" style={button} onClick={() => callbacks.outlinerOnStartLink?.(nodeId)}>Connect to…</button>
          {parentCanChange(node) && (
            <button type="button" style={button} onClick={e => {
              const box = e.currentTarget.getBoundingClientRect()
              callbacks.outlinerOnChangeParent?.(nodeId, box.left, box.top)
            }}>Change parent…</button>
          )}
        </div>
        <div style={{ maxHeight: 2.5 * (height + 4), overflowY: 'auto', overscrollBehavior: 'contain', display: 'flex', flexDirection: 'column', gap: 4 }}>
          {relationsOfNode(byId, relations, nodeId).map(r => (
            <div key={r.key} data-graph-relation style={{ ...line, minHeight: r.linkId ? height : 20 }}>
              <span>{r.on ? <>on <PartnerName partner={r.on} onShow={callbacks.outlinerOnShowPartner} /></> : r.text}</span>
              {r.linkId ? disconnect(r.linkId)
                : !r.on && <span style={{ marginLeft: 'auto', flexShrink: 0, color: COLOR.textSecondary }}>set in Properties</span>}
            </div>
          ))}
        </div>
      </>
    )
  } else {
    body = (
      <div style={{ color: COLOR.textSecondary }}>
        {hasFinePointer() ? 'Drag one name onto another to connect them, or press a name or a line.' : 'Tap a name or a line to connect or disconnect.'}
      </div>
    )
  }
  return (
    <div data-graph-strip style={{ flexShrink: 0, borderTop: `1px solid ${COLOR.border}`, padding: '6px 8px', color: COLOR.textPrimary, fontSize: 11, lineHeight: '15px' }}>
      {body}
    </div>
  )
}
