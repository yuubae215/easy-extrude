import { useRef } from 'react'
import { CRITERIA_CATEGORIES, CRITERIA_CATEGORY_LABELS } from '../../context/CriteriaCatalog.js'
import { radarShape, valueAt, mixShares, axisToward, axisUnderPress, PULL_SLOP } from '../../view/MixRadarMath.js'
import { COLOR } from '../../theme/tokens.js'

const SIZE = 180
const BOX = Object.freeze({ cx: SIZE / 2, cy: SIZE / 2, r: 62 })

/** Where an axis's words sit: beyond the tip, kept inside the box (Q and S sit above their axis). */
function labelAt(v) {
  if (v.category === 'D') return { x: BOX.cx, y: v.tipY - 8, textAnchor: 'middle' }
  if (v.category === 'C') return { x: BOX.cx, y: v.tipY + 14, textAnchor: 'middle' }
  if (v.category === 'Q') return { x: SIZE - 2, y: v.tipY - 8, textAnchor: 'end' }
  return { x: 2, y: v.tipY - 8, textAnchor: 'start' }
}

/**
 * MixRadar — the QCD + S ratio as a polygon you pull (ADR-196 D1, Issue #518).
 *
 * Drag toward an axis: that axis takes the value under the pointer and the
 * others stay put (the ratio is relative — nothing totals
 * 100). Each axis says its value and its share of the whole. It writes only the
 * step's draft through `onChange` — saving is still the step's button, and the
 * number boxes below show and take the same draft. One continuous gesture
 * (原則 #12); `touch-action: none` keeps a finger's drag from scrolling the panel.
 * Nothing is written by the press itself (PR #521 review): a pull starts after
 * the pointer moves `PULL_SLOP`, and a tap that does not move sets a value only
 * on an axis line. Only the primary button pulls.
 *
 * @param {{mix: Record<string, number|null>, onChange: (category: string, value: number) => void}} props
 */
export function MixRadar({ mix, onChange }) {
  const svg = useRef(null)
  const press = useRef(null)   // { start, axis } while a primary press is down — axis set once it pulls
  const { vertices, blank } = radarShape(mix, BOX)
  const shares = mixShares(mix)

  const pointOf = (e) => {
    const r = svg.current.getBoundingClientRect()
    return { x: ((e.clientX - r.left) / r.width) * SIZE, y: ((e.clientY - r.top) / r.height) * SIZE }
  }
  const move = (e) => {
    const p = press.current
    if (!p) return
    const at = pointOf(e)
    if (!p.axis) {
      if (Math.hypot(at.x - p.start.x, at.y - p.start.y) < PULL_SLOP) return
      // Heading: from the press if it was off the centre, else from where the drag went.
      p.axis = axisToward(p.start, BOX) ?? axisToward(at, BOX)
      if (!p.axis) return
    }
    onChange(p.axis, valueAt(p.axis, at, BOX))
  }
  const release = () => {
    const p = press.current
    press.current = null
    if (!p || p.axis) return
    const tapped = axisUnderPress(p.start, BOX)
    if (tapped) onChange(tapped, valueAt(tapped, p.start, BOX))
  }

  return (
    <svg ref={svg} viewBox={`0 0 ${SIZE} ${SIZE}`} data-testid="mix-radar" role="group" aria-label="QCD + S ratio — drag an axis"
      style={{ width: '100%', maxWidth: '220px', display: 'block', margin: '0 auto 6px', touchAction: 'none', cursor: 'pointer' }}
      onPointerDown={(e) => {
        if (e.button !== 0) return
        press.current = { start: pointOf(e), axis: null }
        svg.current.setPointerCapture?.(e.pointerId)
      }}
      onPointerMove={move}
      onPointerUp={release}
      onPointerCancel={() => { press.current = null }}>
      {[0.25, 0.5, 0.75, 1].map(t => (
        <polygon key={t} fill="none" stroke={COLOR.border} strokeWidth={t === 1 ? 1 : 0.5}
          points={vertices.map(v => `${BOX.cx + (v.tipX - BOX.cx) * t},${BOX.cy + (v.tipY - BOX.cy) * t}`).join(' ')} />
      ))}
      {vertices.map(v => <line key={v.category} x1={BOX.cx} y1={BOX.cy} x2={v.tipX} y2={v.tipY} stroke={COLOR.border} strokeWidth="0.5" />)}
      {blank.length < CRITERIA_CATEGORIES.length && (
        <polygon points={vertices.map(v => `${v.x},${v.y}`).join(' ')}
          fill={COLOR.infoTone} fillOpacity="0.35" stroke={COLOR.infoTone} strokeWidth="1.5" />
      )}
      {vertices.map(v => (
        <g key={v.category} data-radar-axis={v.category}>
          <circle cx={v.x} cy={v.y} r="5" fill={v.answered ? COLOR.infoTone : 'none'} stroke={v.answered ? COLOR.infoTone : COLOR.cautionTone} />
          <text {...labelAt(v)} fontSize="9" fill={v.answered ? COLOR.textPrimary : COLOR.cautionTone}>
            <title>{CRITERIA_CATEGORY_LABELS[v.category]}</title>
            {v.category} {v.answered ? mix[v.category] : '—'}{shares ? ` · ${shares[v.category]}%` : ''}
          </text>
        </g>
      ))}
    </svg>
  )
}
