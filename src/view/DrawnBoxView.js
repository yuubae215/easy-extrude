// @ts-nocheck — Three.js object access, as the sibling views.
/**
 * DrawnBoxView — the box a thing may stand in, drawn on what it stands on (ADR-270), and every
 * place in it that was asked about: a large mark where all answers say yes, a small one where one
 * does not, so that it is not told by colour alone.
 *
 * Its two arrows give what it stands on a range of heights. They are buttons of the page over the
 * canvas, so that a finger on one pulls it and a finger beside it turns the view.
 *
 * Tier: Fact (原則 #30) — it stands still. Sole owner: `DrawnBoxController` (原則 #4 / #9).
 */
import * as THREE from 'three'
import { COLOR, hexNumber, rgba, Z } from '../theme/tokens.js'

const EDGE = hexNumber(COLOR.measure)
const YES = new THREE.Color(hexNumber(COLOR.factTone)), NO = new THREE.Color(hexNumber(COLOR.cautionTone))
/** A mark takes this much of the way to the next one. */
const SHARE = { yes: 0.6, no: 0.24 }
const ARROW = { wide: 44, long: 56 }
/** How near to a mark a finger has to come (px). */
const NEAR = 16
const vec = p => new THREE.Vector3(p.x, p.y, p.z)

export class DrawnBoxView {
  /**
   * @param {THREE.Scene} scene @param {HTMLElement} container
   * @param {{onPull: (which: 'low'|'high', by: number, done: boolean) => void, onStep: (which: 'low'|'high', by: number) => void}} hands
   *   `onPull` — so many mm up from where it was taken; `onStep` — by the arrow keys
   */
  constructor(scene, container, { onPull, onStep }) {
    this._scene = scene
    this._group = new THREE.Group()
    this._group.name = 'drawn-box'
    scene.add(this._group)
    /** @type {{corners: THREE.Vector3[], low: number, high: number, mayPull: boolean}|null} */
    this._box = null
    /** @type {{at: THREE.Vector3}[]} */
    this._places = []
    this._onPull = onPull
    this._layer = document.createElement('div')
    Object.assign(this._layer.style, { position: 'fixed', inset: '0', overflow: 'hidden', pointerEvents: 'none', zIndex: String(Z.sceneLabel + 1) })
    this._arrows = Object.fromEntries(['low', 'high'].map(which => [which, this._arrow(which, onStep)]))
    this._label = document.createElement('div')
    this._label.dataset.boxHeight = ''
    Object.assign(this._label.style, { position: 'absolute', left: '0', top: '0', padding: '3px 8px', borderRadius: '4px', background: rgba(COLOR.surface, 0.9), border: `1px solid ${COLOR.measure}`, color: COLOR.textPrimary, fontSize: '13px', fontWeight: '600', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' })
    this._layer.append(this._label)
    container.appendChild(this._layer)
  }

  _arrow(which, onStep) {
    const button = document.createElement('button'), up = which === 'high'
    button.type = 'button'
    button.dataset.boxArrow = which
    button.title = up ? 'Pull up: how high it may be' : 'Pull down: how low it may be'
    button.setAttribute('aria-label', button.title)
    Object.assign(button.style, { position: 'absolute', left: '0', top: '0', width: `${ARROW.wide}px`, height: `${ARROW.long}px`, padding: '0', border: 'none', background: 'none', cursor: 'ns-resize', pointerEvents: 'auto', touchAction: 'none' })
    button.innerHTML = `<svg viewBox="0 0 44 56" width="44" height="56" aria-hidden="true" style="display:block${up ? '' : ';transform:scaleY(-1)'}"><path d="M22 54V24" stroke="${COLOR.surface}" stroke-width="11" stroke-linecap="round"/><path d="M22 54V24" stroke="${COLOR.measure}" stroke-width="6" stroke-linecap="round"/><path d="M9 27L22 4L35 27Z" fill="${COLOR.measure}" stroke="${COLOR.surface}" stroke-width="2"/></svg>`
    let taken = null
    button.addEventListener('pointerdown', e => {
      if (e.button !== 0) return
      e.preventDefault(); e.stopPropagation()
      button.setPointerCapture(e.pointerId)
      taken = { id: e.pointerId, y: e.clientY, perMm: this._pixelsUp(which), by: 0 }
    })
    button.addEventListener('pointermove', e => {
      if (taken?.id !== e.pointerId) return
      taken.by = (taken.y - e.clientY) / taken.perMm
      this._onPull(which, taken.by, false)
    })
    const end = e => { if (taken?.id !== e.pointerId) return; const { by } = taken; taken = null; this._onPull(which, e.type === 'pointerup' ? by : 0, true) }
    button.addEventListener('pointerup', end)
    button.addEventListener('pointercancel', end)
    button.addEventListener('keydown', e => {
      const by = { ArrowUp: 10, ArrowDown: -10 }[e.key]
      if (!by) return
      e.preventDefault(); e.stopPropagation()
      onStep(which, by)
    })
    this._layer.append(button)
    return button
  }

  /** How many pixels one mm up is on the screen, at this end of the box; never so few that the pull runs away, seen from above. */
  _pixelsUp(which) {
    const at = this._foot(which), [a, b] = [at, at.clone().setZ(at.z + 50)].map(p => this._onScreen(p))
    return a && b ? Math.max(0.15, Math.abs(a.y - b.y) / 50) : 1
  }

  /** Where an arrow stands: the top one on the middle of the top, the other under the corner nearest to whoever looks. */
  _foot(which) {
    const { corners, low, high } = this._box
    if (which === 'high') return corners.reduce((sum, c) => sum.add(c), new THREE.Vector3()).divideScalar(4).setZ(high)
    const eye = this._camera.position
    return corners.reduce((best, c) => (c.distanceTo(eye) < best.distanceTo(eye) ? c : best)).clone().setZ(low)
  }

  /**
   * @param {{corners: {x: number, y: number}[], low: number, high: number, mayPull: boolean, words: string}|null} box  the corners in order around it; `low`, `high` in the world; null = nothing is drawn
   * @param {{at: {x: number, y: number, z: number}, yes: boolean, apart: number}[]} places  `apart` — mm to the next one
   */
  show(box, places) {
    this._clear()
    this._box = box && { ...box, corners: box.corners.map(c => vec({ ...c, z: 0 })) }
    this._places = box ? places.map(p => ({ at: vec(p.at) })) : []
    this._label.textContent = box?.words ?? ''
    if (!box) return
    const [low, high] = [box.low, box.high].map(z => this._box.corners.map(c => c.clone().setZ(z + 1)))
    const around = ring => ring.flatMap((c, i) => [c, ring[(i + 1) % 4]]), lines = [...around(low), ...(box.high > box.low ? [...around(high), ...low.flatMap((c, i) => [c, high[i]])] : [])]
    for (const [opacity, depthTest] of [[1, true], [0.35, false]]) {
      const line = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(lines), new THREE.LineBasicMaterial({ color: EDGE, transparent: true, opacity, depthTest }))
      line.renderOrder = 2
      this._group.add(line)
    }
    const [a, b, c, d] = high, top = new THREE.Mesh(new THREE.BufferGeometry().setFromPoints([a, b, c, a, c, d]), new THREE.MeshBasicMaterial({ color: EDGE, transparent: true, opacity: 0.12, side: THREE.DoubleSide, depthWrite: false }))
    this._group.add(top)
    if (!places.length) return
    // What stands in the box hides no answer: behind a thing a mark is paler.
    for (const yes of [false, true]) {
      const some = places.filter(p => p.yes === yes)
      if (some.length) for (const [opacity, depthTest] of yes ? [[1, true], [0.75, false]] : [[0.9, true], [0.4, false]]) this._group.add(this._marksOf(some, opacity, depthTest))
    }
  }

  _marksOf(places, opacity, depthTest) {
    const marks = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 0.3), new THREE.MeshBasicMaterial({ transparent: true, opacity, depthTest, depthWrite: false }), places.length), m = new THREE.Matrix4()
    marks.frustumCulled = false
    marks.renderOrder = places[0].yes ? 4 : 3
    places.forEach(({ at, yes, apart }, i) => {
      const side = Math.max(3, Math.min(40, apart * (yes ? SHARE.yes : SHARE.no)))
      marks.setMatrixAt(i, m.makeScale(side, side, side).setPosition(at.x, at.y, at.z + 2))
      marks.setColorAt(i, yes ? YES : NO)
    })
    return marks
  }

  /** The mark under a finger, by its index, or null. @param {number} x @param {number} y  of the page */
  placeAt(x, y) {
    let best = null
    if (!this._camera) return null
    this._places.forEach(({ at }, i) => {
      const p = this._onScreen(at)
      if (!p) return
      const d = Math.hypot(p.x - x, p.y - y), far = at.distanceTo(this._camera.position)
      // Of those that lie as good as under the finger, the one in front.
      if (d <= NEAR && (best === null || d < best.d - 2 || (d < best.d + 2 && far < best.far))) best = { i, d, far }
    })
    return best?.i ?? null
  }

  /** What has to be on screen for the box to be read. */
  points() { return this._box ? [this._box.low, this._box.high].flatMap(z => this._box.corners.map(c => c.clone().setZ(z))) : [] }

  _onScreen(at) {
    const p = at.clone().project(this._camera), r = this._canvas.getBoundingClientRect()
    return p.z > 1 ? null : { x: (p.x + 1) / 2 * r.width + r.left, y: (1 - p.y) / 2 * r.height + r.top }
  }

  /** @param {THREE.Camera} camera @param {THREE.WebGLRenderer} renderer @param {boolean} hidden  a rectangle is being drawn */
  tick(camera, renderer, hidden) {
    this._camera = camera
    this._canvas = renderer.domElement
    this._group.visible = !hidden
    this._layer.style.display = this._box && !hidden ? 'block' : 'none'
    if (!this._box || hidden) return
    for (const [which, button] of Object.entries(this._arrows)) {
      const p = this._box.mayPull ? this._onScreen(this._foot(which)) : null
      button.style.display = p ? 'block' : 'none'
      if (p) button.style.transform = `translate(${Math.round(p.x - ARROW.wide / 2)}px, ${Math.round(which === 'high' ? p.y - ARROW.long : p.y)}px)`
    }
    const p = this._onScreen(this._foot('high'))
    this._label.style.display = p && this._label.textContent ? 'block' : 'none'
    if (!p) return
    const { width } = this._canvas.getBoundingClientRect(), wide = this._label.offsetWidth
    this._label.style.transform = `translate(${Math.round(Math.max(8, Math.min(width - wide - 8, p.x - wide / 2)))}px, ${Math.round(Math.max(56, p.y - ARROW.long - 32))}px)`
  }

  _clear() {
    for (const child of [...this._group.children]) {
      this._group.remove(child)
      child.geometry.dispose()
      child.material.dispose()
      child.dispose?.()
    }
  }

  dispose() {
    this._clear()
    this._scene.remove(this._group)
    this._layer.remove()
  }
}
