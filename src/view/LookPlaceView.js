// @ts-nocheck — Three.js object access, as the sibling views.
/**
 * LookPlaceView — the places to look at on the selected part, drawn on its faces
 * (ADR-208 D4): the rectangle that has to be seen; around it a dashed one, as wide as the
 * margin a check asks for the part being set down off its place. The name is the frame's
 * own label.
 *
 * What is behind the part is drawn faint, so a place on the far side is still found.
 * Tier: Fact (原則 #30) — it stands still. Owners, one instance each (原則 #4 / #9):
 * `LookPlaceController`, and `TrialView` while a value is tried.
 */
import * as THREE from 'three'
import { COLOR, hexNumber } from '../theme/tokens.js'

const TONE = hexNumber(COLOR.infoTone)

/** Closed loop as segments, so one line object can hold it dashed. */
const around = corners => corners.flatMap((c, i) => [c, corners[(i + 1) % corners.length]])
  .map(c => new THREE.Vector3(c.x, c.y, c.z))

export class LookPlaceView {
  /** @param {THREE.Scene} scene */
  constructor(scene) {
    this._scene = scene
    this._group = new THREE.Group()
    this._group.name = 'look-places'
    scene.add(this._group)
  }

  /**
   * Draw these places in place of the ones drawn before.
   * @param {{frame: object[], margin: object[]|null, tone?: string}[]} drawn  `tone` — a
   *   colour of `tokens.js`, when the rectangle also says an answer
   */
  show(drawn) {
    this._clear()
    for (const { frame, margin, tone } of drawn) {
      const color = tone ? hexNumber(tone) : TONE
      this._fill(frame, color)
      this._loop(frame, new THREE.LineBasicMaterial({ color }))
      this._loop(frame, new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.25, depthTest: false }))
      if (margin) {
        const side = Math.min(...around(margin).map((p, i, all) => (i % 2 ? Infinity : p.distanceTo(all[i + 1]))))
        this._loop(margin, new THREE.LineDashedMaterial({ color, dashSize: side / 12, gapSize: side / 12 })).computeLineDistances()
      }
    }
  }

  /** A line one pixel wide is lost on a phone; the area itself is not. */
  _fill([a, b, c, d], color) {
    const at = [a, b, c, a, c, d].map(p => new THREE.Vector3(p.x, p.y, p.z))
    this._group.add(new THREE.Mesh(new THREE.BufferGeometry().setFromPoints(at), new THREE.MeshBasicMaterial({
      color, transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    })))
  }

  _loop(corners, material) {
    const line = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(around(corners)), material)
    line.renderOrder = 2
    this._group.add(line)
    return line
  }

  _clear() {
    for (const child of [...this._group.children]) {
      this._group.remove(child)
      child.geometry.dispose()
      child.material.dispose()
    }
  }

  dispose() {
    this._clear()
    this._scene.remove(this._group)
  }
}
