/**
 * OpeningPreviewView — two jaw plates on either side of a 3D thing, as far apart
 * as the opening being decided (ADR-195 D2, Issue #518).
 *
 * A read-only picture of a DRAFT: nothing here writes the document or the scene
 * model. Sole owner = ContextController (`previewQuantity`) — created on the
 * first slider move, updated in place, disposed when the draft ends (answer,
 * cancel, panel close, document change) (原則 #4 / #9).
 *
 * The plates stand in the thing's own frame (its current centre and
 * orientation, read from the live Solid), so a moved or turned workpiece still
 * gets its jaws on the declared side. Fact tier (原則 #30): it shows a value,
 * so it does not animate.
 *
 * @module view/OpeningPreviewView
 */
import * as THREE from 'three'
import { COLOR } from '../theme/tokens.js'
import { jawsFor, OPENING_FIT } from './OpeningMath.js'

const TONE_BY_FIT = {
  [OPENING_FIT.WIDER]:    COLOR.infoTone,
  [OPENING_FIT.EXACT]:    COLOR.cautionTone,
  [OPENING_FIT.NARROWER]: COLOR.cautionTone,
}

/**
 * The thing's frame from its live corners and orientation: centre, and its size
 * along each of its own axes (measured, so a resized thing is compared as it is).
 * @param {{x:number,y:number,z:number}[]} corners — world corners (8)
 * @param {THREE.Quaternion} orientation
 */
export function frameOfCorners(corners, orientation) {
  const center = new THREE.Vector3()
  for (const c of corners) center.add(new THREE.Vector3(c.x, c.y, c.z))
  center.divideScalar(corners.length)
  const size = {}
  for (const [k, unit] of [['x', [1, 0, 0]], ['y', [0, 1, 0]], ['z', [0, 0, 1]]]) {
    const dir = new THREE.Vector3(...unit).applyQuaternion(orientation)
    const d = corners.map(c => dir.x * c.x + dir.y * c.y + dir.z * c.z)
    size[k] = Math.max(...d) - Math.min(...d)
  }
  return { center, quaternion: orientation.clone(), size }
}

export class OpeningPreviewView {
  /**
   * @param {THREE.Scene} scene
   * @param {{center: THREE.Vector3, quaternion: THREE.Quaternion, size: {x:number,y:number,z:number}, axis: string}} frame
   */
  constructor(scene, { center, quaternion, size, axis }) {
    this._scene = scene
    this._size = size
    this._axis = axis
    this._group = new THREE.Group()
    this._group.name = 'opening-preview'
    this._group.position.copy(center)
    this._group.quaternion.copy(quaternion)
    this._material = new THREE.MeshBasicMaterial({ color: COLOR.infoTone, transparent: true, opacity: 0.55, depthWrite: false })
    this._edgeMaterial = new THREE.LineBasicMaterial({ color: COLOR.infoTone })
    this._jaws = [0, 1].map(() => {
      const geo  = new THREE.BoxGeometry(1, 1, 1)
      const mesh = new THREE.Mesh(geo, this._material)
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo), this._edgeMaterial)
      mesh.add(edges)
      mesh.renderOrder = 10
      this._group.add(mesh)
      return { mesh, edges }
    })
    scene.add(this._group)
  }

  /**
   * @param {number} opening — mm
   * @param {string} fit — an `OPENING_FIT` value (colours the plates)
   */
  setOpening(opening, fit) {
    const tone = TONE_BY_FIT[fit]
    if (!tone) throw new Error(`OpeningPreviewView: unknown fit: ${fit}`)
    const jaws = jawsFor({ size: this._size, axis: this._axis, opening })
    jaws.forEach((j, i) => {
      const { mesh } = this._jaws[i]
      mesh.position.set(j.offset.x, j.offset.y, j.offset.z)
      mesh.scale.set(j.dims.x, j.dims.y, j.dims.z)
    })
    this._material.color.set(tone)
    this._edgeMaterial.color.set(tone)
    this.opening = opening
  }

  dispose() {
    this._scene.remove(this._group)
    for (const { mesh, edges } of this._jaws) {
      mesh.geometry.dispose()
      edges.geometry.dispose()
    }
    this._material.dispose()
    this._edgeMaterial.dispose()
  }
}
