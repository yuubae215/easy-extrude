import { isSeed } from '../../../robotics/lots.js'
import { useState } from 'react'
import { useUIStore } from '../../../store/uiStore.js'
import { COLOR } from '../../../theme/tokens.js'
import { GRIPPER_KIND } from '../../../context/GraspDeclarationCatalog.js'
import { CENTER_OF_MASS_KIND, MASS_DECLARATION_STATE, suctionHoldMissing } from '../../../domain/targetMass.js'
import { centerOfMassPresentation } from '../../../view/GraspDeclarationMath.js'
import { CommitField, NumField, FaceChip } from '../../Grasp/GraspFields.jsx'
import { Section } from '../npanelShared.jsx'
import { FLOW_NODE_KINDS, FLOW_NODE_ARRANGEMENTS } from '../../../domain/flowNode.js'

/**
 * WorkDeclarations — what the selected OBJECT declares about itself: its mass
 * and where that mass sits (ADR-164 D1, the WORKPIECE domain).
 *
 * These used to be edited inside the grasp-search panel opened from the selected
 * ROBOT — a workpiece's facts under a subject that is not the workpiece. They are
 * the object's own fields in the document (ADR-121 / ADR-156), so they live on
 * the object's own panel: select the object, and its mass is there.
 *
 * `work` is null when the selection is not something a grasp can be for; the
 * section is then absent (there is nothing to declare), which is different from
 * "declared nothing" — that state is spelled out by the editor itself.
 */
export function WorkDeclarations({ work }) {
  const callbacks = useUIStore(s => s.callbacks)
  if (!work) return null
  return (
    <Section title="Declarations (object)">
      <MassEditor
        work={work}
        onSet={(ref, key, value) => callbacks.onSetMassDeclaration?.(ref, key, value)}
      />
      <GraspRelationLink objectRef={work.ref} onSelect={(ref) => callbacks.onSelectGraspRelation?.(ref)} />
    </Section>
  )
}

/** How the panel words each node word (the words themselves stay as stored). */
const KIND_LABEL = Object.freeze({
  pallet: 'pallet', conveyor: 'conveyor', container: 'container (loose)', cageCart: 'cage cart',
  fixture: 'fixture / tray', machine: 'machine',
})
const ARRANGEMENT_LABEL = Object.freeze({
  stacked: 'stacked (layers)', scattered: 'scattered (one layer, loose)', bulk: 'bulk (a heap)', arranged: 'arranged (one by one)',
})

/**
 * FlowNodeDeclarations — what the selected Solid is as a NODE of the material
 * flow: the pallet, conveyor or container a robot's transfer picks from or puts
 * to (ADR-181 S1). Its own row in the ownership table (the material-flow
 * domain), on the Solid's own panel.
 *
 * Two nothings are kept apart (原則 #31): not declared a node (one button to
 * declare it) and a node whose field is not declared (each field says
 * "not declared" until chosen — the kind never fills in the others).
 *
 * `flowNode` is null when the selection is not a Solid; the section is then
 * absent.
 */
export function FlowNodeDeclarations({ flowNode }) {
  const callbacks = useUIStore(s => s.callbacks)
  if (!flowNode) return null
  const { id, declared } = flowNode
  const set = (field, value) => callbacks.onSetFlowNodeField?.(id, field, value)
  const row = { display: 'flex', alignItems: 'center', gap: '6px', margin: '3px 0', fontSize: '11px' }
  const label = { width: '76px', color: COLOR.textSecondary }
  return (
    <Section title="Flow node">
      <div data-testid="flow-node-editor" data-declaration="flowNode" data-node={declared ? 'declared' : 'none'}>
        {!declared && (
          // Wraps instead of clipping: the 200px panel cut the button's text (#496).
          <div style={{ ...row, flexWrap: 'wrap' }}>
            <span style={{ color: COLOR.textSecondary }}>not declared a node</span>
            <button type="button" data-testid="flow-node-declare" onClick={() => set(null, {})}
              style={{ maxWidth: '100%', whiteSpace: 'normal' }}>Declare as a node</button>
          </div>
        )}
        {declared && (
          <>
            <label style={row}>
              <span style={label}>kind</span>
              <select aria-label="node kind" data-testid="flow-node-kind" value={declared.kind ?? ''}
                onChange={e => set('kind', e.target.value || null)}>
                <option value="">— not declared —</option>
                {FLOW_NODE_KINDS.map(k => <option key={k} value={k}>{KIND_LABEL[k] ?? k}</option>)}
              </select>
            </label>
            <label style={row}>
              <span style={label}>arrangement</span>
              <select aria-label="node arrangement" data-testid="flow-node-arrangement" value={declared.arrangement ?? ''}
                onChange={e => set('arrangement', e.target.value || null)}>
                <option value="">— not declared —</option>
                {FLOW_NODE_ARRANGEMENTS.map(k => <option key={k} value={k}>{ARRANGEMENT_LABEL[k] ?? k}</option>)}
              </select>
            </label>
            {declared.arrangement === 'arranged' && (
              <label style={row}>
                <span style={label}>gap (mm)</span>
                <input key={declared.gap ?? ''} type="number" min={0} aria-label="node gap" data-testid="flow-node-gap" defaultValue={declared.gap ?? ''} placeholder="not declared"
                  onBlur={e => { const gap = e.target.value === '' ? null : Number(e.target.value); if (gap !== (declared.gap ?? null) && (gap === null || gap > 0)) set('gap', gap) }} style={{ width: '80px' }} />
              </label>
            )}
            {['scattered', 'bulk'].includes(declared.arrangement) && (
              <label style={row}>
                <span style={label}>how many</span>
                <input key={declared.count ?? ''} type="number" min={1} step={1} aria-label="node count" data-testid="flow-node-count" defaultValue={declared.count ?? ''} placeholder="not declared"
                  onBlur={e => { const count = e.target.value === '' ? null : Number(e.target.value); if (count !== (declared.count ?? null) && (count === null || (Number.isInteger(count) && count > 0))) set('count', count) }} style={{ width: '80px' }} />
              </label>
            )}
            {['scattered', 'bulk'].includes(declared.arrangement) && (
              <label style={row}>
                <span style={label}>seed</span>
                <input key={declared.seed ?? ''} type="number" min={0} step={1} aria-label="node seed" data-testid="flow-node-seed" defaultValue={declared.seed ?? ''} placeholder="not chosen"
                  onBlur={e => { const seed = e.target.value === '' ? null : Number(e.target.value); if (seed !== (declared.seed ?? null) && (seed === null || isSeed(seed))) set('seed', seed) }} style={{ width: '80px' }} />
              </label>
            )}
            {['arranged', 'scattered'].includes(declared.arrangement) && (
              <label style={row}>
                <span style={label}>friction</span>
                <input key={declared.friction ?? ''} type="number" min={0} step={0.01} aria-label="node friction" data-testid="flow-node-friction" defaultValue={declared.friction ?? ''} placeholder="not declared"
                  onBlur={e => { const friction = e.target.value === '' ? null : Number(e.target.value); if (friction !== (declared.friction ?? null) && (friction === null || friction > 0)) set('friction', friction) }} style={{ width: '80px' }} />
              </label>
            )}
            <label style={row}>
              <span style={label}>moving</span>
              <select aria-label="node moving" data-testid="flow-node-moving"
                value={declared.moving == null ? '' : String(declared.moving)}
                onChange={e => set('moving', e.target.value === '' ? null : e.target.value === 'true')}>
                <option value="">— not declared —</option>
                <option value="true">moving (tracked)</option>
                <option value="false">stopped</option>
              </select>
            </label>
            <div style={row}>
              <button type="button" data-testid="flow-node-clear" title="This Solid is not a node of the material flow"
                onClick={() => set(null, null)}>Not a node</button>
            </div>
          </>
        )}
      </div>
    </Section>
  )
}

/**
 * MassEditor — what THIS object weighs and where that weight sits
 * (ADR-121 / ADR-156). Both are declarations on the document. Absent stays
 * absent: no mass is guessed, and the centre of mass is never the centroid unless
 * the user CHOOSES "assumed (centroid)" — which is then drawn and labelled as an
 * assumption. States the missing inputs for suction hold instead of a silent gap.
 */
function MassEditor({ work, onSet }) {
  const ref = work?.ref ?? null
  const mp = work?.massProperties ?? null
  const hand = work?.hand ?? null
  const [draft, setDraft] = useState({ mass: '', x: '', y: '', z: '' })
  if (!ref || !mp) return null
  const mass = mp.mass
  const com = mp.centerOfMass
  const missing = hand?.kind === GRIPPER_KIND.SUCTION ? suctionHoldMissing({ hand, massProperties: mp }) : []
  const measuredReady = ['x', 'y', 'z'].every(k => draft[k] !== '' && Number.isFinite(Number(draft[k])))
  const massReady = draft.mass !== '' && Number(draft.mass) > 0
  const label = { fontSize: '10px', color: COLOR.textSecondary, marginBottom: '3px' }
  return (
    <div data-testid="mass-editor" data-declaration="mass" style={{ margin: '6px 0', padding: '6px', border: `1px solid ${COLOR.border}`, borderRadius: '4px' }}>
      <div style={label}>
        mass {mass.state === MASS_DECLARATION_STATE.UNDECLARED && '— not declared'}
      </div>
      <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-end', flexWrap: 'wrap', marginBottom: '6px' }}>
        {mass.state === MASS_DECLARATION_STATE.DECLARED ? (
          <>
            <CommitField label="mass (kg)" value={mass.kg} step="0.1" onCommit={(v) => v > 0 && onSet(ref, 'mass', v)} />
            <FaceChip label="clear mass" active={false} onClick={() => onSet(ref, 'mass', null)} />
          </>
        ) : (
          <>
            <NumField label="mass (kg)" value={draft.mass} step="0.1" min="0" onChange={(v) => setDraft(d => ({ ...d, mass: v }))} />
            <FaceChip label="declare mass" active={false} disabled={!massReady}
              onClick={() => massReady && onSet(ref, 'mass', Number(draft.mass))} />
          </>
        )}
      </div>

      <div style={label} data-declaration="centerOfMass">
        centre of mass{' '}
        {com.state === MASS_DECLARATION_STATE.DECLARED
          ? <span style={{ color: '#9ad' }}>— {centerOfMassPresentation(com.kind).caption}</span>
          : com.state === MASS_DECLARATION_STATE.UNDECLARED ? '— not declared (not the centroid)' : ''}
      </div>
      <div style={{ display: 'flex', gap: '3px', marginBottom: '4px', flexWrap: 'wrap' }}>
        <FaceChip label="not declared" active={com.state === MASS_DECLARATION_STATE.UNDECLARED}
          onClick={() => onSet(ref, 'centerOfMass', null)} />
        <FaceChip label="assumed (centroid)" active={com.kind === CENTER_OF_MASS_KIND.ASSUMED_HOMOGENEOUS}
          onClick={() => onSet(ref, 'centerOfMass', { kind: CENTER_OF_MASS_KIND.ASSUMED_HOMOGENEOUS })} />
      </div>
      <div style={{ fontSize: '10px', color: '#778', marginBottom: '3px' }}>
        measured — object frame, mm (origin = its centre)
      </div>
      <div style={{ display: 'flex', gap: '6px', alignItems: 'flex-end', flexWrap: 'wrap' }}>
        {com.kind === CENTER_OF_MASS_KIND.MEASURED
          ? ['x', 'y', 'z'].map((k, i) => (
            <CommitField key={k} label={k} value={com.local[k]} allowNegative
              onCommit={(v) => {
                const p = [com.local.x, com.local.y, com.local.z]
                p[i] = v
                onSet(ref, 'centerOfMass', { kind: CENTER_OF_MASS_KIND.MEASURED, point: p })
              }} />
          ))
          : (
            <>
              {['x', 'y', 'z'].map(k => (
                <NumField key={k} label={k} value={draft[k]} step="1" onChange={(v) => setDraft(d => ({ ...d, [k]: v }))} />
              ))}
              <FaceChip label="declare measured" active={false} disabled={!measuredReady}
                onClick={() => measuredReady && onSet(ref, 'centerOfMass', {
                  kind: CENTER_OF_MASS_KIND.MEASURED, point: ['x', 'y', 'z'].map(k => Number(draft[k])),
                })} />
            </>
          )}
      </div>
      {[...mass.errors, ...com.errors].map((e, i) => (
        <div key={i} style={{ fontSize: '10px', color: COLOR.cautionTone }}>· {e}</div>
      ))}
      {missing.length > 0 && (
        <div data-testid="suction-hold-missing" style={{ fontSize: '10px', color: '#778', marginTop: '4px' }}>
          suction hold not checked — needs {missing.join(', ')}
        </div>
      )}
    </div>
  )
}

/**
 * ▸ to this object's grasp relation (ADR-164 D2) — how to grasp it and how to
 * lift it are the RELATION's declarations, not the object's, so they are one
 * link away rather than repeated here. 0 relations is said ("not declared"),
 * and the link is still the way to declare the first one.
 */
function GraspRelationLink({ objectRef, onSelect }) {
  const relation = useUIStore(s => (s.context.graspRelations?.list ?? []).find(r => r.objectRef === objectRef) ?? null)
  const word = relation
    ? `${relation.objectLabel} × ${relation.tcpLabel ?? 'hand not declared'}`
    : 'how to grasp: not declared'
  return (
    <div style={{ fontSize: '10px', color: COLOR.textSecondary, marginTop: '6px' }}>
      grasp:{' '}
      <button type="button" data-testid="work-grasp-relation-link" onClick={() => onSelect(objectRef)}
        style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: COLOR.infoTone, fontSize: '10px' }}>
        ▸ {word}
      </button>
    </div>
  )
}

