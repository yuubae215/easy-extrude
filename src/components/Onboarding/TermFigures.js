/**
 * TermFigures — the small pictures the term coach shows next to a new word
 * (#481 · ADR-188). Which word gets which figure is decided in
 * `src/view/TermCoach.js` (`COACH_FIGURE`); this module owns only the markup, the
 * same split as `HeaderIcons.js` (the table decides *what*, the view *how*).
 *
 * Built once at load from theme tokens (no colour literals — G3), so the set is
 * fixed and can go through `iconMarkup` (Issue #497).
 *
 * @module components/Onboarding/TermFigures
 */
import { COLOR } from '../../theme/tokens.js'

const W = 'width="240" height="90" viewBox="0 0 240 90" fill="none" stroke-linecap="round" stroke-linejoin="round"'
const TEXT = `font-family="system-ui, -apple-system, sans-serif" font-size="12" fill="${COLOR.textPrimary}" text-anchor="middle"`
const SMALL = `font-family="system-ui, -apple-system, sans-serif" font-size="10" fill="${COLOR.textSecondary}" text-anchor="middle"`
// revealTone — "something came into view" (tokens.js). Not the accent: the accent means
// "what you are operating on" (ADR-100 G2), and a figure operates on nothing.
const A = COLOR.revealTone
const L = COLOR.textSecondary

const box = (x, label, accent) =>
  `<rect x="${x}" y="22" width="64" height="34" rx="6" stroke="${accent ? A : L}" stroke-width="${accent ? 2 : 1.5}"/>`
  + `<text x="${x + 32}" y="43" ${TEXT}>${label}</text>`
const arrow = (x) =>
  `<line x1="${x}" y1="39" x2="${x + 14}" y2="39" stroke="${L}" stroke-width="1.5"/>`
  + `<polyline points="${x + 10} 35 ${x + 14} 39 ${x + 10} 43" stroke="${L}" stroke-width="1.5"/>`

export const FIGURE = Object.freeze({
  /** Requirements panel: a change is raised, decided by its owners, and kept. */
  'raise-decide-record':
    `<svg ${W}>${box(6, 'raise', false)}${arrow(73)}${box(88, 'decide', true)}${arrow(155)}${box(170, 'record', false)}`
    + `<text x="120" y="78" ${SMALL}>a proposal waits here until the owners decide</text></svg>`,

  /** Adjust ranges in 3D: a variable's allowed range is a band you drag by its ends. */
  'allowed-band':
    `<svg ${W}><line x1="14" y1="40" x2="226" y2="40" stroke="${L}" stroke-width="1.5"/>`
    + [30, 70, 110, 150, 190, 210].map(x => `<line x1="${x}" y1="36" x2="${x}" y2="44" stroke="${L}" stroke-width="1"/>`).join('')
    + `<rect x="80" y="32" width="80" height="16" rx="3" fill="${A}" fill-opacity="0.3" stroke="none"/>`
    + `<circle cx="80" cy="40" r="7" fill="${A}"/><circle cx="160" cy="40" r="7" fill="${A}"/>`
    + `<polyline points="66 34 60 40 66 46" stroke="${A}" stroke-width="2"/><polyline points="174 34 180 40 174 46" stroke="${A}" stroke-width="2"/>`
    + `<text x="120" y="70" ${TEXT}>allowed range</text>`
    + `<text x="120" y="84" ${SMALL}>drag either end in the 3D view</text></svg>`,

  /** Undecided ranges: where a not-yet-decided thing may still end up. */
  'undecided-range':
    `<svg ${W}><polygon points="30 66 90 22 230 22 170 66" stroke="${L}" stroke-width="1.5"/>`
    + `<polygon points="80 56 112 32 170 32 138 56" fill="${A}" fill-opacity="0.2" stroke="${A}" stroke-width="1.5" stroke-dasharray="4 3"/>`
    + `<rect x="114" y="38" width="16" height="12" fill="${A}" stroke="none"/>`
    + `<rect x="190" y="30" width="16" height="12" fill="${L}" stroke="none"/>`
    + `<text x="120" y="84" ${SMALL}>dashed: may still go here · grey: decided</text></svg>`,
})
