/**
 * MeasurePlacementHandler — the measuring tool (ADR-213 D5, ADR-216).
 *
 * What the first pick is says what is measured: an edge gives its length at
 * once, a face waits for a second face, a point for a second point. Nobody
 * chooses the kind beforehand; Vertex / Edge / Face only narrow what can be
 * picked.
 *
 * The tool stays open: the next pick starts the next measurement, and only what
 * is kept (`keep()`) becomes a thing of the scene.
 *
 * Mouse: what is under the pointer lights up, a click picks it. Finger: a drag
 * turns the view, a tap picks, a hold opens a magnifier and picks on lifting.
 * An end of a point-to-point measurement can be dragged with either.
 *
 * `_pickAt()` is the one answer to "what is here" — the highlight, the magnifier
 * and the pick all ask it.
 *
 * State machine: S_MEASURE_PLACING ∈ AppController._opState. Owned by
 * AppController as `_measureHandler`.
 */
import { S_MEASURE_PLACING } from '../../core/editorStates.js'
import { CoordinateFrame } from '../../domain/CoordinateFrame.js'
import { isFlangeMountedTcp, isRobotFlangeFrame, robotBaseAbove } from '../../domain/robotFrames.js'
import { COLOR } from '../../theme/tokens.js'
import { inputWords } from '../../view/InputWords.js'
import { Magnifier } from '../../view/Magnifier.js'
import { MeasureLineView } from '../../view/MeasureLineView.js'
import { MeasurePickView } from '../../view/MeasurePickView.js'
import { axisDifferenceText, missText, pointText, readingText } from '../../view/MeasureWords.js'
import { gateMeasureFilter, gateMeasureKeep } from '../../view/ChromeGates.js'
import { hasFinePointer } from '../../view/Viewport.js'
import { MEASURE_KIND, SIZE, distanceReading, edgeReading, elementOf, faceGap, pointOf } from '../../domain/measurement.js'
import { PICK_AS, PICK_MISS } from '../../domain/measurePick.js'
import { pointOn } from '../../domain/measuredPoint.js'
import { EDGE_PICK_PX, pickForMeasure } from '../snap/MeasurePicking.js'
import { projectToScreen } from '../snap/SnapSystem.js'

/** A press that moved less than this (px) stayed where it was. */
const CLICK_PX = 8
/** How long a finger rests before the magnifier opens (ms). */
const HOLD_MS = 300
/** How near a press has to be to an end to take hold of it (px). */
const END_GRAB_PX = Object.freeze({ fine: 12, coarse: 26 })

/** A drawn tcp or flange further than this (mm) from where the scene has it is that of another pose. */
const ARM_MOVED_MM = 1

const FILTER_LABEL = Object.freeze({ vertex: 'Vertex', edge: 'Edge', face: 'Face' })
const FILTER_KEY   = Object.freeze({ 1: 'vertex', 2: 'edge', 3: 'face' })
const NOTHING_YET  = Object.freeze({ pick: null, miss: null })
const NO_PICKS     = Object.freeze([])

/**
 * @typedef {import('../snap/MeasurePicking.js').Pick} Pick
 * @typedef {{x: number, y: number}} Spot  a place on the screen, in pixels
 * @typedef {object} Press
 * @property {number} id
 * @property {boolean} touch
 * @property {Spot} at             where it went down
 * @property {number|null} end     the end it took hold of (0 / 1), or null
 * @property {Spot|null} endAt     where that end was drawn
 * @property {boolean} looking     it moves an end, or the magnifier is open for it
 * @property {readonly Pick[]} before  the picks when it went down
 */

const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y)

export class MeasurePlacementHandler {
  /** @param {import('../AppController.js').AppController} ctrl */
  constructor(ctrl) {
    this._ctrl = ctrl
    /** @type {MeasurePickView|null} */
    this._view = null
    /** The line of the running measurement. @type {MeasureLineView|null} */
    this._line = null
    /** @type {Magnifier|null} */
    this._glass = null
    this._reset()
  }

  _reset() {
    /** What can be picked; null = anything. @type {'vertex'|'edge'|'face'|null} */
    this._filter = null
    /** What the running measurement took: nothing, one (an edge is enough by itself), or two. @type {readonly Pick[]} */
    this._picks = NO_PICKS
    /** What is under the pointer now. @type {import('../snap/MeasurePicking.js').PickAnswer | typeof NOTHING_YET} */
    this._aimed = NOTHING_YET
    /** Where the mouse was last. @type {Spot|null} */
    this._at = null
    /** The press that will pick on release. @type {Press|null} */
    this._press = null
    /** The finger the camera has to ignore until it lifts. @type {number|null} */
    this._cameraWaitsFor = null
    /** Where the right button went down. @type {Spot|null} */
    this._rightAt = null
  }

  get filter() { return this._filter }

  /** What was picked while a second one is still to come. An edge never waits. @type {Pick|null} */
  get first() { return this._picks.length === 1 && this._picks[0].as !== PICK_AS.EDGE ? this._picks[0] : null }

  /** The finished measurement, or null. */
  get measured() { return this._measuredOf(this._picks) }

  start() {
    const { _ctrl: ctrl } = this
    if (ctrl._scene.selectionMode === 'edit') ctrl.setMode('object')
    if (!ctrl._opState.send('BEGIN_MEASURE')) return
    this._reset()
    const { scene, renderer } = ctrl._sceneView
    this._view  = new MeasurePickView(scene)
    this._line  = new MeasureLineView(scene, document.body, ctrl._camera, renderer)
    this._glass = ctrl._sceneView.magnifier = new Magnifier(document.body)
    ctrl._uiView.setCursor('crosshair')
    this._draw()
    ctrl._updateMobileToolbar()
  }

  /** Closes the tool. What was kept stays; the running measurement goes. */
  close() {
    const { _ctrl: ctrl } = this
    if (!ctrl._opState.is(S_MEASURE_PLACING)) return
    this._giveCameraBack()
    this._reset()
    this._view.dispose()
    this._line.dispose(ctrl._sceneView.scene)
    this._glass.dispose()
    this._view = this._line = this._glass = ctrl._sceneView.magnifier = null
    ctrl._opState.send('CLOSE')
    ctrl._uiView.setCursor('default')
    ctrl._refreshObjectModeStatus()
    ctrl._updateMobileToolbar()
  }

  /** Saves the running measurement as a thing of the scene; the tool is ready for the next one. */
  keep() {
    const { _ctrl: ctrl } = this
    const { measured } = this
    const gate = gateMeasureKeep(measured)
    if (!gate.enabled) { ctrl._uiView.showToast(gate.reason, { type: 'info' }); return }
    const { reading, measures } = measured
    const { name } = ctrl._service.createMeasureLine(
      reading.p1, reading.p2, ctrl._camera, ctrl._sceneView.renderer, document.body, measures)
    ctrl._uiView.showToast(`Kept as ${name}`, { type: 'info' })
    this._take(NO_PICKS)
  }

  /** The label follows the view (once per frame). */
  tick() { this._line?.updateLabelPosition() }

  /** Narrows picking to one kind; the same kind again lifts it. */
  toggleFilter(kind) {
    const { _ctrl: ctrl } = this
    const gate = gateMeasureFilter(kind, this.first)
    if (!gate.enabled) { ctrl._uiView.showToast(gate.reason, { type: 'info' }); return }
    this._filter = this._filter === kind ? null : kind
    if (this._at) this._aim(this._at)
    else this._draw()
    ctrl._updateMobileToolbar()
  }

  onKeyDown(e) {
    if (e.key === 'Escape') { this.close(); return }
    if (e.key === 'Enter') { this.keep(); return }
    if (FILTER_KEY[e.key]) this.toggleFilter(FILTER_KEY[e.key])
  }

  onPointerDown(e) {
    const at = { x: e.clientX, y: e.clientY }
    if (e.button === 2) { this._drop(); this._rightAt = at; return }
    if (e.button !== 0) return
    if (!e.isPrimary) { this._drop(); return }   // two fingers zoom and slide the view
    const touch = e.pointerType === 'touch'
    const end = this._endAt(at, touch)
    const press = this._press = {
      id: e.pointerId, touch, at, end, endAt: end === null ? null : this._endSpots()[end], looking: false, before: this._picks,
    }
    if (touch) {
      this._at = null
      if (end !== null) this._holdCamera()
      setTimeout(() => { if (this._press === press && !press.looking) this._look(at) }, HOLD_MS)
    } else if (end === null) this._aim(at)
  }

  onPointerMove(e) {
    if (!e.isPrimary || this._rightAt) return
    const at = { x: e.clientX, y: e.clientY }
    const press = this._press
    if (!press) {
      // A finger that is not picking is turning the view.
      if (e.pointerType === 'touch') return
      this._ctrl._uiView.setCursor(this._endAt(at, false) === null ? 'crosshair' : 'grab')
      this._aim(at)
      return
    }
    if (press.looking) { this._look(at); return }
    if (press.end === null && !press.touch) { this._aim(at); return }
    if (distance(at, press.at) < CLICK_PX) return
    if (press.end !== null) this._look(at)
    else this._press = null   // the finger turns the view
  }

  onPointerUp(e) {
    if (e.button === 2 && this._rightAt) {
      const moved = distance(this._rightAt, { x: e.clientX, y: e.clientY })
      this._rightAt = null
      if (moved < CLICK_PX) this.close()
      return
    }
    if (e.pointerId === this._cameraWaitsFor) this._giveCameraBack()
    const press = this._press
    if (e.button !== 0 || press?.id !== e.pointerId) return
    this._press = null
    this._glass.hide()
    const at = { x: e.clientX, y: e.clientY }
    if (press.end !== null && press.looking) this._take(this._picks)   // the end was moved on the way
    else this._pickNow(press.touch && !press.looking ? press.at : at, press.touch)
    if (press.touch) { this._aimed = NOTHING_YET; this._draw() }
  }

  /** The system took the finger away: as if it had never gone down. */
  onPointerCancel(e) {
    if (e.pointerId === this._cameraWaitsFor) this._giveCameraBack()
    if (e.pointerId === this._press?.id) this._drop()
  }

  // ── The press ──────────────────────────────────────────────────────────────

  /** Shows what the press at `at` would take; for a finger, in the magnifier. */
  _look(at) {
    const press = this._press
    press.looking = true
    let spot = at
    if (press.end === null) this._aim(at, press.touch)
    else {
      spot = { x: press.endAt.x + at.x - press.at.x, y: press.endAt.y + at.y - press.at.y }
      this._pull(press, spot)
    }
    if (!press.touch) return
    this._holdCamera()
    const { shown } = this
    const held = press.end === null ? this._aimed.pick : this._picks[press.end]
    this._glass.show(at, spot, [held?.as === PICK_AS.POINT && pointText(this._pointOn(held)), shown && readingText(shown.reading)].filter(Boolean).join('\n'))
  }

  /** Moves the held end to what is at `spot`; where nothing can be taken it stays. */
  _pull({ end, touch }, spot) {
    const { pick } = this._pickAt(spot, touch, this._picks[1 - end])
    this._aimed = NOTHING_YET
    if (pick) this._picks = this._picks.map((p, i) => i === end ? pick : p)
    this._draw()
  }

  /** Lets go without picking; an end that was moved goes back. */
  _drop() {
    if (this._press) this._picks = this._press.before
    this._press = null
    this._aimed = NOTHING_YET
    this._glass.hide()
    this._draw()
  }

  // The camera saw the finger go down first, so it is told to ignore it until that finger lifts.
  _holdCamera() {
    this._cameraWaitsFor = this._press.id
    this._ctrl._controls.enabled = false
  }

  _giveCameraBack() {
    if (this._cameraWaitsFor === null) return
    this._cameraWaitsFor = null
    this._ctrl._controls.enabled = true
  }

  /** Where the two ends of a finished point-to-point measurement are drawn, or null: the others have no end to move. */
  _endSpots() {
    if (this.measured?.measures.kind !== MEASURE_KIND.DISTANCE) return null
    return this._picks.map(p => projectToScreen(this._pointNow(p), this._ctrl._camera))
  }

  /** Which end a press at `at` takes hold of, or null. */
  _endAt(at, touch) {
    const spots = this._endSpots()
    if (!spots) return null
    const [near, far] = spots.map((s, i) => ({ i, px: distance(s, at) })).sort((a, b) => a.px - b.px)
    return near.px <= END_GRAB_PX[touch ? 'coarse' : 'fine'] && near.px < far.px ? near.i : null
  }

  // ── Picking ────────────────────────────────────────────────────────────────

  /** What a measurement would take at `at`, going with `first`. */
  _pickAt(at, touch, first = this.first) {
    const { _ctrl: ctrl } = this
    return pickForMeasure({
      objects: this._measurables(),
      sx: at.x,
      sy: at.y,
      camera: ctrl._camera,
      filter: this._filter && gateMeasureFilter(this._filter, first).enabled ? this._filter : null,
      first,
      edgePx: EDGE_PICK_PX[touch ? 'coarse' : 'fine'],
      marked: this.measured?.measures.kind === MEASURE_KIND.EDGE_LENGTH ? this.measured.measures.edge : null,
    })
  }

  _aim(at, touch = false) {
    if (!touch) this._at = at
    this._aimed = this._pickAt(at, touch)
    this._draw()
  }

  _pickNow(at, touch) {
    this._aim(at, touch)
    const { pick, miss } = this._aimed
    if (pick) {
      const both = this.first ? [this.first, pick] : [pick]
      // The first face was deleted under the running measurement: start over from this one.
      this._take(both.length === 2 && !this._measuredOf(both) ? [pick] : both)
    } else if (miss === PICK_MISS.NONE && this._picks.length > 0) this._take(NO_PICKS)
    else this._ctrl._uiView.showToast(missText(miss, this._wanted()), { type: 'info' })
  }

  /** The running measurement is now made of `picks`. */
  _take(picks) {
    this._picks = picks
    this._aimed = NOTHING_YET
    this._draw()
    this._ctrl._updateMobileToolbar()
  }

  _objectOf = (id) => this._ctrl._service.measurableObject(id)

  /** The scene's objects as a measurement sees them, with the frames that are drawn. */
  _measurables() {
    const { _ctrl: ctrl } = this
    return new Map([...ctrl._scene.objects].flatMap(([id, obj]) => {
      const seen = ctrl._service.measurableObject(id)
      if (!seen) return []
      return obj instanceof CoordinateFrame ? this._drawnPart(obj, seen) : [[id, seen]]
    }))
  }

  /**
   * The points of a frame that are on the screen where the scene has them, or nothing.
   * A robot draws its own tcp and flange; while its arm shows another pose they are elsewhere.
   * @param {CoordinateFrame} frame
   * @param {import('../../domain/FrameOrigin.js').FrameOrigin} seen
   */
  _drawnPart(frame, seen) {
    const stages = this._ctrl._sceneView.robotStages
    const [origin, flange] = seen.vertices
    const near = (vertex, drawn) => !!drawn && vertex.position.distanceTo(drawn) < ARM_MOVED_MM
    const robotId = isFlangeMountedTcp(frame) || isRobotFlangeFrame(frame) ? robotBaseAbove(frame, id => this._ctrl._scene.getObject(id))?.id : null
    if (isFlangeMountedTcp(frame)) {
      return stages.isVisible(robotId) && near(origin, stages.tcpMarkerWorldPosition(robotId)) ? [[frame.id, seen]] : []
    }
    // The flange is a point of its robot's base already (ADR-220 D12); offered twice, one click would have two answers.
    if (robotId || !frame.meshView.group.visible) return []
    if (!flange || (stages.isVisible(frame.id) && near(flange, stages.flangeWorldPosition(frame.id)))) return [[frame.id, seen]]
    return [[frame.id, seen.withoutFlange()]]
  }

  /** Where a picked point is now: its thing may have moved since. */
  _pointNow(pick) { return pointOf(pick.ref, this._objectOf) ?? pick.position }

  /** A picked point with what it is on. @returns {import('../../view/MeasureLineView.js').MeasuredPoint} */
  _pointOn(pick) {
    const at = this._pointNow(pick)
    return { at, ...pointOn(pick.ref, at, this._objectOf) }
  }

  /** What `picks` measure; null while one is still to come, or when what they took is gone. */
  _measuredOf([a, b]) {
    if (!a) return null
    if (a.as === PICK_AS.EDGE) {
      const edge = elementOf(a.ref, this._objectOf)
      const reading = edge && edgeReading(edge)
      return reading && { reading, measures: { kind: MEASURE_KIND.EDGE_LENGTH, edge: a.ref } }
    }
    if (!b) return null
    if (a.as === PICK_AS.POINT) {
      return {
        reading:  distanceReading(this._pointNow(a), this._pointNow(b)),
        measures: { kind: MEASURE_KIND.DISTANCE, from: a.ref, to: b.ref },
      }
    }
    const [ca, cb] = [a, b].map(p => elementOf(p.ref, this._objectOf)?.corners)
    return ca && cb ? { reading: faceGap(ca, cb), measures: { kind: MEASURE_KIND.FACE_GAP, from: a.ref, to: b.ref } } : null
  }

  /** The measurement that is drawn: the one being aimed at while a pick is on its way, else the finished one. */
  get shown() {
    const { pick } = this._aimed
    const { first } = this
    const next = pick ? this._measuredOf(first ? [first, pick] : [pick]) : null
    const done = this.measured
    return first || this._press ? next ?? done : done ?? next
  }

  /** The one kind still asked for, or null when several are. */
  _wanted() { return this._filter ?? (this.first ? { point: 'vertex', face: 'face' }[this.first.as] : null) }

  /** What draws a pick. @returns {import('../../view/MeasurePickView.js').Shape|null} */
  _shapeOf(pick) {
    if (!pick) return null
    if (pick.as === PICK_AS.POINT) return { dot: this._pointNow(pick) }
    const el = elementOf(pick.ref, this._objectOf)
    if (!el) return null
    if (pick.as === PICK_AS.EDGE) return { lines: [el.points?.() ?? [el.v0.position, el.v1.position]], dot: el.round?.center }
    const { corners } = el
    return el.loops
      ? { lines: el.loops(), fill: el.fill() }
      : { lines: [[...corners, corners[0]]], fill: [0, 1, 2, 0, 2, 3].map(i => corners[i]) }
  }

  _draw() {
    const { shown } = this
    const kind = shown?.measures.kind
    this._view.show({
      picked:  this._picks.map(p => this._shapeOf(p)),
      aimed:   this._shapeOf(this._aimed.pick),
      between: shown && (kind !== MEASURE_KIND.EDGE_LENGTH || shown.reading.size) ? [shown.reading.p1, shown.reading.p2] : null,
    })
    if (shown) this._line.show(shown.reading)
    this._line.setPoints([...this._picks, this._aimed.pick].filter(p => p?.as === PICK_AS.POINT).map(p => this._pointOn(p)))
    this._line.setVisible(shown !== null)
    this._line.setStyle({
      ends:    kind === MEASURE_KIND.FACE_GAP || shown?.reading.size === SIZE.RADIUS,   // the others end on what is lit
      details: kind === MEASURE_KIND.DISTANCE,
      points:  true,
      label:   !(this._press?.touch && this._press.looking),   // the magnifier says it
    })
    this.updateStatus()
  }

  updateStatus() {
    const { _ctrl: ctrl } = this
    if (!ctrl._opState.is(S_MEASURE_PLACING)) return
    const { shown, first, measured } = this
    const { miss } = this._aimed
    const parts = [{ text: 'Measure', bold: true, color: COLOR.measure }]
    if (this._filter) parts.push({ text: `${FILTER_LABEL[this._filter]} only`, bold: true, color: COLOR.measure })
    if (shown) {
      parts.push({ text: readingText(shown.reading), bold: true, color: COLOR.measure })
      if (shown.measures.kind === MEASURE_KIND.DISTANCE) parts.push({ text: axisDifferenceText(shown.reading.p1, shown.reading.p2), color: COLOR.textSecondary })
    } else if (miss) {
      parts.push({ text: missText(miss, this._wanted()), color: COLOR.textSecondary })
    }
    // While the finger is on something, the narrow bar has room for the answer only.
    const looking = this._press?.looking
    if (!looking) parts.push({ text: inputWords(this._nextStep(first, measured)), color: COLOR.textSecondary })
    if (hasFinePointer() || !(shown || looking)) parts.push({ text: inputWords('MEASURE_DONE'), color: COLOR.textSecondary })
    ctrl._uiView.setStatusRich(parts)
  }

  /** The sentence for what can be done now. */
  _nextStep(first, measured) {
    if (measured?.reading.size) return 'MEASURE_READY_ROUND'
    if (measured) return measured.measures.kind === MEASURE_KIND.DISTANCE ? 'MEASURE_READY_ENDS' : 'MEASURE_READY'
    if (!first) return this._filter ? `MEASURE_FIRST_${this._filter.toUpperCase()}` : 'MEASURE_FIRST'
    return first.as === PICK_AS.FACE ? 'MEASURE_SECOND_FACE' : 'MEASURE_SECOND_POINT'
  }
}
