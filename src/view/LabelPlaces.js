/**
 * LabelPlaces — where the names in the 3D view stand, so that each can be read.
 *
 * Every name wants the same spot beside its own point. Two things at one place (a
 * frame on the middle of its box, a robot on its pedestal) then write over each
 * other, and a point behind the gizmo or the PERSP button is written under it. No
 * single name can see that, so one function places them all.
 *
 * Pure: pixels in, pixels out. `EntityLabel` measures and writes.
 */

/** @typedef {{x:number, y:number, w:number, h:number}} Box  top left corner and size, in screen pixels */
/** @typedef {{x:number, y:number}} Shift  how far from its own spot a name stands */
/**
 * @typedef {object} Name
 * @property {Box} box        where it wants to stand
 * @property {{x:number, y:number}} point  what it names, on the screen
 * @property {boolean} first  it is selected: the others make room for it
 * @property {number} slot    where it stood last time (0 = its own spot)
 */

/** Left free between two names. */
const GAP = 2
/** A name goes back to its own spot only with this much room, so it does not flicker at the edge. */
const RETURN_GAP = 6
/** How many rows up and down are tried. */
const ROWS = 5

const near = (a, b, gap) =>
  a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap
const within = (a, r) => a.x >= r.left && a.y >= r.top && a.x + a.w <= r.right && a.y + a.h <= r.bottom

/** The spots of a name, nearest first: its own, then rows above and below, on the right and on the left. */
function spots({ box, point }) {
  const left = point.x - (box.x - point.x) - box.w
  const below = point.y + (point.y - (box.y + box.h)) + 2 * GAP
  const row = box.h + 2 * GAP
  const all = []
  for (let i = 0; i < ROWS; i++) {
    const up = box.y - i * row, down = below + i * row
    all.push({ ...box, y: up }, { ...box, y: down }, { ...box, x: left, y: up }, { ...box, x: left, y: down })
  }
  return all
}

/**
 * The slot and the shift of each name, in the order given.
 *
 * A name with no free spot stands where only other names are kept clear, and if
 * there is none either, on its own spot: a name partly covered still says more
 * than a name that is gone.
 * @param {Name[]} names
 * @param {Box[]} fixed   what stands on the screen and does not move (gizmo, PERSP)
 * @param {{left:number, top:number, right:number, bottom:number}} view  a name is moved only to where no panel covers it
 * @returns {{slot:number, shift:Shift}[]}
 */
export function placeNames(names, fixed, view) {
  /** @type {Box[]} */
  const taken = []
  /** @type {{slot:number, shift:Shift}[]} */
  const out = new Array(names.length)
  const order = names.map((_, i) => i).sort((a, b) => Number(names[b].first) - Number(names[a].first) || a - b)
  for (const i of order) {
    const name = names[i]
    const all = spots(name)
    const free = (/** @type {number} */ slot, /** @type {Box[]} */ things) => {
      const gap = slot === 0 && name.slot !== 0 ? RETURN_GAP : GAP
      return (slot === 0 || within(all[slot], view)) && !things.some(t => near(all[slot], t, gap))
    }
    const tried = [0, name.slot, ...all.keys()]
    const slot = tried.find(s => free(s, [...taken, ...fixed])) ?? tried.find(s => free(s, taken)) ?? 0
    taken.push(all[slot])
    out[i] = { slot, shift: { x: Math.round(all[slot].x - name.box.x), y: Math.round(all[slot].y - name.box.y) } }
  }
  return out
}
