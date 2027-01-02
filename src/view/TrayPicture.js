/**
 * TrayPicture — a tray drawn for the panel, from above or cut along its length (ADR-271): its sides are
 * told by where the robot stands, never by the name of an axis. Its walls are drawn thicker and its
 * bend larger than they are, for both are a few millimetres of some hundred. Pure.
 */
import { PLACES, SHELLS } from '../domain/trayRecord.js'

/** @typedef {import('../domain/trayRecord.js').TrayRecord} TrayRecord */
/** @typedef {{x: number, y: number}} At */

/** The picture, px: as wide as the panel of a phone, with room for a finger on every side of the tray. */
export const PICTURE = Object.freeze({ width: 176, edge: 42, wall: 12, bend: 5 })
const LEAST = 46, MOST = 92

const clamp = (/** @type {number} */ n, /** @type {number} */ least, /** @type {number} */ most) => Math.min(Math.max(n, least), most)

/** Beyond which pair of sides the robot stands. @param {At} robot @returns {'x'|'y'} */
export const standsAlong = (robot) => (Math.abs(robot.x) >= Math.abs(robot.y) ? 'x' : 'y')

/** What its four sides are called. @param {At|null} robot  the way to the robot, along the tray's own axes @returns {{x: {low: string, high: string}, y: {low: string, high: string}}} */
export function sideWords(robot) {
  if (!robot) return { x: { low: 'the left side of the picture', high: 'the right side of the picture' }, y: { low: 'the lower side of the picture', high: 'the upper side of the picture' } }
  const along = standsAlong(robot), high = robot[along] > 0
  const near = 'the side next to the robot', far = 'the side away from the robot', left = "the side on the robot's left", right = "the side on the robot's right"
  const facing = high ? { low: far, high: near } : { low: near, high: far }
  // A robot that looks along +x has +y on its left; one that looks along +y has −x there.
  return along === 'x' ? { x: facing, y: high ? { low: left, high: right } : { low: right, high: left } }
    : { y: facing, x: high ? { low: right, high: left } : { low: left, high: right } }
}

/** Where the robot is drawn: at the edge of the picture it stands beyond, never on the tray. @param {At} robot @param {number} height @returns {At} */
export function robotAt(robot, height) {
  const cx = PICTURE.width / 2, cy = height / 2, most = { x: cx - 15, y: cy - 16 }
  const along = standsAlong(robot), reach = most[along] / Math.abs(robot[along])
  return { x: cx + clamp(robot.x * reach, -most.x, most.x), y: cy - clamp(robot.y * reach, -most.y, most.y) }
}

/** How far each measured place is from the drawing, and how many px a millimetre of that is drawn. @param {TrayRecord} record @param {readonly ('x'|'y'|'z')[]} axes */
function bends(record, axes) {
  const off = (/** @type {'outer'|'inner'} */ shell, /** @type {'x'|'y'|'z'} */ axis, /** @type {'low'|'middle'|'high'} */ place) => (record.measured?.[shell]?.[axis]?.[place] ?? record.drawing[shell][axis]) - record.drawing[shell][axis]
  const most = Math.max(...SHELLS.flatMap(s => axes.flatMap(a => PLACES.map(p => Math.abs(off(s, a, p))))))
  return (/** @type {'outer'|'inner'} */ shell, /** @type {'x'|'y'|'z'} */ axis, /** @type {'low'|'middle'|'high'} */ place) => (most > 0 ? off(shell, axis, place) / most * PICTURE.bend : 0)
}

/** A curve from a to b through m. @param {At} a @param {At} m @param {At} b */
const through = (a, m, b) => `Q${2 * m.x - (a.x + b.x) / 2},${2 * m.y - (a.y + b.y) / 2} ${b.x},${b.y}`

/**
 * The tray from above.
 * @param {TrayRecord} record
 * @param {number} [edge]  the room over and under it, px
 * @returns {{height: number, tray: {x: number, y: number, width: number, height: number}, outlines: {outer: string, inner: string}, lines: (shell: 'outer'|'inner', axis: 'x'|'y') => {place: 'low'|'middle'|'high', from: At, to: At}[]}}
 */
export function fromAbove(record, edge = PICTURE.edge) {
  const { x: w, y: d } = record.drawing.outer, width = MOST, deep = clamp(width * d / w, LEAST, MOST), cx = PICTURE.width / 2, cy = edge + deep / 2
  const bend = bends(record, ['x', 'y'])
  const half = (/** @type {'outer'|'inner'} */ shell, /** @type {'x'|'y'} */ axis, /** @type {'low'|'middle'|'high'} */ place) => (axis === 'x' ? width : deep) / 2 - (shell === 'inner' ? PICTURE.wall : 0) + bend(shell, axis, place)
  const outline = (/** @type {'outer'|'inner'} */ s) => {
    const at = (/** @type {number} */ sx, /** @type {number} */ sy) => ({ x: cx + sx * half(s, 'x', sy < 0 ? 'low' : sy > 0 ? 'high' : 'middle'), y: cy - sy * half(s, 'y', sx < 0 ? 'low' : sx > 0 ? 'high' : 'middle') })
    const mid = (/** @type {number} */ sx, /** @type {number} */ sy) => (sx ? { x: at(sx, 0).x, y: cy } : { x: cx, y: at(0, sy).y }), start = at(-1, 1)
    return `M${start.x},${start.y}${through(start, mid(0, 1), at(1, 1))}${through(at(1, 1), mid(1, 0), at(1, -1))}${through(at(1, -1), mid(0, -1), at(-1, -1))}${through(at(-1, -1), mid(-1, 0), start)}Z`
  }
  const along = (/** @type {'low'|'middle'|'high'} */ place, /** @type {number} */ size) => (PLACES.indexOf(place) - 1) * size * 0.36
  return {
    height: deep + 2 * edge, tray: { x: cx - width / 2, y: edge, width, height: deep }, outlines: { outer: outline('outer'), inner: outline('inner') },
    lines: (shell, axis) => PLACES.map(place => {
      const h = half(shell, axis, place), y = cy - along(place, deep), x = cx + along(place, width)
      return axis === 'x' ? { place, from: { x: cx - h, y }, to: { x: cx + h, y } } : { place, from: { x, y: cy - h }, to: { x, y: cy + h } }
    }),
  }
}

/**
 * The tray cut along its length: its rim, its bottom inside, and what it stands on.
 * @param {TrayRecord} record
 * @returns {{height: number, outline: string, ground: number, lines: (shell: 'outer'|'inner') => {place: 'low'|'middle'|'high', from: At, to: At}[]}}
 */
export function cutAlong(record) {
  const width = 124, tall = 58, cx = PICTURE.width / 2, ground = 28 + tall, left = cx - width / 2, right = cx + width / 2, bend = bends(record, ['z'])
  const rim = (/** @type {'low'|'middle'|'high'} */ p) => ground - tall - bend('outer', 'z', p), floor = (/** @type {'low'|'middle'|'high'} */ p) => ground - PICTURE.wall + bend('inner', 'z', p)
  const inL = left + PICTURE.wall, inR = right - PICTURE.wall, a = { x: inL, y: floor('low') }, b = { x: inR, y: floor('high') }
  return {
    height: ground + 20, ground,
    outline: `M${left},${ground}V${rim('low')}H${inL}V${a.y}${through(a, { x: cx, y: floor('middle') }, b)}V${rim('high')}H${right}V${ground}Z`,
    lines: shell => PLACES.map(place => {
      const x = cx + (PLACES.indexOf(place) - 1) * (shell === 'outer' ? width / 2 + 9 : width * 0.32)
      return { place, from: { x, y: rim(place) }, to: { x, y: shell === 'outer' ? ground : floor(place) } }
    }),
  }
}
