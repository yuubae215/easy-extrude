import { useEffect, useRef, useState } from 'react'
import { useUIStore } from '../../store/uiStore.js'
import { FLOOR_SIZE, floorShowsContents, sizeOnRelease } from '../../view/FloorSheet.js'
import { BOTTOM_TIER, bottomEdgeOffset, floorHeight } from '../../view/EdgeOccupancy.js'
import { toolbarPresence } from '../../view/ToolbarPresence.js'
import { hasFinePointer } from '../../view/Viewport.js'
import { DURATION, EASING } from '../../theme/tokens.js'
import { useReducedMotion } from '../Feedback/FeedbackPrimitives.jsx'

/** How far back the speed at release looks (ms). A finger that rested this long has none. */
const SPEED_WINDOW = 100

/**
 * useSheetDrag — a bottom sheet's top edge under the finger (ADR-200 D5).
 *
 * The picked size is written once, when the finger lifts; until then only this sheet
 * moves. The toolbar row comes and goes with the picked size, so `bottom` and `height`
 * change together at that moment and the top edge, which the person holds, does not jump.
 *
 * @param {{ edge: ReturnType<typeof import('../Chrome/ChromePrimitives.jsx').useBottomEdge>, onSize: (size: string) => void }} p
 */
export function useSheetDrag({ edge, onSize }) {
  const exitRow = useUIStore(s => s.toolbarExit)
  const reduced = useReducedMotion()
  const [top, setTop] = useState(/** @type {number|null} */ (null))
  const [settling, setSettling] = useState(false)
  const grip = useRef(/** @type {{y: number, top: number, tops: Record<string, number>, at: number, trail: {y: number, t: number}[]}|null} */ (null))

  useEffect(() => {
    if (!settling) return
    const timer = setTimeout(() => setSettling(false), DURATION.chromeEnter)
    return () => clearTimeout(timer)
  }, [settling])

  const bottom = bottomEdgeOffset({ ...edge, tier: BOTTOM_TIER.FLOOR })
  const height = floorHeight(edge)

  /** The top edge each size would have, with the toolbar row that size brings. */
  const topsNow = () => Object.fromEntries(Object.values(FLOOR_SIZE).map(size => {
    const at = {
      ...edge, floor: size,
      toolbar: toolbarPresence({ narrow: true, finePointer: hasFinePointer(), exitRow, floorOpen: floorShowsContents(size) }),
    }
    return [size, bottomEdgeOffset({ ...at, tier: BOTTOM_TIER.FLOOR }) + floorHeight(at)]
  }))

  return {
    dragging: top !== null,
    style: {
      bottom: `${bottom}px`,
      height: `${top === null ? height : top - bottom}px`,
      transition: settling && !reduced
        ? ['height', 'bottom'].map(side => `${side} ${DURATION.chromeEnter}ms ${EASING.land}`).join(', ')
        : 'none',
    },
    grip: {
      start(y, t) {
        setSettling(false)
        grip.current = { y, top: bottom + height, tops: topsNow(), at: bottom + height, trail: [{ y, t }] }
      },
      follow(y, t) {
        const held = grip.current
        if (!held) return
        held.trail.push({ y, t })
        const { folded, large } = held.tops
        held.at = Math.min(large, Math.max(folded, held.top + held.y - y))
        setTop(held.at)
      },
      end(t) {
        const held = grip.current
        grip.current = null
        if (!held) return
        const last = held.trail.at(-1)
        // The last point from before the window: a resting finger is its own, so 0.
        const from = held.trail.findLast(p => t - p.t >= SPEED_WINDOW) ?? held.trail[0]
        const speed = (from.y - last.y) / Math.max(1, t - from.t)
        setTop(null)
        setSettling(true)
        onSize(sizeOnRelease({ at: held.at, speed, tops: held.tops }))
      },
      cancel() {
        grip.current = null
        setTop(null)
      },
    },
  }
}
