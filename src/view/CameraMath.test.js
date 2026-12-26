import { test } from 'node:test'
import assert from 'node:assert/strict'
import { facePose, reframed, panIntoRect, focusPose, clipPlanesFor, lerpVec, frustumForDistance, distanceForFrustum } from './CameraMath.js'

const C0 = { x: 0, y: 0, z: 0 }

// ── focusPose: fits the sphere at the right distance, keeps the direction ────

test('focusPose sits `dist` from centre along the given direction', () => {
  const dir = { x: 1, y: -0.7, z: 0.5 }
  const p = focusPose(C0, 5, dir, 50)
  const d = Math.hypot(p.position.x, p.position.y, p.position.z)
  assert.ok(Math.abs(d - p.dist) < 1e-9, 'camera distance equals dist')
  // dist = radius / sin(fov/2) * 1.3
  const expect = 5 / Math.sin(25 * Math.PI / 180) * 1.3
  assert.ok(Math.abs(p.dist - expect) < 1e-6)
  // position is parallel to dir
  const len = Math.hypot(dir.x, dir.y, dir.z)
  assert.ok(Math.abs(p.position.x / p.dist - dir.x / len) < 1e-9)
})

test('focusPose targets the sphere centre and offsets a non-origin centre', () => {
  const center = { x: 10, y: -4, z: 2 }
  const p = focusPose(center, 3, { x: 0, y: -1, z: 0 }, 50)
  assert.deepEqual(p.target, center)
  const d = Math.hypot(p.position.x - center.x, p.position.y - center.y, p.position.z - center.z)
  assert.ok(Math.abs(d - p.dist) < 1e-9, 'distance is measured from the centre, not origin')
})

test('focusPose falls back to a 3/4 view for a zero-length direction', () => {
  const p = focusPose(C0, 2, { x: 0, y: 0, z: 0 }, 50)
  assert.ok(Number.isFinite(p.position.x) && p.position.x > 0)
  assert.ok(p.position.z > 0, 'fallback lifts the camera above the plane')
})

test('focusPose clamps a degenerate (zero) radius without NaN', () => {
  const p = focusPose(C0, 0, { x: 1, y: 0, z: 0 }, 50)
  assert.ok(Number.isFinite(p.dist) && p.dist > 0)
})

// ── clipPlanesFor: near scales WITH the scene, floored not capped ────────────

test('clipPlanesFor floors near at 0.01 for small (meter-scale) scenes', () => {
  // radius 5 → radius·0.001 = 0.005, below the floor → clamps up to 0.01.
  const { near } = clipPlanesFor(5, 13, 100)
  assert.equal(near, 0.01)
})

test('clipPlanesFor scales near UP for large (mm-authored) scenes', () => {
  // The regression: a mm-scale layout (radius ~1400) must NOT pin near at 0.01,
  // or Z=0 depth precision collapses and coplanar surfaces Z-fight ("gabigabi").
  const radius = 1400
  const dist = focusPose(C0, radius, { x: 1, y: -0.7, z: 0.5 }, 60).dist
  const { near, far } = clipPlanesFor(radius, dist, 100)
  assert.equal(near, radius * 0.001)                 // = 1.4, well above 0.01
  assert.ok(near > 0.01, 'near lifts off the floor for a large scene')
  // near stays in front of the nearest visible geometry (front of the sphere),
  // so scaling it up never clips the model.
  assert.ok(near < dist - radius, 'near does not clip the framed geometry')
  // Near:far ratio is bounded enough for a 24-bit depth buffer (was ~1:1e6).
  assert.ok(far / near < 1e5, 'near:far ratio stays within depth precision')
})

test('clipPlanesFor never shrinks far below the camera current far', () => {
  const { far } = clipPlanesFor(2, 6, 5000)
  assert.equal(far, 5000, 'far grows monotonically, never reduced')
})

// ── frustum ⇄ distance: the ADR-072 projection-swap matching pair ────────────

test('frustumForDistance/distanceForFrustum are exact inverses (round-trip identity)', () => {
  for (const fov of [30, 60, 90]) {
    for (const dist of [0.5, 12, 300]) {
      const f = frustumForDistance(dist, fov)
      assert.ok(Math.abs(distanceForFrustum(f, fov) - dist) < 1e-9)
    }
    for (const frustum of [2, 50, 500]) {
      const d = distanceForFrustum(frustum, fov)
      assert.ok(Math.abs(frustumForDistance(d, fov) - frustum) < 1e-9)
    }
  }
})

test('frustumForDistance matches the perspective vertical extent (fov=60, dist=10)', () => {
  // 2 · 10 · tan(30°) — the vertical world extent a fov-60 camera frames at 10 units
  assert.ok(Math.abs(frustumForDistance(10, 60) - 2 * 10 * Math.tan(Math.PI / 6)) < 1e-12)
})

test('frustumForDistance is positive and monotonic in dist', () => {
  const a = frustumForDistance(1, 60), b = frustumForDistance(2, 60)
  assert.ok(a > 0 && b > a)
})

// ── lerpVec: identity at the endpoints (the flight lands exactly) ────────────

test('lerpVec is exact at e=0 and e=1 (flight lands on the end pose)', () => {
  const a = { x: 1, y: 2, z: 3 }, b = { x: -4, y: 5, z: 9 }
  assert.deepEqual(lerpVec(a, b, 0), a)
  assert.deepEqual(lerpVec(a, b, 1), b)
  assert.deepEqual(lerpVec(a, b, 0.5), { x: -1.5, y: 3.5, z: 6 })
})

// ── panIntoRect: a thing under a panel comes into what is left of the view ───

const POSE = { position: { x: 0, y: -10, z: 0 }, target: C0, up: { x: 0, y: 0, z: 1 } }
const VIEW = { width: 400, height: 800, fovDeg: 60, ortho: false }
const TOP_HALF = { left: 0, top: 40, right: 400, bottom: 380 }

/** Where a point stands on screen, by the same pinhole the renderer uses (looking along +Y). */
const screenOf = (p, cam) => {
  const perPx = frustumForDistance(p.y - cam.y, VIEW.fovDeg) / VIEW.height
  return { x: 200 + (p.x - cam.x) / perPx, y: 400 - (p.z - cam.z) / perPx }
}

test('panIntoRect: a point under the panel goes to the middle of the free part, and only up/down', () => {
  const p = { x: 1, y: 2, z: -3 }
  const before = screenOf(p, POSE.position)
  assert.ok(before.y > TOP_HALF.bottom)
  const moved = panIntoRect(p, POSE, VIEW, TOP_HALF)
  const after = screenOf(p, moved.position)
  assert.ok(Math.abs(after.y - 210) < 1e-6)
  assert.ok(Math.abs(after.x - before.x) < 1e-6)
  // Same direction, same distance: the target moved with the camera.
  assert.ok(Math.abs(moved.target.y - moved.position.y - 10) < 1e-9)
  assert.ok(Math.abs(moved.target.z - moved.position.z) < 1e-9)
})

test('panIntoRect: a point already in sight, or behind the camera, moves nothing', () => {
  assert.equal(panIntoRect({ x: 0, y: 0, z: 1 }, POSE, VIEW, TOP_HALF), null)
  assert.equal(panIntoRect({ x: 0, y: -20, z: 0 }, POSE, VIEW, TOP_HALF), null)
})

test('panIntoRect: orthographic size does not depend on how far the point is', () => {
  const at = (y) => panIntoRect({ x: 0, y, z: -3 }, POSE, { ...VIEW, ortho: true }, TOP_HALF).position.z
  assert.ok(Math.abs(at(0) - at(5)) < 1e-9)
})

// ── reframed: what a tried value places comes into the free part (ADR-206 D4) ──

const SPHERE = { center: { x: 0, y: 0, z: 2 }, radius: 2 }
const ENDS = [{ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 4 }]

test('reframed: both ends land in the free part, from any start, and a second try moves nothing', () => {
  for (const from of [-3, -10, -400]) {
    const start = { ...POSE, position: { x: 0, y: from, z: 0 } }
    const end = reframed(ENDS, SPHERE, start, VIEW, TOP_HALF)
    assert.ok(end, `from ${from}`)   // too near, half under the panel, or a dot
    for (const p of ENDS) {
      const { x, y } = screenOf(p, end.position)
      assert.ok(x > TOP_HALF.left && x < TOP_HALF.right && y > TOP_HALF.top && y < TOP_HALF.bottom, `${from}: ${x}, ${y}`)
    }
    // Large enough to read: the line takes at least half of the free height.
    assert.ok(screenOf(ENDS[0], end.position).y - screenOf(ENDS[1], end.position).y > 170)
    assert.equal(reframed(ENDS, SPHERE, { ...end, up: POSE.up }, VIEW, TOP_HALF), null)
  }
})

// ── facePose: a face square to the screen, clear of the panels (ADR-210 D3) ──

test('facePose looks at each face of a box nearly square, up stays up, and the box is in the free part', () => {
  const view = { width: 386, height: 684, fovDeg: 60, ortho: false }
  const rect = { left: 24, top: 60, right: 362, bottom: 520 }
  const pose = { position: { x: 400, y: -300, z: 250 }, target: C0, up: { x: 0, y: 0, z: 1 } }
  const X = { x: 1, y: 0, z: 0 }, Y = { x: 0, y: 1, z: 0 }, Z = { x: 0, y: 0, z: 1 }
  for (const [normal, edges] of [[Z, [X, Y]], [X, [Y, Z]], [Y, [Z, X]]]) for (const sign of [1, -1]) {
    const out = { x: normal.x * sign, y: normal.y * sign, z: normal.z * sign }
    const end = facePose(out, edges, { center: C0, radius: 50 }, pose, view, rect)
    const d = { x: end.position.x - end.target.x, y: end.position.y - end.target.y, z: end.position.z - end.target.z }
    const square = (d.x * out.x + d.y * out.y + d.z * out.z) / Math.hypot(d.x, d.y, d.z)
    assert.ok(square > 0.98 && square < 0.99, `${JSON.stringify(out)}: ${square}`)
    assert.deepEqual(end.up, { x: 0, y: 0, z: 1 })
    const corners = [-50, 50].flatMap(a => [{ x: a, y: 0, z: 0 }, { x: 0, y: a, z: 0 }, { x: 0, y: 0, z: a }])
    assert.equal(reframed(corners, { center: C0, radius: 50 }, end, view, rect), null, 'all of it is in sight')
  }
})

test('a lying face keeps the side the person looked from in front', () => {
  const view = { width: 1000, height: 1000, fovDeg: 60, ortho: false }
  const rect = { left: 0, top: 0, right: 1000, bottom: 1000 }
  const from = (position) => facePose({ x: 0, y: 0, z: 1 }, [{ x: 1, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }], { center: C0, radius: 50 }, { position, target: C0, up: { x: 0, y: 0, z: 1 } }, view, rect).position
  assert.ok(from({ x: 400, y: -100, z: 200 }).x > 1)
  assert.ok(from({ x: 100, y: -400, z: 200 }).y < -1)
})
