import { useUIStore } from '../../../store/uiStore.js'
import { COLOR } from '../../../theme/tokens.js'
import { TRAFFIC_KIND, TRAFFIC_KINDS } from '../../../domain/traffic.js'
import { CommitField } from '../../Grasp/GraspFields.jsx'
import { Section } from '../npanelShared.jsx'

const KIND_LABEL = Object.freeze({ [TRAFFIC_KIND.PEOPLE]: 'people', [TRAFFIC_KIND.THINGS]: 'things (conveyor, AGV)' })

/**
 * RouteDeclarations — what passes along the selected Route, and how wide it is
 * (ADR-197 D11). Where people walk, the robot's "without touching anything" check
 * keeps the arm out. `route` is null when the selection is not a Route.
 */
export function RouteDeclarations({ route }) {
  const callbacks = useUIStore(s => s.callbacks)
  if (!route) return null
  const { id, kind, width } = route
  const set = (field, value) => callbacks.onSetRouteTraffic?.(id, field, value)
  return (
    <Section title="What passes here">
      <div data-declaration="traffic" data-testid="route-traffic" style={{ fontSize: '11px' }}>
        <select aria-label="what passes" value={kind ?? ''} onChange={e => set('kind', e.target.value || null)}
          style={{ maxWidth: '100%', marginBottom: '4px', fontSize: '11px', fontFamily: 'inherit', background: COLOR.surface, color: COLOR.textPrimary, border: `1px solid ${COLOR.border}` }}>
          <option value="">— not said —</option>
          {TRAFFIC_KINDS.map(k => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
        </select>
        <CommitField label="width (mm)" value={width}
          refuse={v => (v > 0 ? null : 'must be more than 0')}
          onCommit={v => set('width', v)} onClear={() => set('width', null)} />
        {kind === TRAFFIC_KIND.PEOPLE && (
          <div style={{ color: width === null ? COLOR.cautionTone : COLOR.textSecondary, fontSize: '10px', marginTop: '4px' }}>
            {width === null ? 'Give the width so a robot can be checked against it.'
              : 'A robot\'s “without touching anything” check keeps the arm out of this strip, at any height.'}
          </div>
        )}
      </div>
    </Section>
  )
}
