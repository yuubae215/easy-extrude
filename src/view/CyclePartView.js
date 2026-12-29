// @ts-nocheck — Three.js object access, as the sibling views.
/**
 * CyclePartView — the part while a cycle plays: where it is picked, in the hand, where it is put
 * down (ADR-221). A copy: the scene's own part stays where the document has it, not drawn meanwhile.
 *
 * Tier: Fact (原則 #30) — it stands where the planned cycle has it. Sole owner: `ManyTrialController`.
 * The others that lie in the tray with it are drawn by it too.
 */
import * as THREE from 'three'
import { COLOR, hexNumber } from '../theme/tokens.js'

const poseMatrix = ({ position: p, rotation: q }) => new THREE.Matrix4().compose(
  new THREE.Vector3(p.x, p.y, p.z), new THREE.Quaternion(q.x, q.y, q.z, q.w), new THREE.Vector3(1, 1, 1))

/** @typedef {{tone: 'pass'|'fail'|null, faint: boolean}} PartLook  one that only lies there (ADR-229): in the colour of its answer, null = its own; `faint` while the arm goes for another */
const TONE = Object.freeze({ pass: COLOR.factTone, fail: COLOR.cautionTone })

export class CyclePartView {
  /**
   * @param {THREE.Scene} scene
   * @param {{mesh: THREE.Mesh, pose: object}|{size: {x:number,y:number,z:number}}} body  the drawn
   *   thing and where it stands, or, for a size that is only tried, a box
   * @param {PartLook|null} [look]  null = as the document has it
   */
  constructor(scene, body, look = null) {
    this._scene = scene
    const own = !body.mesh
    const material = own ? new THREE.MeshStandardMaterial({ color: hexNumber(COLOR.cautionTone), roughness: 0.6 }) : body.mesh.material.clone()
    if (look) {
      if (look.tone) material.color?.set(TONE[look.tone])
      Object.assign(material, { transparent: look.faint, opacity: look.faint ? 0.35 : 1, depthWrite: !look.faint })
    }
    this._mesh = new THREE.Mesh(own ? new THREE.BoxGeometry(body.size.x, body.size.y, body.size.z) : body.mesh.geometry.clone(), material)
    this._mesh.name = 'cycle-part'
    this._mesh.castShadow = true
    this._mesh.receiveShadow = true
    this._mesh.matrixAutoUpdate = false
    /** The mesh told in the part's own frame. */
    this._local = new THREE.Matrix4()
    if (!own) {
      body.mesh.updateWorldMatrix(true, false)
      this._local.copy(poseMatrix(body.pose)).invert().multiply(body.mesh.matrixWorld)
    }
    scene.add(this._mesh)
  }

  /** @param {import('../domain/carriedFrames.js').Pose} pose  of the part's middle, in the world */
  stand(pose) { this._mesh.matrix.copy(poseMatrix(pose)).multiply(this._local) }

  dispose() {
    this._scene.remove(this._mesh)
    this._mesh.geometry.dispose()
    this._mesh.material.dispose()
  }
}
