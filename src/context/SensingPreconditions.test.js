import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  resolveSensingOperands, judgeCameraSees, judgeHandFits, MalformedSensingPredicate, SENSING_PREDICATE_KINDS,
} from './SensingPreconditions.js'
import { evaluatePredicate, PREDICATE_KINDS } from './PredicateEngine.js'
import { VALID_PREDICATE_KINDS } from './ContextDslSchema.js'
import { validateContext } from './ContextValidator.js'
import { cameraSensingOf } from '../domain/visionCamera.js'
import { resolveHand } from '../domain/robotHand.js'

// A camera 1000 mm above the origin looking straight down (optical +Z = world −Z):
// a half turn about X maps optical +Z to world −Z (and image-down to world −Y).
const DOWN = { x: 1, y: 0, z: 0, w: 0 }
const camera = (extra = {}, decl = {}) => ({
  ref: 'cam', type: 'CoordinateFrame', name: 'cam',
  position: { x: 0, y: 0, z: 1000 }, rotation: DOWN,
  camera: { fovHalfAngles: { horizontal: 0.5, vertical: 0.4 }, ...decl }, ...extra,
})
const part = (size = { x: 100, y: 60, z: 40 }, position = { x: 0, y: 0, z: 20 }) => ({
  ref: 'part', type: 'Solid', name: 'part', dimensions: size, position,
})
const tcp = (hand) => ({ ref: 'tcp', type: 'CoordinateFrame', name: 'tcp', robotRole: 'tcp', parentRef: 'base', mountedOn: 'flange',
  position: { x: 0, y: 0, z: 150 }, ...(hand ? { hand } : {}) })
const layout = (...entities) => ({ entities })
const sees = (extra = {}) => ({ kind: 'camera_sees', camera: 'cam', target: 'part', ...extra })
const fits = (extra = {}) => ({ kind: 'hand_fits', hand: 'tcp', target: 'part', ...extra })

/** Resolve then judge, as the validator does. */
function judge(predicate, lay) {
  const r = resolveSensingOperands(predicate, lay)
  if (r.blockedBy) return { blockedBy: r.blockedBy }
  return evaluatePredicate({ ...predicate, resolved: r.operands })
}

test('the two kinds are one vocabulary across the schema constant, the engine and this module', () => {
  for (const k of SENSING_PREDICATE_KINDS) {
    assert.ok(VALID_PREDICATE_KINDS.includes(k), k)
    assert.ok(PREDICATE_KINDS.includes(k), k)
  }
})

// ── camera declarations ──────────────────────────────────────────────────────

test('a camera says what it senses; an absent fact stays absent, a broken one is malformed', () => {
  assert.deepEqual(cameraSensingOf(camera()), { state: 'declared', resolution: null, depthRange: null, minVisible: null, errors: [] })
  const d = cameraSensingOf(camera({}, { resolution: { width: 1280, height: 720 }, depthRange: { near: 300, far: 3000 } }))
  assert.deepEqual(d.resolution, { width: 1280, height: 720 })
  assert.deepEqual(d.depthRange, { near: 300, far: 3000 })
  assert.equal(cameraSensingOf(camera({}, { resolution: { width: 12.5, height: 720 } })).state, 'malformed')
  assert.equal(cameraSensingOf(camera({}, { depthRange: { near: 500, far: 400 } })).state, 'malformed')
  assert.equal(cameraSensingOf({ name: 'not a camera' }), null)
})

test('a jaw may say the low end of its stroke; above the high end is malformed', () => {
  assert.equal(resolveHand({ kind: 'parallelJaw', maxOpening: 85, minOpening: 10 }).hand.minOpening, 10)
  assert.equal(resolveHand({ kind: 'parallelJaw', maxOpening: 85 }).hand.minOpening, undefined, 'absent is not filled in')
  assert.equal(resolveHand({ kind: 'parallelJaw', maxOpening: 85, minOpening: 90 }).state, 'malformed')
})

// ── can it be seen ───────────────────────────────────────────────────────────

test('in view and enough pixels: the part under the camera passes; the pixel count is the short side on the image', () => {
  const lay = layout(camera({}, { resolution: { width: 1280, height: 720 } }), part())
  const r = judge(sees({ minPixels: 50 }), lay)
  assert.equal(r.pass, true, JSON.stringify(r))
  assert.equal(r.detail.inView, true)
  // The top face (z = 40) is nearest: 960 mm away. Across Y (60 mm) on the 720 px
  // height: 60 / (960 · 2 tan 0.4) · 720 ≈ 53.1 px — the short side.
  assert.ok(Math.abs(r.detail.pixels - 53.1) < 0.2, r.detail.pixels)
  // Asking more than the part gets fails, with the numbers.
  const more = judge(sees({ minPixels: 80 }), lay)
  assert.equal(more.pass, false)
  assert.equal(more.violations[0].kind, 'too_few_pixels')
  assert.equal(more.violations[0].required, 80)
})

test('a corner outside the field of view fails, and says how many', () => {
  const lay = layout(camera({}, { resolution: { width: 1280, height: 720 } }), part({ x: 100, y: 60, z: 40 }, { x: 600, y: 0, z: 20 }))
  const r = judge(sees({ minPixels: 10 }), lay)
  assert.equal(r.pass, false)
  const out = r.violations.find(v => v.kind === 'out_of_view')
  assert.ok(out && out.cornersOutside > 0, JSON.stringify(r.violations))
})

test('behind the camera is never in view (a mirrored image is not a picture)', () => {
  const lay = layout(camera({ position: { x: 0, y: 0, z: -500 } }, { depthRange: { near: 100, far: 3000 } }), part())
  const r = judge(sees(), lay)
  assert.equal(r.pass, false)
  assert.equal(r.detail.inView, false)
})

test('depth: every corner between near and far passes; too close fails with both ends', () => {
  const lay = layout(camera({}, { depthRange: { near: 300, far: 3000 } }), part())
  const r = judge(sees(), lay)
  assert.equal(r.pass, true, JSON.stringify(r))
  assert.deepEqual(r.detail.depth, { near: 960, far: 1000 })
  const close = judge(sees(), layout(camera({}, { depthRange: { near: 980, far: 3000 } }), part()))
  assert.equal(close.pass, false)
  assert.equal(close.violations[0].kind, 'depth_out_of_range')
})

test('no pixels asked and no depth range: answered by the view alone, and the pixels stay unsaid (ADR-209)', () => {
  const r = judge(sees(), layout(camera(), part()))
  assert.equal(r.pass, true, JSON.stringify(r))
  assert.equal(r.detail.pixels, undefined)
})

test('nothing is filled in: a missing declaration blocks the check and says what to declare', () => {
  // No resolution, but pixels asked.
  let r = judge(sees({ minPixels: 50 }), layout(camera(), part()))
  assert.match(r.blockedBy.join(' '), /declares no resolution/)
  // No field of view.
  r = judge(sees(), layout({ ...camera({}, { depthRange: { near: 1, far: 2 } }), camera: { depthRange: { near: 1, far: 2 } } }, part()))
  assert.match(r.blockedBy.join(' '), /no field of view/)
  // A wrist camera is not judged yet, and says why.
  r = judge(sees(), layout(camera({ parentRef: 'flange' }, { depthRange: { near: 300, far: 3000 } }), part()))
  assert.match(r.blockedBy.join(' '), /rides on "flange"/)
  // A part without a box size.
  r = judge(sees(), layout(camera({}, { depthRange: { near: 300, far: 3000 } }), { ref: 'part', type: 'Solid', position: { x: 0, y: 0, z: 0 } }))
  assert.match(r.blockedBy.join(' '), /no box size/)
})

test('a ref that names nothing, or names the wrong kind of thing, is a malformed document', () => {
  assert.throws(() => resolveSensingOperands(sees({ camera: 'nope' }), layout(part())), MalformedSensingPredicate)
  assert.throws(() => resolveSensingOperands(sees({ target: 'cam' }), layout(camera())), MalformedSensingPredicate)
  assert.throws(() => resolveSensingOperands(sees({ camera: 'part' }), layout(part())), /not a camera/)
  assert.throws(() => resolveSensingOperands(sees({ minPixels: -1 }), layout(camera(), part())), /minPixels/)
})

test('judgeCameraSees asks only what was asked: no depth range, no depth answer', () => {
  const lay = layout(camera({}, { resolution: { width: 640, height: 480 } }), part())
  const r = judge(sees({ minPixels: 1 }), lay)
  assert.equal(r.detail.depth, undefined)
  assert.equal(typeof judgeCameraSees, 'function')
})

// ── can it be gripped ────────────────────────────────────────────────────────

test('a jaw: some side of the part fits the stroke (width + clearance ≤ max, width ≥ min)', () => {
  // 100 × 60 × 40: 40 + 10 ≤ 60 fits.
  let r = judge(fits(), layout(tcp({ kind: 'parallelJaw', maxOpening: 60, fingerClearance: 10 }), part()))
  assert.equal(r.pass, true, JSON.stringify(r))
  assert.equal(r.detail.across, 'z')
  assert.equal(r.detail.minOpeningAsked, false, 'the lower bound was not asked — and says so')
  // Too narrow a stroke for every side.
  r = judge(fits(), layout(tcp({ kind: 'parallelJaw', maxOpening: 45, fingerClearance: 10 }), part()))
  assert.equal(r.pass, false)
  assert.equal(r.violations[0].kind, 'no_side_fits_stroke')
  assert.deepEqual(r.violations[0].widths, [100, 60, 40])
  // A part thinner than the jaw closes: minOpening asked.
  r = judge(fits(), layout(tcp({ kind: 'parallelJaw', maxOpening: 200, minOpening: 120 }), part()))
  assert.equal(r.pass, false)
  // Exactly at the edges passes (≤ / ≥).
  r = judge(fits(), layout(tcp({ kind: 'parallelJaw', maxOpening: 50, minOpening: 40, fingerClearance: 10 }), part()))
  assert.equal(r.pass, true)
})

test('a jaw with a grip depth: the fingers are that long and the part reaches that far along the approach', () => {
  const hand = (len) => ({ kind: 'parallelJaw', maxOpening: 60, fingerClearance: 10,
    body: { kind: 'cylinder', radius: 30, length: 78 }, fingers: { length: len, thickness: 12, width: 20 } })
  let r = judge(fits({ gripDepth: 30 }), layout(tcp(hand(72)), part()))
  assert.equal(r.pass, true, JSON.stringify(r))
  r = judge(fits({ gripDepth: 80 }), layout(tcp(hand(72)), part()))
  assert.equal(r.pass, false)
  assert.equal(r.violations[0].kind, 'grip_too_shallow')
  // No fingers declared: the depth cannot be judged — blocked, not assumed.
  r = judge(fits({ gripDepth: 30 }), layout(tcp({ kind: 'parallelJaw', maxOpening: 60 }), part()))
  assert.match(r.blockedBy.join(' '), /declares no fingers/)
})

test('a cup: the widest face of the part is at least as wide as the cup', () => {
  let r = judge(fits(), layout(tcp({ kind: 'suction', cupDiameter: 40 }), part()))
  assert.equal(r.pass, true)
  assert.equal(r.detail.face, 'xy')
  assert.equal(r.detail.faceShortSide, 60)
  r = judge(fits(), layout(tcp({ kind: 'suction', cupDiameter: 80 }), part()))
  assert.equal(r.pass, false)
  assert.equal(r.violations[0].kind, 'no_face_for_cup')
  assert.equal(judgeHandFits({ hand: { kind: 'suction', cupDiameter: 60, ref: 'tcp' }, target: { ref: 'part', size: { x: 100, y: 60, z: 40 } }, gripDepth: null }).pass, true)
})

test('a grip depth asked of a cup is not dropped silently — the check is blocked', () => {
  const r = judge(fits({ gripDepth: 30 }), layout(tcp({ kind: 'suction', cupDiameter: 40 }), part()))
  assert.match(r.blockedBy.join(' '), /suction cup/)
})

test('no hand declared blocks the check', () => {
  const r = judge(fits(), layout(tcp(null), part()))
  assert.match(r.blockedBy.join(' '), /declares no hand/)
})

// ── through the validator ────────────────────────────────────────────────────

test('the validator resolves the layout: pass / fail / blocked land in checkResults with the reasons', () => {
  const doc = {
    version: 'context/0.7',
    specification: { layout: layout(camera({}, { depthRange: { near: 300, far: 3000 } }), part(),
      tcp({ kind: 'parallelJaw', maxOpening: 45, fingerClearance: 10 })) },
    acceptance: [
      { ref: 'a_sees', mode: 'static', predicate: sees() },
      { ref: 'a_fits', mode: 'static', predicate: fits() },
      { ref: 'a_pixels', mode: 'static', predicate: sees({ minPixels: 50 }) },
    ],
  }
  const res = validateContext(doc)
  const by = Object.fromEntries(res.checkResults.map(r => [r.check, r]))
  assert.equal(by.a_sees.status, 'pass')
  assert.equal(by.a_fits.status, 'fail')
  assert.equal(by.a_fits.violations[0].kind, 'no_side_fits_stroke')
  assert.equal(by.a_pixels.status, 'blocked')
  assert.match(by.a_pixels.needs.join(' '), /declares no resolution/)
  // A missing declaration is not a question: blockedBy (the Questions-tab refs) stays empty.
  assert.deepEqual(by.a_pixels.blockedBy, [])
  assert.ok(!res.blockedChecks.some(b => b.check === 'a_pixels'))
})

test('the validator reports a ref that names nothing as an error, not a crash', () => {
  const doc = {
    version: 'context/0.7',
    specification: { layout: layout(part()) },
    acceptance: [{ ref: 'a_sees', mode: 'static', predicate: sees({ camera: 'ghost' }) }],
  }
  const res = validateContext(doc)
  assert.ok(res.errors.some(e => /a_sees.*"ghost" is not an entity/.test(e)), res.errors.join('\n'))
})

// ── a place to look at (ADR-208) ─────────────────────────────────────────────

/** The camera `h` mm above a part 100 × 60 × 40 on the floor, with a place on its top. */
const mark = (extra = {}, at = { x: 0, y: 0, z: 20 }) => ({ ref: 'mark', type: 'CoordinateFrame', name: 'Mark', parentRef: 'part', position: at, lookArea: { size: [30, 30] }, ...extra })
const above = (h, ...places) => layout(camera({ position: { x: 0, y: 0, z: 40 + h } }, { depthRange: { near: 1, far: 3000 }, resolution: { width: 1280, height: 720 } }), part(), ...places)
const seesMark = (extra = {}) => sees({ target: 'mark', ...extra })
/** The least whole mm above the top from which it is all in view. */
const leastHeight = (predicate, ...places) => {
  for (let h = 1; h < 1000; h++) if (judge(predicate, above(h, ...places)).detail.inView) return h
  return null
}

test('a mark is seen from nearer than the whole part, and a margin asks for more room', () => {
  const need = (halfX, halfY) => Math.ceil(Math.max(halfX / Math.tan(0.5), halfY / Math.tan(0.4)))
  assert.equal(leastHeight(sees()), need(50, 30))
  assert.equal(leastHeight(sees({ margin: 10 })), need(60, 40))
  assert.equal(leastHeight(seesMark(), mark()), need(15, 15))
  assert.equal(leastHeight(seesMark({ margin: 10 }), mark()), need(25, 25))
  // Off the middle of the part it is the far edge that counts.
  assert.equal(leastHeight(seesMark(), mark({}, { x: 30, y: 10, z: 20 })), need(45, 25))
})

test('a place is asked about its own pixels, and that it is turned to the camera', () => {
  const r = judge(seesMark({ minPixels: 50 }), above(400, mark()))
  assert.equal(r.pass, true, JSON.stringify(r))
  // 30 mm at 400 mm, across the 720 px that cover 2·tan 0.4: 63.9 px; across the 1280: 87.9.
  assert.ok(Math.abs(r.detail.pixels - 63.9) < 0.1, r.detail.pixels)
  const under = judge(seesMark(), above(400, mark({ rotation: { x: 1, y: 0, z: 0, w: 0 } }, { x: 0, y: 0, z: -20 })))
  assert.deepEqual(under.violations.map(v => v.kind), ['faces_away'])
})

test('a place waits for a size and for a part that has a place, and says so by its name', () => {
  assert.match(judge(seesMark(), above(400, mark({ lookArea: {} }))).blockedBy.join(' '), /“Mark” has no size/)
  const lost = above(400, mark())
  delete lost.entities.find(e => e.ref === 'part').position
  assert.match(judge(seesMark(), lost).blockedBy.join(' '), /hangs from "part"/)
})

test('a margin that is not a length is refused, and a hand is not asked one', () => {
  assert.throws(() => judge(sees({ margin: 0 }), above(400)), MalformedSensingPredicate)
  assert.throws(() => judge(fits({ margin: 5 }), layout(part(), tcp({ kind: 'parallelJaw', maxOpening: 80 }))), MalformedSensingPredicate)
})
