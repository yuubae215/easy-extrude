/**
 * PartsInPicture: does the camera find the part wherever it lies (ADR-233)? The check `camera_sees`
 * asks it of the one part that is drawn, alone. Here it is asked of every part of the tray:
 *
 *   one   the picture of that check, taken once, has it in it;
 *   own   it has not, but the same picture taken over that part would: the camera on the wrist goes there at the
 *         same height, turned the same way;
 *   none  neither has.
 *
 * "In it" is what the check asks (`judgeCameraSees`: inside the view, pixels, depth, no hand in front, the arm gets there and touches
 * nothing), and that enough of the part is not covered by what lies or stands before it. How much is
 * enough is a fact of the camera and what reads its pictures (`camera.minVisible`); while nobody has said it, only a part of
 * which nothing is seen is a no.
 *
 * The margin of the check, for a part off its spot, is not asked again: here each part is where it is. So a picture of its own
 * is the best there could be, straight over it.
 *
 * A camera that stands still, and one that is told a place to look at, take no picture of their own over a part.
 *
 * Not in it: light, glare, the likeness of one part to the next, the arm before a camera that stands still.
 *
 * Pure. As in `ArmPreconditions`, the arm's shape is handed in.
 *
 * @module context/PartsInPicture
 */

import { asksWristCamera, readWristCamera, STAGE } from './WristCamera.js'
import { judgeCameraSees, resolveSensingOperands, readTarget } from './SensingPreconditions.js'
import { readHold } from './GripPreconditions.js'
import { NEXT_PART } from './LyingPlaces.js'
import { cameraSensingOf } from '../domain/visionCamera.js'
import { isLookPlace } from '../domain/lookPlace.js'
import { rotateVec3 } from '../domain/rotateVec3.js'
import { axesOf } from '../robotics/armBody.js'

export const IN_PICTURE = Object.freeze({ ONE: 'one', OWN: 'own', NONE: 'none' })
/** Beside the kinds of `judgeCameraSees` and `judgeWristCamera`: something is before it. */
export const COVERED = 'covered'
/** Each face is looked at in so many places each way. */
const SPOTS = 8

const conj = (q) => ({ x: -q.x, y: -q.y, z: -q.z, w: q.w })
const plus = (a, b, t = 1) => ({ x: a.x + b.x * t, y: a.y + b.y * t, z: a.z + b.z * t })
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z

/**
 * @typedef {{kind: string, by: string|null, other: number|null, part: string|null, has: number|null, needs: number|null}} Unseen
 *   `kind`: of the violation, or `COVERED`; `by`: what is before it or touched, `other` which of the lying parts that is; `part`: of the arm or the hand; `has` / `needs`: pixels, or the share that is seen
 * @typedef {{is: string, share: number|null, why: Unseen|null, poses: number[][]|null}} Seen
 *   `share`: of the part that is not covered in the picture that has it; `why`: of the picture over it, or of the one there is; `poses`: of the arm, for a picture of its own
 * @typedef {import('../types/one-of').OneOf<{blockedBy: string[]}|{outline: {x: number, y: number}[]|null, of: (place: import('./LyingPlaces.js').LyingPlace) => Seen}>} Pictures
 *   `outline`: what the one picture covers, in the frame of the tray at the height of the drawn part's top; null = none can be taken
 */

/**
 * @param {import('./SupplySurvey.js').SupplyAsked} o @param {{holder: string, places: import('./LyingPlaces.js').LyingPlace[]}} lying
 * @returns {Pictures|null}  null = no check asks a camera for this part
 */
export function picturesOf(o, lying) {
  const p = o.picture
  if (!p) return null
  const { layout, armOf, enclosed, carry } = o, drawn = layout.entities.find(e => e.ref === carry.target), byRef = new Map(layout.entities.map(e => [e.ref, e]))
  const wrist = asksWristCamera(p, layout), alike = (/** @type {import('./LyingPlaces.js').LyingPlace} */ { stand }) => ({ ...drawn, parentRef: undefined, ...stand })
  const all = { ...layout, entities: [...layout.entities, ...lying.places.map((l, i) => ({ ...alike(l), ref: `${NEXT_PART} ${i + 1}` }))] }
  const read = wrist ? readWristCamera(p, all, armOf, enclosed) : resolveSensingOperands(p, layout), hold = /** @type {any} */ (readHold(carry, layout, armOf, { enclosed }))
  const blockedBy = [...('blockedBy' in read ? read.blockedBy : []), ...(hold.blockedBy ?? [])]
  if (blockedBy.length) return { blockedBy }

  const { operands } = /** @type {any} */ (read), { minVisible } = /** @type {any} */ (cameraSensingOf(byRef.get(p.camera)))
  const targetAt = place => /** @type {any} */ (readTarget(new Map([[carry.target, alike(place)]]), carry.target, 'camera_sees')).target
  const before = [
    ...hold.obstacles.filter(b => b.clearance === undefined).map(b => ({ by: b.ref, other: null, box: b.box })),
    ...lying.places.map((l, i) => ({ by: NEXT_PART, other: i, box: boxAt(l.stand, drawn.dimensions) })),
  ]
  const targets = new Map(lying.places.map(l => [l, targetAt(l)]))
  /** Of one part, from there: `ok` where the arm is not asked. */
  const look = (place, from, asksArm) => {
    const target = targets.get(place), i = lying.places.indexOf(place)
    const { stage, seen, violations, clear } = asksArm ? /** @type {any} */ (read).takeFrom(from, { target, margin: null })
      : (told => ({ stage: told.pass ? STAGE.YES : STAGE.SEEN, seen: told, violations: told.violations, clear: null }))(judgeCameraSees({ ...operands, target, margin: null, camera: { ...operands.camera, position: from.eye, rotation: from.rotation } }))
    if (stage === STAGE.SEEN) return { stage, share: null, poses: null, why: whyOf(violations[0], i) }
    const { share, most } = shareSeen(from.eye, target, before.filter(b => b.other !== i))
    if (share === 0 || (minVisible !== null && share < minVisible)) return { stage: STAGE.SEEN + 0.5, share, poses: null, why: { kind: COVERED, by: most?.by ?? null, other: most?.other ?? null, part: null, has: share, needs: minVisible } }
    return { stage, share, poses: clear ?? null, why: stage === STAGE.YES ? null : whyOf(violations[0], i) }
  }
  const whyOf = ({ kind, by = null, part = null, pixels = null, required = null }, i) => {
    const other = by?.startsWith(NEXT_PART) ? Number(by.slice(NEXT_PART.length + 1)) - 1 : null
    return { kind, by: other === null ? by : NEXT_PART, other: other === i ? null : other, part, has: pixels, needs: required }
  }
  const furthest = (tries) => tries.reduce((best, t) => (t.stage > best.stage ? t : best))

  // The one picture: of the turns the check says yes to, the one that has most of the parts in it.
  const looks = wrist ? /** @type {any} */ (read).looks : [{ eye: operands.camera.position, rotation: operands.camera.rotation }]
  const taken = wrist ? looks.filter(l => /** @type {any} */ (read).takeFrom(l).stage === STAGE.YES) : looks
  const pictures = taken.map(from => ({ from, seen: new Map(lying.places.map(l => [l, look(l, from, false)])) }))
  const count = ({ seen }) => [...seen.values()].filter(s => s.stage === STAGE.YES).length
  const one = pictures.length ? pictures.reduce((best, x) => (count(x) > count(best) ? x : best)) : null
  const goesOver = wrist && !isLookPlace(byRef.get(p.target))

  return {
    outline: one && viewAt(one.from, operands.camera.fov, byRef.get(lying.holder), Math.max(...targetAt({ stand: { position: drawn.position, rotation: drawn.rotation } }).corners.map(c => c.z))),
    of: (place) => {
      const inOne = one?.seen.get(place)
      if (inOne?.stage === STAGE.YES) return { is: IN_PICTURE.ONE, share: inOne.share, why: null, poses: null }
      if (!goesOver) return { is: IN_PICTURE.NONE, share: inOne?.share ?? null, why: inOne?.why ?? null, poses: null }
      const tries = looks.map(({ eye, rotation }) => {
        const along = rotateVec3({ x: 0, y: 0, z: 1 }, rotation), aside = plus(place.stand.position, drawn.position, -1)
        return look(place, { eye: plus(eye, plus(aside, along, -dot(aside, along))), rotation }, true)
      })
      const { stage, share, why } = furthest(tries), poses = tries.flatMap(t => (t.stage === STAGE.YES ? t.poses : []))
      return { is: stage === STAGE.YES ? IN_PICTURE.OWN : IN_PICTURE.NONE, share, why, poses: poses.length ? poses : null }
    },
  }
}

const boxAt = ({ position: { x, y, z }, rotation }, size) => ({ center: [x, y, z], axes: axesOf(rotation), half: [size.x / 2, size.y / 2, size.z / 2] })

/**
 * How much of what a box turns to the eye is not covered, as the picture has it, and what covers most of the rest.
 * @param {{x: number, y: number, z: number}} eye @param {{center: object, rotation: object, size: object}} target
 * @param {{by: string, other: number|null, box: object}[]} before
 */
export function shareSeen(eye, { center, rotation, size }, before) {
  let all = 0, seen = 0
  const covers = new Map()
  for (const axis of ['x', 'y', 'z']) for (const sign of [1, -1]) {
    const normal = rotateVec3({ x: 0, y: 0, z: 0, [axis]: sign }, rotation), middle = plus(center, normal, size[axis] / 2)
    if (dot(normal, plus(eye, middle, -1)) <= 0) continue
    const [u, v] = ['x', 'y', 'z'].filter(a => a !== axis)
    for (let i = 0; i < SPOTS; i++) for (let j = 0; j < SPOTS; j++) {
      const at = plus(middle, rotateVec3({ x: 0, y: 0, z: 0, [u]: ((i + 0.5) / SPOTS - 0.5) * size[u], [v]: ((j + 0.5) / SPOTS - 0.5) * size[v] }, rotation))
      const to = plus(at, eye, -1), far = Math.hypot(to.x, to.y, to.z)
      const room = size[u] * size[v] * -dot(normal, to) / far ** 3   // what the spot takes of the picture
      const hit = before.find(b => crosses(eye, to, b.box, 1 - 0.5 / far))   // what it lies against, half a millimetre on, covers nothing
      all += room
      if (hit) covers.set(hit, (covers.get(hit) ?? 0) + room)
      else seen += room
    }
  }
  const [most] = [...covers].sort((a, b) => b[1] - a[1])
  return { share: all === 0 ? 0 : seen / all, most: most?.[0] ?? null }
}

/** Does the way from the eye go through the box before its end? */
function crosses(eye, to, { center, axes, half }, end) {
  let from = 0, until = end
  for (let k = 0; k < 3; k++) {
    const a = axes[k], start = (eye.x - center[0]) * a[0] + (eye.y - center[1]) * a[1] + (eye.z - center[2]) * a[2], step = to.x * a[0] + to.y * a[1] + to.z * a[2]
    if (Math.abs(step) < 1e-9) { if (Math.abs(start) > half[k]) return false; continue }
    const [s, t] = [(-half[k] - start) / step, (half[k] - start) / step]
    from = Math.max(from, Math.min(s, t))
    until = Math.min(until, Math.max(s, t))
    if (from >= until) return false
  }
  return true
}

/** The corners of a picture where it is at this height, in the frame of the tray; null = it looks up or level there. */
function viewAt({ eye, rotation }, fov, holder, height) {
  const back = conj(holder.rotation ?? { x: 0, y: 0, z: 0, w: 1 }), corners = []
  for (const [h, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const ray = rotateVec3({ x: h * Math.tan(fov.horizontal), y: v * Math.tan(fov.vertical), z: 1 }, rotation), t = (height - eye.z) / ray.z
    if (!(t > 0 && Number.isFinite(t))) return null
    const { x, y } = rotateVec3(plus(plus(eye, ray, t), holder.position, -1), back)
    corners.push({ x, y })
  }
  return corners
}
