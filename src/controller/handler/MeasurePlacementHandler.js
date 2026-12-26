/**
 * MeasurePlacementHandler — from "Measure" to a measurement (ADR-213 D5).
 *
 * What the first pick is says what is measured: an edge gives its length at
 * once, a face waits for a second face, a point for a second point. Nobody
 * chooses the kind beforehand; Vertex / Edge / Face only narrow what can be
 * picked.
 *
 * `pick()` is the one answer to "what is under the pointer" — the highlight and
 * the confirm both ask it. Hold to see, release to pick: a finger slides onto
 * the thing before it lifts. Two fingers (or the right button) turn the view,
 * because the two faces of a gap are rarely both in sight.
 *
 * State machine: S_MEASURE_PLACING ∈ AppController._opState. Owned by
 * AppController as `_measureHandler`.
 */
import { S_MEASURE_PLACING } from '../../core/editorStates.js'
import { COLOR } from '../../theme/tokens.js'
import { SUBELEMENT_COLORS } from '../../theme/semantic.js'
import { inputWords } from '../../view/InputWords.js'
import { MeasurePickView } from '../../view/MeasurePickView.js'
import { axisDifferenceText, missText, readingText } from '../../view/MeasureWords.js'
import { gateMeasureFilter } from '../../view/ChromeGates.js'
import { hasFinePointer } from '../../view/Viewport.js'
import { MEASURE_KIND, distanceReading, elementOf, faceGap, pointOf } from '../../domain/measurement.js'
import { PICK_AS } from '../../domain/measurePick.js'
import { EDGE_PICK_PX, pickForMeasure } from '../snap/MeasurePicking.js'

/** A right press that moved less than this (px) was a click, which cancels; more than that turned the view. */
const CLICK_PX = 8

const FILTER_LABEL = Object.freeze({ vertex: 'Vertex', edge: 'Edge', face: 'Face' })
const FILTER_KEY   = Object.freeze({ 1: 'vertex', 2: 'edge', 3: 'face' })
const NOTHING_YET  = Object.freeze({ pick: null, miss: null })

/** @typedef {import('../snap/MeasurePicking.js').Pick} Pick */

export class MeasurePlacementHandler {
  /** @param {import('../AppController.js').AppController} ctrl */
  constructor(ctrl) {
    this._ctrl = ctrl
    /** What can be picked; null = anything. @type {'vertex'|'edge'|'face'|null} */
    this._filter = null
    /** What was picked already. Never an edge: that one is a measurement by itself. @type {Pick|null} */
    this._first = null
    /** What is under the pointer now. @type {import('../snap/MeasurePicking.js').PickAnswer | typeof NOTHING_YET} */
    this._aimed = NOTHING_YET
    /** The press that will pick on release. @type {number|null} */
    this._pressing = null
    /** Where the right button went down. @type {{x: number, y: number}|null} */
    this._rightAt = null
    /** @type {MeasurePickView|null} */
    this._view = null
  }

  get filter() { return this._filter }
  get first()  { return this._first }

  start() {
    const { _ctrl: ctrl } = this
    if (ctrl._scene.selectionMode === 'edit') ctrl.setMode('object')
    if (!ctrl._opState.send('BEGIN_MEASURE')) return
    this._reset()
    this._view = new MeasurePickView(ctrl._sceneView.scene)
    ctrl._sceneView.setFaceDrawActive(true)
    ctrl._uiView.setCursor('crosshair')
    this.updateStatus()
    ctrl._updateMobileToolbar()
  }

  cancel() { this._end('CANCEL') }

  /** @param {'CONFIRM'|'CANCEL'} how */
  _end(how) {
    const { _ctrl: ctrl } = this
    if (!ctrl._opState.is(S_MEASURE_PLACING)) return
    this._reset()
    this._view.dispose()
    this._view = null
    ctrl._opState.send(how)
    ctrl._sceneView.setFaceDrawActive(false)
    ctrl._uiView.setCursor('default')
    ctrl._refreshObjectModeStatus()
    ctrl._updateMobileToolbar()
  }

  _reset() {
    this._filter   = null
    this._first    = null
    this._aimed    = NOTHING_YET
    this._pressing = null
    this._rightAt  = null
  }

  /** Narrows picking to one kind; the same kind again lifts it. */
  toggleFilter(kind) {
    const { _ctrl: ctrl } = this
    const gate = gateMeasureFilter(kind, this._first)
    if (!gate.enabled) { ctrl._uiView.showToast(gate.reason, { type: 'info' }); return }
    this._filter = this._filter === kind ? null : kind
    if (hasFinePointer()) this._aim()
    else this._letGo()
    ctrl._updateMobileToolbar()
  }

  onKeyDown(e) {
    if (e.key === 'Escape') { this.cancel(); return }
    if (FILTER_KEY[e.key]) this.toggleFilter(FILTER_KEY[e.key])
  }

  onPointerDown(e) {
    if (e.button === 2) { this._rightAt = { x: e.clientX, y: e.clientY }; this._letGo(); return }
    if (e.button !== 0) return
    if (!e.isPrimary) { this._letGo(); return }   // two fingers turn the view
    this._pressing = e.pointerId
    this._aim()
  }

  onPointerMove(e) {
    if (!e.isPrimary || this._rightAt) return
    // A finger that is not picking is turning the view.
    if (e.pointerType === 'touch' && this._pressing === null) return
    this._aim()
  }

  onPointerUp(e) {
    if (e.button === 2 && this._rightAt) {
      const moved = Math.hypot(e.clientX - this._rightAt.x, e.clientY - this._rightAt.y)
      this._rightAt = null
      if (moved < CLICK_PX) this.cancel()
      return
    }
    if (e.button !== 0 || this._pressing !== e.pointerId) return
    this._pressing = null
    this._confirm()
    if (e.pointerType === 'touch' && this._ctrl._opState.is(S_MEASURE_PLACING)) this._letGo()
  }

  /** What a measurement would take under the pointer now. */
  pick() {
    const { _ctrl: ctrl } = this
    return pickForMeasure({
      objects: ctrl._scene.objects,
      sx: (ctrl._mouse.x + 1) / 2 * innerWidth,
      sy: (1 - ctrl._mouse.y) / 2 * innerHeight,
      camera: ctrl._camera,
      filter: this._filter,
      first:  this._first,
      edgePx: EDGE_PICK_PX[hasFinePointer() ? 'fine' : 'coarse'],
    })
  }

  _aim() {
    this._aimed = this.pick()
    this._draw()
  }

  _letGo() {
    this._pressing = null
    this._aimed = NOTHING_YET
    this._draw()
  }

  _confirm() {
    const { _ctrl: ctrl } = this
    this._aim()
    const { pick, miss } = this._aimed
    if (!pick) { ctrl._uiView.showToast(missText(miss, this._wanted()), { type: 'info' }); return }
    const measured = this._measuredWith(pick)
    if (!measured) {
      this._first = pick
      // A filter that let the first one through fits the second one too.
      this._aimed = NOTHING_YET
      this._draw()
      ctrl._updateMobileToolbar()
      return
    }
    this._end('CONFIRM')
    const { reading, measures } = measured
    const obj = ctrl._service.createMeasureLine(
      reading.p1, reading.p2, ctrl._camera, ctrl._sceneView.renderer, document.body, measures)
    ctrl._selMgr.selectOnly(obj.id)
    ctrl._refreshObjectModeStatus()
    ctrl._updateMobileToolbar()
  }

  _objectOf = (id) => this._ctrl._scene.getObject(id)

  /** Where a picked point is now: its thing may have moved since. */
  _pointNow(pick) { return pointOf(pick.ref, this._objectOf) ?? pick.position }

  /** What `pick` measures, together with the first one; null while a second is still to come. */
  _measuredWith(pick) {
    const first = this._first
    if (pick.as === PICK_AS.EDGE) {
      const { v0, v1 } = elementOf(pick.ref, this._objectOf)
      return { reading: distanceReading(v0.position, v1.position), measures: { kind: MEASURE_KIND.EDGE_LENGTH, edge: pick.ref } }
    }
    if (!first) return null
    if (pick.as === PICK_AS.POINT) {
      return {
        reading:  distanceReading(this._pointNow(first), pick.position),
        measures: { kind: MEASURE_KIND.DISTANCE, from: first.ref, to: pick.ref },
      }
    }
    const [a, b] = [first, pick].map(p => elementOf(p.ref, this._objectOf)?.corners)
    // The first face was deleted under the running measurement (an undo): start over from this one.
    if (!a) return null
    return { reading: faceGap(a, b), measures: { kind: MEASURE_KIND.FACE_GAP, from: first.ref, to: pick.ref } }
  }

  /** The one kind still asked for, or null when several are. */
  _wanted() { return this._filter ?? (this._first ? { point: 'vertex', face: 'face' }[this._first.as] : null) }

  /** The points that draw a pick: a corner, the two ends of an edge, the four corners of a face. */
  _shapeOf(pick) {
    if (!pick) return null
    if (pick.as === PICK_AS.POINT) return [this._pointNow(pick)]
    const el = elementOf(pick.ref, this._objectOf)
    if (!el) return null
    return pick.as === PICK_AS.EDGE ? [el.v0.position, el.v1.position] : el.corners
  }

  _draw() {
    const { pick } = this._aimed
    const reading = pick ? this._measuredWith(pick)?.reading : null
    this._view.show({
      first: this._shapeOf(this._first),
      aimed: this._shapeOf(pick),
      line:  reading ? [reading.p1, reading.p2] : null,
    })
    this.updateStatus()
  }

  updateStatus() {
    const { _ctrl: ctrl } = this
    if (!ctrl._opState.is(S_MEASURE_PLACING)) return
    const { pick, miss } = this._aimed
    const reading = pick ? this._measuredWith(pick)?.reading : null
    const parts = [{ text: 'Measure', bold: true, color: COLOR.measure }]
    if (this._filter) parts.push({ text: `${FILTER_LABEL[this._filter]} only`, bold: true, color: SUBELEMENT_COLORS[this._filter] })
    if (reading) {
      parts.push({ text: readingText(reading), bold: true, color: COLOR.measure })
      if (pick.as === PICK_AS.POINT) parts.push({ text: axisDifferenceText(reading.p1, reading.p2), color: COLOR.textSecondary })
    } else if (miss) {
      parts.push({ text: missText(miss, this._wanted()), color: COLOR.textSecondary })
    }
    // While the finger is on something, the narrow bar has room for the answer only.
    if (!reading || hasFinePointer()) {
      parts.push({ text: inputWords(!this._first ? 'MEASURE_FIRST' : this._first.as === PICK_AS.FACE ? 'MEASURE_SECOND_FACE' : 'MEASURE_SECOND_POINT'), color: COLOR.textSecondary })
    }
    parts.push({ text: inputWords('CANCEL'), color: COLOR.textSecondary })
    ctrl._uiView.setStatusRich(parts)
  }
}
