import { useEffect, useMemo, useRef, useState } from 'react'
import { COLOR, rgba } from '../../theme/tokens.js'
import { LINK_TYPE_COLORS } from '../../theme/semantic.js'
import { isOriginFrame } from '../../domain/originFrame.js'
import { rowMark } from '../../view/OutlinerRowMath.js'
import { PLACE_TYPE_MAP } from '../../domain/PlaceTypeRegistry.js'
import { hasFinePointer } from '../../view/Viewport.js'
import { looseThings } from '../../view/GraphRelations.js'
import { GraphStrip } from './GraphStrip.jsx'
import { computeLayout, arcPath, NODE_R, BESIDE_DX, LABEL_DY, LABEL_SIZE, LABEL_LINE_H } from '../../view/LinkNetworkLayout.js'

/**
 * SceneGraph — the left panel's Graph: what hangs from what, branching from top to
 * bottom and folded to the panel's width, with the links laid over it as bows (ADR-205).
 *
 * No coordinate is computed here: `LinkNetworkLayout` decides every position. A node is
 * keyed by its entity and keeps its element across hover and selection, so a press and
 * its release meet the same element (ADR-099). The lines do not move; what is hovered
 * or selected keeps its partners bright and dims the rest (原則 #30).
 *
 * What is pressed is operated in `GraphStrip` below; a mouse can also drag one name onto
 * another to join them (ADR-207). A finger's drag scrolls. The names nobody linked stand
 * under the tree and are pressed and dragged like its nodes.
 *
 * The scroll position lives in the scroll container alone. Besides the user, only a
 * change of selection or of the relations writes it, to bring the selected node into view.
 */

const TREE_STROKE = rgba(COLOR.textPrimary, 0.62)
const TREE_WIDTH = 1.6
const TREE_DASH = '5 2.5'   // hangs by a fixed link, not by its owner
const REST_DASH = '0.1 4.2', REST_WIDTH = 2.8   // stands on it: a row of dots
const SCROLLBAR = 11   // `scrollbar-width: thin`
const BELONGS_STROKE = '#' + LINK_TYPE_COLORS.contains.toString(16).padStart(6, '0')   // is in that zone
const LINK_DASH = '3.5 2.5'
const DRAG_SLOP = 5

const linkColor = (type) => '#' + (LINK_TYPE_COLORS[type] ?? LINK_TYPE_COLORS.connects).toString(16).padStart(6, '0')

export function SceneGraph({ items, relations, width, selectedIds, linkFrom, callbacks }) {
  const [hovered, setHovered] = useState(null)
  const [pressedLink, setPressedLink] = useState(null)
  const [drag, setDrag] = useState(null)   // { over, x1, y1, x2, y2 } of a name being dragged to another
  const stopDrag = useRef(() => {})        // lets go of the name that is held, if one is
  const dragged = useRef(false)            // the press became a drag, so its click selects nothing
  const scrollRef = useRef(null)
  const contentRef = useRef(null)
  const byId = useMemo(() => new Map(items.map(i => [i.id, i])), [items])
  const touch = !hasFinePointer()
  // A mouse's scroll bar takes its width from the picture; a finger's lies over it. Its place is
  // always kept, so that nothing shifts when the strip below grows with what is selected.
  const { nodes, edges, segments, nodeIdByEntity, contentW, contentH } = useMemo(
    () => computeLayout(byId, relations.links, {
      supports: relations.supports,
      contested: [...relations.contested, ...relations.unmet.map(u => ({ a: u.subject, b: u.of }))],
    }, { width: width - 1 - (touch ? 0 : SCROLLBAR), touch }),
    [byId, relations, width, touch])
  const loose = useMemo(() => looseThings(items, byId, nodeIdByEntity), [items, byId, nodeIdByEntity])

  const selectedKey = selectedIds.join('\n')
  useEffect(() => setPressedLink(null), [selectedKey])
  useEffect(() => {
    const el = scrollRef.current
    const nd = nodes.get(nodeIdByEntity.get(selectedIds.find(id => nodeIdByEntity.has(id))))
    if (!el || !nd) return
    const { x, y, w, h } = nd.box
    if (x < el.scrollLeft || x + w > el.scrollLeft + el.clientWidth) el.scrollLeft = x + w / 2 - el.clientWidth / 2
    if (y < el.scrollTop || y + h > el.scrollTop + el.clientHeight) el.scrollTop = y + h / 2 - el.clientHeight / 2
    // Only a change of selection or of what is linked may move the view, never a hover or a width.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedKey, relations])

  /** A node, or a name under the tree, for any entity it stands for. */
  const nodeOf = (id) => nodeIdByEntity.get(id) ?? (isOriginFrame(byId.get(id)) ? byId.get(id).parentId : id)
  const selectedNodes = new Set(selectedIds.filter(id => byId.has(id)).map(nodeOf))
  const from = linkFrom != null && byId.has(linkFrom) ? nodeOf(linkFrom) : null
  const line = edges.has(pressedLink) ? pressedLink : null
  // A pressed line is looked at instead of the selection, with its two ends.
  const focus = new Set(from != null ? [from] : line != null ? [] : [...selectedNodes].filter(id => nodes.has(id)))
  if (nodes.has(hovered)) focus.add(hovered)
  const near = new Set(focus)
  for (const e of edges.values()) {
    if (focus.has(e.source)) near.add(e.target)
    if (focus.has(e.target)) near.add(e.source)
  }
  if (line != null) { near.add(edges.get(line).source); near.add(edges.get(line).target) }
  const looking = linkFrom == null && near.size > 0   // every thing is a candidate while a target is picked
  // What a focused thing hangs from, and what hangs from it, are its partners too.
  for (const [id, nd] of nodes) {
    if (focus.has(id) && nd.parentId != null) near.add(nd.parentId)
    if (focus.has(nd.parentId)) near.add(id)
  }
  const usedTypes = [...new Set([...edges.values()].filter(e => e.directed).map(e => e.semanticType))]

  // ── Presses ───────────────────────────────────────────────────────────────
  const at = (e) => {
    const box = contentRef.current.getBoundingClientRect()
    return [e.clientX - box.left, e.clientY - box.top]
  }
  const pressNode = (id, e) => {
    if (linkFrom != null) { callbacks.outlinerOnConnect?.({ targetId: id, x: e.clientX, y: e.clientY }); return }
    setPressedLink(null)
    callbacks.outlinerOnSelect?.(id)
  }
  // While a name is held the moves are heard on the window: a quick hand is already over the
  // 3D view at its first move, and must still be let go of there.
  const onPointerDown = (e) => {
    dragged.current = false
    const el = e.target.closest('[data-graph-id]')
    if (!el || e.pointerType !== 'mouse' || e.button !== 0 || linkFrom != null) return
    stopDrag.current()
    const panel = e.currentTarget, id = el.dataset.graphId
    let over = null
    const onMove = (m) => {
      if (!dragged.current) {
        if (Math.hypot(m.clientX - e.clientX, m.clientY - e.clientY) <= DRAG_SLOP) return
        dragged.current = true
        panel.setPointerCapture(m.pointerId)
      }
      const [x2, y2] = at(m)
      const under = document.elementFromPoint(m.clientX, m.clientY)?.closest('[data-graph-id]')?.dataset.graphId ?? null
      over = under === id ? null : under
      const dot = (el.querySelector('circle') ?? el).getBoundingClientRect()
      const [x1, y1] = at({ clientX: dot.left + dot.width / 2, clientY: dot.top + dot.height / 2 })
      setDrag({ over, x1, y1, x2, y2 })
    }
    const onUp = (u) => {
      stopDrag.current()
      if (over != null) callbacks.outlinerOnConnect?.({ sourceId: id, targetId: over, x: u.clientX, y: u.clientY })
    }
    const end = () => stopDrag.current()
    const heard = { pointermove: onMove, pointerup: onUp, pointercancel: end, blur: end }
    for (const [type, fn] of Object.entries(heard)) window.addEventListener(type, fn)
    stopDrag.current = () => {
      for (const [type, fn] of Object.entries(heard)) window.removeEventListener(type, fn)
      stopDrag.current = () => {}
      setDrag(null)
    }
  }
  useEffect(() => () => stopDrag.current(), [])
  const onClickCapture = (e) => { if (dragged.current) { dragged.current = false; e.stopPropagation() } }

  const onlySelected = selectedNodes.size === 1 ? [...selectedNodes][0] : null
  const hit = { stroke: 'transparent', strokeWidth: touch ? 28 : 11, fill: 'none', strokeLinecap: 'round', pointerEvents: 'stroke', style: { cursor: 'pointer' } }
  const pressLine = (id) => ({ ...hit, 'data-graph-line': id, onClick: () => { if (linkFrom == null) setPressedLink(id) } })

  return (
    <div data-scene-graph style={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
      <div ref={scrollRef} data-scene-graph-scroll style={{ flex: 1, minHeight: 0, overflow: 'auto', scrollbarWidth: 'thin', overscrollBehavior: 'contain' }}
           onPointerDown={onPointerDown} onClickCapture={onClickCapture}>
        <div ref={contentRef} style={{ position: 'relative' }}>
        {nodes.size === 0 && (
          <div data-scene-graph-empty style={{ padding: '10px 10px 2px', color: COLOR.textSecondary, fontSize: 11, lineHeight: 1.5 }}>
            Nothing is linked yet, and nothing rests on another.
          </div>
        )}
        <svg width={contentW} height={contentH} style={{ display: 'block' }}
             role="group" aria-label="Scene graph">
          <defs>
            {usedTypes.map(type => (
              <marker key={type} id={`sg-arrow-${type}`} markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto" markerUnits="userSpaceOnUse">
                <path d="M0,0 L0,6 L6,3 z" fill={linkColor(type)} opacity="0.85" />
              </marker>
            ))}
          </defs>
          {segments.map(({ x1, y1, x2, y2, attached, support, belongs, linkId }, i) => (
            <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke={belongs ? BELONGS_STROKE : TREE_STROKE} data-graph-rests={support || undefined} data-graph-belongs={belongs || undefined}
                  strokeWidth={support ? REST_WIDTH : TREE_WIDTH + (linkId != null && linkId === line ? 1.4 : 0)}
                  strokeLinecap="round" strokeDasharray={support ? REST_DASH : attached && !belongs ? TREE_DASH : undefined} />
          ))}
          {[...edges].map(([id, e]) => {
            if (e.tree) return null
            const lit = id === line || focus.has(e.source) || focus.has(e.target)
            const dimmed = looking && !lit
            return (
              <path key={id} data-graph-link d={arcPath(e, nodes.get(e.source), nodes.get(e.target))} fill="none"
                    stroke={e.kind === 'link' ? linkColor(e.semanticType) : TREE_STROKE} strokeLinecap="round"
                    strokeWidth={(e.kinematic ? 1.8 : 1.2) + (lit ? 0.5 : 0)}
                    strokeOpacity={dimmed ? 0.12 : lit ? 0.95 : e.kinematic ? 0.78 : 0.58}
                    strokeDasharray={e.kinematic ? undefined : LINK_DASH}
                    markerEnd={e.directed && !dimmed ? `url(#sg-arrow-${e.semanticType})` : undefined} />
            )
          })}
          {/* What takes the press of a link is wider than what is seen of it. A support is no link. */}
          {segments.map((g, i) => g.linkId != null && <line key={`hit${i}`} x1={g.x1} y1={g.y1} x2={g.x2} y2={g.y2} {...pressLine(g.linkId)} />)}
          {[...edges].map(([id, e]) => e.kind === 'link' && !e.tree && (
            <path key={`hit:${id}`} d={arcPath(e, nodes.get(e.source), nodes.get(e.target))} {...pressLine(id)} />
          ))}
          {[...nodes].map(([id, nd]) => {
            const focused = focus.has(id)
            const faded = looking && !near.has(id)
            const { type, placeType } = byId.get(id)
            const color = PLACE_TYPE_MAP.get(placeType)?.color ?? rowMark(type).color
            return (
              <g key={id} data-graph-node={nd.label} data-graph-id={id} role="button" aria-label={nd.label} aria-pressed={selectedNodes.has(id)}
                 style={{ cursor: 'pointer' }} onClick={e => pressNode(id, e)}
                 onPointerEnter={() => { if (!touch) setHovered(id) }}
                 onPointerLeave={() => setHovered(h => (h === id ? null : h))}>
                <title>{nd.label}</title>
                <rect x={nd.box.x} y={nd.box.y} width={nd.box.w} height={nd.box.h} rx="3"
                      fill={focused ? rgba(COLOR.accent, 0.18) : 'transparent'} stroke={drag?.over === id ? COLOR.infoTone : 'none'} strokeWidth="2" />
                <circle cx={nd.x} cy={nd.y} r={focused ? NODE_R + 1.5 : NODE_R} fill={color} fillOpacity={faded ? 0.4 : 1}
                        stroke={focused ? COLOR.accent : 'none'} strokeWidth="1.2" />
                {/* The halo keeps a name readable where a link passes under it. */}
                <text textAnchor={nd.beside ? 'start' : 'middle'} fontSize={LABEL_SIZE} pointerEvents="none"
                      stroke={focused ? 'none' : COLOR.surface} strokeWidth="3" paintOrder="stroke"
                      fill={focused ? COLOR.accent : COLOR.textPrimary} fillOpacity={faded ? 0.45 : 1}>
                  {nd.lines.map((line, i) => (
                    <tspan key={i} x={nd.beside ? nd.x + BESIDE_DX : nd.x}
                           y={(nd.beside ? nd.y + 4 - (nd.lines.length - 1) * LABEL_LINE_H / 2 : nd.y + LABEL_DY) + i * LABEL_LINE_H}>{line}</tspan>
                  ))}
                </text>
              </g>
            )
          })}
        </svg>
        {loose.length > 0 && (
          <div data-scene-graph-loose style={{ padding: '6px 6px 8px' }}>
            <div style={{ color: COLOR.textSecondary, fontSize: 11, padding: '0 2px 4px' }}>Not linked to anything</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: touch ? 6 : 4 }}>
              {loose.map(({ item, label }) => {
                const on = from != null ? from === item.id : selectedNodes.has(item.id)
                return (
                  <button key={item.id} type="button" data-graph-node={label} data-graph-id={item.id} aria-pressed={on} onClick={e => pressNode(item.id, e)}
                    style={{
                      minHeight: touch ? 44 : 22, padding: '2px 7px', borderRadius: 3, textAlign: 'left', overflowWrap: 'anywhere',
                      background: on ? rgba(COLOR.accent, 0.18) : 'transparent', color: on ? COLOR.accent : COLOR.textPrimary,
                      border: `1px solid ${drag?.over === item.id ? COLOR.infoTone : COLOR.border}`, fontSize: 11, fontFamily: 'inherit', cursor: 'pointer',
                    }}>
                    {label}
                  </button>
                )
              })}
            </div>
          </div>
        )}
        {drag && (
          <svg data-graph-drag width="100%" height="100%" style={{ position: 'absolute', inset: 0, pointerEvents: 'none', overflow: 'visible' }}>
            <line x1={drag.x1} y1={drag.y1} x2={drag.x2} y2={drag.y2} stroke={COLOR.infoTone} strokeWidth="2" strokeDasharray={LINK_DASH} />
          </svg>
        )}
        </div>
      </div>
      <GraphStrip byId={byId} relations={relations} nodeId={onlySelected} linkId={line} linkFrom={from} callbacks={callbacks} />
      {/* What the lines mean stays in sight while the graph scrolls. */}
      <div style={{ flexShrink: 0, borderTop: `1px solid ${COLOR.border}`, padding: '5px 8px', color: COLOR.textSecondary, fontSize: 11, lineHeight: '16px' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', columnGap: 10 }}>
          <LineKey text="part of" stroke={TREE_STROKE} />
          <LineKey text="fixed to" stroke={TREE_STROKE} dash={TREE_DASH} />
          <LineKey text="resting on" stroke={TREE_STROKE} dash={REST_DASH} width={REST_WIDTH} />
          <LineKey text="in the zone" stroke={BELONGS_STROKE} />
          <LineKey text="linked" stroke={linkColor('connects')} dash={LINK_DASH} curved />
        </div>
      </div>
    </div>
  )
}

function LineKey({ text, stroke, dash, width = TREE_WIDTH, curved = false }) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
      <svg width="18" height="8" viewBox="0 0 18 8" fill="none" aria-hidden="true">
        <path d={curved ? 'M1 7Q9-1 17 7' : 'M1 4H17'} stroke={stroke} strokeWidth={width} strokeDasharray={dash} strokeLinecap="round" />
      </svg>
      {text}
    </span>
  )
}
