import { useUIStore } from '../../store/uiStore.js'
import { hasFinePointer } from '../../view/Viewport.js'
import { COLOR } from '../../theme/tokens.js'

/**
 * ChecksExits — the next moves a checks summary names, as buttons. The HUD and
 * Properties draw the same row of `checksDeclaration` (#496 — one table, not a
 * ternary per surface). `sceneExit` keeps what is on the screen, so it comes
 * first, and it is offered only when something is on it (ADR-201 D1).
 *
 * @param {{decl: ReturnType<typeof import('../../context/DiscoverySummary.js').checksDeclaration>}} props
 */
export function ChecksExits({ decl }) {
  const callbacks = useUIStore(s => s.callbacks)
  const hasScene  = useUIStore(s => s.outlinerItems.length > 0)
  const exits = [
    ...(decl.sceneExit && hasScene ? [[decl.sceneExit, decl.sceneExitCallback]] : []),
    ...(decl.exit ? [[decl.exit, decl.exitCallback]] : []),
  ]
  return exits.map(([label, callback]) => (
    <button
      key={callback}
      type="button"
      onClick={() => callbacks[callback]?.()}
      style={{
        display: 'block', padding: '2px 0', minHeight: hasFinePointer() ? undefined : '44px', background: 'transparent', border: 'none',
        color: COLOR.textSecondary, fontSize: '10px', fontFamily: 'inherit', textAlign: 'left',
        cursor: 'pointer', textDecoration: 'underline dotted', pointerEvents: 'auto',
      }}
    >
      {label}
    </button>
  ))
}
