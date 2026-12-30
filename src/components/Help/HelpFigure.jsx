import { COLOR } from '../../theme/tokens.js'
import { HELP_FIGURES, PANEL } from '../../view/HelpFigures.js'

/**
 * HelpFigure — the drawing of a help row, if it has one (ADR-251 D2). The shapes are
 * `view/HelpFigures`; what they mean is written under each, so the drawing itself is
 * hidden from a screen reader. `words` renders a caption the way a step is rendered.
 */
export function HelpFigure({ id, touch, words }) {
  const panels = HELP_FIGURES[id]?.(touch)
  if (!panels) return null
  return (
    <div data-help-figure={id} style={{ display: 'flex', gap: 8, margin: '4px 0 10px', maxWidth: 420 }}>
      {panels.map(p => (
        <figure key={p.says} style={{ flex: 1, minWidth: 0, margin: 0 }}>
          <svg viewBox={`0 0 ${p.wide ? 2 * PANEL.w : PANEL.w} ${PANEL.h}`} aria-hidden="true"
            style={{ display: 'block', width: '100%', maxHeight: 170, background: COLOR.surfaceSunken, borderRadius: 6 }}>
            <Shapes shapes={p.shapes} />
          </svg>
          <figcaption style={{ marginTop: 4, fontSize: 12, lineHeight: '16px', color: COLOR.textSecondary }}>{words(p.says)}</figcaption>
        </figure>
      ))}
    </div>
  )
}

/** What stands in one panel; `scripts/gen-help.mjs` draws the page on GitHub with it too (ADR-252). */
export const Shapes = ({ shapes }) => shapes.map((s, i) => <Shape key={i} {...s} />)

const LINE = { fill: 'none', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' }
const HEAD = 5

function Shape({ kind, x, y, s, h, r, w, d, text, lit, faint, press }) {
  switch (kind) {
    case 'box': {
      const top = y - h
      return (
        <g stroke={COLOR.textSecondary} strokeWidth="1.2" strokeLinejoin="round" opacity={faint ? 0.35 : 1}>
          <path fill={COLOR.border} d={`M${x} ${y}L${x - s} ${y - s / 2}V${top - s / 2}L${x} ${top}Z`} />
          <path fill={COLOR.surfaceRaised} d={`M${x} ${y}L${x + s} ${y - s / 2}V${top - s / 2}L${x} ${top}Z`} />
          <path fill={lit ? COLOR.accent : COLOR.entityDefault} d={`M${x} ${top}L${x - s} ${top - s / 2}L${x} ${top - s}L${x + s} ${top - s / 2}Z`} />
        </g>
      )
    }
    case 'cylinder': return (
      <g stroke={COLOR.textSecondary} strokeWidth="1.2">
        <path fill={COLOR.border} d={`M${x - r} ${y}V${y + h}A${r} ${r / 3} 0 0 0 ${x + r} ${y + h}V${y}Z`} />
        <ellipse fill={COLOR.surfaceRaised} stroke={COLOR.measure} strokeWidth="2" cx={x} cy={y} rx={r} ry={r / 3} />
      </g>
    )
    case 'finger': return (
      <g>
        <circle cx={x} cy={y} r="8.5" fill={COLOR.textPrimary} opacity="0.3" />
        <circle cx={x} cy={y} r="4.5" fill={COLOR.textPrimary} stroke={COLOR.surface} strokeWidth="1.5" />
      </g>
    )
    case 'mouse': return (
      <g stroke={COLOR.textPrimary} strokeWidth="1.5">
        <rect x={x - 11} y={y - 17} width="22" height="34" rx="11" fill={COLOR.surface} />
        {press !== 'wheel' && <path fill={COLOR.textPrimary} d={press === 'right' ? `M${x} ${y - 17}A11 11 0 0 1 ${x + 11} ${y - 6}V${y - 3}H${x}Z` : `M${x} ${y - 17}A11 11 0 0 0 ${x - 11} ${y - 6}V${y - 3}H${x}Z`} />}
        {press === 'wheel' && <rect x={x - 2.5} y={y - 12} width="5" height="10" rx="2.5" fill={COLOR.textPrimary} />}
      </g>
    )
    case 'arrow': return <path {...LINE} stroke={COLOR.textPrimary} d={`${d}${head(d)}`} />
    case 'joint': return <path {...LINE} stroke={COLOR.textPrimary} strokeDasharray="3 4" d={d} />
    case 'measure': return (
      <g>
        <path {...LINE} stroke={COLOR.measure} d={d} />
        <text x={x} y={y} textAnchor="middle" fontSize="11" fill={COLOR.textPrimary}>{text}</text>
      </g>
    )
    case 'dot': return <circle cx={x} cy={y} r="3.5" fill={COLOR.measure} stroke={COLOR.textPrimary} />
    case 'lane': return (
      <g>
        <path stroke={COLOR.border} d={`M${x + w} 0V${PANEL.h}`} />
        <text x={x + w / 2} y="12" textAnchor="middle" fontSize="9" fontWeight="600" fill={COLOR.textPrimary}>{text}</text>
      </g>
    )
    default: return (
      <g>
        <rect x={x - (kind === 'place' ? 40 : 32)} y={y - 8} width={kind === 'place' ? 80 : 64} height="16" rx={kind === 'place' ? 8 : 2}
          fill={lit ? COLOR.accentSoft : COLOR.surfaceRaised} stroke={lit ? COLOR.accent : COLOR.textSecondary} />
        <text x={x} y={y + 3} textAnchor="middle" fontSize="9" fill={COLOR.textPrimary}>{text}</text>
      </g>
    )
  }
}

/** The two short lines at the end of a path, along its last stretch. */
function head(d) {
  const n = (d.match(/[MLQVH][^MLQVH]*/g) ?? []).map(c => [c[0], ...c.slice(1).trim().split(/[ ,]+/).map(Number)])
  let at = [0, 0], from = at
  for (const [op, ...v] of n) {
    from = op === 'Q' ? [v[0], v[1]] : at
    at = op === 'V' ? [at[0], v[0]] : op === 'H' ? [v[0], at[1]] : v.slice(-2)
  }
  const a = Math.atan2(at[1] - from[1], at[0] - from[0])
  const side = turn => `M${at[0]} ${at[1]}L${(at[0] - HEAD * Math.cos(a + turn)).toFixed(1)} ${(at[1] - HEAD * Math.sin(a + turn)).toFixed(1)}`
  return side(0.6) + side(-0.6)
}
