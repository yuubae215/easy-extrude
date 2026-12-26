/**
 * MeasurePickView — lights up what a measurement has taken and what it would
 * take next (ADR-213 D5). The line between them is a `MeasureLineView`.
 *
 * One mark for a corner, an edge and a face each, in the colours Edit Mode
 * already gives them. Drawn over everything: what is picked is always in sight,
 * and a face seen edge-on would otherwise vanish.
 *
 * Tier: Affordance (原則 #30). Nothing moves by itself.
 */
import * as THREE from 'three'
import { Line2 }        from 'three/addons/lines/Line2.js'
import { LineGeometry } from 'three/addons/lines/LineGeometry.js'
import { LineMaterial } from 'three/addons/lines/LineMaterial.js'
import { hexNumber } from '../theme/tokens.js'
import { SUBELEMENT_COLORS } from '../theme/semantic.js'

const FACE_OPACITY = 0.45
const EDGE_WIDTH_PX = 5
const DOT_SIZE_PX = 12

/** One lit thing: a dot, a thick line or a filled quad. */
class PickMark {
  constructor(scene) {
    this._scene = scene
    this._dot = new THREE.Points(
      new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0], 3)),
      new THREE.PointsMaterial({ size: DOT_SIZE_PX, sizeAttenuation: false, depthTest: false, color: SUBELEMENT_COLORS.vertex }))
    this._edge = new Line2(new LineGeometry(), new LineMaterial({
      color: hexNumber(SUBELEMENT_COLORS.edge), linewidth: EDGE_WIDTH_PX, worldUnits: false, depthTest: false,
    }))
    this._face = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({
      color: hexNumber(SUBELEMENT_COLORS.face), transparent: true, opacity: FACE_OPACITY, side: THREE.DoubleSide, depthTest: false, depthWrite: false,
    }))
    this._face.geometry.setIndex([0, 1, 2, 0, 2, 3])
    for (const part of this._parts) {
      part.visible = false
      part.frustumCulled = false
      part.renderOrder = 3
      scene.add(part)
    }
  }

  get _parts() { return [this._dot, this._edge, this._face] }

  /** @param {import('three').Vector3[]|null} points  1 = a corner, 2 = an edge, 4 = a face, null = nothing */
  show(points) {
    const part = { 1: this._dot, 2: this._edge, 4: this._face }[points?.length ?? 0] ?? null
    for (const p of this._parts) p.visible = p === part
    if (!part) return
    const flat = points.flatMap(p => [p.x, p.y, p.z])
    if (part === this._dot) part.position.copy(points[0])
    else if (part === this._edge) {
      part.geometry.setPositions(flat)
      part.material.resolution.set(window.innerWidth, window.innerHeight)
    } else part.geometry.setAttribute('position', new THREE.Float32BufferAttribute(flat, 3))
  }

  dispose() {
    for (const p of this._parts) {
      this._scene.remove(p)
      p.geometry.dispose()
      p.material.dispose()
    }
  }
}

export class MeasurePickView {
  /** @param {import('three').Scene} scene */
  constructor(scene) {
    this._picked = [new PickMark(scene), new PickMark(scene)]
    this._aimed  = new PickMark(scene)
  }

  /**
   * @param {{ picked: (import('three').Vector3[]|null)[], aimed: import('three').Vector3[]|null }} marks
   */
  show({ picked, aimed }) {
    this._picked.forEach((mark, i) => mark.show(picked[i] ?? null))
    this._aimed.show(aimed)
  }

  dispose() {
    for (const mark of [...this._picked, this._aimed]) mark.dispose()
  }
}
