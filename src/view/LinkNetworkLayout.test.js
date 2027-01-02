import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  computeLayout, arcPath, labelLines, estimateTextWidth, LABEL_LINES, UNDER_W, NODE_R,
} from './LinkNetworkLayout.js'
import { ORIGIN_FRAME_NAME } from '../domain/originFrame.js'

/**
 * Where the rules of the left panel's Graph are asked (CLAUDE.md「After fixing a bug」Q3).
 *
 *  1. A child renders below its parent (ADR-094 / 167), whatever is folded.
 *  2. Same scene, same pixels, whatever order the inputs arrive in (ADR-048).
 *  3. Cardinality (原則 #31): 0 is a stated result; folding and wrapping exist only at N.
 *  4. The picture is no wider than the panel, and no two things cover each other
 *     (ADR-205 D5). Crowding grows the height; a label is never shrunk (ADR-095 G1).
 */

// ── Fixtures ────────────────────────────────────────────────────────────────

/** A Solid + its auto body frame + optional user CFs, in controller shape. */
function solidWithFrames(infos, { id, name, userFrames = [] }) {
  infos.set(id, { name, type: 'cuboid', parentId: null })
  const originId = `${id}_origin`
  infos.set(originId, { name: ORIGIN_FRAME_NAME, type: 'frame', parentId: id })
  for (const cf of userFrames) {
    infos.set(cf.id, { name: cf.name, type: 'frame', parentId: cf.parentId ?? originId })
  }
  return originId
}

function link(id, sourceId, targetId, extra = {}) {
  return { id, sourceId, targetId, semanticType: 'mounts', jointType: null, ...extra }
}

/** Two Solids, each with a user CF under its body frame, linked CF→CF. */
function twoSolidScene() {
  const infos = new Map()
  const oA = solidWithFrames(infos, {
    id: 'solidA', name: 'Base', userFrames: [{ id: 'cfA', name: 'MountA' }],
  })
  const oB = solidWithFrames(infos, {
    id: 'solidB', name: 'Arm', userFrames: [{ id: 'cfB', name: 'MountB' }],
  })
  return { infos, originA: oA, originB: oB, links: [link('l1', 'cfA', 'cfB')] }
}

/** N Solids, each linked to the next — the cardinality that hides row defects. */
function nSolidScene(n) {
  const infos = new Map()
  const links = []
  for (let i = 0; i < n; i++) {
    solidWithFrames(infos, {
      id: `solid${i}`, name: `Part${i}`, userFrames: [{ id: `cf${i}`, name: `Face${i}` }],
    })
    if (i > 0) links.push(link(`l${i}`, `cf${i - 1}`, `cf${i}`))
  }
  return { infos, links }
}

/** A CF chain `depth` levels below one Solid — the scene that grows the tree downward. */
function deepChainScene(depth) {
  const infos = new Map()
  const userFrames = []
  for (let i = 1; i <= depth; i++) {
    userFrames.push({ id: `cf${i}`, name: `Lv${i}`, parentId: i === 1 ? undefined : `cf${i - 1}` })
  }
  solidWithFrames(infos, { id: 'solidA', name: 'Base', userFrames })
  return { infos, links: [link('l1', 'solidA', `cf${depth}`)] }
}

/**
 * One Solid with k sibling CFs linked consecutively. Adjacent column intervals
 * always alternate between two lanes, so this varies the SIBLING count while
 * holding lane usage fixed.
 */
function siblingChainScene(k) {
  const infos = new Map()
  const names = 'ABCDEFGHIJ'.split('').slice(0, k)
  solidWithFrames(infos, {
    id: 'solidA', name: 'Base', userFrames: names.map(n => ({ id: `cf${n}`, name: n })),
  })
  const links = names.slice(1).map((n, i) => link(`e${i}`, `cf${names[i]}`, `cf${n}`))
  return { infos, links }
}

// ── 1. TF invariants — a child renders below its parent ────────────────────

test('every non-root node sits strictly below its TF parent', () => {
  const { infos, links } = nSolidScene(4)
  const { nodes } = computeLayout(infos, links)

  let checked = 0
  for (const [, nd] of nodes) {
    if (nd.parentId == null) continue
    const parent = nodes.get(nd.parentId)
    assert.ok(parent, 'a node\'s parent must itself be a node')
    assert.equal(nd.layer, parent.layer + 1)
    assert.ok(nd.y > parent.y, `${nd.label} must render below ${parent.label}`)
    checked++
  }
  assert.ok(checked > 0, 'fixture must actually contain child nodes')
})

test('tree edges lead every node to exactly one root', () => {
  const { infos, links } = nSolidScene(3)
  const { nodes } = computeLayout(infos, links)

  const roots = new Set()
  for (const [id] of nodes) {
    let cur = id
    for (let hop = 0; hop <= nodes.size; hop++) {
      const pid = nodes.get(cur).parentId
      if (pid == null) break
      cur = pid
      assert.ok(nodes.has(cur), 'tree walk must stay inside the graph (no cycles, no dangling)')
    }
    assert.equal(nodes.get(cur).parentId, null)
    roots.add(cur)
  }
  // One root per Solid — the fused node IS that Solid's body frame.
  assert.equal(roots.size, 3)
  for (const rootId of roots) assert.equal(nodes.get(rootId).layer, 0)
})

test('the graph contains no entity that is not a coordinate frame position', () => {
  // Every node either fuses a Solid with its body frame, or is a frame/annotation
  // root that has no body frame. No node stands for a Solid *alongside* its frame,
  // which is the category error that made the depth axis meaningless (ADR-094 D1).
  const { infos, links, originA, originB } = twoSolidScene()
  const { nodes } = computeLayout(infos, links)

  assert.ok(!nodes.has(originA))
  assert.ok(!nodes.has(originB))
  assert.deepEqual([...nodes.keys()].sort(), ['cfA', 'cfB', 'solidA', 'solidB'])
  for (const id of ['solidA', 'solidB']) assert.equal(nodes.get(id).fused, true)
})

// ── 2. Fusion invariants ────────────────────────────────────────────────────

test('the fused node carries the Solid name and the body frame identity', () => {
  const { infos, links, originA } = twoSolidScene()
  const { nodes } = computeLayout(infos, links)

  const fused = nodes.get('solidA')
  assert.equal(fused.label, 'Base')          // not the body frame's fixed name
  assert.equal(fused.frameId, originA)       // TF identity: the body frame
  assert.equal(fused.entityId, 'solidA')     // click target: the Solid (frame is locked)
})

test('a link to the Solid and a link to its body frame resolve to one node', () => {
  const { infos, originA, originB } = twoSolidScene()
  const { nodes, edges } = computeLayout(infos, [
    link('viaSolid', 'solidA', 'solidB'),
    link('viaFrame', originA, originB),
  ])

  const drawn = [...edges.values()]
  assert.equal(drawn.length, 2)
  for (const e of drawn) {
    assert.equal(e.source, 'solidA')
    assert.equal(e.target, 'solidB')
  }
  assert.ok(nodes.has('solidA') && nodes.has('solidB'))
})

test('either member of a fused pair highlights the same node', () => {
  const { infos, links, originA } = twoSolidScene()
  const { nodeIdByEntity } = computeLayout(infos, links)

  assert.equal(nodeIdByEntity.get('solidA'), 'solidA')
  assert.equal(nodeIdByEntity.get(originA), 'solidA')
})

test('a Solid→body-frame link collapses instead of drawing a self-loop', () => {
  const { infos, originA } = twoSolidScene()
  const { edges } = computeLayout(infos, [
    link('selfish', 'solidA', originA),
    link('real', 'solidA', 'solidB'),
  ])
  assert.deepEqual([...edges.keys()], ['real'])
})

test('the body-frame tier is gone: user CFs sit one level below the Solid', () => {
  // ADR-094 D2 — the tier of identical body-frame labels alone pushed the depth
  // to 3. That win is kept: depth reads 2, and the child is LOWER (ADR-167),
  // directly under its parent.
  const { infos, links } = twoSolidScene()
  const { nodes, depth } = computeLayout(infos, links)

  assert.equal(depth, 2)
  assert.equal(nodes.get('solidA').layer, 0)
  assert.equal(nodes.get('cfA').layer, 1)
  assert.equal(nodes.get('cfA').x, nodes.get('solidA').x, 'an only child sits straight under its parent')
})

test('a CF under a user CF reaches three levels', () => {
  const infos = new Map()
  solidWithFrames(infos, {
    id: 'solidA', name: 'Base',
    userFrames: [{ id: 'cf1', name: 'Mount' }, { id: 'cf2', name: 'Tip', parentId: 'cf1' }],
  })
  solidWithFrames(infos, { id: 'solidB', name: 'Arm' })
  const { nodes, depth } = computeLayout(infos, [link('l1', 'cf2', 'solidB')])

  assert.equal(depth, 3)
  assert.equal(nodes.size, 4)
  assert.equal(nodes.get('cf2').layer, 2)
})

test('roots without a body frame stay plain nodes at depth 0', () => {
  const infos = new Map()
  solidWithFrames(infos, { id: 'solidA', name: 'Base' })
  infos.set('pt1', { name: 'Station', type: 'annot-point', parentId: null })
  const { nodes } = computeLayout(infos, [link('l1', 'pt1', 'solidA')])

  assert.equal(nodes.get('pt1').fused, false)
  assert.equal(nodes.get('pt1').frameId, null)
  assert.equal(nodes.get('pt1').layer, 0)
})

test('an orphaned body frame keeps its own node rather than vanishing', () => {
  // Corrupted scene: the host is not in the entity set. Dropping the node would
  // silently lose an endpoint the graph still draws an edge to (原則 #11).
  const infos = new Map()
  infos.set('lost', { name: ORIGIN_FRAME_NAME, type: 'frame', parentId: 'gone' })
  infos.set('pt1', { name: 'Station', type: 'annot-point', parentId: null })
  const { nodes, edges } = computeLayout(infos, [link('l1', 'lost', 'pt1')])

  assert.ok(nodes.has('lost'))
  assert.equal(nodes.get('lost').layer, 0)
  assert.equal(edges.size, 1)
})

test('a parentId cycle still places every member — as roots, never dropped', () => {
  const infos = new Map()
  infos.set('a', { name: 'A', type: 'frame', parentId: 'b' })
  infos.set('b', { name: 'B', type: 'frame', parentId: 'a' })
  infos.set('pt', { name: 'P', type: 'annot-point', parentId: null })
  const { nodes, depth } = computeLayout(infos, [link('l1', 'a', 'pt')])

  assert.ok(nodes.has('a') && nodes.has('b') && nodes.has('pt'))
  assert.ok(depth <= 2, `a cycle must not grow the tree downward (depth ${depth})`)
  for (const [, nd] of nodes) assert.ok(Number.isFinite(nd.x) && Number.isFinite(nd.y))
})

// ── 3. Cardinality: 0 / 1 / N (原則 #31) ────────────────────────────────────

test('0 links — an empty result, not an empty canvas', () => {
  const infos = new Map()
  solidWithFrames(infos, { id: 'solidA', name: 'Base' })
  solidWithFrames(infos, { id: 'solidB', name: 'Arm' })
  const out = computeLayout(infos, [])

  assert.equal(out.nodes.size, 0)
  assert.equal(out.edges.size, 0)
  assert.equal(out.contentH, 0)      // the caller says so in words
})

test('0 links drawn reserve no headroom — an absent thing is not pre-allocated', () => {
  const { infos, links } = twoSolidScene()
  const top = (out) => Math.min(...[...out.nodes.values()].map(nd => nd.box.y))
  // A support alone draws no bow; the same pair linked draws one over the top row.
  const bare = top(computeLayout(infos, [], { supports: [{ subject: 'solidA', of: 'solidB' }] }))
  const bowed = top(computeLayout(infos, [link('l', 'solidA', 'solidB')]))
  assert.ok(bare < bowed, `${bare} / ${bowed}`)
  assert.equal(links.length, 1)
})

test('0 links, but a thing with a part of its own — the two are drawn, and only they', () => {
  const infos = new Map()
  solidWithFrames(infos, { id: 'solidA', name: 'Base', userFrames: [{ id: 'cfA', name: 'Mount' }] })
  solidWithFrames(infos, { id: 'solidB', name: 'Arm' })
  const { nodes } = computeLayout(infos, [])
  assert.deepEqual([...nodes.keys()].sort(), ['cfA', 'solidA'])
  assert.equal(nodes.get('cfA').parentKind, 'owner')
})

test('0 links because every endpoint is missing from the scene', () => {
  const infos = new Map()
  solidWithFrames(infos, { id: 'solidA', name: 'Base' })
  const out = computeLayout(infos, [link('ghost', 'deleted1', 'deleted2')])
  assert.equal(out.edges.size, 0)
  assert.equal(out.nodes.size, 0)
})

test('no entities at all — every accessor still answers', () => {
  const out = computeLayout(new Map(), [])
  assert.equal(out.nodes.size, 0)
  assert.equal(out.nodeIdByEntity.size, 0)
  assert.equal(out.contentW, 0)
})

test('missing inputs collapse to the empty result instead of throwing', () => {
  for (const out of [computeLayout(null, null), computeLayout(undefined, undefined)]) {
    assert.equal(out.nodes.size, 0)
    assert.deepEqual(out.segments, [])
  }
})

test('1 node pair — parent over child, both inside the content', () => {
  const infos = new Map()
  solidWithFrames(infos, { id: 'solidA', name: 'Base', userFrames: [{ id: 'cfA', name: 'Mount' }] })
  const { nodes, contentW, contentH } =
    computeLayout(infos, [link('l1', 'solidA', 'cfA')])

  assert.equal(nodes.size, 2)
  for (const [, nd] of nodes) {
    assert.ok(nd.x >= 0 && nd.x <= contentW, 'nodes stay inside the content')
    assert.ok(nd.y >= 0 && nd.y <= contentH, 'nodes stay inside the content')
  }
})

test('N Solids keep the fusion 1:1 — one node per Solid, none for its frame', () => {
  const N = 5
  const { infos, links } = nSolidScene(N)
  const { nodes } = computeLayout(infos, links)

  const fusedCount = [...nodes.values()].filter(nd => nd.fused).length
  assert.equal(fusedCount, N)
  assert.equal([...nodes.keys()].filter(id => id.endsWith('_origin')).length, 0)
  const labels = [...nodes.values()].filter(nd => nd.fused).map(nd => nd.label).sort()
  assert.deepEqual(labels, ['Part0', 'Part1', 'Part2', 'Part3', 'Part4'])
})

// ── 4. The picture fits the panel (ADR-205 D5) ──────────────────────────────

/** A bench with `n` branches on it, each a thing with `leaves` things of its own. */
function benchScene(n, leaves) {
  const infos = new Map([['bench', { name: 'Assembly bench', type: 'cuboid', parentId: null }]])
  const supports = []
  for (let i = 0; i < n; i++) {
    infos.set(`m${i}`, { name: `Machine unit ${i}`, type: 'cuboid', parentId: null })
    supports.push({ subject: `m${i}`, of: 'bench' })
    for (let j = 0; j < leaves; j++) {
      infos.set(`m${i}p${j}`, { name: `Part ${i}-${j}`, type: 'cuboid', parentId: null })
      supports.push({ subject: `m${i}p${j}`, of: `m${i}` })
    }
  }
  return { infos, links: [], held: { supports } }
}
const SCENES = {
  'nothing below': () => ({ ...twoSolidScene(), held: null }),
  '12 linked solids': () => ({ ...nSolidScene(12), held: null }),
  'a chain of 6': () => ({ ...deepChainScene(6), held: null }),
  '10 leaves on one thing': () => ({ ...siblingChainScene(10), held: null }),
  '3 branches of 3': () => benchScene(3, 3),
  '8 branches of 1': () => benchScene(8, 1),
  '6 branches of 4': () => benchScene(6, 4),
  'pick & place cell': () => compiledScene('layout_pick_place_cell.json'),
  'palletizing cell': () => compiledScene('layout_palletizing.json'),
  'conveyor line': () => compiledScene('layout_conveyor_line.json'),
}
const ROOMS = [{ width: 160 }, { width: 239 }, { width: 259, touch: true }, { width: 480 }]
const overEveryPicture = (check) => {
  for (const [name, scene] of Object.entries(SCENES)) {
    for (const room of ROOMS) {
      const { infos, links, held } = scene()
      check(computeLayout(infos, links, held, room), room, `${name} at ${room.width}px`)
    }
  }
}

test('no picture is wider than the panel, from the narrowest dock to the widest', () => {
  overEveryPicture((out, room, what) => {
    assert.ok(out.contentW <= room.width, `${what}: ${out.contentW}px`)
    for (const nd of out.nodes.values()) {
      assert.ok(nd.box.x >= 0 && nd.box.x + nd.box.w <= out.contentW, `${what}: ${nd.label} leaves the sides`)
      assert.ok(nd.box.y >= 0 && nd.box.y + nd.box.h <= out.contentH, `${what}: ${nd.label} leaves the top or bottom`)
    }
  })
})

test('no two things cover each other, and a child is always lower than its parent', () => {
  overEveryPicture((out, _room, what) => {
    const all = [...out.nodes.values()]
    all.forEach((a, i) => all.slice(i + 1).forEach(b => {
      const apart = a.box.x + a.box.w <= b.box.x || b.box.x + b.box.w <= a.box.x ||
        a.box.y + a.box.h <= b.box.y || b.box.y + b.box.h <= a.box.y
      assert.ok(apart, `${what}: ${a.label} and ${b.label} overlap`)
    }))
    for (const nd of all) if (nd.layer > 0) assert.ok(nd.y > out.nodes.get(nd.parentId).y, `${what}: ${nd.label}`)
  })
})

test('no tree line runs through a thing', () => {
  overEveryPicture((out, _room, what) => {
    for (const g of out.segments) for (const nd of out.nodes.values()) {
      const { x, y, w, h } = nd.box
      const inside = Math.max(g.x1, g.x2) > x + 3 && Math.min(g.x1, g.x2) < x + w - 3 &&
        Math.max(g.y1, g.y2) > y + 4 && Math.min(g.y1, g.y2) < y + h - 1
      assert.ok(!inside || (nd.beside && g.y1 === g.y2), `${what}: a line crosses ${nd.label}`)
    }
  })
})

test('every child is reached by one line, whatever is folded', () => {
  overEveryPicture((out, _room, what) => {
    for (const nd of out.nodes.values()) {
      if (nd.layer === 0) continue
      const ends = out.segments.filter(g => nd.beside
        ? g.y1 === nd.y && g.y2 === nd.y && Math.abs(g.x2 - (nd.x - NODE_R - 1)) < 0.01
        : g.x1 === g.x2 && Math.abs(g.x2 - nd.x) < 0.01 && Math.abs(g.y2 - (nd.y - NODE_R - 1)) < 1.01)
      assert.equal(ends.length, 1, `${what}: ${nd.label}`)
    }
  })
})

test('the cell keeps its branching at the panel\'s first width: only the workpieces go down a rail', () => {
  const { infos, links, held } = compiledScene('layout_pick_place_cell.json')
  for (const room of [{ width: 239 }, { width: 259, touch: true }]) {
    const { nodes } = computeLayout(infos, links, held, room)
    const listed = [...nodes.values()].filter(nd => nd.beside).map(nd => nd.label).sort()
    assert.deepEqual(listed, ['Workpiece 1', 'Workpiece 2', 'Workpiece 3'])
    const onBench = [...nodes.values()].filter(nd => nd.parentKind === 'support')
    assert.equal(onBench.length, 3)
    assert.equal(new Set(onBench.map(nd => nd.y)).size, 1, 'what rests on the bench stands side by side')
    // The bench's own part has the row above them to itself, straight under the bench.
    const own = [...nodes.values()].find(nd => nd.label === 'Workbench top center')
    assert.equal(own.x, nodes.get('solid_worktable').x)
    assert.ok(own.y < onBench[0].y)
  }
})

test('with room nothing is folded; without it leaves fold first, then the fork wraps', () => {
  const { infos, links, held } = benchScene(3, 3)
  const wide = computeLayout(infos, links, held, { width: 2000 })
  assert.equal([...wide.nodes.values()].some(nd => nd.beside), false)
  assert.equal(new Set(['m0', 'm1', 'm2'].map(id => wide.nodes.get(id).y)).size, 1)
  const narrow = computeLayout(infos, links, held, { width: 200 })
  assert.equal([...narrow.nodes.values()].filter(nd => nd.beside).length, 9)
  assert.equal(new Set(['m0', 'm1', 'm2'].map(id => narrow.nodes.get(id).y)).size, 2, 'the third branch is on the next row')
})

// ── 5. A label is never shrunk (ADR-095 G1) ─────────────────────────────────

test('crowding does not cost a label its letters: the same names are read in full', () => {
  overEveryPicture((out, _room, what) => {
    for (const nd of out.nodes.values()) {
      assert.ok(nd.lines.length <= LABEL_LINES)
      assert.ok(!nd.lines.at(-1).endsWith('…'), `${what}: ${nd.label} is cut to ${nd.lines.join(' / ')}`)
    }
  })
})

test('a label never exceeds its lines or its width — the loss is one visible ellipsis', () => {
  assert.deepEqual(labelLines('Robot mounting surface', UNDER_W), ['Robot', 'mounting', 'surface'])
  for (const label of [
    'Supply bin A', 'Robot mounting plate on the pedestal of the cell', 'Infeed station',
    'averyveryverylongsinglewordname', '工程レイアウトの台座', '', 'a b c d e f g h i j k l m n',
  ]) {
    const lines = labelLines(label, UNDER_W)
    assert.ok(lines.length >= 1 && lines.length <= LABEL_LINES, `${label} → ${lines.length} lines`)
    for (const line of lines) assert.ok(estimateTextWidth(line) <= UNDER_W, `"${line}" overflows`)
    if (!lines.join('').endsWith('…')) assert.equal(lines.join(' '), label.split(/\s+/).filter(Boolean).join(' '))
  }
  assert.ok(labelLines('Robot mounting plate on the pedestal of the cell', UNDER_W).at(-1).endsWith('…'))
})

// ── 6. Links ────────────────────────────────────────────────────────────────

test('every declared link is drawn, and its bow stays inside the content', () => {
  overEveryPicture((out, _room, what) => {
    for (const e of out.edges.values()) {
      if (e.tree) continue
      const u = out.nodes.get(e.source), v = out.nodes.get(e.target)
      const x = (u.x + 2 * e.cx + v.x) / 4, y = (u.y + 2 * e.cy + v.y) / 4
      assert.ok(y >= 0 && x >= 0 && x <= out.contentW, `${what}: a bow leaves the picture at ${x},${y}`)
    }
  })
})

test('two links on one pair do not lie on each other', () => {
  const { infos } = twoSolidScene()
  const { edges } = computeLayout(infos, [link('a', 'solidA', 'solidB'), link('b', 'solidB', 'solidA')])
  assert.notEqual(edges.get('a').cy, edges.get('b').cy)
})

test('an arc meets each dot at its rim, so the arrowhead lands on the target', () => {
  const { infos, links } = twoSolidScene()
  const { nodes, edges } = computeLayout(infos, links)
  const e = [...edges.values()][0]
  const u = nodes.get(e.source), v = nodes.get(e.target)
  const nums = arcPath(e, u, v).match(/-?\d+(\.\d+)?/g).map(Number)
  const [x0, y0] = nums, [x1, y1] = nums.slice(-2)
  assert.ok(Math.abs(Math.hypot(x0 - u.x, y0 - u.y) - (NODE_R + 1)) < 0.05)
  assert.ok(Math.abs(Math.hypot(x1 - v.x, y1 - v.y) - (NODE_R + 1.5)) < 0.05)
})

// ── 8. Determinism — ADR-048's core property, machine-held ──────────────────

/** Node/edge geometry in a comparable shape — lanes and bows included. */
function snapshot(out) {
  return {
    nodes: [...out.nodes].map(([id, nd]) =>
      [id, nd.layer, nd.x, nd.y, nd.beside, nd.lines, nd.box, nd.parentId]),
    edges: [...out.edges].map(([id, e]) =>
      [id, e.source, e.target, e.directed, e.kinematic, e.cx, e.cy]),
    segments: out.segments, depth: out.depth,
    contentH: out.contentH, contentW: out.contentW,
  }
}

test('same scene → same pixels', () => {
  const a = nSolidScene(5)
  const b = nSolidScene(5)
  assert.deepEqual(snapshot(computeLayout(a.infos, a.links)),
                   snapshot(computeLayout(b.infos, b.links)))
})

test('enumeration order of the scene does not move a single pixel', () => {
  // The controller rebuilds `entityInfos` from a Map whose insertion order
  // follows scene mutations; a layout that depended on it would drift the
  // picture on unrelated edits.
  const { infos, links } = nSolidScene(4)
  const reversedInfos = new Map([...infos].reverse())
  const reversedLinks = [...links].reverse()

  assert.deepEqual(snapshot(computeLayout(infos, links)),
                   snapshot(computeLayout(reversedInfos, reversedLinks)))
})

test('computeLayout mutates neither argument', () => {
  const { infos, links } = twoSolidScene()
  const infosBefore = JSON.stringify([...infos])
  const linksBefore = JSON.stringify(links)

  computeLayout(infos, links)

  assert.equal(JSON.stringify([...infos]), infosBefore)
  assert.equal(JSON.stringify(links), linksBefore)
})

test('repeated calls do not accumulate state', () => {
  const { infos, links } = nSolidScene(3)
  const first = snapshot(computeLayout(infos, links))
  computeLayout(infos, links)
  const third = snapshot(computeLayout(infos, links))
  assert.deepEqual(third, first)
})

// ── 9. Edge classification carried through the fusion ───────────────────────

test('kinematic and directed flags survive endpoint resolution', () => {
  const { infos, originA, originB } = twoSolidScene()
  const { edges } = computeLayout(infos, [
    link('joint', originA, originB, { semanticType: 'mounts', jointType: 'revolute' }),
    link('topo',  'solidA', 'solidB', { semanticType: 'adjacent' }),
  ])

  assert.equal(edges.get('joint').kinematic, true)
  assert.equal(edges.get('joint').directed, true)
  assert.equal(edges.get('topo').kinematic, false)
  assert.equal(edges.get('topo').directed, false)
  assert.equal(edges.get('topo').semanticType, 'adjacent')
})

test('an untyped link falls back to a named type, never to undefined', () => {
  const { infos } = twoSolidScene()
  const { edges } = computeLayout(infos, [
    { id: 'bare', sourceId: 'solidA', targetId: 'solidB' },
  ])
  assert.equal(edges.get('bare').semanticType, 'connects')
})

// ── Where a thing hangs (ADR-168 S3) ────────────────────────────────────────
//
// The tree's parent is an attachment: owner (`parentId`), then a fixed link,
// then a declared support. The regression that started ADR-168 is the
// single-arm pick & place template — 9 roots in a row, every workpiece an arc
// that a budget of bows turned into a badge.

import { readFileSync } from 'node:fs'
import { compileLayout } from '../layout/LayoutCompiler.js'
import { supportsOf } from '../domain/support.js'

/** A compiled example in the controller's shape — what the left panel passes. */
function compiledScene(file) {
  const dsl = JSON.parse(readFileSync(new URL(`../../examples/${file}`, import.meta.url), 'utf8'))
  const compiled = compileLayout(dsl)
  const TYPE = { Solid: 'cuboid', CoordinateFrame: 'frame', AnnotatedPoint: 'annot-point', AnnotatedRegion: 'annot-region', AnnotatedLine: 'annot-line' }
  const infos = new Map()
  for (const o of compiled.objects) {
    infos.set(o.id, { name: o.name, type: TYPE[o.type] ?? 'cuboid', parentId: o.parentId ?? null, placeType: o.placeType ?? null })
  }
  const links = compiled.links.map(l => ({ ...l }))
  return { infos, links, held: supportsOf({ unclaimed: compiled.unclaimedRelations ?? [] }) }
}

const roots = (layout) => [...layout.nodes.values()].filter(n => n.layer === 0).map(n => n.label).sort()
const drawnArcs = (layout) => [...layout.edges.values()].filter(e => !e.tree)

test('S3: the pick & place template hangs — 2 roots, depth 7, 1 arc', () => {
  const { infos, links, held } = compiledScene('layout_pick_place_cell.json')
  const layout = computeLayout(infos, links, held)
  assert.deepEqual(roots(layout), ['Cell footprint', 'Power inlet (100V)'])
  assert.equal(layout.nodes.get('solid_worktable').parentKind, 'belongs')
  assert.equal(layout.depth, 7)   // … robot mounting surface, robot_base, flange, tcp
  assert.equal(drawnArcs(layout).length, 1, 'only the power connection is left as an arc')
  // A workpiece hangs under the bin's floor frame — the frame it is fixed to.
  for (const id of ['solid_work_1', 'solid_work_2', 'solid_work_3']) {
    const nd = layout.nodes.get(id)
    assert.equal(nd.parentId, 'cf_part_bin_part_bin_floor', id)
    assert.equal(nd.parentKind, 'fixed')
  }
  assert.equal(layout.nodes.get('cf_part_bin_part_bin_floor').parentId, 'solid_part_bin')
  assert.equal(layout.nodes.get('cf_part_bin_part_bin_floor').parentKind, 'owner')
  // The bin, the tray and the pedestal rest on the workbench (unclaimed relations).
  for (const id of ['solid_part_bin', 'solid_output_tray', 'solid_robot_pedestal']) {
    assert.equal(layout.nodes.get(id).parentId, 'solid_worktable', id)
    assert.equal(layout.nodes.get(id).parentKind, 'support', id)
  }
  // The robot base hangs from the pedestal's mounting frame.
  assert.equal(layout.nodes.get('cf_robot_base').parentId, 'cf_robot_pedestal_robot_mount')
})

test('S3: with nothing attached the same scene is a row of roots — the hanging is S3\'s, not the data\'s', () => {
  const { infos, links } = compiledScene('layout_pick_place_cell.json')
  // The owner forest alone. (ADR-168 counted 9 roots when the supports were
  // still `above` links; as unclaimed relations, the tray had no link left.)
  const before = computeLayout(infos, links.map(l => ({ ...l, jointType: null })))
  // The bench is under its zone.
  assert.equal(roots(before).length, 8)
  assert.equal(before.depth, 3)
})

test('S3: a consumed fixed link stays in edges as `tree` — counted, never a bow', () => {
  const { infos, links, held } = compiledScene('layout_pick_place_cell.json')
  const layout = computeLayout(infos, links, held)
  const consumed = [...layout.edges.values()].filter(e => e.tree)
  assert.equal(consumed.length, 5)   // four fixed, and the bench in its zone
  for (const e of consumed) {
    assert.equal(e.cx, null)
  }
})

test('S3: 0 attachments — the output is exactly what the owner forest drew before', () => {
  const { infos, links } = twoSolidScene()
  const a = computeLayout(infos, links)
  const b = computeLayout(infos, links, { supports: [], contested: [] })
  assert.deepEqual(a, b)
  for (const nd of a.nodes.values()) assert.ok(nd.parentKind === null || nd.parentKind === 'owner')
})

test('S3: a support alone (no link) still draws the graph — something was declared', () => {
  const infos = new Map()
  solidWithFrames(infos, { id: 'table', name: 'Table' })
  solidWithFrames(infos, { id: 'box', name: 'Box' })
  const layout = computeLayout(infos, [], { supports: [{ subject: 'box', of: 'table' }] })
  assert.equal(layout.nodes.size, 2)
  assert.equal(layout.edges.size, 0)
  assert.equal(layout.nodes.get('box').parentId, 'table')
  assert.equal(layout.nodes.get('box').parentKind, 'support')
})

test('S3: N candidates — a fixed link beats a support, and the losing support stays an arc', () => {
  const infos = new Map()
  solidWithFrames(infos, { id: 'table', name: 'Table' })
  solidWithFrames(infos, { id: 'jig', name: 'Jig' })
  solidWithFrames(infos, { id: 'part', name: 'Part' })
  const links = [link('fx', 'part_origin', 'jig_origin', { jointType: 'fixed', semanticType: 'fastened' })]
  const layout = computeLayout(infos, links, { supports: [{ subject: 'part', of: 'table' }] })
  assert.equal(layout.nodes.get('part').parentId, 'jig')
  assert.equal(layout.nodes.get('part').parentKind, 'fixed')
  const arcs = drawnArcs(layout)
  assert.equal(arcs.length, 1)
  assert.equal(arcs[0].kind, 'support')
  assert.deepEqual([arcs[0].source, arcs[0].target], ['part', 'table'])
})

test('S3: N candidates of one kind — one wins by the canonical order, whatever order they arrive in', () => {
  const infos = new Map()
  solidWithFrames(infos, { id: 'a', name: 'A' })
  solidWithFrames(infos, { id: 'b', name: 'B' })
  solidWithFrames(infos, { id: 'p', name: 'P' })
  const supports = [{ subject: 'p', of: 'b' }, { subject: 'p', of: 'a' }]
  const one = computeLayout(infos, [], { supports })
  const two = computeLayout(infos, [], { supports: [...supports].reverse() })
  assert.deepEqual(one, two)
  assert.equal(one.nodes.get('p').parentId, 'a')
  assert.equal(drawnArcs(one).length, 1, 'the other support is an arc, not gone')
})

test('S3: a cycle of fixed links — one is left as an arc, every node is placed', () => {
  const infos = new Map()
  for (const id of ['a', 'b', 'c']) solidWithFrames(infos, { id, name: id.toUpperCase() })
  const fx = (id, s, t) => link(id, `${s}_origin`, `${t}_origin`, { jointType: 'fixed', semanticType: 'fastened' })
  const links = [fx('ab', 'a', 'b'), fx('bc', 'b', 'c'), fx('ca', 'c', 'a')]
  const layout = computeLayout(infos, links)
  assert.equal(layout.nodes.size, 3)
  assert.equal(roots(layout).length, 1)
  assert.equal([...layout.edges.values()].filter(e => e.tree).length, 2)
  assert.equal(drawnArcs(layout).length, 1)
  // Same answer in any arrival order.
  assert.deepEqual(computeLayout(infos, [...links].reverse()), layout)
})

test('S3: two kinematic links on one pair contradict — neither hangs anything', () => {
  const infos = new Map()
  solidWithFrames(infos, { id: 'a', name: 'A' })
  solidWithFrames(infos, { id: 'b', name: 'B' })
  const links = [
    link('f', 'a_origin', 'b_origin', { jointType: 'fixed', semanticType: 'fastened' }),
    link('r', 'a_origin', 'b_origin', { jointType: 'revolute', semanticType: 'connects' }),
  ]
  const layout = computeLayout(infos, links)
  assert.equal(roots(layout).length, 2)
  assert.equal(drawnArcs(layout).length, 2)
})

test('S3: a movable joint does not hang — only `fixed` attaches', () => {
  const infos = new Map()
  solidWithFrames(infos, { id: 'a', name: 'A' })
  solidWithFrames(infos, { id: 'b', name: 'B' })
  const layout = computeLayout(infos, [link('r', 'a_origin', 'b_origin', { jointType: 'revolute', semanticType: 'connects' })])
  assert.equal(roots(layout).length, 2)
})

test('S3: an owner edge is never cut — a CF fixed elsewhere moves its owner root, not itself', () => {
  const { infos, links } = twoSolidScene()
  const fixed = links.map(l => ({ ...l, jointType: 'fixed', semanticType: 'fastened' }))
  const layout = computeLayout(infos, fixed)
  for (const [id, info] of infos) {
    const nd = layout.nodes.get(id)
    if (nd && info.parentId != null && infos.get(info.parentId)?.name !== ORIGIN_FRAME_NAME) {
      assert.equal(nd.parentKind, 'owner', id)
    }
  }
})

test('S3: a contested pair is drawn as an arc between the two, not hung', () => {
  const infos = new Map()
  solidWithFrames(infos, { id: 'a', name: 'A' })
  solidWithFrames(infos, { id: 'b', name: 'B' })
  const layout = computeLayout(infos, [], { contested: [{ a: 'a', b: 'b' }] })
  assert.equal(roots(layout).length, 2)
  const arcs = drawnArcs(layout)
  assert.equal(arcs.length, 1)
  assert.equal(arcs[0].kind, 'contested')
})

test('S3: an attached elbow is styled apart from an owner elbow; a shared bar only when all below are attached', () => {
  const { infos, links, held } = compiledScene('layout_pick_place_cell.json')
  const layout = computeLayout(infos, links, held)
  const segs = layout.segments
  assert.ok(segs.some(s => s.attached) && segs.some(s => !s.attached))
  // The bin floor's three children are all workpieces fixed to it: its stem is attached.
  const floor = layout.nodes.get('cf_part_bin_part_bin_floor')
  const stem = segs.find(s => s.x1 === floor.x && s.x2 === floor.x && s.y1 === floor.box.y + floor.box.h)
  assert.equal(stem.attached, true)
  assert.equal(stem.support, false, 'fixed, not only standing')
  // What stands on the workbench hangs by a line of its own kind (ADR-225).
  const pedestal = layout.nodes.get('solid_robot_pedestal'), centre = [...layout.nodes.values()].find(n => n.label === 'Workbench top center')
  const into = (nd) => segs.find(s => s.x1 === nd.x && s.x2 === nd.x && s.y2 > s.y1 && s.y2 < nd.y && s.y2 > nd.y - 12)
  assert.equal(into(pedestal).support, true)
  // … and its bar too, while the bench's own part keeps its solid line.
  assert.ok(segs.some(s => s.support && s.y1 === s.y2 && s.y1 === into(pedestal).y1 && s.x2 > s.x1))
  assert.deepEqual([into(centre).support, into(centre).attached], [false, false])
})

test('ADR-225: a thing fixed to what it also stands on has one line, not two', () => {
  const infos = new Map([['bin', { name: 'Bin', parentId: null }], ['part', { name: 'Part', parentId: null }]])
  const links = [{ id: 'l', sourceId: 'part', targetId: 'bin', semanticType: 'fastened', jointType: 'fixed' }]
  const layout = computeLayout(infos, links, { supports: [{ subject: 'part', of: 'bin' }] })
  assert.equal(layout.nodes.get('part').parentKind, 'fixed')
  assert.deepEqual([...layout.edges.values()].filter(e => !e.tree), [])
})

test('ADR-170 S5: what belongs to a zone hangs from it, and what stands on that hangs from that', () => {
  const infos = new Map([['z', { name: 'Zone', placeType: 'Zone' }], ['y', { name: 'Yard', placeType: 'Zone' }], ['n', { name: 'Note' }],
    ['bench', { name: 'Bench' }], ['cup', { name: 'Cup' }], ['cup_f', { name: 'Rim', parentId: 'cup' }]])
  const contains = (sourceId, targetId) => ({ id: `${sourceId}>${targetId}`, sourceId, targetId, semanticType: 'contains', jointType: null })
  const held = { supports: [{ subject: 'cup', of: 'bench' }] }
  const kinds = (links) => {
    const layout = computeLayout(infos, links, held)
    return { of: Object.fromEntries([...layout.nodes].map(([id, n]) => [id, n.parentKind && `${n.parentKind} ${n.parentId}`])), arcs: drawnArcs(layout).length, layout }
  }
  const one = kinds([contains('z', 'bench'), contains('z', 'cup')])
  assert.deepEqual(one.of, { z: null, bench: 'belongs z', cup: 'support bench', cup_f: 'owner cup' })
  assert.equal(one.arcs, 0, 'the cup hangs from the zone already, by the bench')
  const line = one.layout.segments.filter(s => s.belongs)
  assert.ok(line.length > 0 && line.some(s => s.linkId === 'z>bench'), 'its line is the link, to be pressed')
  // Two zones: one holds it, the other keeps its link in sight. A note holds nothing, nor does a zone a part of a thing.
  const two = kinds([contains('y', 'bench'), contains('z', 'bench'), contains('n', 'bench'), contains('z', 'cup_f')])
  assert.equal(two.of.bench, 'belongs y')
  assert.equal(two.arcs, 3)
})
