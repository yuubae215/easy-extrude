/**
 * Where the words on a place of the 3D view stand: beside its ring where either side has room, else over it, else
 * under it. Never on the ring: it covers what it marks and the number that is read there. Pure.
 *
 * @param {{x: number, y: number}} at  the middle of the ring, px
 * @param {{width: number, height: number}} label
 * @param {{left?: number, top: number, right: number, bottom: number}} room  what no panel or plate covers
 * @param {number} [gap]  from the middle of the ring to the words
 * @returns {{x: number, y: number}}  the label's top left corner
 */
export function labelBeside(at, label, room, gap = 14) {
  const least = Math.max(4, room.left ?? 0), most = room.right - label.width
  const y = clamp(at.y - label.height / 2, room.top, room.bottom - label.height)
  if (at.x + gap <= most) return { x: Math.max(at.x + gap, least), y }
  if (at.x - gap - label.width >= least) return { x: Math.min(at.x - gap - label.width, most), y }
  const x = clamp(at.x - label.width / 2, least, most), over = at.y - gap - label.height
  return { x, y: over >= room.top ? over : at.y + gap }
}

const clamp = (x, least, most) => Math.min(Math.max(x, least), Math.max(least, most))
