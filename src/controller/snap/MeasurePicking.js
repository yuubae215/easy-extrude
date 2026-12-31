/**
 * MeasurePicking — which corner, edge, face or ground point a measurement would
 * take under the pointer (ADR-213 D5).
 *
 * One function answers it, and both the highlight and the confirm ask it, so
 * what lights up is what gets measured.
 *
 * Nearness alone cannot decide: the face under the pointer is at distance 0 and
 * would always win. The smaller target is asked first (原則 #22): a corner, then
 * an edge, then the face the pointer is on.
 *
 * Stateless. It reads the drawn meshes only to know what is in front.
 */
import { Plane, Raycaster, Vector2, Vector3, Vector4 } from 'three'
import { FrameOrigin } from '../../domain/FrameOrigin.js'
import { MeasureLine } from '../../domain/MeasureLine.js'
import { ELEMENT_TYPE, MEASURE_KIND, elementOf, pointOf } from '../../domain/measurement.js'
import { PICK_AS, PICK_MISS, filterFits, goesWith } from '../../domain/measurePick.js'
import { projectToScreen } from './SnapSystem.js'

const { VERTEX, EDGE, FACE } = ELEMENT_TYPE

const GROUND = new Plane(new Vector3(0, 0, 1), 0)

/** How near the pointer has to be to a corner, in screen pixels (Move's snap uses the same). */
export const POINT_PICK_PX = 25
/** How near the pointer has to be to the line of an edge. A finger is less exact than a mouse. */
export const EDGE_PICK_PX = Object.freeze({ fine: 8, coarse: 16 })

/**
 * How many candidates are looked at, nearest first. Asking whether one is hidden
 * costs a ray through every triangle, and behind a big imported shape there can
 * be hundreds of them.
 */
const MAX_LOOKS = 12

/**
 * @typedef {import('../../domain/measurement.js').ElementRef} ElementRef
 * @typedef {{ as: 'point'|'edge'|'face', ref: ElementRef|null, position: Vector3 }} Pick
 *   `ref` is null for a point that follows nothing: the ground, a corner of a shape that tells no elements.
 *   `position` is where the thing was touched; for a point, the point itself.
 * @typedef {{ pick: Pick, miss: null } | { pick: null, miss: 'none'|'imported'|'curvedFace'|'curvedEdge'|'inside'|'same' }} PickAnswer
 */

const isShown = (obj) => obj.meshView?.cuboid ? obj.meshView.cuboid.visible : obj.meshView?.visible !== false
const sameRef = (a, b) => !!a && !!b && a.objectId === b.objectId && a.type === b.type && a.index === b.index
const refTo = (objectId, type, index) => Object.freeze({ objectId, type, index })

/**
 * Whether end `i` of a kept measurement stands on what it measured. That thing is
 * what a press there means; the line's own end would only stand in front of it.
 */
const endsOnAThing = (obj, i) => obj instanceof MeasureLine
  && (obj.measures.kind !== MEASURE_KIND.DISTANCE || obj.measures[i ? 'to' : 'from'] !== null)

/** The screen distance from (sx, sy) to the line a–b, and the point of the line there. Null behind the camera. */
function nearestOnEdge(a, b, sx, sy, camera) {
  const clip = [a, b].map(p => new Vector4(p.x, p.y, p.z, 1).applyMatrix4(camera.matrixWorldInverse).applyMatrix4(camera.projectionMatrix))
  // In front of the near plane: z + w > 0. Cut the line there, or its far end lands on the wrong side of the screen.
  const depth = clip.map(c => c.z + c.w)
  if (depth[0] <= 0 && depth[1] <= 0) return null
  const cut = depth[0] / (depth[0] - depth[1])
  const [from, to] = [depth[0] <= 0 ? cut : 0, depth[1] <= 0 ? cut : 1]
  const [c0, c1] = [from, to].map(u => clip[0].clone().lerp(clip[1], u))
  const px = (c) => ({ x: (c.x / c.w + 1) / 2 * innerWidth, y: (1 - c.y / c.w) / 2 * innerHeight })
  const p = px(c0), q = px(c1)
  const dx = q.x - p.x, dy = q.y - p.y
  const t = Math.min(1, Math.max(0, ((sx - p.x) * dx + (sy - p.y) * dy) / (dx * dx + dy * dy || 1)))
  // A point halfway on the screen is not halfway along the edge under perspective.
  const u = from + (to - from) * (t / c1.w) / ((1 - t) / c0.w + t / c1.w)
  return { px: Math.hypot(p.x + t * dx - sx, p.y + t * dy - sy), position: a.clone().lerp(b, u) }
}

/** The nearest place of a line of points, or null behind the camera. */
function nearestOnLine(points, sx, sy, camera) {
  let best = null
  for (let i = 1; i < points.length; i++) {
    const at = nearestOnEdge(points[i - 1], points[i], sx, sy, camera)
    if (at && !(best?.px <= at.px)) best = at
  }
  return best
}

/** Whether `p` lies on the convex quad (4 corners in loop order). */
function liesOn(quad, p) {
  const n = new Vector3().crossVectors(quad[2].clone().sub(quad[0]), quad[3].clone().sub(quad[1]))
  const size = Math.sqrt(n.length())
  if (size === 0) return false
  n.normalize()
  const slack = size * 1e-4   // the drawn mesh is float32
  if (Math.abs(p.clone().sub(quad[0]).dot(n)) > slack) return false
  return quad.every((a, i) => {
    const along = quad[(i + 1) % 4].clone().sub(a).normalize()
    return new Vector3().crossVectors(along, p.clone().sub(a)).dot(n) >= -slack
  })
}

/**
 * What a measurement would take at screen position (sx, sy).
 *
 * @param {object} at
 * @param {Map<string, object>} at.objects      the scene's objects as a measurement sees them; a frame only while it is drawn
 * @param {number} at.sx
 * @param {number} at.sy
 * @param {import('three').Camera} at.camera
 * @param {'vertex'|'edge'|'face'|null} at.filter
 * @param {Pick|null} at.first                  what was picked already
 * @param {number} at.edgePx                    one of `EDGE_PICK_PX`
 * @param {ElementRef|null} [at.marked]         the round edge whose centre is marked on the screen: it can be
 *   taken there even inside the material
 * @returns {PickAnswer}
 */
export function pickForMeasure({ objects, sx, sy, camera, filter, first, edgePx, marked = null }) {
  const drawn  = [...objects].filter(([, o]) => isShown(o))
  // One that is still being read hides what is behind it, and has nothing to pick yet.
  const shown  = drawn.filter(([, o]) => !o.elementsOnTheWay)
  const meshes = drawn.flatMap(([, o]) => o.meshView?.cuboid ? [o.meshView.cuboid] : [])
  const objectOf = (id) => objects.get(id)
  const caster = new Raycaster()
  const aim = (x, y) => {
    caster.setFromCamera(new Vector2(x / innerWidth * 2 - 1, 1 - y / innerHeight * 2), camera)
    return caster.intersectObjects(meshes, false)[0] ?? null
  }
  /** Whether nothing drawn stands between the camera and `p`. */
  const inSight = (p) => {
    const s = projectToScreen(p, camera)
    const hit = aim(s.x, s.y)
    const far = caster.ray.direction.dot(p.clone().sub(caster.ray.origin))
    return !hit || hit.distance >= far - (far * 1e-4 + 1e-2)
  }
  /** The nearest candidate within `px` that can be seen. */
  const nearest = (candidates, px) => candidates
    .filter(c => c.px <= px)
    .sort((a, b) => a.px - b.px)
    .slice(0, MAX_LOOKS)
    .find(c => c.onTop || inSight(c.seenAt ?? c.position)) ?? null
  const taken = ({ as, ref, position }) => sameRef(ref, first?.ref)
    ? { pick: null, miss: PICK_MISS.SAME }
    : { pick: { as, ref, position: position.clone() }, miss: null }

  const may = (kind) => (!filter || filter === kind) && filterFits(kind, first)

  /** Where the pointer is nearest to edge `i` of an imported shape; null when it is clearly away from it. */
  const edgeAt = (id, obj, i) => {
    const { center, reach } = obj.edgeReach(i)
    const depth = -center.clone().applyMatrix4(camera.matrixWorldInverse).z + reach
    if (depth <= 0) return null
    caster.setFromCamera(new Vector2(sx / innerWidth * 2 - 1, 1 - sy / innerHeight * 2), camera)
    // mm that one pixel covers at the far side of the edge
    const mm = 2 * (camera.isPerspectiveCamera ? depth : 1) / camera.projectionMatrix.elements[5] / innerHeight
    if (caster.ray.distanceToPoint(center) > reach + 2 * edgePx * mm) return null
    return nearestOnLine(elementOf(refTo(id, EDGE, i), objectOf).points(), sx, sy, camera)
  }

  if (may(VERTEX)) {
    const points = []
    const pointsOnly = filter === VERTEX || first?.as === PICK_AS.POINT
    const offer = (ref, position, { within = Infinity, onTop = false } = {}) => {
      if (position.clone().applyMatrix4(camera.matrixWorldInverse).z >= 0) return
      const s = projectToScreen(position, camera)
      const px = Math.hypot(sx - s.x, sy - s.y)
      if (px < within) points.push({ as: PICK_AS.POINT, ref, position, px, onTop })
    }
    // A free end of a measuring line can stand on a corner: the corner itself is offered first.
    const ordered = [...shown].sort(([, a], [, b]) => Number(a instanceof MeasureLine) - Number(b instanceof MeasureLine))
    for (const [id, obj] of ordered) {
      if (obj instanceof FrameOrigin) {
        // Its axes are drawn over everything, so it is in sight even inside a body.
        if (!obj.ofBody || pointsOnly) obj.vertices.forEach((v, i) => offer(refTo(id, VERTEX, i), v.position, { onTop: true }))
        continue
      }
      if (obj.elements) {
        obj.elements.vertices.forEach((_, i) => { if (!obj.elements.seamEnds.has(i)) { const ref = refTo(id, VERTEX, i); offer(ref, pointOf(ref, objectOf)) } })
        obj.elements.edges.forEach((e, i) => {
          const ref = refTo(id, EDGE, i)
          const isMarked = sameRef(ref, marked)
          if (filter === VERTEX ? !e.straight && !e.round : !e.round?.full && !isMarked) return
          const rim = e.round && edgeAt(id, obj, i)
          const center = pointOf(ref, objectOf)
          // Where the rim or the face can be meant too, the centre is taken only close by, and nearer than the rim.
          // A marked one is a thing to press: around it, it goes before the rim, which was just measured.
          const rimPx = rim?.px ?? Infinity
          offer(ref, center, { within: pointsOnly ? Infinity : isMarked ? Math.max(rimPx, edgePx) : Math.min(rimPx, edgePx), onTop: isMarked })
          // The centre of a hole is in the air: where only a point goes, pressing the round edge means it too.
          if (pointsOnly && e.round?.full && rim && rim.px <= edgePx) points.push({ as: PICK_AS.POINT, ref, position: center, px: rim.px, seenAt: rim.position })
        })
        if (filter !== VERTEX) continue
        obj.elements.faces.forEach((f, i) => { if (f.corners) { const ref = refTo(id, FACE, i); offer(ref, pointOf(ref, objectOf)) } })
        continue
      }
      if (!obj.vertices) {
        for (const t of obj.meshView?.getSnapTargets?.(obj.name, { doVert: true, doEdge: false, doFace: false }) ?? []) offer(null, t.position)
        continue
      }
      obj.vertices.forEach((v, i) => { if (!endsOnAThing(obj, i)) offer(refTo(id, VERTEX, i), v.position) })
      if (filter !== VERTEX || obj instanceof MeasureLine) continue
      for (const [type, list] of [[EDGE, obj.edges], [FACE, obj.faces]]) {
        list?.forEach((_, i) => { const ref = refTo(id, type, i); offer(ref, pointOf(ref, objectOf)) })
      }
    }
    const point = nearest(points, POINT_PICK_PX)
    if (point) return taken(point)
  }

  if (may(EDGE)) {
    const edges = shown.flatMap(([id, obj]) => obj instanceof MeasureLine ? [] : (obj.elements?.edges ?? obj.edges ?? []).flatMap((e, i) => {
      const at = obj.elements ? edgeAt(id, obj, i) : nearestOnEdge(e.v0.position, e.v1.position, sx, sy, camera)
      return at ? [{ as: PICK_AS.EDGE, ref: refTo(id, EDGE, i), curved: !!obj.elements && !e.straight && !e.round, ...at }] : []
    }))
    const edge = nearest(edges.filter(e => !e.curved), edgePx)
    if (edge) return taken(edge)
    if (filter === EDGE && nearest(edges, edgePx)) return { pick: null, miss: PICK_MISS.CURVED_EDGE }
  }

  const front = aim(sx, sy)
  const [id, body] = front ? drawn.find(([, o]) => o.meshView?.cuboid === front.object) : []
  if (body?.elementsOnTheWay) return { pick: null, miss: PICK_MISS.READING }
  const imported = body && !body.vertices && !body.elements

  if (may(FACE) && front) {
    if (body.elements) {
      const index = body.elements.faceOfTriangle[front.faceIndex]
      if (!body.elements.faces[index].corners) return { pick: null, miss: PICK_MISS.CURVED_FACE }
      return taken({ as: PICK_AS.FACE, ref: refTo(id, FACE, index), position: front.point })
    }
    if (imported) return { pick: null, miss: PICK_MISS.IMPORTED }
    const index = (body.faces ?? []).findIndex((_, i) => liesOn(elementOf(refTo(id, FACE, i), objectOf).corners, front.point))
    if (index >= 0) return taken({ as: PICK_AS.FACE, ref: refTo(id, FACE, index), position: front.point })
    return { pick: null, miss: body.faces?.length ? PICK_MISS.INSIDE : PICK_MISS.NONE }
  }
  if (filter === EDGE && imported) return { pick: null, miss: PICK_MISS.IMPORTED }

  // The ground: only without a filter, and only where it can be seen.
  if (!filter && !front && goesWith(first).includes(PICK_AS.POINT)) {
    const position = caster.ray.intersectPlane(GROUND, new Vector3())
    if (position) return taken({ as: PICK_AS.POINT, ref: null, position })
  }
  return { pick: null, miss: PICK_MISS.NONE }
}
