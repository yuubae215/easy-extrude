/**
 * SemanticInferencer — what is offered after a move (ADR-041, ADR-168 S2-1, ADR-182).
 * The arrangement offers are read by the domain's closed form, carry no numeric
 * score, are ranked by the kind of evidence the move gave, and are made only in
 * someone's name.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { Solid } from '../domain/Solid.js'
import { Vertex } from '../graph/Vertex.js'
import { AnnotatedRegion } from '../domain/AnnotatedRegion.js'
import { CoordinateFrame } from '../domain/CoordinateFrame.js'
import {
  inferSuggestions, computeApproachWarmth, touchingSolidIds, EVIDENCE_ORDER, evidenceRank,
} from './SemanticInferencer.js'

/** An axis-aligned box Solid (mm) from its min and max corners. */
function boxSolid(id, [x0, y0, z0], [x1, y1, z1]) {
  const pts = [
    [x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0],
    [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1],
  ]
  return new Solid(id, id, pts.map((p, i) => new Vertex(`${id}v${i}`, new Vector3(...p))), null)
}

// The template's workbench and a bin standing on it.
const bench = boxSolid('bench', [-300, -250, 0], [300, 250, 800])
const bin = boxSolid('bin', [100, 75, 800], [300, 225, 950])
const refs = { bench: 'worktable', bin: 'part_bin' }
const ctx = (over = {}) => ({
  existingPairs: new Set(),
  refOf: (id) => refs[id] ?? null,
  speaker: 'operator',
  claimedPairs: new Set(),
  // A gesture that started with nothing touched and gave no snap or stack.
  evidence: { touchingAtStart: new Set(), stackPartnerId: null, snapped: null },
  ...over,
})

test('a bin standing on the bench is offered as resting on its +z face, in the speaker\'s name', () => {
  const [s, ...rest] = inferSuggestions(bin, [bench, bin], ctx())
  assert.equal(rest.length, 0)
  assert.equal(s.kind, 'arrangement')
  assert.deepEqual(s.side, { of: 'worktable', contact: 'touching', toward: '+z' })
  assert.equal(s.cell, 'touching:+z')
  assert.equal(s.subjectRef, 'part_bin')
  assert.equal(s.partnerRef, 'worktable')
  assert.equal(s.label, 'Resting on', 'the combination\'s own name')
})

test('no numeric score: an offer carries no confidence — its rank is the kind of its evidence (ADR-182)', () => {
  const [s] = inferSuggestions(bin, [bench, bin], ctx())
  assert.equal('confidence' in s, false)
})

test('nobody speaking → still offered, with no claimant (`by: null`) — who claims is asked when taken (ADR-183 D3)', () => {
  const [s, ...rest] = inferSuggestions(bin, [bench, bin], ctx({ speaker: null }))
  assert.equal(rest.length, 0)
  assert.equal(s.kind, 'arrangement')
  assert.equal(s.by, null)
  assert.equal(s.cell, 'touching:+z')
})

test('a thing outside the document is never a subject or a partner', () => {
  assert.deepEqual(inferSuggestions(bin, [bench, bin], ctx({ refOf: (id) => (id === 'bin' ? 'part_bin' : null) })), [])
  assert.deepEqual(inferSuggestions(bin, [bench, bin], ctx({ refOf: (id) => (id === 'bench' ? 'worktable' : null) })), [])
})

test('a pair the speaker already claims, in either order, is not offered again', () => {
  assert.deepEqual(inferSuggestions(bin, [bench, bin], ctx({ claimedPairs: new Set(['part_bin|worktable']) })), [])
  assert.deepEqual(inferSuggestions(bin, [bench, bin], ctx({ claimedPairs: new Set(['worktable|part_bin']) })), [])
})

test('lifted 50 mm: apart, nothing offered (the old "above" no longer exists as an offer)', () => {
  const lifted = boxSolid('bin', [100, 75, 850], [300, 225, 1000])
  assert.deepEqual(inferSuggestions(lifted, [bench, lifted], ctx()), [])
})

test('side by side: touching the bench\'s +x face', () => {
  const beside = boxSolid('bin', [300, -50, 0], [400, 50, 100])
  const [s] = inferSuggestions(beside, [bench, beside], ctx())
  assert.deepEqual(s.side, { of: 'worktable', contact: 'touching', toward: '+x' })
  assert.equal(s.label, 'Touching the +x side of')
})

test('on an edge two faces touch: contact only — saying either face would choose', () => {
  const corner = boxSolid('bin', [300, 250, 800], [400, 350, 900])
  const [s] = inferSuggestions(corner, [bench, corner], ctx())
  assert.deepEqual(s.side, { of: 'worktable', contact: 'touching' })
  assert.equal(s.cell, 'touching:_')
})

test('several touched partners with the same evidence come out in partner-ref order', () => {
  const left = boxSolid('left', [-100, -50, 0], [0, 50, 100])
  const right = boxSolid('right', [100, -50, 0], [200, 50, 100])
  const mid = boxSolid('mid', [0, -50, 0], [100, 50, 100])
  const r = { left: 'z_left', right: 'a_right', mid: 'mid' }
  const out = inferSuggestions(mid, [left, right, mid], ctx({ refOf: (id) => r[id] }))
  assert.deepEqual(out.map(s => s.partnerRef), ['a_right', 'z_left'])
})

// ── ADR-182 — ranked by the kind of evidence the move gave ───────────────────

// A box standing on the bench AND against a wall that also stands on the bench.
const wall = boxSolid('wall', [-300, -250, 800], [-200, 250, 1200])
const box = boxSolid('box', [-200, -50, 800], [-100, 50, 900])
const r3 = { bench: 'worktable', wall: 'a_wall', box: 'box' }
const ev = (over = {}) => ({ touchingAtStart: new Set(), stackPartnerId: null, snapped: null, ...over })
const offers = (evidence) => inferSuggestions(box, [bench, wall, box], ctx({ refOf: (id) => r3[id], evidence }))

test('no evidence beyond contact: both new contacts, in partner-ref order — the old order', () => {
  const out = offers(ev())
  assert.deepEqual(out.map(s => [s.partnerRef, s.because]), [['a_wall', 'new-contact'], ['worktable', 'new-contact']])
})

test('stacked on the bench: the bench comes first, said resting on +z, because stack', () => {
  const [first, second] = offers(ev({ stackPartnerId: 'bench' }))
  assert.equal(first.partnerRef, 'worktable')
  assert.equal(first.because, 'stack')
  assert.equal(first.cell, 'touching:+z')
  assert.equal(second.because, 'new-contact')
})

test('a contact kept from the grab comes last, after a new one (決定 Q3)', () => {
  const out = offers(ev({ touchingAtStart: new Set(['wall']) }))
  assert.deepEqual(out.map(s => [s.partnerRef, s.because]), [['worktable', 'new-contact'], ['a_wall', 'kept-contact']])
})

test('a snap target outranks a stack landing (the order is a dictionary order, not a sum)', () => {
  const out = offers(ev({ stackPartnerId: 'bench', snapped: { partnerId: 'wall', face: '+x' } }))
  assert.deepEqual(out.map(s => [s.partnerRef, s.because]), [['a_wall', 'snap'], ['worktable', 'stack']])
  assert.equal(out[0].cell, 'touching:+x')
})

test('on an edge, the face the evidence chose comes first and contact only second (決定 Q4)', () => {
  // Standing on the bench's top edge: +z and +x both touch.
  const onEdge = boxSolid('bin', [300, -50, 800], [400, 50, 900])   // the bin, so it has a ref
  const stacked = inferSuggestions(onEdge, [bench, onEdge], ctx({ evidence: ev({ stackPartnerId: 'bench' }) }))
  assert.deepEqual(stacked.map(s => [s.cell, s.because]), [['touching:+z', 'stack'], ['touching:_', 'stack']])
  assert.notEqual(stacked[0].key, stacked[1].key, 'two offers, two keys')
  // No evidence chose a face: contact only, one offer (saying either face would choose).
  const plain = inferSuggestions(onEdge, [bench, onEdge], ctx())
  assert.deepEqual(plain.map(s => s.cell), ['touching:_'])
})

test('every offer says why it is where it is, in a declared kind', () => {
  for (const s of offers(ev({ stackPartnerId: 'bench', touchingAtStart: new Set(['wall']) }))) {
    assert.ok(EVIDENCE_ORDER.includes(s.because))
  }
})

test('an undeclared evidence kind throws rather than ranking last (原則 #31)', () => {
  assert.deepEqual(EVIDENCE_ORDER, ['snap', 'stack', 'new-contact', 'kept-contact'])
  assert.throws(() => evidenceRank('guess'), /no place in EVIDENCE_ORDER/)
})

test('no gesture evidence → throws: "touching when grabbed" has no default (原則 #31)', () => {
  assert.throws(() => inferSuggestions(bin, [bench, bin], ctx({ evidence: undefined })), /touchingAtStart/)
})

test('touchingSolidIds reads the same closed form as the offers', () => {
  assert.deepEqual([...touchingSolidIds(box, [bench, wall, box])].sort(), ['bench', 'wall'])
  const lifted = boxSolid('box', [-150, -50, 850], [-100, 50, 900])
  assert.deepEqual([...touchingSolidIds(lifted, [bench, lifted])], [])
})

/** A plate (mm) at height z; placeType 'Zone' makes it a zone, null a memo. */
function plate(id, z, placeType = 'Zone') {
  const r = new AnnotatedRegion(id, id, [
    new Vertex(`${id}0`, new Vector3(0, 0, z)), new Vertex(`${id}1`, new Vector3(500, 0, z)),
    new Vertex(`${id}2`, new Vector3(500, 500, z)), new Vertex(`${id}3`, new Vector3(0, 500, z)),
  ], null)
  r.placeType = placeType
  return r
}

test('belonging is offered as a contains SpatialLink, after the arrangements, when the foot overlaps the zone at its height (ADR-170 S3)', () => {
  const zone = plate('zone', 800)
  const out = inferSuggestions(bin, [bench, zone, bin], ctx())
  assert.deepEqual(out.map(s => s.kind), ['arrangement', 'link'])
  assert.equal(out[1].semanticType, 'contains')
  assert.equal(out[1].sourceId, 'zone')
  assert.equal(out[1].label, 'Belongs to', 'said in the place word (contains = belongs to)')
})

test('no belonging is offered for a memo Region or for a zone at another height (ADR-170 S3 Q3)', () => {
  assert.deepEqual(inferSuggestions(bin, [plate('memo', 800, null), bin], ctx()), [], 'a memo is not a place')
  assert.deepEqual(inferSuggestions(bin, [plate('ground', 0), bin], ctx()), [], 'the bin stands at 800, the zone at 0')
})

test('approach warmth starts within 3 × the contact tolerance (mm), not the metre-era 0.45', () => {
  const near = boxSolid('bin', [100, 75, 802], [300, 225, 952])   // 2 mm above the bench
  const far = boxSolid('bin', [100, 75, 810], [300, 225, 960])    // 10 mm above
  assert.equal(computeApproachWarmth(near, [bench, near]).length, 1)
  assert.equal(computeApproachWarmth(far, [bench, far]).length, 0)
})

test('the offered side is complete: the domain accepts it as written (what is offered is what is claimed)', async () => {
  const { arrangementIssues } = await import('../domain/arrangement.js')
  const [s] = inferSuggestions(bin, [bench, bin], ctx())
  const issues = arrangementIssues(
    [{ ref: 'r', by: s.by, subject: s.subjectRef, sides: [s.side] }],
    { actorRefs: new Set(['operator']), solidRefs: new Set(['part_bin', 'worktable']), viewers: new Map(), kinematicLinks: [] },
  )
  assert.deepEqual(issues, [])
})

// ── ADR-184 — a robot base is a point a relation can name ───────────────────

/** A world-parented robot base frame standing at `at` (its origin = its body). */
function robotBase(id, at) {
  const f = new CoordinateFrame(id, id, null, null)
  f.robotRole = 'base'
  f.translation.set(...at)
  return f
}
/** A world-parented viewer at `at`, facing along `yawDeg` (0 = +X). */
function viewer(id, at, yawDeg = 0) {
  const f = new CoordinateFrame(id, id, null, null)
  f.frameRole = 'viewer'
  f.translation.set(...at)
  const h = (yawDeg * Math.PI / 180) / 2
  f.rotation.set(0, 0, Math.sin(h), Math.cos(h))
  return f
}
const baseRefs = { bench: 'worktable', base: 'robot_base', bin: 'part_bin' }
const baseCtx = (over = {}) => ctx({ refOf: (id) => baseRefs[id] ?? null, ...over })

test('a robot base stacked on the bench is offered as resting on its +z face, because stack (ADR-184 D2)', () => {
  const base = robotBase('base', [0, 0, 800])
  const out = inferSuggestions(base, [bench, base], baseCtx({ evidence: ev({ stackPartnerId: 'bench' }) }))
  assert.equal(out.length, 1)
  const [s] = out
  assert.equal(s.kind, 'arrangement')
  assert.equal(s.subjectRef, 'robot_base')
  assert.deepEqual(s.side, { of: 'worktable', contact: 'touching', toward: '+z' })
  assert.equal(s.because, 'stack')
  assert.deepEqual(s.seenFrom, [], 'a top face has no left or right')
})

test('a robot base slid along the same top: still offered, as kept contact — the same reader as a Solid (Q3)', () => {
  const base = robotBase('base', [0, 0, 800])
  const [s] = inferSuggestions(base, [bench, base], baseCtx({ evidence: ev({ touchingAtStart: new Set(['bench']) }) }))
  assert.equal(s.cell, 'touching:+z')
  assert.equal(s.because, 'kept-contact')
  assert.deepEqual(touchingSolidIds(base, [bench, base]), new Set(['bench']))
})

test('a robot base on the floor touches no Solid: nothing is offered; 1 mm above the bench: apart', () => {
  const onFloor = robotBase('base', [1000, 0, 0])
  assert.deepEqual(inferSuggestions(onFloor, [bench, onFloor], baseCtx()), [])
  const above = robotBase('base', [0, 0, 802])
  assert.deepEqual(inferSuggestions(above, [bench, above], baseCtx()), [])
})

test('a robot base that is a TF child, a plain frame and a camera have no body: nothing is offered', () => {
  const child = robotBase('base', [0, 0, 800]); child.parentId = 'bench'
  const plainFrame = new CoordinateFrame('base', 'base', null, null); plainFrame.translation.set(0, 0, 800)
  for (const moved of [child, plainFrame]) {
    assert.deepEqual(inferSuggestions(moved, [bench, moved], baseCtx()), [])
    assert.deepEqual(touchingSolidIds(moved, [bench, moved]), new Set())
  }
})

test('a robot base is never a partner — a point has no face to be against', () => {
  const base = robotBase('base', [200, 150, 950])   // the bin's top centre
  assert.deepEqual(inferSuggestions(bin, [bench, bin, base], baseCtx()).map(s => s.partnerRef), ['worktable'])
})

test('a robot base whose origin lies in a zone is offered belonging; outside it, not (ADR-184 D5)', () => {
  const inside = robotBase('base', [250, 250, 0])
  const [link, ...rest] = inferSuggestions(inside, [plate('cell', 0), inside], baseCtx())
  assert.equal(rest.length, 0)
  assert.equal(link.kind, 'link')
  assert.equal(link.targetId, 'base')
  const outside = robotBase('base', [5000, 5000, 0])
  assert.deepEqual(inferSuggestions(outside, [plate('cell', 0), outside], baseCtx()), [])
})

test('a side face: each declared viewer\'s reading is shown, named — 0 viewers add nothing (ADR-184 D6)', () => {
  const beside = boxSolid('bin', [300, -50, 0], [400, 50, 100])   // against the bench's +x face
  const none = inferSuggestions(beside, [bench, beside], baseCtx())
  assert.deepEqual(none[0].seenFrom, [], '0 viewers → nothing; the camera is not a viewer')

  // Facing +X from the bench's -x side: the bin is behind the bench. Facing +Y
  // from the -y side: the bin is on the viewer's right.
  const op = viewer('operator', [-2000, 0, 0], 0)
  const rv = viewer('reviewer', [0, -2000, 0], 90)
  // Given as the scene gives it — an iterator, read once (found by the e2e).
  const [s] = inferSuggestions(beside, new Map([bench, beside, rv, op].map(o => [o.id, o])).values(), baseCtx())
  assert.equal(s.side.toward, '+x')
  assert.deepEqual(s.seenFrom, [
    { viewer: 'operator', dirs: ['back'] },
    { viewer: 'reviewer', dirs: ['right'] },
  ], 'N viewers → each by name, in name order; none is picked')
})

test('the viewer reading is shown, never written: the offered side keeps the face only', () => {
  const beside = boxSolid('bin', [300, -50, 0], [400, 50, 100])
  const [s] = inferSuggestions(beside, [bench, beside, viewer('operator', [-2000, 0, 0])], baseCtx())
  assert.deepEqual(s.side, { of: 'worktable', contact: 'touching', toward: '+x' })
})

test('a robot base\'s offer is complete: the domain accepts it as written (ADR-184 D1)', async () => {
  const { arrangementIssues } = await import('../domain/arrangement.js')
  const base = robotBase('base', [0, 0, 800])
  const [s] = inferSuggestions(base, [bench, base], baseCtx())
  const errors = arrangementIssues([{ ref: 'r1', by: 'operator', subject: s.subjectRef, sides: [s.side] }], {
    actorRefs: new Set(['operator']), solidRefs: new Set(['worktable']), robotBaseRefs: new Set(['robot_base']),
    viewers: new Map(), kinematicLinks: [],
  })
  assert.deepEqual(errors, [])
})
