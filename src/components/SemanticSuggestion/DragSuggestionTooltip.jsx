import { useUIStore } from '../../store/uiStore.js'
import { isNarrowViewport } from '../../view/Viewport.js'
import { COLOR } from '../../theme/tokens.js'
import { BOTTOM_TIER, OPERATION_NUMBER_RESERVE, bottomEdgeOffset } from '../../view/EdgeOccupancy.js'
import { useBottomEdge } from '../Chrome/ChromePrimitives.jsx'
import { useOperationNumber } from '../Toolbar/OperationNumber.jsx'

const COLOR_MAP = {
  contains: '#8B5CF6',
}
const SEMANTIC_COLOR = {
  mounts:     '#22C55E',
  fastened:   '#10B981',
  aligned:    '#14B8A6',
  connects:   '#06B6D4',
  references: '#F59E0B',
  represents: '#F43F5E',
  bounded_by: '#EF4444',
}

function getColor(type) {
  return COLOR_MAP[type] ?? SEMANTIC_COLOR[type] ?? '#94A3B8'
}

// レイアウトの寸法は**幅**の問い (ADR-114) — 入力の粗さで答えない
const isMobile = () => isNarrowViewport()

export function DragSuggestionTooltip() {
  const dragTooltip = useUIStore(s => s.dragTooltip)
  const edge = useBottomEdge()
  const number = useOperationNumber()

  if (!dragTooltip) return null

  const { suggestion, index = 0, count = 1, needsSpeaker = false } = dragTooltip
  const color  = suggestion.kind === 'arrangement' ? COLOR.infoTone : getColor(suggestion.semanticType)
  // Above the number a finger types, never over it (#621).
  const aboveNumber = number ? bottomEdgeOffset({ ...edge, tier: BOTTOM_TIER.OPERATION }) + OPERATION_NUMBER_RESERVE : 0
  const bottom = `${Math.max(isMobile() ? 120 : 88, aboveNumber)}px`

  return (
    <div data-drag-offer style={{
      position: 'fixed',
      bottom,
      left: '50%',
      transform: 'translateX(-50%)',
      background: 'rgba(15,23,42,0.88)',
      backdropFilter: 'blur(8px)',
      borderLeft: `3px solid ${color}`,
      borderRadius: '8px',
      padding: '6px 14px',
      display: 'flex',
      alignItems: 'center',
      gap: '8px',
      whiteSpace: 'nowrap',
      pointerEvents: 'none',
      zIndex: 9997,
      fontSize: '13px',
      color: '#e8e8e8',
    }}>
      <span style={{
        width: '7px',
        height: '7px',
        borderRadius: '50%',
        background: color,
        flexShrink: 0,
      }} />
      <span>{suggestion.label}</span>
      {count > 1 && (
        <span data-testid="drag-offer-count" style={{ color: COLOR.textSecondary }}>
          {index + 1}/{count} <kbd style={{ background: COLOR.surfaceRaised, padding: '1px 5px', borderRadius: '4px', fontSize: '10px', fontFamily: 'monospace' }}>Tab</kbd>
        </span>
      )}
      <kbd style={{
        background: '#334155',
        padding: '2px 6px',
        borderRadius: '4px',
        fontSize: '11px',
        fontFamily: 'monospace',
      }}>↵</kbd>
      <span style={{ color: '#94a3b8' }}>
        {suggestion.kind !== 'arrangement' ? 'to link'
          : needsSpeaker ? '— who is speaking? (choose after the drop)'
          : `to claim as ${suggestion.by}`}
      </span>
    </div>
  )
}
