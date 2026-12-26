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

export class StepPreviewView {
  /** @param {THREE.Scene} scene */
  constructor(scene) {
    this._scene = scene
    this._mesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({
      color: hexNumber(COLOR.infoTone), roughness: 0.6, metalness: 0,
      transparent: true, opacity: OPACITY, side: THREE.DoubleSide,
    }))
    scene.add(this._mesh)
  }

  /** @param {{positions: Float32Array, normals: Float32Array|null, indices: Uint32Array}} mesh  in world axes */
  show({ positions, normals, indices }) {
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    geometry.setIndex(new THREE.BufferAttribute(indices, 1))
    if (normals) geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3))
    else geometry.computeVertexNormals()
    this._mesh.geometry.dispose()
    this._mesh.geometry = geometry
  }

  dispose() {
    this._scene.remove(this._mesh)
    this._mesh.geometry.dispose()
    this._mesh.material.dispose()
  }
}
