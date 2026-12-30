/**
 * LinkNetworkLayout — the layout of the left panel's Graph (ADR-205; until then the
 * LINK NETWORK panel's) as a PURE function
 * (ADR-094 fusion, ADR-167 geometry — top-down tree).
 *
 * `computeLayout(entityInfos, links, held, room)` takes the scene facts the left
 * panel already holds (`{ name, type, parentId }` per entity + the SpatialLinks)
 * and the width it may use, and returns the finished picture: node positions,
 * labels, tree lines, links, content size. It reads no DOM, holds no `this`, and
 * mutates no argument. `SceneGraph.jsx` only draws the result.
 *
 * ## Why the panel draws a TF tree (ADR-094)
 *
 * What is on screen is ONE graph with two edge classes: the CF tree is the
 * kinematic **spanning tree** and SpatialLinks are the **cotree edges** that
 * close loops (ADR-048 §2.2.1, ADR-038). The tree carries the geometry; the
 * cotree edges are laid over it as the "leftovers".
 *
 * ## The fusion (ADR-094 E1)
 *
 * Solid : body frame is a 1:1 bijection — the frame is created with the Solid,
 * sits at its centroid with its orientation, and cannot be renamed or deleted
 * (ADR-037 §1/§4). Two entities that always come in pairs and always share a
 * pose are ONE thing on a small canvas, so they are drawn as one node:
 *
 *   - TF identity  → the body frame (the node IS the frame).
 *   - Label        → the Solid's name (ROS names a body frame after its link).
 *   - Click        → selects the **Solid**, because the body frame is edit-locked
 *     and can never be the target of an operation (ADR-037 §4).
 *   - Highlight    → either entity's 3D selection lights the fused node, via
 *     `nodeIdByEntity`.
 *
 * ## Why a top-down tree, and what keeps it readable (ADR-167)
 *
 * The person reading this panel asked for a top-down tree twice (ADR-095's
 * request was "Mermaid TD", and it was answered with an indented outline; on
 * 2026-10-21, after living with the outline: 「上から下へツリー構造になってる
 * のが見えるのが一番見やすい」). Parent above, children below, siblings side by
 * side — the branching is SEEN, not read off a staircase of indents.
 *
 * ## How it fits a tall, narrow panel (ADR-205 D5)
 *
 * The left panel is a strip: height is cheap and width is not. Reading a tree by
 * dragging it sideways is what the person called hard to read (2026-12-25), so the
 * tree is folded to the width instead of scrolled:
 *
 *   - **Branch while it fits.** Siblings stand side by side under their parent, each
 *     as wide as its own label needs, the label under the dot.
 *   - **Leaves go down a rail** when the tree is too wide: the children of a fork that
 *     holds only leaves become rows, labels beside the dots — the deepest such fork
 *     first, and no more of them than the width demands.
 *   - **Then a fork wraps.** Branches that still do not fit go to the next row under the
 *     same parent, joined by a rail at the left.
 *   - **Trees stack.** Roots fill a row and then start the next one below.
 *
 * What stays from ADR-095/167: a label is never shrunk (G1 — crowding grows the
 * height), and a child is always lower than its parent (G2). Only a tree deeper than
 * the panel is wide can still be wider than it; that scrolls.
 *
 * ## Where a thing hangs (ADR-168 S3)
 *
 * The tree's parent is a thing's **attachment** — what it hangs from — and it
 * comes in four kinds, tried in this order:
 *
 *   owner   — `parentId`: the frame was defined on that entity. A CF can hang
 *             from nothing else, and an owner edge is never cut.
 *   fixed   — a SpatialLink with `jointType: fixed` (`mobilityBetween` — two
 *             kinematic links on one pair contradict and fix nothing). The
 *             source end is the one attached: its owner ROOT hangs under the
 *             target node — the precise frame it is fixed to (a workpiece
 *             under the bin's floor frame, not under the bin).
 *   support — the thing stands on another now, read from where the two are
 *             (`SceneService.restingPairs` — ADR-225; until then a declared
 *             relation). Only an owner root can be supported.
 *   belongs — a zone `contains` it (ADR-170 S5). Last, for what stands on a member
 *             is found through the member.
 *
 * Before ADR-168 S3 the tree was the `parentId` forest alone (ADR-048 §2.2.1
 * "the CF tree is the kinematic spanning tree"), and everything a person means
 * by "hangs from" was an arc — so a pick & place cell drew 9 roots in a row.
 *
 * A thing gets at most ONE attachment. Candidates are taken in that order,
 * then in a canonical order; one that would close a cycle, or that arrives for a
 * thing already attached, is left as an arc (a fixed link stays the arc it
 * always was; a support becomes a `support` arc). A contested support — the
 * declarations disagree — is an arc too. Nothing a person declared vanishes
 * (原則 #11). A fixed link that won is CONSUMED by the tree: it stays in
 * `edges` with `tree: true` and is drawn as the elbow, not as a bow.
 *
 * ## Cardinality (原則 #31 — the reason this file is testable at all)
 *
 *   0 — no link, no support, nothing part of another: no nodes, no edges. The caller says so in words;
 *       `computeLayout` reports it as an empty result rather than an empty canvas.
 *   1 — a single node pair: one column.
 *   N — the interesting one. Folding, wrapping and stacking appear only with several
 *       entities; a one-Solid fixture cannot see them.
 *
 * Pure and THREE-free, so it runs under bare `node --test`. Entities are
 * duck-typed on `{ name, type, parentId }`; body-frame identity is asked of
 * `domain/originFrame.js` (never re-derived here — ADR-090 / ADR-094 §波及).
 *
 * @see ADR-167 (top-down tree), ADR-095 (its goals, kept), ADR-094 (TF tree,
 *      fused node), ADR-048 (panel dimensions, data contract), ADR-037
 */
import { isOriginFrame } from '../domain/originFrame.js'
import { mobilityBetween, MOBILITY } from '../domain/arrangement.js'
import { isZonePlaceType } from '../domain/zone.js'

/** Max parentId hops when walking ancestor chains (cycle/corruption guard). */
export const MAX_ANCESTOR_HOPS = 16

/** semanticType values that carry a directional arrowhead. */
export const DIRECTED_TYPES = new Set([
  'mounts', 'fastened', 'aligned', 'contains', 'references', 'represents',
])

/** Node dot radius. */
export const NODE_R = 4.5
/** Label font size, px. */
export const LABEL_SIZE = 11
/** Lines a label may wrap onto (word-wise) before it is cut with an ellipsis. */
export const LABEL_LINES = 3
/** Baseline-to-baseline distance of a wrapped label. */
export const LABEL_LINE_H = 13
/** First baseline below the dot, for a label under its dot. */
export const LABEL_DY = 17
/** Room for a label under its dot, and beside its dot in a list inside a branch. */
export const UNDER_W = 64
export const BESIDE_W = 84

const MARGIN = 6          // around the content
const GAP = 5             // between two things side by side, beyond the estimate's own slack
const MIN_W = 44          // a thing's own width, however short its name
const DROP = 9            // half of a tree line: label → bar, and bar → dot
const INDENT = 12         // rail → what hangs from it
export const BESIDE_DX = NODE_R + 4   // dot → label beside it
const TREE_GAP = 16       // between two rows of trees
const HALF_TOP = NODE_R + 4           // room above a dot
const LINK_BEND = 14

/**
 * @typedef {{name: string, type: string, parentId?: string|null, placeType?: string|null}} EntityInfo
 * @typedef {{id: string, sourceId: string, targetId: string,
 *            semanticType?: string|null, jointType?: string|null}} LinkInfo
 * @typedef {{label: string, type: string, parentId: string|null,
 *            parentKind: 'owner'|'fixed'|'support'|'belongs'|null, layer: number,
 *            x: number, y: number, beside: boolean, lines: string[],
 *            box: {x: number, y: number, w: number, h: number},
 *            linkId: string|null, entityId: string, frameId: string|null, fused: boolean}} LayoutNode
 * @typedef {{x1: number, y1: number, x2: number, y2: number, attached: boolean, support?: boolean, belongs?: boolean,
 *            linkId?: string|null}} Segment  `linkId`: the link this line stands for
 */

/**
 * Body-frame → host map: which entities disappear into which fused node.
 *
 * A body frame only fuses into a host that is present and is not itself a body
 * frame. An orphaned frame (host outside the given entity set) keeps its own
 * node rather than vanishing — dropping a node because its parent is missing
 * would silently lose an endpoint the graph still draws edges to (原則 #11).
 *
 * @param {Map<string, EntityInfo>} entityInfos
 * @returns {{fuseInto: Map<string, string>, frameOf: Map<string, string>}}
 */
function buildFusion(entityInfos) {
  const fuseInto = new Map()   // body frame id → host id
  const frameOf  = new Map()   // host id → body frame id
  for (const [id, info] of entityInfos) {
    if (!isOriginFrame(info)) continue
    const hostId = info.parentId ?? null
    if (hostId == null || !entityInfos.has(hostId)) continue
    if (isOriginFrame(entityInfos.get(hostId))) continue
    fuseInto.set(id, hostId)
    // Cardinality N (two body frames under one host) is illegal and unreachable
    // by any code path, but reachable in a corrupted scene: both fuse into the
    // same node and the first one wins the host's `frameId`. Collapsing beats
    // rendering a duplicate identity row.
    if (!frameOf.has(hostId)) frameOf.set(hostId, id)
  }
  return { fuseInto, frameOf }
}

/**
 * Deterministic top-down tree layout (ADR-167).
 *
 * Identical input yields identical output — no force simulation, no random seed, no
 * carry-over from the previous call, and no dependence on the iteration order of the
 * inputs (every comparator ends in a total order on ids — ADR-048's core promise).
 *
 * @param {Map<string, EntityInfo>|null|undefined} entityInfos every scene entity
 * @param {Iterable<LinkInfo>|null|undefined} links the SpatialLinks
 * @param {{supports?: Iterable<{subject: string, of: string}>,
 *          contested?: Iterable<{a: string, b: string}>}|null} [held] what stands
 *        on what, and the pairs a declaration says otherwise about, by scene id. Omitted = none.
 * @param {{width?: number, touch?: boolean}} [room] the width the picture may take, and
 *        whether a finger presses its rows
 * @returns {{nodes: Map<string, LayoutNode>,
 *            edges: Map<string, {source:string, target:string, semanticType:string|null,
 *                                kind:'link'|'support'|'contested', tree:boolean,
 *                                directed:boolean, kinematic:boolean,
 *                                cx:number|null, cy:number|null}>,
 *            segments: Segment[], nodeIdByEntity: Map<string, string>,
 *            depth: number, contentW: number, contentH: number}}
 */
export function computeLayout(entityInfos, links, held = null, { width = 240, touch = false } = {}) {
  const infos = entityInfos instanceof Map ? entityInfos : new Map()
  const linkList = [...(links ?? [])]
  const supportList = [...(held?.supports ?? [])]
  const contestedList = [...(held?.contested ?? [])]

  const empty = {
    nodes: new Map(), edges: new Map(), segments: [], nodeIdByEntity: new Map(), depth: 0,
    contentW: 0, contentH: 0,
  }

  const { fuseInto, frameOf } = buildFusion(infos)
  const resolve = (id) => fuseInto.get(id) ?? id

  /** Parent in the FUSED graph: a user CF's body-frame parent resolves to the host. */
  const parentOf = (nodeId) => {
    const pid = infos.get(nodeId)?.parentId ?? null
    if (pid == null) return null
    const r = resolve(pid)
    return (r === nodeId || !infos.has(r)) ? null : r
  }

  // ── Which entities appear ───────────────────────────────────────────────────
  // Link endpoints, plus their ancestors so a linked CF is anchored under its
  // root node even when that root carries no link of its own.
  const seeds = []
  const pairs = [
    ...linkList.map(l => [l.sourceId, l.targetId]),
    ...supportList.map(s => [s.subject, s.of]),
    ...contestedList.map(c => [c.a, c.b]),
  ]
  for (const pair of pairs) {
    for (const endpoint of pair) {
      const id = resolve(endpoint)
      if (infos.has(id)) seeds.push(id)
    }
  }
  // What is part of another thing has that thing for a partner, linked or not (ADR-207 D3, 2026-12-30).
  for (const id of infos.keys()) if (!fuseInto.has(id) && parentOf(id) != null) seeds.push(id)
  const includedIds = new Set()
  for (const seed of seeds) {
    let cur = seed
    for (let hop = 0; hop < MAX_ANCESTOR_HOPS && cur != null; hop++) {
      if (includedIds.has(cur)) break
      includedIds.add(cur)
      cur = parentOf(cur)
    }
  }
  if (includedIds.size === 0) return empty

  /** @type {Map<string, LayoutNode>} */
  const nodes = new Map()
  const nodeIdByEntity = new Map()
  for (const id of includedIds) {
    const info = infos.get(id)
    const frameId = frameOf.get(id) ?? null
    nodes.set(id, {
      label:    info.name,
      type:     info.type,
      parentId: parentOf(id),
      parentKind: null,     // set below, once every node exists
      linkId:   null,       // the fixed link it hangs by, if any
      layer:    0,
      x:        0,
      y:        0,
      beside:   false,      // the label is beside the dot (a list) or under it
      lines:    [],
      box:      { x: 0, y: 0, w: 0, h: 0 },   // what takes the press
      entityId: id,        // click target — the Solid, never the locked body frame
      frameId,             // TF identity of a fused node
      fused:    frameId != null,
    })
    nodeIdByEntity.set(id, id)
  }
  // Both members of a fused pair light the same node from a 3D selection.
  for (const [frameId, hostId] of fuseInto) {
    if (nodes.has(hostId)) nodeIdByEntity.set(frameId, hostId)
  }

  // ── Edges (endpoints resolved through the fusion) ──────────────────────────
  const edges = new Map()
  for (const link of linkList) {
    const source = resolve(link.sourceId)
    const target = resolve(link.targetId)
    if (!nodes.has(source) || !nodes.has(target)) continue
    // A link between a Solid and its own body frame collapses to a self-loop.
    // It carried no information before the fusion either (the pair is rigid).
    if (source === target) continue
    edges.set(link.id, {
      source,
      target,
      semanticType: link.semanticType ?? 'connects',
      kind:         'link',
      tree:         false,
      directed:     DIRECTED_TYPES.has(link.semanticType) || link.jointType != null,
      // Kinematic links (a real URDF joint) read heavier than topological ones.
      kinematic:    link.jointType != null,
      jointType:    link.jointType ?? null,
      cx: null, cy: null,
    })
  }

  // ── Attachments (ADR-168 S3): owner, then fixed, then support ──────────────
  for (const nd of nodes.values()) nd.parentKind = nd.parentId != null ? 'owner' : null
  /** The owner-forest root of a node, or null inside a `parentId` cycle. */
  const ownerRoot = (id) => {
    let cur = id
    for (let hop = 0; hop <= MAX_ANCESTOR_HOPS; hop++) {
      const pid = nodes.get(cur).parentId
      if (pid == null || !nodes.has(pid)) return cur
      cur = pid
    }
    return null
  }
  const kinematicLinks = [...edges.values()]
    .filter(e => e.kinematic)
    .map(e => ({ a: e.source, b: e.target, jointType: e.jointType }))
  const candidates = []
  for (const [edgeId, e] of edges) {
    const m = mobilityBetween(kinematicLinks, e.source, e.target)
    if (m.kind !== MOBILITY.DECLARED || m.jointType !== 'fixed' || e.jointType !== 'fixed') continue
    candidates.push({ rank: 0, child: ownerRoot(e.source), parent: e.target, edgeId, from: e.source })
  }
  for (const [edgeId, e] of edges) {
    if (e.semanticType !== 'contains' || !isZonePlaceType(infos.get(e.source).placeType) || nodes.get(e.target).parentKind === 'owner') continue
    candidates.push({ rank: 2, child: e.target, parent: e.source, edgeId, from: e.target })
  }
  const supportEdges = new Map()
  for (const s of supportList) {
    const subject = resolve(s.subject), of = resolve(s.of)
    if (!nodes.has(subject) || !nodes.has(of) || subject === of) continue
    const edgeId = `support:${subject}\u2192${of}`
    if (supportEdges.has(edgeId)) continue
    supportEdges.set(edgeId, { subject, of })
    candidates.push({ rank: 1, child: ownerRoot(subject), parent: of, edgeId, from: subject })
  }
  const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0)
  candidates.sort((a, b) => (a.rank - b.rank) || cmp(a.edgeId, b.edgeId))
  /** Does `ancestor` sit on the attachment chain above `id`? */
  const reaches = (id, ancestor) => {
    let cur = id
    for (let hop = 0; hop <= nodes.size && cur != null; hop++) {
      if (cur === ancestor) return true
      cur = nodes.get(cur).parentId
    }
    return false
  }
  const supportArcs = []
  for (const c of candidates) {
    const won = c.child != null && nodes.get(c.child).parentId == null && !reaches(c.parent, c.child)
    if (won) {
      const nd = nodes.get(c.child)
      nd.parentId = c.parent
      nd.parentKind = /** @type {const} */ (['fixed', 'support', 'belongs'])[c.rank]
      if (c.rank !== 1) { edges.get(c.edgeId).tree = true; nd.linkId = c.edgeId }
    } else if (c.rank === 1 && !reaches(c.from, c.parent)) {   // already hangs from it: no second line
      supportArcs.push(c)
    } else if (c.rank === 2 && reaches(c.from, c.parent)) {
      edges.delete(c.edgeId)
    }
  }
  const declaredArc = (source, target, kind) => ({
    source, target, semanticType: null, kind, tree: false,
    directed: false, kinematic: false, jointType: null,
    cx: null, cy: null,
  })
  for (const c of supportArcs) edges.set(c.edgeId, declaredArc(c.from, c.parent, 'support'))
  for (const p of contestedList) {
    const a = resolve(p.a), b = resolve(p.b)
    if (!nodes.has(a) || !nodes.has(b) || a === b) continue
    edges.set(`contested:${a}\u2194${b}`, declaredArc(a, b, 'contested'))
  }
  // Nothing declared at all (原則 #31: 0 is a stated result).
  const attached = [...nodes.values()].some(nd => nd.parentKind != null)
  if (edges.size === 0 && !attached) return empty
  for (const e of edges.values()) delete e.jointType
  // Canonical edge order — the z-stacking of two crossing links. The caller's list is
  // ordered by scene mutation history.
  const orderedEdges = new Map([...edges].sort(([ia, a], [ib, b]) =>
    (a.source < b.source ? -1 : a.source > b.source ? 1 : 0) ||
    (a.target < b.target ? -1 : a.target > b.target ? 1 : 0) ||
    (ia < ib ? -1 : ia > ib ? 1 : 0)))

  const ids = [...nodes.keys()]

  // ── Tree order: children by (name, id), roots likewise ────────────────────
  const byNameId = (a, b) => {
    const na = nodes.get(a).label, nb = nodes.get(b).label
    return na < nb ? -1 : na > nb ? 1 : a < b ? -1 : a > b ? 1 : 0
  }
  const childrenOf = new Map(ids.map(id => [id, []]))
  const roots = []
  for (const id of ids) {
    const pid = nodes.get(id).parentId
    if (pid != null && nodes.has(pid)) childrenOf.get(pid).push(id)
    else roots.push(id)
  }
  roots.sort(byNameId)
  // A thing's own parts first, then what hangs from it: the two never share a wrapped row.
  const partFirst = (id) => Number(isAttached(nodes.get(id)))
  for (const list of childrenOf.values()) list.sort((a, b) => partFirst(a) - partFirst(b) || byNameId(a, b))

  // The tree as it is walked. A cycle in `parentId` leaves its members unreached from any
  // root; they are walked as roots of their own rather than dropped (原則 #11).
  /** @type {Map<string, string[]>} */
  const kidsOf = new Map()
  let maxLayer = 0
  const walk = (id, layer) => {
    kidsOf.set(id, [])
    nodes.get(id).layer = layer
    maxLayer = Math.max(maxLayer, layer)
    if (layer >= MAX_ANCESTOR_HOPS) return
    for (const kid of childrenOf.get(id)) {
      if (kidsOf.has(kid)) continue
      kidsOf.get(id).push(kid)
      walk(kid, layer + 1)
    }
  }
  const tops = [...roots]
  for (const root of roots) walk(root, 0)
  for (const id of [...ids].sort(byNameId)) if (!kidsOf.has(id)) { tops.push(id); walk(id, 0) }

  const avail = Math.max(MIN_W, width - 2 * MARGIN)
  const segments = []
  let rowX = 0, rowY = 0, rowH = 0, contentRight = 0
  for (const top of tops) {
    const block = fitTree(top, { nodes, kidsOf, avail, touch })
    if (rowX > 0 && (block.railed || rowX + block.w > avail)) { rowX = 0; rowY += rowH + TREE_GAP; rowH = 0 }
    const at = { x: MARGIN + rowX, y: MARGIN + rowY }
    for (const it of block.items) {
      const nd = nodes.get(it.id)
      Object.assign(nd, { x: at.x + it.x, y: at.y + it.y, beside: it.beside, lines: it.lines,
        box: { ...it.box, x: at.x + it.box.x, y: at.y + it.box.y } })
    }
    for (const g of block.segs) segments.push({ ...g, x1: at.x + g.x1, x2: at.x + g.x2, y1: at.y + g.y1, y2: at.y + g.y2 })
    rowX += block.w
    rowH = Math.max(rowH, block.h)
    contentRight = Math.max(contentRight, rowX)
  }
  const contentW = contentRight + 2 * MARGIN
  let contentH = rowY + rowH + 2 * MARGIN

  // ── Links, bowed off the straight line so they do not lie on the tree ──────
  const perPair = new Map()
  let apexTop = MARGIN
  for (const e of orderedEdges.values()) {
    if (e.tree) continue                    // drawn as the tree's line, not as a bow
    const u = nodes.get(e.source), v = nodes.get(e.target)
    const pair = [e.source, e.target].sort().join('\u0001')
    const nth = perPair.get(pair) ?? 0
    perPair.set(pair, nth + 1)
    const dx = v.x - u.x, dy = v.y - u.y
    const len = Math.hypot(dx, dy) || 1
    const upright = Math.abs(dy) > Math.abs(dx)
    // An upright link goes round the label under its upper end.
    const round = upright ? (dy > 0 ? u : v).box.w / 2 : 0
    const bend = Math.max(round, Math.min(36, Math.max(LINK_BEND, len * 0.2))) + nth * 9
    let nx = -dy / len, ny = dx / len
    const flip = !upright ? ny > 0 : (nx > 0) !== ((u.x + v.x) / 2 < contentW / 2)
    if (flip) { nx = -nx; ny = -ny }
    // The bow's apex is half way to its control point; it stays inside the content.
    const mx = (u.x + v.x) / 2, my = (u.y + v.y) / 2
    const apexX = Math.min(contentW - 3, Math.max(3, mx + nx * bend))
    e.cx = mx + 2 * (apexX - mx)
    e.cy = my + 2 * ny * bend
    apexTop = Math.min(apexTop, my + ny * bend)
  }
  const drop = MARGIN - apexTop             // headroom only for a bow that needs it
  if (drop > 0) {
    for (const nd of nodes.values()) { nd.y += drop; nd.box.y += drop }
    for (const g of segments) { g.y1 += drop; g.y2 += drop }
    for (const e of orderedEdges.values()) if (e.cy != null) e.cy += drop
    contentH += drop
  }

  // Reading order of the picture: from top to bottom, then left to right.
  const order = [...ids].sort((a, b) => {
    const na = nodes.get(a), nb = nodes.get(b)
    return (na.y - nb.y) || (na.x - nb.x) || (a < b ? -1 : a > b ? 1 : 0)
  })
  return {
    nodes: new Map(order.map(id => [id, nodes.get(id)])),
    edges: orderedEdges, segments, nodeIdByEntity,
    depth: maxLayer + 1, contentW, contentH,
  }
}

/** Does a thing hang by a relation, rather than by its owner? */
const isAttached = (nd) => nd.parentKind != null && nd.parentKind !== 'owner'

/**
 * One tree, folded to `avail`. Coordinates are the block's own, `x` its top's.
 * `railed`: its rail runs just left of it.
 * @returns {{w: number, h: number, x: number, items: object[], segs: Segment[], railed?: boolean}}
 */
function fitTree(top, { nodes, kidsOf, avail, touch }) {
  const rowH = touch ? 40 : 24
  /** Forks whose leaves go down a rail. */
  const listed = new Set()
  /** The top, and down from it as long as there is only one: nothing stands to the left of these. */
  const flush = new Set([top])
  for (let id = top; kidsOf.get(id).length === 1;) flush.add(id = kidsOf.get(id)[0])
  const attached = (id) => isAttached(nodes.get(id))
  /** The look of a line that leads to all of these. */
  const leadsTo = (ids) => ({
    attached: ids.every(attached), support: ids.every(id => nodes.get(id).parentKind === 'support'), belongs: ids.every(id => nodes.get(id).parentKind === 'belongs'),
  })

  /** A thing with its label under the dot, at the block's top; `h` ends below the label. */
  const under = (id) => {
    const lines = labelLines(nodes.get(id).label, UNDER_W)
    const w = Math.max(MIN_W, ...lines.map(estimateTextWidth)) + GAP
    const h = HALF_TOP + LABEL_DY + (lines.length - 1) * LABEL_LINE_H + 5
    return { w, h, x: w / 2, items: [{ id, x: w / 2, y: HALF_TOP, beside: false, lines, box: { x: 1, y: 0, w: w - 2, h } }], segs: [] }
  }
  const moved = (block, dx, dy) => ({
    ...block, x: block.x + dx,
    items: block.items.map(it => ({ ...it, x: it.x + dx, y: it.y + dy, box: { ...it.box, x: it.box.x + dx, y: it.box.y + dy } })),
    segs: block.segs.map(g => ({ ...g, x1: g.x1 + dx, x2: g.x2 + dx, y1: g.y1 + dy, y2: g.y2 + dy })),
  })

  const list = (id) => {
    const head = under(id), kids = kidsOf.get(id)
    const railX = NODE_R + 2, dotX = railX + INDENT
    const room = id === top ? Math.max(UNDER_W, avail - dotX - BESIDE_DX - GAP) : BESIDE_W
    const all = leadsTo(kids)
    const items = [...head.items], barY = head.h + DROP
    const segs = [{ x1: head.x, y1: head.h, x2: head.x, y2: barY, ...all }, { x1: head.x, y1: barY, x2: railX, y2: barY, ...all }]
    let y = barY, w = head.w, railEnd = barY
    for (const kid of kids) {
      const lines = labelLines(nodes.get(kid).label, room)
      const h = rowH + (lines.length - 1) * LABEL_LINE_H
      const lineW = Math.max(...lines.map(estimateTextWidth))
      railEnd = y + h / 2
      items.push({ id: kid, x: dotX, y: railEnd, beside: true, lines, box: { x: dotX - NODE_R - 3, y, w: NODE_R + 3 + BESIDE_DX + lineW + 3, h } })
      segs.push({ x1: railX, y1: railEnd, x2: dotX - NODE_R - 1, y2: railEnd, ...leadsTo([kid]), linkId: nodes.get(kid).linkId })
      w = Math.max(w, dotX + BESIDE_DX + lineW + GAP)
      y += h
    }
    segs.push({ x1: railX, y1: barY, x2: railX, y2: railEnd, ...all })
    return { w, h: y, x: head.x, items, segs }
  }

  /** The tree under `id`, no wider than `budget` where wrapping can do it. */
  const memo = new Map()
  const branch = (id, budget) => {
    const key = `${id}\u0001${budget}`
    if (!memo.has(key)) memo.set(key, build(id, budget))
    return memo.get(key)
  }
  const build = (id, budget) => {
    const kids = kidsOf.get(id)
    if (kids.length === 0) return under(id)
    if (listed.has(id)) return list(id)
    // A flush one's rail runs in the margin, so that folding it costs no width; a branch's takes its own.
    const indent = flush.has(id) ? 0 : INDENT
    const total = (blocks) => blocks.reduce((sum, b) => sum + b.w, 0)
    let blocks = kids.map(k => branch(k, budget))
    const wraps = kids.length > 1 && total(blocks) > budget
    if (wraps) blocks = kids.map(k => branch(k, budget - indent))

    /** @type {number[][]} indexes into `kids`, row by row */
    const rows = [[]]
    let used = 0
    blocks.forEach((b, i) => {
      const newKind = i > 0 && attached(kids[i]) !== attached(kids[i - 1])
      if (wraps && used > 0 && (newKind || used + b.w > budget - indent)) { rows.push([]); used = 0 }
      rows[rows.length - 1].push(i)
      used += b.w
    })

    const head = under(id)
    /** What the rows from `r` on hold. */
    const rowsFrom = (r) => rows.slice(r).flat().map(i => kids[i])
    const left = wraps ? indent : 0
    const railX = flush.has(id) ? -3 : 3
    const lay = rows.map(row => {
      let x = left
      return row.map(i => { const at = x; x += blocks[i].w; return at })
    })
    const mid = (lay[0][0] + blocks[rows[0][0]].x + lay[0][rows[0].length - 1] + blocks[rows[0][rows[0].length - 1]].x) / 2
    const shift = Math.max(0, head.x - mid)
    const x = mid + shift
    const own = moved(head, x - head.x, 0)
    const items = [...own.items], segs = []
    let y = head.h, w = x + head.w / 2
    rows.forEach((row, r) => {
      const barY = y + DROP
      const xs = row.map((i, n) => lay[r][n] + blocks[i].x + shift)
      const here = leadsTo(row.map(i => kids[i]))
      // The first row's bar starts at the stem, a later one's at the rail; the rail leaves the first bar on its left.
      const from = r === 0 ? Math.min(x, xs[0]) : railX, to = Math.max(r === 0 ? x : 0, xs[xs.length - 1])
      if (r === 0) segs.push({ x1: x, y1: y, x2: x, y2: barY, ...leadsTo(kids) })
      if (r === 0 && rows.length > 1) segs.push({ x1: railX, y1: barY, x2: from, y2: barY, ...leadsTo(rowsFrom(1)) })
      if (to > from) segs.push({ x1: from, y1: barY, x2: to, y2: barY, ...here })
      const kidY = barY + DROP + 1 + NODE_R - HALF_TOP
      let bottom = 0
      row.forEach((i, n) => {
        const b = moved(blocks[i], lay[r][n] + shift, kidY)
        segs.push({ x1: b.x, y1: barY, x2: b.x, y2: barY + DROP, ...leadsTo([kids[i]]), linkId: nodes.get(kids[i]).linkId })
        items.push(...b.items); segs.push(...b.segs)
        bottom = Math.max(bottom, kidY + b.h)
        w = Math.max(w, lay[r][n] + shift + b.w)
      })
      if (r < rows.length - 1) segs.push({ x1: railX, y1: barY, x2: railX, y2: bottom + DROP, ...leadsTo(rowsFrom(r + 1)) })
      y = bottom
    })
    return { w, h: y, x, items, segs, railed: rows.length > 1 || (flush.has(id) && blocks[0].railed) }
  }

  const natural = () => { memo.clear(); return branch(top, Infinity).w }
  /** @type {string[]} */
  const leafForks = []
  const collect = (id) => {
    const kids = kidsOf.get(id)
    kids.forEach(collect)
    if (kids.length > 1 && kids.every(k => kidsOf.get(k).length === 0)) leafForks.push(id)
  }
  collect(top)
  leafForks.sort((a, b) => nodes.get(b).layer - nodes.get(a).layer)   // stable: siblings keep their order
  let w = natural()
  for (const id of leafForks) {
    if (w <= avail) break
    listed.add(id)
    const folded = natural()
    if (folded < w) w = folded
    else listed.delete(id)
  }
  memo.clear()
  return branch(top, avail)
}

/**
 * Approximate rendered width of a label at `LABEL_SIZE`. CJK glyphs are
 * full-width (≈ the font size); Latin/ASCII ≈ 0.52×. An estimate on purpose:
 * the layout is pure and measures nothing.
 * @param {string} str
 * @returns {number} px
 */
export function estimateTextWidth(str) {
  let w = 0
  for (const ch of str) w += ch.charCodeAt(0) > 0xff ? LABEL_SIZE : LABEL_SIZE * 0.52
  return w
}

/**
 * A label broken into at most `LABEL_LINES` lines of at most `maxW` px. Words
 * are kept whole when they fit; a word wider than a line, or text left over
 * after the last line, is truncated with one ellipsis. Truncation is the ONLY
 * loss a label suffers — the width is a constant, so a busier scene widens the
 * tree instead (ADR-167 G1).
 * @param {string} label
 * @param {number} maxW
 * @returns {string[]} 1..LABEL_LINES lines
 */
export function labelLines(label, maxW) {
  const cut = (str) => {
    if (estimateTextWidth(str) <= maxW) return str
    const ellipsisW = estimateTextWidth('…')
    let out = '', w = 0
    for (const ch of str) {
      const cw = estimateTextWidth(ch)
      if (w + cw + ellipsisW > maxW) break
      out += ch
      w += cw
    }
    return out + '…'
  }
  const words = String(label ?? '').split(/\s+/).filter(Boolean)
  if (words.length === 0) return ['']
  const lines = []
  let line = ''
  for (let i = 0; i < words.length; i++) {
    const next = line ? `${line} ${words[i]}` : words[i]
    if (estimateTextWidth(next) <= maxW) { line = next; continue }
    if (line) lines.push(line)
    line = words[i]
    if (lines.length === LABEL_LINES - 1) {
      // Last line: everything left, truncated as one run.
      lines.push(cut(words.slice(i).join(' ')))
      return lines
    }
  }
  lines.push(cut(line))
  return lines
}

/**
 * SVG path of one drawn cotree arc: a quadratic bow through the layout's control
 * point, trimmed at both ends so it meets each dot's rim — the arrowhead of a
 * directed edge lands ON the target dot instead of under it.
 *
 * @param {{cx:number, cy:number}} edge a drawn edge from `computeLayout`
 * @param {{x:number, y:number}} u source node
 * @param {{x:number, y:number}} v target node
 * @returns {string}
 */
export function arcPath(edge, u, v) {
  const trim = (p, toward, by) => {
    const dx = toward.x - p.x, dy = toward.y - p.y
    const len = Math.hypot(dx, dy) || 1
    return { x: p.x + (dx / len) * by, y: p.y + (dy / len) * by }
  }
  const c = { x: edge.cx, y: edge.cy }
  const a = trim(u, c, NODE_R + 1)
  const b = trim(v, c, NODE_R + 1.5)
  const r = (n) => Math.round(n * 100) / 100
  return `M ${r(a.x)} ${r(a.y)} Q ${r(c.x)} ${r(c.y)} ${r(b.x)} ${r(b.y)}`
}
