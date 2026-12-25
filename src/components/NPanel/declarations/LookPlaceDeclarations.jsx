import { useUIStore } from '../../../store/uiStore.js'
import { COLOR } from '../../../theme/tokens.js'
import { PairField } from '../../Grasp/GraspFields.jsx'
import { Section } from '../npanelShared.jsx'

/**
 * LookPlaceDeclarations — this frame is a place a camera has to see (ADR-208). The frame's
 * own Location and Rotation say where it is and which way the surface faces, so what is
 * declared here is only the size of the rectangle. Nothing is filled in: without a size
 * the frame is still a place, and a check about it says what it waits for.
 *
 * `area` is null when the frame is a plain one; the checkbox makes it a place.
 */
export function LookPlaceDeclarations({ area, frameId }) {
  const callbacks = useUIStore(s => s.callbacks)
  if (!frameId) return null
  const set = (next) => callbacks.onSetLookArea?.(frameId, next)
  return (
    <Section title="Place to look at" unit="mm">
      <div data-declaration="lookArea" style={{ fontSize: '10px', color: COLOR.textSecondary, lineHeight: 1.45 }}>
        <label style={{ display: 'flex', alignItems: 'center', gap: '5px', marginBottom: '6px' }}>
          <input type="checkbox" checked={area !== null} onChange={e => set(e.target.checked ? {} : null)} />
          a camera has to see this place
        </label>
        {area !== null && (
          <>
            <PairField labels={['size along X', 'size along Y']} values={area.size ?? null}
              refuse={size => (size.some(v => v <= 0) ? 'must be more than 0' : null)}
              onCommit={size => set({ ...area, size })}
              onClear={() => set({})} />
            <div style={{ marginTop: '4px' }}>
              {area.size ? 'The rectangle on the 3D view is what is judged. Z points out of the surface.' : 'Say how big a rectangle has to be seen. A check about it waits for this.'}
            </div>
          </>
        )}
      </div>
    </Section>
  )
}
