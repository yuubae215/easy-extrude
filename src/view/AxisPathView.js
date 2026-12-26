/**
 * AxisPathView — the way from one point to another along the axes only, one leg
 * per axis in that axis's colour (ADR-216 D7). Drawn thinner than the straight
 * line, which stays the answer.
 *
 * Tier: Fact (原則 #30). Nothing moves by itself.
 */
import { Line2 }        from 'three/addons/lines/Line2.js'
import { LineGeometry } from 'three/addons/lines/LineGeometry.js'
import { LineMaterial } from 'three/addons/lines/LineMaterial.js'
import { COLOR, hexNumber } from '../theme/tokens.js'
import { axisLegs } from '../domain/measurement.js'

export const AXIS_COLOR = Object.freeze({ x: COLOR.axisX, y: COLOR.axisY, z: COLOR.axisZ })
const WIDTH_PX = 2.5
const UNDER_PX = 5

const lineOf = (color, linewidth, opacity, renderOrder) => {
  const line = new Line2(new LineGeometry(), new LineMaterial({
    color: hexNumber(color), linewidth, opacity, transparent: true, worldUnits: false, depthTest: false, depthWrite: false,
  }))
  line.visible = false
  line.frustumCulled = false
  line.renderOrder = renderOrder
  return line
}

export class AxisPathView {
  /** @param {import('three').Scene} scene */
  constructor(scene) {
    this._scene = scene
    // The dark line under each leg keeps it readable on a light body.
    this._under = Object.keys(AXIS_COLOR).map(() => lineOf(COLOR.backdropEdge, UNDER_PX, 0.55, 1.1))
    this._legs  = Object.fromEntries(Object.entries(AXIS_COLOR).map(([axis, color]) => [axis, lineOf(color, WIDTH_PX, 1, 1.2)]))
    this._drawn = ''
    scene.add(...this._under, ...Object.values(this._legs))
  }

  /**
   * @param {import('three').Vector3} p1
   * @param {import('three').Vector3} p2
   */
  show(p1, p2) {
    for (const line of [...this._under, ...Object.values(this._legs)]) line.material.resolution.set(window.innerWidth, window.innerHeight)
    // Asked every frame: the same way is not built again.
    const drawn = [...p1.toArray(), ...p2.toArray()].join()
    if (drawn === this._drawn) return
    this.hide()
    this._drawn = drawn
    axisLegs(p1, p2).forEach(({ axis, from, to }, i) => {
      for (const line of [this._under[i], this._legs[axis]]) {
        line.geometry.setPositions([...from.toArray(), ...to.toArray()])
        line.visible = true
      }
    })
  }

  hide() {
    this._drawn = ''
    for (const line of [...this._under, ...Object.values(this._legs)]) line.visible = false
  }

  dispose() {
    for (const line of [...this._under, ...Object.values(this._legs)]) {
      this._scene.remove(line)
      line.geometry.dispose()
      line.material.dispose()
    }
  }
}
