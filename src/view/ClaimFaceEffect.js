// @ts-nocheck
import * as THREE from 'three'
import { COLOR } from '../theme/tokens.js'
import { claimFaceFrame, CLAIM_FACE_TOTAL } from './ClaimFaceMath.js'

/**
 * ClaimFaceEffect — the face a claimed relation rests against lights and fades
 * (ADR-183 D4, Tier F), in `infoTone` — a decision landed (not the accent: the
 * claimed face is not what you are operating on). Every number is `ClaimFaceMath.claimFaceFrame`'s; this
 * class only applies it.
 *
 * RippleEffect lineage: constructor adds to the scene, `tick(t)` returns true
 * when finished, `dispose()` releases (原則 #9). Spawned only through
 * `MotionGovernor.spawn`, which supplies the reduced-motion flag.
 */
export class ClaimFaceEffect {
  /**
   * @param {THREE.Scene} scene
   * @param {Array<[number, number, number]>} corners  the face's 4 world corners, loop order (`faceCorners`)
   * @param {{reduced?: boolean}} [opts]
   */
  constructor(scene, corners, { reduced = false } = {}) {
    this._scene   = scene
    this._reduced = reduced
    this._start   = performance.now() / 1000
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(corners.flat(), 3))
    geo.setIndex([0, 1, 2, 0, 2, 3])
    this._mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
      color: COLOR.infoTone, transparent: true, opacity: 0, side: THREE.DoubleSide,
      depthTest: false, depthWrite: false,
    }))
    this._mesh.renderOrder = 3
    this._apply(0)
    scene.add(this._mesh)
  }

  _apply(elapsed) {
    const f = claimFaceFrame(elapsed, this._reduced)
    this._mesh.material.opacity = f.opacity
    return f.done
  }

  /**
   * @param {number} t seconds (performance.now()/1000 — the loop clock)
   * @returns {boolean} true when finished (caller disposes)
   */
  tick(t) {
    const elapsed = t - this._start
    if (elapsed >= CLAIM_FACE_TOTAL) return true
    return this._apply(elapsed)
  }

  dispose() {
    this._scene.remove(this._mesh)
    this._mesh.geometry.dispose()
    this._mesh.material.dispose()
  }
}
