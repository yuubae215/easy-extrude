import { useEffect, useMemo, useRef, useState } from 'react'
import { COLOR, rgba } from '../../theme/tokens.js'
import { LINK_TYPE_COLORS } from '../../theme/semantic.js'
import { rowMark } from '../../view/OutlinerRowMath.js'
import { PLACE_TYPE_MAP } from '../../domain/PlaceTypeRegistry.js'
import {
  computeLayout, treeSegments, arcPath, labelLines,
  NODE_R, SLOT_W, LABEL_DY, LABEL_SIZE, LABEL_LINES, LABEL_LINE_H,
} from '../../view/LinkNetworkLayout.js'

/**
 * SceneGraph — the left panel's Graph: what hangs from what, branching from top to
 * bottom, with the links laid over it as bows (ADR-205; ADR-167's picture).
 *
 * No coordinate is computed here: `LinkNetworkLayout` decides every position. A node is
 * keyed by its entity and keeps its element across hover and selection, so a press and
 * its release meet the same element (ADR-099). The lines do not move; what is hovered
 * or selected keeps its partners bright and dims the rest (原則 #30).
 *
 * The scroll position lives in the scroll container alone. Besides the user, only a
 * change of selection writes it, to bring the selected node into view.
 */

/** Screen px per layout unit: a label (9 units) reads at 11px. */
const SCALE = 1.25
const TREE_STROKE = rgba(COLOR.textPrimary, 0.62)
const TREE_WIDTH = 1.6
const TREE_DASH = '5 2.5'   // hangs by a fixed link or a support, not by its owner
const LINK_DASH = '3.5 2.5'
const LABEL_BOTTOM = LABEL_DY + (LABEL_LINES - 1) * LABEL_LINE_H + 3

const linkColor = (type) => '#' + (LINK_TYPE_COLORS[type] ?? LINK_TYPE_COLORS.connects).toString(16).padStart(6, '0')

export function SceneGraph({ items, relations, selectedIds, onSelect }) {
  const [hovered, setHovered] = useState(null)
  const scrollRef = useRef(null)
  const layout = useMemo(() => computeLayout(
    new Map(items.map(i => [i.id, i])), relations.links, relations,
  ), [items, relations])
  const { nodes, edges, nodeIdByEntity, contentW, contentH } = layout
  const byId = useMemo(() => new Map(items.map(i => [i.id, i])), [items])

  const selectedKey = selectedIds.join('\n')
  useEffect(() => {
    const el = scrollRef.current
    const nd = nodes.get(nodeIdByEntity.get(selectedIds.find(id => nodeIdByEntity.has(id))))
    if (!el || !nd) return
    const [x, y, half] = [nd.x * SCALE, nd.y * SCALE, SLOT_W * SCALE / 2]
    if (x - half < el.scrollLeft || x + half > el.scrollLeft + el.clientWidth) el.scrollLeft = x - el.clientWidth / 2
    if (y - NODE_R * SCALE < el.scrollTop || y + LABEL_BOTTOM * SCALE > el.scrollTop + el.clientHeight) el.scrollTop = y - el.clientHeight / 2
    // Only a change of selection may move the view, never a new layout or a hover.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedKey])

  // A thing nobody declared anything about has no place in the graph; it is counted, not dropped (原則 #11).
  const unlinked = items.filter(i => i.parentId == null && !nodeIdByEntity.has(i.id)).length

  if (nodes.size === 0) {
    return (
      <div data-scene-graph-empty style={{ padding: '10px 10px 8px', lineHeight: 1.5 }}>
        <div style={{ color: COLOR.textPrimary, fontSize: 11, marginBottom: 4 }}>Nothing to draw yet</div>
        <div style={{ color: COLOR.textSecondary, fontSize: 11 }}>
          Things appear here once one rests on another or is linked to it. The List has everything.
        </div>
      </div>
    )
  }

  const focus = new Set(selectedIds.map(id => nodeIdByEntity.get(id)).filter(id => id != null))
  if (nodes.has(hovered)) focus.add(hovered)
  const near = new Set(focus)
  for (const e of edges.values()) {
    if (focus.has(e.source)) near.add(e.target)
    if (focus.has(e.target)) near.add(e.source)
  }
  // What a focused thing hangs from, and what hangs from it, are its partners too.
  for (const [id, nd] of nodes) {
    if (focus.has(id) && nd.parentId != null) near.add(nd.parentId)
    if (focus.has(nd.parentId)) near.add(id)
  }
  const usedTypes = [...new Set([...edges.values()].filter(e => e.directed).map(e => e.semanticType))]

  return (
    <div data-scene-graph style={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
      <div ref={scrollRef} data-scene-graph-scroll style={{ flex: 1, minHeight: 0, overflow: 'auto', overscrollBehavior: 'contain' }}>
        <svg width={contentW * SCALE} height={contentH * SCALE} viewBox={`0 0 ${contentW} ${contentH}`} style={{ display: 'block' }}
             role="group" aria-label="Scene graph">
          <defs>
            {usedTypes.map(type => (
              <marker key={type} id={`sg-arrow-${type}`} markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto" markerUnits="userSpaceOnUse">
                <path d="M0,0 L0,6 L6,3 z" fill={linkColor(type)} opacity="0.85" />
              </marker>
            ))}
          </defs>
          {treeSegments(nodes).map(({ x1, y1, x2, y2, attached }, i) => (
            <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke={TREE_STROKE} strokeWidth={TREE_WIDTH}
                  strokeLinecap="round" strokeDasharray={attached ? TREE_DASH : undefined} />
          ))}
          {[...edges].map(([id, e]) => {
            if (e.dropped || e.tree) return null
            const lit = focus.has(e.source) || focus.has(e.target)
            const dimmed = focus.size > 0 && !lit
            return (
              <path key={id} data-graph-link d={arcPath(e, nodes.get(e.source), nodes.get(e.target))} fill="none"
                    stroke={e.kind === 'link' ? linkColor(e.semanticType) : TREE_STROKE} strokeLinecap="round"
                    strokeWidth={(e.kinematic ? 1.8 : 1.2) + (lit ? 0.5 : 0)}
                    strokeOpacity={dimmed ? 0.12 : lit ? 0.95 : e.kinematic ? 0.78 : 0.58}
                    strokeDasharray={e.kinematic ? undefined : LINK_DASH}
                    markerEnd={e.directed && !dimmed ? `url(#sg-arrow-${e.semanticType})` : undefined} />
            )
          })}
          {[...nodes].map(([id, nd]) => {
            const focused = focus.has(id)
            const faded = focus.size > 0 && !near.has(id)
            const { type, placeType } = byId.get(id)
            const color = PLACE_TYPE_MAP.get(placeType)?.color ?? rowMark(type).color
            return (
              <g key={id} data-graph-node={nd.label} role="button" aria-label={nd.label} aria-pressed={selectedIds.some(s => nodeIdByEntity.get(s) === id)}
                 style={{ cursor: 'pointer' }} onClick={() => onSelect(id)}
                 onPointerEnter={e => { if (e.pointerType !== 'touch') setHovered(id) }}
                 onPointerLeave={() => setHovered(h => (h === id ? null : h))}>
                <title>{nd.label}</title>
                <rect x={nd.x - SLOT_W / 2 + 1} y={nd.y - NODE_R - 3} width={SLOT_W - 2} height={NODE_R + 3 + LABEL_BOTTOM} rx="3"
                      fill={focused ? rgba(COLOR.accent, 0.18) : 'transparent'} />
                <circle cx={nd.x} cy={nd.y} r={focused ? NODE_R + 1.5 : NODE_R} fill={color} fillOpacity={faded ? 0.4 : 1}
                        stroke={focused ? COLOR.accent : 'none'} strokeWidth="1.2" />
                <text x={nd.x} y={nd.y + LABEL_DY} textAnchor="middle" fontSize={LABEL_SIZE} pointerEvents="none"
                      fill={focused ? COLOR.accent : COLOR.textPrimary} fillOpacity={faded ? 0.45 : 1}>
                  {labelLines(nd.label, nd.labelW).map((line, i) => (
                    <tspan key={i} x={nd.x} dy={i > 0 ? LABEL_LINE_H : undefined}>{line}</tspan>
                  ))}
                </text>
                {nd.overflow > 0 && (
                  <text x={nd.x + NODE_R + 2} y={nd.y - 2} fontSize="8" fill={COLOR.textSecondary} pointerEvents="none">+{nd.overflow}</text>
                )}
              </g>
            )
          })}
        </svg>
      </div>
      {/* What the lines mean stays in sight while the graph scrolls. */}
      <div style={{ flexShrink: 0, borderTop: `1px solid ${COLOR.border}`, padding: '5px 8px', color: COLOR.textSecondary, fontSize: 11, lineHeight: '16px' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', columnGap: 10 }}>
          <LineKey text="part of" stroke={TREE_STROKE} />
          <LineKey text="fixed to / resting on" stroke={TREE_STROKE} dash={TREE_DASH} />
          <LineKey text="linked" stroke={linkColor('connects')} dash={LINK_DASH} curved />
        </div>
        {unlinked > 0 && <div data-scene-graph-unlinked>{unlinked} not linked to anything: see List</div>}
      </div>
    </div>
  )
}

function LineKey({ text, stroke, dash, curved = false }) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
      <svg width="18" height="8" viewBox="0 0 18 8" fill="none" aria-hidden="true">
        <path d={curved ? 'M1 7Q9-1 17 7' : 'M1 4H17'} stroke={stroke} strokeWidth={TREE_WIDTH} strokeDasharray={dash} strokeLinecap="round" />
      </svg>
      {text}
    </span>
  )
}
