import { createElement as h } from 'react'
import { COLOR } from '../../theme/tokens.js'

/**
 * RenderUnavailableNotice — the 3D view could not start in this browser
 * (Issue #482, screen S-22).
 *
 * Rendered by the boot gate in `src/main.js` IN PLACE OF the editor shell, when
 * `new SceneView()` threw and `canCreateWebGL2Context()` confirms the browser
 * refused a 3D context. Every other panel hangs off the controller, which needs
 * the scene, so showing the shell here would leave menus that look usable and
 * do nothing — the silence this notice replaces (PHILOSOPHY #11).
 *
 * Words are for the person at the screen (#481): what happened, then what they
 * can try. The exception text goes to the console, not here.
 *
 * Motion: none — a static fact, so there is nothing to reduce (PHILOSOPHY #30).
 */
export function RenderUnavailableNotice() {
  const card = {
    maxWidth: 520, margin: 'auto 16px',   // auto: centred, and scrolls instead of clipping on a short screen padding: '24px 28px',
    background: COLOR.surface, color: COLOR.textPrimary,
    border: `1px solid ${COLOR.border}`, borderRadius: 8,
    font: '14px/1.55 system-ui, -apple-system, "Segoe UI", sans-serif',
    pointerEvents: 'auto',
  }
  const muted = { color: COLOR.textSecondary }
  return h('div', {
    style: { position: 'fixed', inset: 0, display: 'flex', justifyContent: 'center', overflowY: 'auto', pointerEvents: 'auto' },
  },
    h('section', { role: 'alert', 'aria-labelledby': 'render-unavailable-title', style: card },
      h('h1', { id: 'render-unavailable-title', style: { fontSize: 18, fontWeight: 600, margin: '0 0 8px' } },
        'This browser can’t show 3D right now'),
      h('p', { style: { margin: '0 0 12px' } },
        'Easy Extrude draws its workspace in 3D, and this browser or computer did not allow it, ',
        'so the editor could not open. Nothing was changed or lost.'),
      h('p', { style: { margin: '0 0 6px' } }, 'You can try:'),
      h('ul', { style: { margin: '0 0 16px', paddingLeft: 20 } },
        h('li', null, 'Turn on hardware acceleration in your browser settings (in Chrome or Edge: ',
          'Settings › System › “Use graphics acceleration when available”), then restart the browser.'),
        h('li', null, 'Open this page in another browser, such as an up-to-date Chrome, Edge, Firefox or Safari.'),
        h('li', null, 'On a work computer or a virtual machine, 3D graphics may be turned off for you — ',
          'ask whoever manages the computer.'),
      ),
      h('p', { style: { ...muted, margin: '0 0 16px', fontSize: 13 } },
        'Technical name for what is missing: WebGL 2.'),
      h('button', {
        type: 'button', onClick: () => location.reload(),
        style: {
          padding: '6px 14px', borderRadius: 6, cursor: 'pointer',
          background: COLOR.surfaceRaised, color: COLOR.textPrimary, border: `1px solid ${COLOR.border}`,
          font: 'inherit',
        },
      }, 'Reload'),
    ),
  )
}
