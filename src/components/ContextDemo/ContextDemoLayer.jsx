import { useUIStore } from '../../store/uiStore.js'
import { BOTTOM_TIER, bottomEdgeOffset, floorHeight } from '../../view/EdgeOccupancy.js'
import { useBottomEdge, useIsNarrowViewport } from '../Chrome/ChromePrimitives.jsx'
import { ContextInspector } from './ContextInspector.jsx'
import { DecisionCard } from './DecisionCard.jsx'
import { StoryBar } from './StoryBar.jsx'

/**
 * ContextDemoLayer — root of the Context DSL demo overlay (ADR-047).
 * Renders nothing unless the demo is active; its children read the
 * `demo` slice and fire `callbacks.onDemo*` registered by ContextDemoController.
 */
export function ContextDemoLayer() {
  const active = useUIStore(s => s.demo.active)
  if (!active) return null
  return (
    <>
      <StoryPanel />
      <DecisionCard />
    </>
  )
}

/** The requirements panel's place and height (ADR-106 D2), the same from the first step to the last. */
function StoryPanel() {
  const edge   = useBottomEdge()
  const narrow = useIsNarrowViewport()
  return (
    <div data-story-panel style={{
      position: 'fixed', left: 0, right: 0, bottom: `${bottomEdgeOffset({ ...edge, tier: BOTTOM_TIER.FLOOR })}px`, height: `${floorHeight(edge)}px`,
      background: 'rgba(30, 30, 30, 0.96)', borderTop: '1px solid #3a3a3a', zIndex: 85, display: 'flex',
      fontFamily: 'system-ui, -apple-system, sans-serif', fontSize: '12px', color: '#e8e8e8', pointerEvents: 'auto', boxSizing: 'border-box',
    }}>
      <StoryBar alone={narrow} />
      {!narrow && <ContextInspector />}
    </div>
  )
}
