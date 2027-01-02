/**
 * HitTestService — centralises all raycasting and hit-detection for AppController.
 *
 * Uses ctrl as a back-reference to access shared scene state (raycaster, mouse,
 * camera, active object, service) without duplicating ownership of those resources.
 *
 * Owned by AppController as this._hitTest.
 */

import * as THREE from 'three'
import { CoordinateFrame } from '../domain/CoordinateFrame.js'
import { MeasureLine }     from '../domain/MeasureLine.js'
import { AnnotatedLine }   from '../domain/AnnotatedLine.js'
import { AnnotatedRegion } from '../domain/AnnotatedRegion.js'
import { AnnotatedPoint }  from '../domain/AnnotatedPoint.js'
import { toNDC }           from '../model/CuboidModel.js'
import { CLICK_TARGET_KIND, chooseClickTarget } from '../domain/clickTarget.js'
import { isOriginFrame } from '../domain/originFrame.js'
import { isContainer } from '../domain/hollowBody.js'
import { isRobotFlangeFrame, resolveRobots } from '../domain/robotFrames.js'

export class HitTestService {
  /**
   * @param {import('./AppController.js').AppController} ctrl
   */
  constructor(ctrl) {
    this._ctrl = ctrl
  }

  /** Updates the shared NDC mouse vector from a pointer event. */
  updateMouse(e) {
    const v = toNDC(e.clientX, e.clientY, innerWidth, innerHeight)
    this._ctrl._mouse.copy(v)
  }

  /** Hits any visible object — returns { hit, obj } or null */
  hitAnyObject() {
    const { _ctrl: ctrl } = this
    ctrl._raycaster.setFromCamera(ctrl._mouse, ctrl._camera)
    const meshes = [...ctrl._scene.objects.values()]
      .filter(o => !(o instanceof MeasureLine) && !(o instanceof AnnotatedLine) && !(o instanceof AnnotatedRegion) && !(o instanceof AnnotatedPoint) && o.meshView.cuboid?.visible)
      .map(o => o.meshView.cuboid)
    const hits = ctrl._raycaster.intersectObjects(meshes)
    if (!hits.length) return null
    const hitMesh = hits[0].object
    const obj = [...ctrl._scene.objects.values()].find(o => o.meshView.cuboid === hitMesh)
    return obj ? { hit: hits[0], obj } : null
  }

  /**
   * Hits any visible annotation entity (AnnotatedLine/Region/Point) using a
   * bounding-box raycast. Called as a fallback when hitAnyObject() misses.
   * Reports `distance` so the one resolution point can compare it (ADR-140).
   * @returns {{ obj: object, distance: number }|null}
   */
  hitAnyAnnotation() {
    const { _ctrl: ctrl } = this
    ctrl._raycaster.setFromCamera(ctrl._mouse, ctrl._camera)
    const ray = ctrl._raycaster.ray
    const pt  = new THREE.Vector3()

    let nearestDist = Infinity
    let nearestObj  = null

    for (const obj of ctrl._scene.objects.values()) {
      if (!(obj instanceof AnnotatedLine) && !(obj instanceof AnnotatedRegion) && !(obj instanceof AnnotatedPoint)) continue
      if (!obj.meshView?.visible) continue

      const corners = obj.corners
      if (!corners.length) continue

      const box = new THREE.Box3()
      for (const c of corners) box.expandByPoint(c)
      box.expandByScalar(0.3)

      const hitPt = ray.intersectBox(box, pt)
      if (hitPt) {
        const dist = ray.origin.distanceTo(hitPt)
        if (dist < nearestDist) {
          nearestDist = dist
          nearestObj  = obj
        }
      }
    }

    return nearestObj ? { obj: nearestObj, distance: nearestDist } : null
  }

  /**
   * Hits any visible CoordinateFrame by raycasting against its axis meshes and
   * origin sphere, with a bounding-box fallback to enlarge the tap area on mobile.
   * Ranked narrowest in `resolveClickTarget` (PHILOSOPHY #22); `distance` is
   * reported because that rule breaks same-rank ties by depth (ADR-140).
   *
   * `accepts` narrows which frames are asked. The two frame kinds are asked
   * separately because only the nearest hit is returned: a frame added at a box's
   * centre sits exactly on its Origin and would never be reported (ADR-198).
   * @param {(frame: CoordinateFrame) => boolean} [accepts]
   * @returns {{ obj: object, distance: number }|null}
   */
  hitAnyCoordinateFrame(accepts = () => true) {
    const { _ctrl: ctrl } = this
    ctrl._raycaster.setFromCamera(ctrl._mouse, ctrl._camera)
    const ray = ctrl._raycaster.ray
    const pt  = new THREE.Vector3()
    let nearestDist = Infinity
    let nearestObj  = null

    for (const obj of ctrl._scene.objects.values()) {
      if (!(obj instanceof CoordinateFrame) || !accepts(obj)) continue
      if (!obj.meshView?.group?.visible) continue

      const hits = ctrl._raycaster.intersectObject(obj.meshView.group, true)
      if (hits.length > 0 && hits[0].distance < nearestDist) {
        nearestDist = hits[0].distance
        nearestObj  = obj
        continue
      }

      const wp = ctrl._service.worldPoseOf(obj.id)?.position
      if (wp) {
        const box = new THREE.Box3(wp.clone().subScalar(0.4), wp.clone().addScalar(0.4))
        const hitPt = ray.intersectBox(box, pt)
        if (hitPt) {
          const dist = ray.origin.distanceTo(hitPt)
          if (dist < nearestDist) { nearestDist = dist; nearestObj = obj }
        }
      }
    }

    return nearestObj ? { obj: nearestObj, distance: nearestDist } : null
  }

  /**
   * Returns true if `cf` is a descendant of the entity with `ancestorId`.
   * Used to implement PHILOSOPHY #22: CF beats its own parent Solid, but must NOT
   * block selection of an unrelated Solid that overlaps the CF's bounding-box.
   * @param {CoordinateFrame} cf
   * @param {string} ancestorId
   * @returns {boolean}
   */
  isCfDescendantOf(cf, ancestorId) {
    let obj = cf
    while (obj instanceof CoordinateFrame) {
      if (obj.parentId === ancestorId) return true
      obj = this._ctrl._scene.getObject(obj.parentId)
    }
    return false
  }

  /**
   * Hits the visible robot skeleton (RobotStage) and resolves it to its
   * base CoordinateFrame proxy — the entity that drives that skeleton's
   * pose (ADR-084 §2). The skeleton itself is a view-only decoration absent from
   * `scene.objects`, so without this a click on the arm/body selects nothing.
   *
   * Ranked as a BODY, alongside solids (ADR-140): an arm is a thing in the scene,
   * not a lesser one, so a solid beats it only by being nearer. It used to be a
   * last-resort fallback consulted solely when nothing else was hit anywhere
   * along the ray, which is why clicking the arm in a cell selected the pedestal
   * under it. `distance` is what makes the comparison possible — `RobotStageSet`
   * always had it and this method used to drop it on the floor.
   * A hit on the hand means the tcp (ADR-274): that entity is the hand, and what the list
   * of equipment changes is on it. `base` stays the arm, for what is a part of it.
   * @returns {{ obj: object, base: object, distance: number }|null}
   */
  hitRobotStage() {
    const { _ctrl: ctrl } = this
    const stages = ctrl._sceneView?.robotStages
    if (!stages?.raycast) return null
    ctrl._raycaster.setFromCamera(ctrl._mouse, ctrl._camera)
    const hit = stages.raycast(ctrl._raycaster)
    if (!hit) return null
    // The stage set reports WHICH robot was hit (its id = its base frame's entity
    // id — ADR-090), so clicking the second arm selects the second base frame.
    // The old single-stage path scanned for "the" robot_base and would have
    // returned the first robot no matter which arm the pointer was on.
    const base = ctrl._scene.getObject(hit.id)
    const tcp = hit.onTool ? resolveRobots(ctrl._scene.objects.values()).find(r => r.id === hit.id)?.tcpFrame : null
    return base ? { obj: tcp ?? base, base, distance: hit.hit.distance } : null
  }

  /**
   * THE resolution point (§1.1) for "which entity did that click mean?".
   *
   * Every pointer gesture that selects by pointing goes through here —
   * `_onPointerDown`, the `contextmenu` long-press, and `_onDblClick` — so the
   * three of them can no longer disagree about what is under the cursor. They
   * used to hold three hand-written copies of the priority chain, and the
   * double-click copy had already drifted out of step (no CF-descendant
   * exception, no annotation fallback).
   *
   * This method does the impure half only: aim the ray, collect what it hit.
   * The decision itself is `chooseClickTarget` — a pure function, which is what
   * lets the rule be tested without a camera or a renderer (原則 #3).
   *
   * @returns {{ obj: object, hit?: object, distance: number, kind: string }|null}
   */
  resolveClickTarget() {
    // Each entity is raycast exactly once — that is the expensive half of a
    // pointer event. The two frame kinds split the frames between them.
    // The flange is where the arm and the hand meet: a press there means one of them, and
    // its own row in the list selects it (ADR-275). The tap box around it would cover the hand.
    const frame      = this.hitAnyCoordinateFrame(f => !isOriginFrame(f) && !isRobotFlangeFrame(f))
    const origin     = this.hitAnyCoordinateFrame(isOriginFrame)
    const solid      = this.hitAnyObject()
    const robot      = this.hitRobotStage()
    const annotation = this.hitAnyAnnotation()

    const candidates = [
      frame      && { kind: CLICK_TARGET_KIND.FRAME,      obj: frame.obj,      distance: frame.distance },
      solid      && { kind: CLICK_TARGET_KIND.SOLID,      obj: solid.obj,      distance: solid.hit?.distance, hit: solid.hit },
      robot      && { kind: CLICK_TARGET_KIND.ROBOT,      obj: robot.obj,      distance: robot.distance },
      origin     && { kind: CLICK_TARGET_KIND.ORIGIN,     obj: origin.obj,     distance: origin.distance },
      annotation && { kind: CLICK_TARGET_KIND.ANNOTATION, obj: annotation.obj, distance: annotation.distance },
    ]
    return chooseClickTarget(candidates, (frameObj, bodyObj) =>
      this.isCfDescendantOf(frameObj, bodyObj === robot?.obj ? robot.base.id : bodyObj.id))
  }

  /** Hits only the active object's mesh. */
  hitActiveSolid() {
    const { _ctrl: ctrl } = this
    if (!ctrl._activeObj) return null
    ctrl._raycaster.setFromCamera(ctrl._mouse, ctrl._camera)
    const hits = ctrl._raycaster.intersectObject(ctrl._activeObj.meshView.cuboid)
    return hits.length ? hits[0] : null
  }

  /** Returns the hit face on the active solid, or null. */
  hitFace() {
    // A tray's mesh is its shell (ADR-155 D2): triangle → face index does not map
    // to the body's six faces, so there is no face to extrude. Edit Mode says why.
    if (isContainer(this._ctrl._activeObj)) return null
    const hit = this.hitActiveSolid()
    if (!hit) return null
    const fi   = Math.floor(hit.face.a / 4)
    const face = this._ctrl._activeObj?.faces?.[fi] ?? null
    return face ? { face, point: hit.point } : null
  }

  /**
   * Multi-step hit test for link-creation target picking.
   * Step 0: CoordinateFrame (PHILOSOPHY #22 — CF priority over parent Solid).
   * Step 1: Cuboid-based raycast.
   * Step 2: Bounding-box fallback for non-cuboid entities.
   * Excludes the current spatial-link source entity from all steps.
   * @returns {{ obj: object }|null}
   */
  hitAnyEntityForLink() {
    const { _ctrl: ctrl } = this
    const sourceId = ctrl._spatialLinkMode.sourceId

    const cfHit = this.hitAnyCoordinateFrame()
    if (cfHit && cfHit.obj.id !== sourceId) return cfHit

    const cuboidHit = this.hitAnyObject()
    if (cuboidHit && cuboidHit.obj.id !== sourceId) return cuboidHit

    ctrl._raycaster.setFromCamera(ctrl._mouse, ctrl._camera)
    const ray = ctrl._raycaster.ray
    const pt  = new THREE.Vector3()

    let nearestDist = Infinity
    let nearestObj  = null

    for (const obj of ctrl._scene.objects.values()) {
      if (obj.id === sourceId) continue
      if (obj.meshView?.cuboid?.visible) continue

      let box = null

      if (obj instanceof CoordinateFrame) {
        const wp = ctrl._service.worldPoseOf(obj.id)?.position
        if (wp) {
          box = new THREE.Box3(
            wp.clone().subScalar(0.4),
            wp.clone().addScalar(0.4),
          )
        }
      } else if (obj.corners && obj.corners.length > 0) {
        box = new THREE.Box3()
        for (const c of obj.corners) box.expandByPoint(c)
        box.expandByScalar(0.4)
      }

      if (!box) continue

      const hitPt = ray.intersectBox(box, pt)
      if (hitPt) {
        const dist = ray.origin.distanceTo(hitPt)
        if (dist < nearestDist) {
          nearestDist = dist
          nearestObj  = obj
        }
      }
    }

    return nearestObj ? { obj: nearestObj } : null
  }
}
