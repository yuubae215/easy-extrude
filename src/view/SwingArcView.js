// @ts-nocheck
/**
 * SwingArcView — the swing of each of the selected robot's transfers, drawn on
 * the base's plane (ADR-178 S3b). Tier F (原則 #30): it shows the angle the
 * throughput estimate read, nothing more.
 *
 * Every point comes from `SwingArcMath.swingArcPicture` — this class only
 * turns them into lines and a caption. It never decides an angle and never
 * decides whether there is one: a transfer without a picture has no arc.
 *
 * Sole owner = GraspController (原則 #4/#9): constructed through an injected
 * factory, fed on change by its per-frame reader, disposed with it. Presence
 * follows the selection's cue (`SWING_ARC_CUE`, Tier F): it lands with the
 * selection and fades on the last picture when it goes; reduced motion lands
 * at once (the cue's meaning stays, only the movement goes — 原則 #30). The lines
 * are kept and rewritten in place, because during a drag the picture changes
 * every frame (owner 2026-12-11 Q4) — a geometry per frame would be garbage.
 *
 * Drawn over the scene (no depth test): an end's spoke runs into the very box
 * it names, and a fact hidden inside the conveyor is not said.
 *
 * @module view/SwingArcView
 */
import * as THREE from 'three'
import { COLOR } from '../theme/tokens.js'
import { prefersReducedMotion, onReducedMotionChange } from '../theme/motion.js'
import { CUE_REST, cueLevel, retargetCue } from './CueFollowMath.js'
import { SWING_ARC_CUE } from './SwingArcMath.js'

/** Caption height as a share of the viewport — a constant screen size (原則 #27). */
const CAPTION_HEIGHT = 0.024
/** Full-level opacities; the cue level scales them (0 = gone). */
const OPACITY = Object.freeze({ arc: 0.95, spoke: 0.7, sector: 0.22, caption: 1 })
const RENDER_ORDER = 18

export class SwingArcView {
  /** @param {THREE.Scene} scene */
  constructor(scene) {
    this._scene = scene
    this._group = new THREE.Group()
    this._group.visible = false
    scene.add(this._group)
    const color = new THREE.Color(COLOR.measure)
    this._arcMat = new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0, depthTest: false, depthWrite: false })
    // A faint sector between the arc and the axis: a 1 px line over a pale box
    // was all but invisible (2026-12-11 screenshot) — the angle reads as an area.
    this._sectorMat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, depthTest: false, depthWrite: false, side: THREE.DoubleSide })
    this._spokeMat = new THREE.LineDashedMaterial({ color, transparent: true, opacity: 0, depthTest: false, depthWrite: false, dashSize: 40, gapSize: 25 })
    /** @type {Map<string, {arc: THREE.Line, spokes: THREE.LineSegments, caption: THREE.Sprite|null, text: string|null}>} */
    this._byKey = new Map()
    this._level = 0
    /** The arcs' presence — a cue segment (CueFollowMath), never a swap. */
    this._cue = CUE_REST
    this._reduced = prefersReducedMotion()
    this._unsubReduced = onReducedMotionChange(r => { this._reduced = r })
  }

  /**
   * Whether the arcs should be on screen (their robot is selected — Q2). The
   * same request again changes nothing; a change starts from the level on
   * screen (the selection cue's rule).
   * @param {boolean} present
   * @param {number} t loop clock (seconds)
   */
  setPresent(present, t) {
    this._cue = retargetCue(t, this._cue, present ? 1 : 0, SWING_ARC_CUE, this._reduced)
  }

  /**
   * Follow the cue; once it has gone out, the arcs are freed (an exit fades
   * on the last picture, then nothing is kept).
   * @param {number} t loop clock (seconds)
   */
  tick(t) {
    const level = cueLevel(t, this._cue, SWING_ARC_CUE, this._reduced)
    if (level !== this._level) this.setLevel(level)
    if (level === 0 && this._cue.target === 0 && this._byKey.size > 0) this.show([])
  }

  /**
   * Draw these pictures (one per transfer key), replacing the last set. A key
   * that is not in the list loses its arc.
   * @param {Array<{key: string, pic: NonNullable<ReturnType<typeof import('./SwingArcMath.js').swingArcPicture>>}>} items
   */
  show(items) {
    const keep = new Set()
    for (const { key, pic } of items) {
      keep.add(key)
      let e = this._byKey.get(key)
      if (!e) {
        e = {
          arc: new THREE.Line(new THREE.BufferGeometry(), this._arcMat),
          spokes: new THREE.LineSegments(new THREE.BufferGeometry(), this._spokeMat),
          sector: new THREE.Mesh(new THREE.BufferGeometry(), this._sectorMat),
          caption: null,
          text: null,
        }
        e.sector.renderOrder = RENDER_ORDER - 1
        e.arc.renderOrder = RENDER_ORDER
        e.spokes.renderOrder = RENDER_ORDER
        this._group.add(e.sector, e.arc, e.spokes)
        this._byKey.set(key, e)
      }
      writePoints(e.arc.geometry, pic.arc)
      writeFan(e.sector.geometry, pic.center, pic.arc)
      writePoints(e.spokes.geometry, [...pic.spokes[0], ...pic.spokes[1]])
      e.spokes.computeLineDistances()
      if (e.text !== pic.caption) this._caption(e, pic.caption)
      e.caption?.position.set(...pic.captionAt)
    }
    for (const [key, e] of this._byKey) if (!keep.has(key)) this._drop(key, e)
    this._sync()
  }

  /** The cue level ∈ [0,1] — how present the arcs are (the selection's cue). */
  setLevel(level) {
    this._level = level
    this._sync()
  }

  /** What is drawn: the cue level and each arc's key and caption (read-only). */
  state() {
    return {
      level: this._level,
      arcs: [...this._byKey].map(([key, e]) => ({ key, caption: e.text })),
    }
  }

  /** Whether anything is still on screen (an exit still fading counts). */
  get drawn() { return this._group.visible }

  _sync() {
    const l = this._level
    this._arcMat.opacity = OPACITY.arc * l
    this._spokeMat.opacity = OPACITY.spoke * l
    this._sectorMat.opacity = OPACITY.sector * l
    for (const e of this._byKey.values()) if (e.caption) e.caption.material.opacity = OPACITY.caption * l
    this._group.visible = l > 0 && this._byKey.size > 0
  }

  _caption(e, text) {
    this._freeCaption(e)
    e.text = text
    if (typeof document === 'undefined') return
    const canvas = document.createElement('canvas')
    const ctx0 = canvas.getContext('2d')
    if (!ctx0) return
    const font = 'bold 40px sans-serif'
    ctx0.font = font
    canvas.width = Math.ceil(ctx0.measureText(text).width) + 32
    canvas.height = 64
    const ctx = canvas.getContext('2d')
    ctx.font = font
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = COLOR.measure
    ctx.fillText(text, canvas.width / 2, 34)
    const texture = new THREE.CanvasTexture(canvas)
    const material = new THREE.SpriteMaterial({ map: texture, transparent: true, opacity: 0, depthTest: false, depthWrite: false, sizeAttenuation: false })
    const sprite = new THREE.Sprite(material)
    sprite.scale.set(CAPTION_HEIGHT * canvas.width / canvas.height, CAPTION_HEIGHT, 1)
    sprite.renderOrder = RENDER_ORDER + 1
    this._group.add(sprite)
    e.caption = sprite
  }

  _freeCaption(e) {
    if (!e.caption) return
    this._group.remove(e.caption)
    e.caption.material.map?.dispose()
    e.caption.material.dispose()
    e.caption = null
  }

  _drop(key, e) {
    this._group.remove(e.sector, e.arc, e.spokes)
    e.sector.geometry.dispose()
    e.arc.geometry.dispose()
    e.spokes.geometry.dispose()
    this._freeCaption(e)
    this._byKey.delete(key)
  }

  /** Free everything (symmetric with the constructor — 原則 #9). */
  dispose() {
    this._unsubReduced?.()
    for (const [key, e] of [...this._byKey]) this._drop(key, e)
    this._arcMat.dispose()
    this._spokeMat.dispose()
    this._sectorMat.dispose()
    this._scene.remove(this._group)
  }
}

/** Rewrite a triangle fan (center + arc points) in place — the sector under the arc. */
function writeFan(geometry, center, arc) {
  writePoints(geometry, [center, ...arc])
  const tris = Math.max(0, arc.length - 1)
  let index = geometry.getIndex()
  if (!index || index.count < tris * 3) {
    index = new THREE.Uint16BufferAttribute(new Uint16Array(Math.max(tris, 8) * 3), 1)
    geometry.setIndex(index)
  }
  const a = index.array
  for (let i = 0; i < tris; i++) { a[3 * i] = 0; a[3 * i + 1] = i + 1; a[3 * i + 2] = i + 2 }
  index.needsUpdate = true
  geometry.setDrawRange(0, tris * 3)
}

/** Rewrite a line geometry's points in place (grows the buffer only when needed). */
function writePoints(geometry, points) {
  let attr = geometry.getAttribute('position')
  if (!attr || attr.count < points.length) {
    attr = new THREE.Float32BufferAttribute(new Float32Array(Math.max(points.length, 8) * 3), 3)
    geometry.setAttribute('position', attr)
  }
  for (let i = 0; i < points.length; i++) attr.setXYZ(i, points[i][0], points[i][1], points[i][2])
  attr.needsUpdate = true
  geometry.setDrawRange(0, points.length)
  geometry.computeBoundingSphere()
}
