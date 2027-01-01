/**
 * The looks a box may wear (ADR-264): a finer shape drawn over the box that is judged.
 *
 * A look is a picture and nothing else. The checks, the STEP export and every pick read the box;
 * the box stays on the screen too, faint, so what is judged can be seen (D2). A look is made for
 * one size: a box of another size is drawn as the box it is, for a stretched bench is no bench (D3).
 *
 * The shapes are `public/looks/<name>.glb`, written by `tools/looks/make.py`. Each stays inside
 * its box and leaves the cavity empty; `bodyLooks.test.js` asks it of the files.
 */

/** @typedef {{x: number, y: number, z: number}} Vec3 */

/** Name → the box it is made for, mm. `inner`: the cavity of a tray. @type {Readonly<Record<string, {size: Vec3, inner?: Vec3}>>} */
export const BODY_LOOKS = Object.freeze({
  bench:    { size: { x: 560, y: 460, z: 340 } },
  conveyor: { size: { x: 560, y: 300, z: 340 } },
  guide:    { size: { x: 560, y: 10, z: 40 } },
  pedestal: { size: { x: 300, y: 300, z: 400 } },
  tray:     { size: { x: 420, y: 320, z: 140 }, inner: { x: 400, y: 300, z: 130 } },
})

const SAME = 1e-3   // mm: what corners lose on their way through a rotation
const same = (/** @type {Vec3|null|undefined} */ a, /** @type {Vec3|null|undefined} */ b) =>
  (!a || !b ? !a && !b : ['x', 'y', 'z'].every(k => Math.abs(a[k] - b[k]) < SAME))

/** Is the look of this name made for a box of this size? A name this version does not have is made for none. @param {string|null} name @param {Vec3} size @param {Vec3|null} [inner] */
export function lookFits(name, size, inner = null) {
  const look = name !== null && Object.hasOwn(BODY_LOOKS, name) ? BODY_LOOKS[name] : null
  return look !== null && same(look.size, size) && same(look.inner, inner)
}
