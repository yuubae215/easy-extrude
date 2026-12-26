/**
 * MeasurePickView — lights up what a measurement has taken and what it would
 * take next (ADR-213 D5, ADR-216 D5). The number is a `MeasureLineView`'s.
 *
 * One colour, the measurement's own: the shape already says corner, edge or
 * face. A white rim keeps it apart from any body colour. What was taken is
 * solid; what would be taken is lighter, with a soft glow. Drawn over
 * everything: what is picked is always in sight, and a face seen edge-on would
 * otherwise vanish.
 *
 * Tier: Affordance (原則 #30). Nothing moves by itself.
 */
import * as THREE from 'three'
import { Line2 }        from 'three/addons/lines/Line2.js'
import { LineGeometry } from 'three/addons/lines/LineGeometry.js'
import { LineSegments2 }        from 'three/addons/lines/LineSegments2.js'
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js'
import { LineMaterial } from 'three/addons/lines/LineMaterial.js'
import { COLOR, hexNumber } from '../theme/tokens.js'

/** The line between two picks, and the dark one under it that keeps it readable on a light body. */
const BETWEEN = Object.freeze({ line: 2, under: 4.5, underOpacity: 0.55 })

/** Sizes in CSS px. `under` is the wide line below the coloured one: a white rim, or the glow. */
const TAKEN = Object.freeze({ dot: 5, glow: 0,   line: 3, under: 6,  underColor: COLOR.textPrimary, underOpacity: 0.95, outline: 2, fill: 0.36 })
const AIMED = Object.freeze({ dot: 4, glow: 0.5, line: 3, under: 13, underColor: COLOR.measure,     underOpacity: 0.35, outline: 2, fill: 0.2 })

/** Around the dot: the white rim, then room for the glow. */
const RIM_PX = 1.5
const GLOW_PX = 7

/** A round dot with a white rim, smooth at any pixel density. */
function dotMaterial({ dot, glow }) {
  return new THREE.ShaderMaterial({
    transparent: true, depthTest: false, depthWrite: false,
    uniforms: {
      color: { value: new THREE.Color(COLOR.measure) },
      rim:   { value: new THREE.Color(COLOR.textPrimary) },
      size:  { value: 2 * (dot + RIM_PX + GLOW_PX) },
      ratio: { value: window.devicePixelRatio },
      dot:   { value: dot },
      glow:  { value: glow },
    },
    vertexShader: `
      uniform float size, ratio;
      void main() {
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = size * ratio;
      }`,
    fragmentShader: `
      uniform vec3 color, rim;
      uniform float size, ratio, dot, glow;
      void main() {
        float r = length(gl_PointCoord - 0.5) * size, soft = 0.7 / ratio;
        float core = 1.0 - smoothstep(dot - soft, dot + soft, r);
        float disc = 1.0 - smoothstep(dot + ${RIM_PX.toFixed(1)} - soft, dot + ${RIM_PX.toFixed(1)} + soft, r);
        float around = glow * (1.0 - smoothstep(dot, size * 0.5, r));
        gl_FragColor = vec4(mix(color, rim, disc * (1.0 - core)), max(disc, around));
        #include <colorspace_fragment>
      }`,
  })
}

const lineMaterial = (color, linewidth, opacity) => new LineMaterial({
  color: hexNumber(color), linewidth, opacity, transparent: true, worldUnits: false, depthTest: false, depthWrite: false,
})

/**
 * @typedef {import('three').Vector3} Vector3
 * @typedef {{ dot: Vector3 } | { lines: Vector3[][], fill?: Vector3[], dot?: Vector3|null }} Shape
 *   a point; or an edge (one line; a round one may mark its centre with `dot`), or a face (its outlines, and three points for each triangle inside)
 */

/** One lit thing: a dot, a thick line, or a face with its outline. */
class PickMark {
  constructor(scene, look) {
    this._scene = scene
    this._look = look
    this._dot = new THREE.Points(
      new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0], 3)), dotMaterial(look))
    this._face = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({
      color: hexNumber(COLOR.measure), transparent: true, opacity: look.fill, side: THREE.DoubleSide, depthTest: false, depthWrite: false,
    }))
    this._under = new LineSegments2(new LineSegmentsGeometry(), lineMaterial(look.underColor, look.under, look.underOpacity))
    this._line  = new LineSegments2(this._under.geometry, lineMaterial(COLOR.measure, look.line, 1))
    this._parts = [this._face, this._under, this._line, this._dot]
    this._parts.forEach((part, i) => {
      part.visible = false
      part.frustumCulled = false
      part.renderOrder = 3 + i / 10   // the fill under the outline, the outline under the dot
      scene.add(part)
    })
  }

  /** @param {Shape|null} shape */
  show(shape) {
    const { dot, lines, fill } = shape ?? {}
    this._dot.visible = !!dot
    this._face.visible = !!fill
    this._line.visible = !!lines
    this._under.visible = !!lines && !fill   // a face has its fill
    if (dot) this._dot.position.copy(dot)
    if (!lines) return
    if (fill) this._face.geometry.setAttribute('position', new THREE.Float32BufferAttribute(fill.flatMap(p => [p.x, p.y, p.z]), 3))
    // A new geometry: its number of segments cannot change in place.
    this._line.geometry.dispose()
    const pairs = lines.flatMap(line => line.slice(1).flatMap((p, i) => [...line[i].toArray(), ...p.toArray()]))
    this._under.geometry = this._line.geometry = new LineSegmentsGeometry().setPositions(pairs)
    this._line.material.linewidth = fill ? this._look.outline : this._look.line
    for (const { material } of [this._under, this._line]) material.resolution.set(window.innerWidth, window.innerHeight)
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
    this._picked = [new PickMark(scene, TAKEN), new PickMark(scene, TAKEN)]
    this._aimed  = new PickMark(scene, AIMED)
    this._between = [
      new Line2(new LineGeometry(), lineMaterial(COLOR.backdropEdge, BETWEEN.under, BETWEEN.underOpacity)),
      new Line2(new LineGeometry(), lineMaterial(COLOR.measure, BETWEEN.line, 1)),
    ]
    this._scene = scene
    this._between.forEach((line, i) => {
      line.visible = false
      line.frustumCulled = false
      line.renderOrder = 2 + i / 10
      scene.add(line)
    })
  }

  /**
   * @param {{ picked: (Shape|null)[], aimed: Shape|null, between: Vector3[]|null }} marks  `between` = the two ends of the measured line
   */
  show({ picked, aimed, between }) {
    this._picked.forEach((mark, i) => mark.show(picked[i] ?? null))
    this._aimed.show(aimed)
    for (const line of this._between) {
      line.visible = between !== null
      if (!between) continue
      line.geometry.setPositions(between.flatMap(p => [p.x, p.y, p.z]))
      line.material.resolution.set(window.innerWidth, window.innerHeight)
    }
  }

  dispose() {
    for (const mark of [...this._picked, this._aimed]) mark.dispose()
    for (const line of this._between) {
      this._scene.remove(line)
      line.geometry.dispose()
      line.material.dispose()
    }
  }
}
