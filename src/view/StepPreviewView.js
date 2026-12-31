/**
 * StepPreviewView — the shape of a STEP file before it is in the scene (ADR-217 D2).
 *
 * See-through, so that it does not read as a thing that is there. It is not a scene
 * entity: nothing selects it, checks it or saves it. Owner = `StepImportController`.
 *
 * Motion tier: none — it stands still, so that the turn between the two up axes is the
 * only thing that changes.
 *
 * @module view/StepPreviewView
 */
import * as THREE from 'three'
import { COLOR, hexNumber } from '../theme/tokens.js'

const OPACITY = 0.7
const THROUGH_OPACITY = 0.35

export class StepPreviewView {
  /** @param {THREE.Scene} scene */
  constructor(scene) {
    this._scene = scene
    this._mesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({
      color: hexNumber(COLOR.infoTone), roughness: 0.6, metalness: 0,
      transparent: true, opacity: OPACITY, side: THREE.DoubleSide,
    }))
    // The same shape once more, faintly, over whatever stands in front of it: a box at the
    // origin must not hide the small part that is about to go in (#620).
    this._through = new THREE.Mesh(this._mesh.geometry, new THREE.MeshBasicMaterial({
      color: hexNumber(COLOR.infoTone), transparent: true, opacity: THROUGH_OPACITY, depthTest: false, depthWrite: false,
    }))
    this._through.renderOrder = 10
    scene.add(this._mesh, this._through)
  }

  /** @param {{positions: Float32Array, normals: Float32Array|null, indices: Uint32Array}} mesh  in world axes  @param {number} dx  how far beside its own place it goes in */
  show({ positions, normals, indices }, dx) {
    this._mesh.position.x = this._through.position.x = dx
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    geometry.setIndex(new THREE.BufferAttribute(indices, 1))
    if (normals) geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3))
    else geometry.computeVertexNormals()
    this._mesh.geometry.dispose()
    this._mesh.geometry = this._through.geometry = geometry
  }

  dispose() {
    this._scene.remove(this._mesh, this._through)
    this._mesh.geometry.dispose()
    this._mesh.material.dispose()
    this._through.material.dispose()
  }
}
