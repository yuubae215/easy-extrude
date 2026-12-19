import { createElement as h } from 'react'
import { COLOR } from '../../theme/tokens.js'
import { bootFailureCopy } from '../../view/BootFailure.js'

/**
 * BootFailureNotice — the editor could not open (Issue #482, screen S-22).
 *
 * Rendered by the boot gate in `src/main.js` IN PLACE OF the editor shell, for
 * either failing `BOOT_OUTCOME` (no 3D in this browser / an app error during
 * boot). Every panel hangs off the controller, which needs the scene, so a shell
 * here would be menus that look usable and do nothing — the silence this notice
 * replaces (PHILOSOPHY #11). The words come from `bootFailureCopy`, which throws
 * for an outcome without copy.
 *
 * Motion: none — a static fact, so there is nothing to reduce (PHILOSOPHY #30).
 *
 * @param {{ outcome: string, touch: boolean }} props
 */
export function BootFailureNotice({ outcome, touch }) {
  const copy = bootFailureCopy(outcome, { touch })
  const card = {
    maxWidth: 520,
    // `auto` centres the card in the flex wrapper and lets it scroll instead of
    // clipping on a short screen.
    margin: 'auto 16px',
    padding: '24px 28px',
    background: COLOR.surface, color: COLOR.textPrimary,
    border: `1px solid ${COLOR.border}`, borderRadius: 8,
    font: '14px/1.55 system-ui, -apple-system, "Segoe UI", sans-serif',
  }
  const button = {
    padding: '6px 14px', borderRadius: 6, cursor: 'pointer',
    background: COLOR.surfaceRaised, color: COLOR.textPrimary, border: `1px solid ${COLOR.border}`,
    font: 'inherit', textDecoration: 'none', display: 'inline-block',
  }
  return h('div', {
    style: { position: 'fixed', inset: 0, display: 'flex', justifyContent: 'center', overflowY: 'auto', pointerEvents: 'auto' },
  },
    h('section', { role: 'alert', 'aria-labelledby': 'boot-failure-title', 'data-boot-outcome': outcome, style: card },
      h('h1', { id: 'boot-failure-title', style: { fontSize: 18, fontWeight: 600, margin: '0 0 8px' } }, copy.title),
      h('p', { style: { margin: '0 0 12px' } }, copy.body),
      h('p', { style: { margin: '0 0 6px' } }, 'You can try:'),
      h('ul', { style: { margin: '0 0 16px', paddingLeft: 20 } },
        ...copy.actions.map((a) => h('li', { key: a }, a))),
      copy.footnote && h('p', { style: { color: COLOR.textSecondary, margin: '0 0 16px', fontSize: 13 } }, copy.footnote),
      h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap' } },
        h('button', { type: 'button', onClick: () => location.reload(), style: button }, 'Reload'),
        copy.reportUrl && h('a', { href: copy.reportUrl, target: '_blank', rel: 'noopener noreferrer', style: button },
          'Report a problem'),
      ),
    ),
  )
}
