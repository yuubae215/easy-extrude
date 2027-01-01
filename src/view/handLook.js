/**
 * What a hand is drawn as (ADR-264 D7): a housing, fingers, a cup, made from the numbers that are judged. A finger's length and a cup's
 * width are values that are moved, so the shape is made for the size each time, and no file is read.
 *
 * Every shape keeps inside the part it is drawn for and reaches each of its sides; the face that touches the work is where the judged one is.
 * Made in mm about the part's middle, +Z to the work, and given in the arm's metres. Shades only, no colour (ADR-100).
 */
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { HAND_LOOK } from '../domain/robotHand.js'
import { mmToM, mToMM } from '../domain/worldUnits.js'
import { COLOR } from '../theme/tokens.js'
import { JUDGED_OPACITY } from './bodyLook.js'

/** @typedef {import('../domain/robotTool.js').ToolPart} ToolPart */

/** How bright beside the plain body colour (linear): machined metal, the housing, rubber and screws. */
const LIGHT = 0.9, MID = 0.42, HOUSING = 0.2, DARK = 0.07

/** @param {THREE.BufferGeometry} geometry @param {number} shade */
function shaded(geometry, shade) {
  const flat = geometry.index ? geometry.toNonIndexed() : geometry
  if (flat !== geometry) geometry.dispose()
  flat.deleteAttribute('uv')
  flat.setAttribute('color', new THREE.Float32BufferAttribute(new Array(flat.attributes.position.count * 3).fill(shade), 3))
  return flat
}

/** A block from corner to corner, its edges along Z cut by `cut`. @param {number} shade @param {[number, number]} x @param {[number, number]} y @param {[number, number]} z */
function block(shade, [x0, x1], [y0, y1], [z0, z1], cut = 0) {
  const c = Math.min(cut, (x1 - x0) / 3, (y1 - y0) / 3)
  const ring = [[x0 + c, y0], [x1 - c, y0], [x1, y0 + c], [x1, y1 - c], [x1 - c, y1], [x0 + c, y1], [x0, y1 - c], [x0, y0 + c]]
  const outline = new THREE.Shape(ring.map(([x, y]) => new THREE.Vector2(x, y)))
  const solid = c > 0 ? new THREE.ExtrudeGeometry(outline, { depth: z1 - z0, bevelEnabled: false }).translate(0, 0, z0)
    : new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)
  return shaded(solid, shade)
}

/** A turned piece: [radius, z] from the flange to the work. @param {number} shade @param {number[][]} profile */
function turned(shade, profile) {
  const low = profile[0][1], high = /** @type {number[]} */ (profile.at(-1))[1]
  const points = [[0, low], ...profile, [0, high]].map(([r, z]) => new THREE.Vector2(r, -z))
  // The lathe turns about Y; the hand runs along Z. It smooths over every corner, so the faces are made flat around and along.
  const solid = new THREE.LatheGeometry(points.reverse(), 40).rotateX(-Math.PI / 2).toNonIndexed()
  solid.computeVertexNormals()
  return shaded(solid, shade)
}

/** A screw head on a face that looks along `axis`. @param {number} r @param {number} deep @param {[number, number, number]} at @param {'x'|'y'} axis */
function screw(r, deep, at, axis) {
  const head = new THREE.CylinderGeometry(r, r, deep, 12)
  if (axis === 'x') head.rotateZ(Math.PI / 2)
  return shaded(head.translate(...at), DARK)
}

/** The round housing of a jaw: a plate on the flange, a joint, the body, a lid. @param {number} r @param {number} h half the length */
function roundHousing(r, h) {
  const l = 2 * h, plate = Math.min(10, l * 0.12), lid = Math.min(8, l * 0.1)
  return [
    turned(MID, [[r, -h], [r, -h + plate]]),
    turned(DARK, [[r * 0.9, -h + plate], [r * 0.9, -h + plate * 1.4]]),
    turned(HOUSING, [[r * 0.95, -h + plate * 1.4], [r, -h + plate * 1.8], [r, h - lid * 1.5], [r * 0.95, h - lid * 1.2]]),
    turned(MID, [[r * 0.95, h - lid * 1.2], [r * 0.95, h - lid * 0.2], [r * 0.9, h]]),
  ]
}

/** The housing of a cup: a plate, the valve block, and the tube the cup hangs on. @param {number} r @param {number} h half the length @param {number} cup the cup's radius */
function cupHousing(r, h, cup) {
  const l = 2 * h, plate = Math.min(8, l * 0.1), valve = -h + l * 0.5, tube = Math.min(r * 0.5, cup * 0.6)
  return [
    turned(MID, [[r, -h], [r, -h + plate]]),
    turned(HOUSING, [[r * 0.9, -h + plate], [r * 0.9, valve - 2], [r * 0.8, valve]]),
    turned(MID, [[tube * 1.5, valve], [tube * 1.5, valve + 6]]),
    turned(LIGHT, [[tube, valve + 6], [tube, h]]),
  ]
}

/** The housing of cups in rows: a plate, the pump, and the block they hang from. @param {number} x @param {number} y @param {number} h halves */
function rowsHousing(x, y, h) {
  const l = 2 * h, d = Math.min(x, y), plate = Math.min(8, l * 0.1), low = h - Math.min(18, l * 0.3)
  return [
    turned(MID, [[d * 0.7, -h], [d * 0.7, -h + plate]]),
    block(HOUSING, [-x, x], [-y, y], [-h + plate, low], d * 0.25),
    block(DARK, [-x * 0.97, x * 0.97], [-y * 0.97, y * 0.97], [low, low + 2], d * 0.2),
    block(MID, [-x * 0.97, x * 0.97], [-y * 0.97, y * 0.97], [low + 2, h], d * 0.2),
  ]
}

/** The housing of a jaw on a rail: a plate, the body, the rail the fingers run on. @param {number} x @param {number} y @param {number} h halves */
function railHousing(x, y, h) {
  const l = 2 * h, plate = Math.min(10, l * 0.12), rail = h - Math.min(26, l * 0.32), wide = Math.min(x, y * 1.35), d = Math.min(x, y)
  const slot = Math.min(4, (h - rail) * 0.2), mid = (rail + h) / 2
  const ends = [-1, 1].map(s => block(DARK, s < 0 ? [-x, -x + 4] : [x - 4, x], [-y * 0.92, y * 0.92], [rail + 1, h - 1], 2))
  return [
    turned(MID, [[d, -h], [d, -h + plate]]),
    block(HOUSING, [-wide, wide], [-y * 0.94, y * 0.94], [-h + plate, rail], 6),
    block(MID, [-x + 4, x - 4], [-y + 0.5, y - 0.5], [rail, h], 2),
    ...ends,
    ...[-1, 1].map(s => block(DARK, [-x + 8, x - 8], s < 0 ? [-y, -y + 1] : [y - 1, y], [mid - slot / 2, mid + slot / 2])),
  ]
}

/** A bar between two pins, seen from the front, `y` wide. @param {number} shade @param {number[]} from [x, z] @param {number[]} to @param {number} r @param {[number, number]} y */
function bar(shade, [ax, az], [bx, bz], r, [y0, y1]) {
  const turn = Math.atan2(bz - az, bx - ax), outline = new THREE.Shape()
  outline.absarc(bx, bz, r, turn - Math.PI / 2, turn + Math.PI / 2, false)
  outline.absarc(ax, az, r, turn + Math.PI / 2, turn + Math.PI * 1.5, false)
  // Drawn in x and z: the shape's own depth, +Z, is turned to run along −Y.
  return shaded(new THREE.ExtrudeGeometry(outline, { depth: y1 - y0, bevelEnabled: false, curveSegments: 8 }).rotateX(Math.PI / 2).translate(0, y1, 0), shade)
}

/** The housing of a jaw on links: a round foot, the body, and on each side two bars that swing the finger. @param {number} x @param {number} y @param {number} h halves @param {number} at how far out the fingers are @param {{in: number, out: number}} swung  how far they have come in and out since they were open */
function linkHousing(x, y, h, at, swung) {
  const l = 2 * h, d = Math.min(x, y), foot = Math.min(14, l * 0.14), r = Math.min(7, l * 0.07, x * 0.1), knuckle = -h + l * 0.55, wide = Math.min(x * 0.62, Math.max(d * 0.95, x * 0.45))
  const open = Math.min(at + swung.in, x - r), held = open - swung.in, elbow = [x - r - swung.in, knuckle + l * 0.08 + swung.out], end = h - r + swung.out, inner = Math.max(held - 3.2 * r, r)
  return [
    turned(MID, [[d, -h], [d, -h + foot]]),
    block(HOUSING, [-wide, wide], [-y, y], [-h + foot, knuckle - r], Math.min(10, y * 0.4)),
    block(HOUSING, [-wide * 0.8, wide * 0.8], [-y * 0.8, y * 0.8], [knuckle - r, knuckle + r * 1.5], Math.min(8, y * 0.3)),
    ...[-1, 1].flatMap(s => [
      bar(MID, [s * wide * 0.7, knuckle], [s * elbow[0], elbow[1]], r, [-y * 0.6, y * 0.6]),
      bar(LIGHT, [s * elbow[0], elbow[1]], [s * held, end], r, [-y * 0.45, y * 0.45]),
      bar(MID, [s * wide * 0.35, knuckle + r], [s * inner, end], r * 0.8, [-y * 0.3, y * 0.3]),
      bar(MID, [s * inner, end], [s * held, end], r, [-y * 0.3, y * 0.3]),
      ...[elbow, [held, end]].map(([px, pz]) => shaded(new THREE.CylinderGeometry(r * 0.5, r * 0.5, y * 1.3, 12).translate(s * px, 0, pz), DARK)),
    ]),
  ]
}

/** One finger: the carriage it is screwed to, the blade, a soft pad where it holds. `side` = which way the other finger is not. @param {number} t @param {number} w @param {number} h halves @param {1|-1} side */
function finger(t, w, h, side) {
  const l = 2 * h, top = Math.min(18, l * 0.3), pad = Math.min(34, l * 0.55), lip = t * 0.5
  const x = (/** @type {number} */ a, /** @type {number} */ b) => /** @type {[number, number]} */ (side > 0 ? [a, b] : [-b, -a])   // −t = the face that holds
  const ribs = Math.max(2, Math.round(pad / 6)), step = pad / ribs
  return [
    block(MID, x(-t, t - 1), [-w, w], [-h, -h + top], 1.5),
    ...[-0.5, 0.5].map(s => screw(Math.min(2.6, top * 0.2), 2, [side * (t - 1), s * w, -h + top / 2], 'x')),
    block(LIGHT, x(-t + lip, t * 0.5), [-w, w], [-h + top, h], 1),
    block(LIGHT, x(t * 0.5, t * 0.9), [-w * 0.2, w * 0.2], [-h + top, h - pad * 0.5]),
    block(DARK, x(-t + 1, -t + lip), [-w * 0.94, w * 0.94], [h - pad, h]),
    ...Array.from({ length: ribs }, (_, i) => block(DARK, x(-t, -t + 1), [-w * 0.94, w * 0.94], [h - pad + step * i, h - pad + step * (i + 0.7)])),
  ]
}

/** A cup with two folds. @param {number} r @param {number} h half the height */
function cup(r, h) {
  const l = 2 * h, at = (/** @type {number} */ part) => -h + l * part
  return [
    turned(MID, [[r * 0.5, -h], [r * 0.5, at(0.22)]]),
    turned(DARK, [[r * 0.5, at(0.22)], [r * 0.86, at(0.42)], [r * 0.56, at(0.58)], [r * 0.9, at(0.76)], [r * 0.66, at(0.84)], [r, at(0.97)], [r, h]]),
  ]
}

/**
 * The shape one part of the tool is drawn as, about the part's middle (m), or null for the rod, which is a line and no thing.
 * @param {ToolPart} part  as it is judged
 * @param {readonly ToolPart[]} tool  the whole of it: a cup's housing ends in a tube
 * @returns {THREE.BufferGeometry|null}
 */
export function handLook(part, tool) {
  const s = part.size.map(mToMM), cups = tool.find(p => p.part === 'cup')
  const pieces = part.part === 'rod' ? null
    : part.part === 'cup' ? cup(s[0], s[1] / 2)
      : part.part === 'finger' ? finger(s[0] / 2, s[1] / 2, s[2] / 2, part.center[0] < 0 ? -1 : 1)
        : part.shape === 'box' ? (cups ? rowsHousing(s[0] / 2, s[1] / 2, s[2] / 2) : part.look === HAND_LOOK.LINKS
          ? linkHousing(s[0] / 2, s[1] / 2, s[2] / 2, mToMM(Math.max(...tool.map(p => p.center[0]))), { in: mToMM(part.swung?.in ?? 0), out: mToMM(part.swung?.out ?? 0) })
          : railHousing(s[0] / 2, s[1] / 2, s[2] / 2))
          : cups ? cupHousing(s[0], s[1] / 2, mToMM(cups.size[0])) : roundHousing(s[0], s[1] / 2)
  if (!pieces) return null
  const whole = mergeGeometries(pieces)
  for (const g of pieces) g.dispose()
  return whole.scale(mmToM(1), mmToM(1), mmToM(1))
}

/**
 * A part of the tool as it is put on the arm: as it looks and, over it, faint, the shape that is judged. Without a look, the judged shape alone.
 * @param {THREE.BufferGeometry} judged
 * @param {THREE.BufferGeometry|null} look
 * @returns {THREE.Object3D[]}  each with a material of its own, for `RobotStage._writeLook` to govern
 */
export function wornPart(judged, look) {
  const metal = { roughness: 0.6, metalness: 0.2 }, faint = { color: COLOR.entityDefault, transparent: true, depthWrite: false }
  if (!look) return [new THREE.Mesh(judged, new THREE.MeshStandardMaterial({ color: COLOR.surfaceRaised, ...metal }))]
  const over = new THREE.Mesh(judged, new THREE.MeshBasicMaterial({ ...faint, opacity: JUDGED_OPACITY }))
  over.userData.judged = true   // what throws the shadow is what is seen whole
  const edges = new THREE.LineSegments(new THREE.EdgesGeometry(judged, 30), new THREE.LineBasicMaterial({ ...faint, opacity: 0.35 }))
  return [new THREE.Mesh(look, new THREE.MeshStandardMaterial({ color: COLOR.entityDefault, vertexColors: true, ...metal })), over, edges]
}
