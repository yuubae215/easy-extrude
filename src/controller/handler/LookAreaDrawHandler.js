/**
 * LookAreaDrawHandler — a place to look at is drawn on a part with one stroke (ADR-210 D3).
 *
 * One finger (or the left button) draws the rectangle from corner to corner on the face it
 * starts on; two fingers turn and zoom the view, and end a stroke the first of them began.
 * Where the caller can use a place that has no size yet, a tap gives its middle.
 *
 * State machine: S_LOOK_AREA_DRAW ∈ AppController._opState. Owned by AppController as
 * `_lookAreaDrawHandler`; started by `ContextController`. It writes no document: the drawn
 * place goes to `onDrawn`. The rectangle under the finger is this handler's own
 * `LookPlaceView` (Tier: Fact — it is what will be written, 原則 #30).
 *
 * Where a thing may stand is drawn the same way, on top of what it stands on (ADR-270); who asks
 * brings the words for it.
 */
import * as THREE from 'three'
import { S_LOOK_AREA_DRAW } from '../../core/editorStates.js'
import { lookRectangle, faceTowards, poseOnFace, rectOnFace } from '../../domain/lookPlace.js'
import { rotateVec3, quatMul } from '../../domain/rotateVec3.js'
import { sizeOfCorners } from '../../domain/hollowBody.js'
import { LookPlaceView } from '../../view/LookPlaceView.js'
import { inputWords } from '../../view/InputWords.js'
import { useUIStore } from '../../store/uiStore.js'

/** Shorter than this (px) the finger only touched. */
const TAP = 8

/** @typedef {{pose: import('../../domain/lookPlace.js').Pose, size: [number, number]|null}} DrawnPlace  local to the part */

export class LookAreaDrawHandler {
  /** @param {import('../AppController.js').AppController} ctrl */
  constructor(ctrl) {
    this._ctrl = ctrl
    /** @type {{partId: string, needsSize: boolean, words: string, called: string, onDrawn: (drawn: DrawnPlace) => void}|null} */
    this._ask = null
    /** The finger that is down: where it started on the part, and what it has drawn so far. */
    this._stroke = null
    this._view = null
    /** The view as it was before it turned to the face. */
    this._cameFrom = null
  }

  /**
   * @param {string} partId  scene id of a box
   * @param {{needsSize: boolean, seenFrom?: {x: number, y: number, z: number}|null, words?: string, called?: string, onDrawn: (drawn: DrawnPlace) => void}} ask
   *   `seenFrom` — where the camera that has to see the place stands; the view turns to the face
   *   it sees. Nobody says which face: the view only comes near, in the direction it had
   */
  start(partId, { needsSize, seenFrom = null, words = needsSize ? 'DRAW_LOOK_AREA' : 'PLACE_TO_LOOK_AT', called = 'Place to look at', onDrawn }) {
    const { _ctrl: ctrl } = this
    if (!ctrl._opState.send('BEGIN_LOOK_AREA_DRAW')) return
    this._ask = { partId, needsSize, words, called, onDrawn }
    this._sayWhat()
    ctrl._sceneView.setFaceDrawActive(true)
    ctrl._uiView.setCursor('crosshair')
    ctrl._updateMobileToolbar()
    useUIStore.getState().actions.contextSetLookDrawing(true)
    this._cameFrom = ctrl.currentView()
    if (seenFrom) this._turnToFace(seenFrom)
    else ctrl.focusSelection()
  }

  /** The face fills the view, and its edges run along the screen's. */
  _turnToFace(seenFrom) {
    const { box, toLocal, toWorld } = this._part()
    const { position: center, rotation } = toWorld({ position: { x: 0, y: 0, z: 0 }, rotation: faceTowards(toLocal(seenFrom), box) })
    const way = (x, y, z) => rotateVec3({ x, y, z }, rotation)
    this._ctrl.faceView(way(0, 0, 1), [way(1, 0, 0), way(0, 1, 0)], { center, radius: Math.hypot(box.x, box.y, box.z) / 2 })
  }

  /** @param {{turnBack?: boolean}} [how]  false when another scene takes the view */
  cancel({ turnBack = true } = {}) {
    const cameFrom = this._cameFrom
    if (this._end('CANCEL') && turnBack) this._ctrl.flyToView(cameFrom)
  }

  /** @param {'CONFIRM'|'CANCEL'} how @returns {boolean} false = nothing was being drawn */
  _end(how) {
    const { _ctrl: ctrl } = this
    if (!ctrl._opState.is(S_LOOK_AREA_DRAW)) return false
    this._dropStroke()
    this._ask = null
    ctrl._sceneView.setFaceDrawActive(false)
    ctrl._uiView.setCursor('default')
    ctrl._opState.send(how)
    ctrl._refreshObjectModeStatus()
    ctrl._updateMobileToolbar()
    useUIStore.getState().actions.contextSetLookDrawing(false)
    return true
  }

  _sayWhat() { this._ctrl._uiView.setStatus(inputWords(this._ask.words)) }

  _dropStroke() {
    this._stroke = null
    this._view?.dispose()
    this._view = null
  }

  onPointerDown(e) {
    if (e.button !== 0) return   // the right button turns the view
    if (!e.isPrimary) { this._dropStroke(); this._sayWhat(); return }   // two fingers move the view
    this._dropStroke()
    const point = this._ctrl._framePlacementHandler.pickPoint(this._ask.partId)
    if (!point) {
      this._ctrl._uiView.showToast('That was beside the part. Its surface is where the place goes.', { type: 'info' })
      return
    }
    const part = this._part()
    const from = part.toLocal(point)
    this._stroke = { pointerId: e.pointerId, x: e.clientX, y: e.clientY, part, from, drawn: null }
  }

  onPointerMove(e) {
    const stroke = this._stroke
    if (!stroke || e.pointerId !== stroke.pointerId) return
    if (!stroke.drawn && Math.hypot(e.clientX - stroke.x, e.clientY - stroke.y) < TAP) return
    const to = this._onFacePlane(stroke)
    if (!to) return   // the finger points past the horizon of the face
    stroke.drawn = rectOnFace(stroke.from, to, stroke.part.box)
    const { pose, size } = stroke.drawn
    this._view ??= new LookPlaceView(this._ctrl._sceneView.scene)
    this._view.show([{ frame: lookRectangle(size, stroke.part.toWorld(pose)).corners, margin: null }])
    this._ctrl._uiView.setStatus(`${this._ask.called}: ${size.join(' × ')} mm`)
  }

  onPointerUp(e) {
    const stroke = this._stroke
    if (!stroke || e.pointerId !== stroke.pointerId) return
    const { needsSize, onDrawn } = this._ask
    const tapped = !stroke.drawn && !needsSize
    if (!tapped && !stroke.drawn?.size.every(side => side > 0)) {
      this._dropStroke()
      this._sayWhat()
      this._ctrl._uiView.showToast('Drag from one corner of the place to the other.', { type: 'info' })
      return
    }
    const drawn = tapped ? { pose: poseOnFace(stroke.from, stroke.part.box), size: null } : stroke.drawn
    const cameFrom = this._cameFrom
    this._end('CONFIRM')
    // A drawn place is read next to the camera that sees it; one that was tapped gets its size here.
    if (needsSize) this._ctrl.flyToView(cameFrom)
    onDrawn(drawn)
  }

  /** The part as it stands now, and the way between its own frame and the world. */
  _part() {
    const part = this._ctrl._scene.getObject(this._ask.partId)
    const { x, y, z, w } = part.orientation
    // From the middle of the box as it is now: the document's position of a part is its centre.
    const mid = axis => part.corners.reduce((sum, c) => sum + c[axis], 0) / part.corners.length
    const centre = { x: mid('x'), y: mid('y'), z: mid('z') }
    const turn = { x, y, z, w }
    return {
      box: sizeOfCorners(part.localCorners),
      toLocal: p => rotateVec3({ x: p.x - centre.x, y: p.y - centre.y, z: p.z - centre.z }, { x: -x, y: -y, z: -z, w }),
      toWorld: ({ position, rotation }) => {
        const p = rotateVec3(position, turn)
        return { position: { x: centre.x + p.x, y: centre.y + p.y, z: centre.z + p.z }, rotation: quatMul(turn, rotation) }
      },
    }
  }

  /** Where the finger points on the plane of the face the stroke started on. */
  _onFacePlane({ part, from }) {
    const { _ctrl: ctrl } = this
    const { position, rotation } = part.toWorld(poseOnFace(from, part.box))
    const normal = rotateVec3({ x: 0, y: 0, z: 1 }, rotation)
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(
      new THREE.Vector3(normal.x, normal.y, normal.z), new THREE.Vector3(position.x, position.y, position.z))
    ctrl._raycaster.setFromCamera(ctrl._mouse, ctrl._camera)
    const hit = ctrl._raycaster.ray.intersectPlane(plane, new THREE.Vector3())
    return hit && part.toLocal(hit)
  }
}
