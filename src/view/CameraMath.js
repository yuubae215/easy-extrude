/**
 * CameraMath — pure arithmetic for the focus/frame camera flight (ADR-068).
 *
 * Pure and THREE-free (bare `node --test` lane): every function maps plain
 * number records to number records. `SceneView.focusPose` and `CameraFlight`
 * apply the results to THREE vectors; `AppController._animate` owns the clock.
 *
 * The framing derivation (`focusPose`) is the ONE source shared by the instant
 * path (`SceneView.fitCameraToSphere`) and the animated path (`CameraFlight`),
 * so a "frame the scene" jump and a "frame the selection" flight can never
 * drift apart (核 §1.1 single source). Everything is deterministic.
 */
import { mm } from '../domain/worldUnits.js'

import { MM_PER_METER } from '../domain/worldUnits.js'

/**
 * Framing radius floors, in world units (mm — ADR-136). Both used to be bare
 * metre-era literals scattered across `AppController` (`0.5` in `_focusSphere`,
 * `1` and `10` in `_frameLayoutDsl`), which is why ADR-136's mm decision could
 * not reach them: a floor spelled as a naked number does not say what it
 * measures. Expressed against the unit authority they are readable as physical
 * sizes, the same idiom ADR-136 used for the robot seed (ADR-137).
 *
 * `MIN_FRAME_RADIUS` (50mm = one default-cube half-extent) keeps a single small
 * part from being framed so closely the camera ends up inside it.
 * `EMPTY_SCENE_RADIUS` (1m) is what "frame nothing" means — a workspace-sized
 * view, not a pinhole.
 */
export const MIN_FRAME_RADIUS   = MM_PER_METER * 0.05
export const EMPTY_SCENE_RADIUS = MM_PER_METER

/**
 * Radius of the sphere the BOOT opening shot frames — a WORKSPACE around the
 * starter part, not the part itself (ADR-137).
 *
 * Expressed as a radius rather than as extra camera headroom because the framed
 * radius is what the rest of the stage derives from: `SceneView._updateGridScale`
 * sizes the ground grid from it and `SceneStage.setScale` sizes the floor light
 * pool from that same power-of-10 step. Pulling the camera back without telling
 * those two leaves the opening shot correctly framed over a grid and pool sized
 * for a closer eye — one number for "how big is the view" keeps camera, grid and
 * stage on the same page (§1.1). (Until ADR-166 M2 the stage step also thinned a
 * depth fog; the fog left with the Void Grid atmosphere.)
 *
 * 300mm reproduces the opening shot this app shipped with: the old hand-authored
 * pose sat 7.81 units from the 1m starter cube's 0.866 half-diagonal, putting the
 * cube at ~11% of screen height, and `dist = radius / sin(fov/2) · 1.3` puts the
 * camera 780mm from a 300mm sphere at the boot FOV of 60°. Framing the scene at
 * boot without this would swap a familiar wide shot for a tight one — a change to
 * the product nobody asked for.
 */
export const BOOT_VIEW_RADIUS = MM_PER_METER * 0.3

/**
 * The opening shot's orbital DIRECTION — front (+X), right (−Y), above (+Z).
 *
 * A direction, not a pose: `focusPose` keeps the current orbital direction and
 * computes the distance from the framed radius, so the camera's constructed
 * position only ever contributed its direction. It used to be written
 * `camera.position.set(6, -4, 3)`, where the 6/−4/3 read as a distance and was
 * one — a metre-era one, which is how the camera ended up 7.81mm from a scene
 * measured in millimetres (ADR-137). Split out so the part that MEANS something
 * survives a unit decision and the part that does not cannot be mistaken for it.
 */
export const BOOT_VIEW_DIRECTION = Object.freeze({ x: 0.77, y: -0.51, z: 0.38 })

/**
 * Compute the camera pose that frames a bounding sphere, keeping the current
 * orbital direction — the THREE-free core of the old `fitCameraToSphere` math
 * (SceneView). The camera sits `dist` away from `center` along `dir`, where
 * `dist` fits the sphere into the vertical FOV with a 1.3× margin.
 *
 * @param {{x:number,y:number,z:number}} center  sphere centre (world)
 * @param {number} radius  sphere radius (world units; clamped ≥ 1e-6)
 * @param {{x:number,y:number,z:number}} dir  current view direction
 *   (camera − target); zero-length falls back to a 3/4 view
 * @param {number} fovDeg  perspective vertical FOV in degrees
 * @param {number} [margin=1.3]  distance multiplier (headroom around the sphere)
 * @returns {{position:{x:number,y:number,z:number},
 *            target:{x:number,y:number,z:number}, dist:number}}
 */
export function focusPose(center, radius, dir, fovDeg, margin = 1.3) {
  const r = Math.max(radius, 1e-6)
  const halfFovRad = (fovDeg * 0.5) * Math.PI / 180
  const dist = (r / Math.sin(halfFovRad)) * margin

  // Normalise the orbital direction; fall back to a pleasant 3/4 view.
  let dx = dir.x, dy = dir.y, dz = dir.z
  let len = Math.hypot(dx, dy, dz)
  if (!(len > 1e-5)) { dx = 1; dy = -0.7; dz = 0.5; len = Math.hypot(dx, dy, dz) }
  const s = dist / len

  return {
    position: { x: center.x + dx * s, y: center.y + dy * s, z: center.z + dz * s },
    target:   { x: center.x, y: center.y, z: center.z },
    dist,
  }
}

/**
 * Absolute near-plane floor — **0.01 mm** (ADR-137 D1/D2「宣言された物理長」), so
 * tiny scenes keep a small near. The value is unchanged; what is new is that it
 * names its unit instead of being a bare world-unit literal.
 */
const NEAR_FLOOR = mm(0.01)

/**
 * Clip planes that frame a bounding sphere at camera distance `dist`, sharing
 * the framing derivation with `focusPose` (核 §1.1 single source — both the
 * instant `fitCameraToSphere` and the animated `CameraFlight` consume this).
 *
 * The near plane SCALES WITH the scene (`radius · 0.001`, floored at
 * `NEAR_FLOOR`), it is not capped at it. A fixed 0.01 near in a scene that is
 * thousands of units across (mm-authored layouts) collapses depth-buffer
 * precision at Z=0, so coplanar surfaces — a Solid's base and a Zone fill plane
 * both at Z=0 — Z-fight into shimmering "gabigabi" shading even though a
 * `polygonOffset` is meant to separate them. Scaling near with the scene keeps
 * the near:far ratio bounded, restoring precision where the geometry actually
 * sits. The `radius · 0.001` term stays well in front of the nearest visible
 * geometry (`dist − radius`), so nothing is clipped.
 *
 * Far never shrinks below the camera's current far (monotone growth as scenes
 * or selections are framed), matching the pre-extraction behaviour.
 *
 * @param {number} radius   bounding-sphere radius (world units)
 * @param {number} dist     camera→target distance (world units, from focusPose)
 * @param {number} currentFar  the camera's present far plane (never reduced)
 * @returns {{near:number, far:number}}
 */
export function clipPlanesFor(radius, dist, currentFar) {
  const r = Math.max(radius, 0)
  return {
    near: Math.max(NEAR_FLOOR, r * 0.001),
    far:  Math.max(currentFar, dist * 2 + r * 4),
  }
}

/**
 * Vertical extent (world units) a perspective camera at distance `dist` frames
 * on a plane through its target — i.e. the orthographic frustum height that
 * MATCHES the perspective framing at the moment of a projection swap
 * (ADR-072 decision 1: Map Mode enter). Inverse of `distanceForFrustum`.
 *
 * @param {number} dist  camera→target distance (world units, > 0)
 * @param {number} fovDeg  perspective vertical FOV in degrees ∈ (0, 180)
 * @returns {number} frustum height = 2·dist·tan(fov/2)
 */
export function frustumForDistance(dist, fovDeg) {
  return 2 * dist * Math.tan((fovDeg * 0.5) * Math.PI / 180)
}

/**
 * Camera→target distance at which a perspective camera frames `frustum`
 * world units vertically — the staging distance for the Map Mode EXIT swap
 * (ADR-072 decision 1). Inverse of `frustumForDistance` (round-trip identity
 * is machine-tested).
 *
 * @param {number} frustum  orthographic frustum height (world units, > 0)
 * @param {number} fovDeg  perspective vertical FOV in degrees ∈ (0, 180)
 * @returns {number} dist = frustum / (2·tan(fov/2))
 */
export function distanceForFrustum(frustum, fovDeg) {
  return frustum / (2 * Math.tan((fovDeg * 0.5) * Math.PI / 180))
}

/**
 * The camera pose moved sideways and up/down (same direction, same distance) so that
 * `point` stands inside `rect` on screen — for a thing selected from a panel that may
 * itself cover it (#499). An axis already inside is left alone; one outside goes to the
 * middle of the rect.
 *
 * @param {{x:number,y:number,z:number}} point  world
 * @param {{position:{x:number,y:number,z:number}, target:{x:number,y:number,z:number}, up:{x:number,y:number,z:number}}} pose
 * @param {{width:number, height:number, fovDeg:number, ortho:boolean}} view  the canvas (px) and its projection
 * @param {{left:number, top:number, right:number, bottom:number}} rect  px from the canvas's top left
 * @returns {{position:{x:number,y:number,z:number}, target:{x:number,y:number,z:number}}|null}
 *   null: already inside, or behind the camera — where no sideways move helps
 */
export function panIntoRect(point, pose, view, rect) {
  const seen = onScreen(point, pose, view)
  if (!seen) return null
  const { x, y, right, above, worldPerPx } = seen
  const { position, target } = pose
  const goalX = x >= rect.left && x <= rect.right  ? x : (rect.left + rect.right) / 2
  const goalY = y >= rect.top  && y <= rect.bottom ? y : (rect.top + rect.bottom) / 2
  if (goalX === x && goalY === y) return null

  // The camera goes the opposite way to the point on screen.
  const r = (x - goalX) * worldPerPx
  const a = (goalY - y) * worldPerPx
  const moved = p => ({
    x: p.x + right.x * r + above.x * a,
    y: p.y + right.y * r + above.y * a,
    z: p.z + right.z * r + above.z * a,
  })
  return { position: moved(position), target: moved(target) }
}

/** Where a point stands on screen (px), with the camera's axes there; null behind the camera. */
function onScreen(point, { position, target, up }, view) {
  const forward = unit(sub(target, position))
  const right   = unit(cross(forward, up))
  const above   = cross(right, forward)
  const to      = sub(point, position)
  const depth   = dot(to, forward)
  if (!(depth > 0)) return null
  const scaleAt    = view.ortho ? Math.hypot(...Object.values(sub(target, position))) : depth
  const worldPerPx = frustumForDistance(scaleAt, view.fovDeg) / view.height
  return {
    x: view.width  / 2 + dot(to, right) / worldPerPx,
    y: view.height / 2 - dot(to, above) / worldPerPx,
    right, above, worldPerPx,
  }
}

/** Are all the points inside `rect` on screen? The arguments are `panIntoRect`'s. */
function allInRect(points, pose, view, rect) {
  return points.every(p => {
    const seen = onScreen(p, pose, view)
    return seen !== null && seen.x >= rect.left && seen.x <= rect.right && seen.y >= rect.top && seen.y <= rect.bottom
  })
}

/**
 * The pose that shows a whole sphere inside `rect`, in the current direction — `focusPose`
 * for a canvas that a panel partly covers (ADR-206 D4).
 * @returns {{position:{x:number,y:number,z:number}, target:{x:number,y:number,z:number}, dist:number, radius:number}}
 *   `radius` = the sphere as large as the whole canvas has to show, for `clipPlanesFor`
 */
export function sphereIntoRect(center, radius, pose, view, rect) {
  const wide = radius * view.height / Math.max(1, Math.min(rect.right - rect.left, rect.bottom - rect.top))
  const at   = focusPose(center, wide, sub(pose.position, pose.target), view.fovDeg)
  const cx = (rect.left + rect.right) / 2, cy = (rect.top + rect.bottom) / 2
  const moved = panIntoRect(center, { ...at, up: pose.up }, view, { left: cx, right: cx, top: cy, bottom: cy })
  return { ...at, ...moved, radius: wide }
}

/** Further away than this many times the framing distance, a thing in sight is a dot. */
const FAR_OFF = 3

/**
 * The pose that shows `sphere` in `rect`, or null when `points` can be read as they
 * are: all in sight, and the camera not far off (ADR-206 D4).
 * @param {number} [farOff]  how many times the framing distance is far; less for what is read off the thing itself
 * @returns {ReturnType<typeof sphereIntoRect>|null}
 */
export function reframed(points, { center, radius }, pose, view, rect, farOff = FAR_OFF) {
  const end = sphereIntoRect(center, radius, pose, view, rect)
  const away = Math.hypot(...Object.values(sub(pose.position, pose.target)))
  return away <= farOff * end.dist && allInRect(points, pose, view, rect) ? null : end
}

/** How far off square a face is looked at: `up` stays the world's, so straight down has no way up. */
const OFF_SQUARE = 10 * Math.PI / 180

/**
 * The pose that looks at one face of a box, its edges along the screen's (ADR-210 D3): a stroke
 * from corner to corner on the screen is then one from corner to corner on the face.
 * @param {{x:number,y:number,z:number}} normal  out of the face, world
 * @param {{x:number,y:number,z:number}[]} edges  the two unit directions of its edges, world
 * @param {{center: {x:number,y:number,z:number}, radius: number}} sphere  around the box
 * @returns {ReturnType<typeof sphereIntoRect> & {up: {x:number,y:number,z:number}}}  the rest are `panIntoRect`'s
 */
export function facePose(normal, edges, { center, radius }, pose, view, rect) {
  const from = unit(sub(pose.position, pose.target))
  // On a lying face the nearest side stays in front; a standing one is looked at from a little above.
  const lying = Math.abs(normal.z) > 0.9
  const rank = e => (lying ? dot(e, from) : e.z)
  const lean = edges.flatMap(e => [e, sub({ x: 0, y: 0, z: 0 }, e)]).reduce((best, e) => (rank(e) > rank(best) ? e : best))
  const c = Math.cos(OFF_SQUARE), s = Math.sin(OFF_SQUARE)
  const dir = { x: normal.x * c + lean.x * s, y: normal.y * c + lean.y * s, z: normal.z * c + lean.z * s }
  const up = { x: 0, y: 0, z: 1 }
  return { ...sphereIntoRect(center, radius, { position: dir, target: { x: 0, y: 0, z: 0 }, up }, view, rect), up }
}

const sub   = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z })
const dot   = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z
const cross = (a, b) => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x })
const unit  = (a) => { const l = Math.hypot(a.x, a.y, a.z) || 1; return { x: a.x / l, y: a.y / l, z: a.z / l } }

/**
 * Linear interpolation between two 3-vectors at eased fraction `e`.
 * @param {{x:number,y:number,z:number}} a
 * @param {{x:number,y:number,z:number}} b
 * @param {number} e  eased progress ∈ [0,1]
 * @returns {{x:number,y:number,z:number}}
 */
export function lerpVec(a, b, e) {
  return {
    x: a.x + (b.x - a.x) * e,
    y: a.y + (b.y - a.y) * e,
    z: a.z + (b.z - a.z) * e,
  }
}
