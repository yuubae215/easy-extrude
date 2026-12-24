import { useUIStore } from '../../store/uiStore.js'
import { ToolbarButton } from './ToolbarButton.jsx'
import { BOTTOM_TIER, bottomEdgeOffset } from '../../view/EdgeOccupancy.js'
import { useToolbarPresence } from '../Chrome/ChromePrimitives.jsx'
import { TOOLBAR } from '../../view/ToolbarPresence.js'

/**
 * MobileToolbar — React replacement for UIView's native mobile toolbar.
 *
 * Reads button descriptors from the Zustand store (set by AppController via
 * UIViewBridge.setMobileToolbar). Visible on the narrow layout (<768px), and on
 * a touch device of any width while the row is an operation's exit — there the
 * row is the only way to confirm or cancel (`toolbarPresence`, Issue #491).
 *
 * Layout: position:fixed, sits directly on the InfoBar (EdgeOccupancy owns the
 * offset — 原則 #26), height 60px.
 * Every row has six equal slots (`view/ToolbarRow.js` — ADR-204 / PHILOSOPHY #15);
 * an empty one is drawn as a faint place, so the row looks the same width too.
 */
export function MobileToolbar() {
  const toolbar = useUIStore(s => s.toolbar)
  const pushToast = useUIStore(s => s.actions.pushToast)
  const presence = useToolbarPresence()

  // Not drawn while waiting on a wide layout, nor while a narrow layout has
  // yielded the row's height to the requirements panel (ADR-194 D1) — an exit
  // row never yields, so a Grab started there can still be confirmed.
  if (presence === TOOLBAR.NONE || presence === TOOLBAR.YIELDED) return null

  return (
    <div data-testid="mobile-toolbar" style={{
      position:            'fixed',
      // InfoBar の直上 — 場はこのツールバーの**上に**開く (ADR-106 D6)。
      bottom:              `${bottomEdgeOffset({ toolbar: presence, tier: BOTTOM_TIER.ABOVE_INFOBAR })}px`,
      left:                '0',
      right:               '0',
      height:              '60px',
      background:          'rgba(26, 26, 28, 0.95)',
      borderTop:           '1px solid rgba(255,255,255,0.08)',
      backdropFilter:      'blur(12px)',
      WebkitBackdropFilter:'blur(12px)',
      display:             'flex',
      alignItems:          'center',
      justifyContent:      'center',
      gap:                 '3px',
      padding:             '0 4px',
      zIndex:              '95',
      pointerEvents:       'auto',
      boxSizing:           'border-box',
    }}>
      {toolbar.map((btn, i) => {
        if (btn.spacer) {
          return (
            <div key={i} style={{
              flex: '1 1 0', minWidth: 0, minHeight: '50px', boxSizing: 'border-box', borderRadius: '10px',
              padding: '6px 1px', border: '1px solid transparent',   // a button's own, so the slots stay equal
              background: 'rgba(255,255,255,0.02)', pointerEvents: 'none',
            }} />
          )
        }
        return (
          <ToolbarButton
            key={i}
            icon={btn.icon}
            label={btn.label}
            onClick={btn.onClick}
            active={btn.active}
            danger={btn.danger}
            primary={btn.primary}
            disabled={btn.disabled}
            indicator={btn.indicator}
            reason={btn.reason ?? null}
            onLockedTap={(reason) => pushToast(reason, 'info')}
          />
        )
      })}
    </div>
  )
}

// `useIsMobile()` はここに在った (Header / NPanel にも同じ実装のコピーが在った)。
// 判定は `view/Viewport.js`、購読は `useIsNarrowViewport()` ただ 1 つ (ADR-114 / §1.1)。
