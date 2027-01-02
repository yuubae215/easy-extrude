// @ts-nocheck — Three.js object access, as the sibling views.
/**
 * TrayStopsView — the points a tray is held at (ADR-271), as small balls; behind the tray they are
 * pale. Tier: Fact (原則 #30). Sole owner: `TrayStopsController` (原則 #4 / #9).
 */
import * as THREE from 'three'
import { COLOR, hexNumber } from '../theme/tokens.js'

export class TrayStopsView {
  /** @param {THREE.Scene} scene */
  constructor(scene) {
    this._ball = new THREE.SphereGeometry(1, 16, 12)
    this._tones = [[1, true], [0.45, false]].map(([opacity, depthTest]) => new THREE.MeshBasicMaterial({ color: hexNumber(COLOR.measure), transparent: true, opacity, depthTest }))
    this._group = new THREE.Group()
    this._group.name = 'tray-stops'
    scene.add(this._group)
  }

  /** @param {{x: number, y: number, z: number, size: number}[]} points */
  show(points) {
    this._group.clear()
    for (const { x, y, z, size } of points) for (const tone of this._tones) {
      const ball = new THREE.Mesh(this._ball, tone)
      ball.position.set(x, y, z)
      ball.scale.setScalar(size)
      ball.raycast = () => {}
      ball.renderOrder = 2
      this._group.add(ball)
    }
  }
}
