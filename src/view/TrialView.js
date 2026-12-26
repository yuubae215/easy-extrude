// @ts-nocheck — Three.js object access, as the sibling views.
/**
 * TrialView — the things a value would place, drawn before anyone decides it
 * (ADR-206 D2). See-through and in the "not settled" colour, so it cannot be
 * taken for a thing of the scene; it is not selectable and never saved.
 *
 * With them, one line from where the thing would stand at 0 to where it stands
 * now, naming the variable and the value: it shows what the variable measures.
 *
 * Tier: Fact (原則 #30) — it stands still; what changes it is the typed value.
 * Sole owner: `ContextController` (原則 #4 / #9).
 */
import * as THREE from 'three'
import { COLOR, hexNumber } from '../theme/tokens.js'
import { LookPlaceView } from './LookPlaceView.js'
import { frustumGeometry } from './CoordinateFrameView.js'

const TRIAL_COLOR = hexNumber(COLOR.cautionTone)
/** The answer's colour, the same as its word's on the Floor row. */
const PLACE_TONE  = Object.freeze({ pass: COLOR.factTone, fail: COLOR.cautionTone })
const LINE_COLOR  = hexNumber(COLOR.measure)

export class TrialView {
  /**
   * @param {THREE.Scene} scene
   * @param {HTMLElement} container  holds the HTML label
   */
  constructor(scene, container) {
    this._scene = scene
    this._group = new THREE.Group()
    this._group.name = 'value-trial'
    scene.add(this._group)
    this._looked = new LookPlaceView(scene)
    /** @type {THREE.Vector3|null} where the label stands */
    this._anchor = null
    /** @type {THREE.Vector3[]} */
    this._points = []

    this._label = document.createElement('div')
    this._label.dataset.trialLabel = ''
    Object.assign(this._label.style, {
      position: 'fixed', pointerEvents: 'none', userSelect: 'none', display: 'none', zIndex: '50',
      background: 'rgba(30, 30, 30, 0.85)', color: COLOR.measure, border: `1px solid ${COLOR.measure}`,
      fontSize: '12px', fontFamily: 'monospace', padding: '2px 6px', borderRadius: '3px', whiteSpace: 'nowrap',
    })
    container.appendChild(this._label)
  }

  /**
   * Draw these things in place of the ones drawn before.
   * @param {import('../context/ValueTrial.js').TrialThing[]} things
   * @param {string} words  what the line says, e.g. "v_working_distance = 400 mm"; '' = no label
   * @param {ReturnType<import('../context/ValueTrial.js').trialPlaces>} places  what has to be seen, and whether it is
   */
  show(things, words, places) {
    this._clear()
    this._looked.show(places.map(p => ({ ...p, tone: PLACE_TONE[p.status] })))
    for (const { shape } of things) if (shape) this._drawShape(shape)
    this._points = things.flatMap(({ shape, measure }) => [shape?.position, measure?.from]).filter(Boolean)
      .map(p => new THREE.Vector3(p.x, p.y, p.z))
    const line = things.find(t => t.measure)?.measure
    const stands = things.find(t => t.shape)?.shape.position
    if (line) this._drawMeasure(line)
    // Without a line the label stands at the thing: the value is still named. No words, no label.
    this._anchor = words === '' ? null : line ? new THREE.Vector3().addVectors(line.from, line.to).multiplyScalar(0.5)
      : stands ? new THREE.Vector3(stands.x, stands.y, stands.z) : null
    this._label.textContent = words
  }

  _add(object, { position, rotation } = {}) {
    if (position) object.position.set(position.x, position.y, position.z)
    if (rotation) object.quaternion.set(rotation.x, rotation.y, rotation.z, rotation.w)
    this._group.add(object)
  }

  _drawShape(shape) {
    if (shape.size) {
      const box = new THREE.BoxGeometry(shape.size.x, shape.size.y, shape.size.z)
      this._add(new THREE.Mesh(box, new THREE.MeshBasicMaterial({ color: TRIAL_COLOR, transparent: true, opacity: 0.18, depthWrite: false })), shape)
      this._add(new THREE.LineSegments(new THREE.EdgesGeometry(box), new THREE.LineBasicMaterial({ color: TRIAL_COLOR, transparent: true, opacity: 0.8 })), shape)
      return
    }
    const view = shape.fov && frustumGeometry(shape.fov)
    if (view) this._add(new THREE.LineSegments(view, new THREE.LineBasicMaterial({ color: TRIAL_COLOR, transparent: true, opacity: 0.6 })), shape)
    // The frame itself: a small see-through ball where it stands, whatever it is.
    this._add(new THREE.Mesh(new THREE.SphereGeometry(16, 16, 12), new THREE.MeshBasicMaterial({ color: TRIAL_COLOR, transparent: true, opacity: 0.55, depthWrite: false })), shape)
  }

  _drawMeasure({ from, to }) {
    const a = new THREE.Vector3(from.x, from.y, from.z), b = new THREE.Vector3(to.x, to.y, to.z)
    const along = b.clone().sub(a).normalize()
    // End ticks across the line, as on a drawing; any direction square to it does.
    const across = new THREE.Vector3(0, 0, 1).cross(along)
    if (across.lengthSq() < 1e-6) across.set(1, 0, 0)
    across.normalize().multiplyScalar(25)
    const tick = (p) => [p.clone().sub(across), p.clone().add(across)]
    const material = new THREE.LineBasicMaterial({ color: LINE_COLOR, depthTest: false })
    const line = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints([a, b, ...tick(a), ...tick(b)]), material)
    line.renderOrder = 2
    this._add(line)
  }

  /** What has to be on screen for the trial to be read: where the things and the line stand. */
  points() { return this._points }

  /**
   * Keeps the label on its place; call once per frame.
   * @param {THREE.Camera} camera
   * @param {THREE.WebGLRenderer} renderer
   * @param {boolean} [drawing]  a place is being drawn on the part: what the value places stands
   *   between it and the finger, so only the places themselves stay
   */
  tick(camera, renderer, drawing = false) {
    this._group.visible = !drawing
    const ndc = drawing ? null : this._anchor?.clone().project(camera)
    if (!ndc || ndc.z > 1) { this._label.style.display = 'none'; return }
    const rect = renderer.domElement.getBoundingClientRect()
    this._label.style.display = 'block'
    // Beside the line: right of it, or left where the screen ends first.
    const x = (ndc.x + 1) / 2 * rect.width + rect.left
    const width = this._label.offsetWidth
    const left = x + 10 + width <= rect.right ? x + 10 : Math.max(rect.left + 4, x - 10 - width)
    this._label.style.left = `${Math.round(left)}px`
    this._label.style.top  = `${Math.round((1 - ndc.y) / 2 * rect.height + rect.top - 10)}px`
  }

  _clear() {
    for (const child of [...this._group.children]) {
      this._group.remove(child)
      child.geometry.dispose()
      child.material.dispose()
    }
  }

  dispose() {
    this._looked.dispose()
    this._clear()
    this._scene.remove(this._group)
    this._label.remove()
  }
}
