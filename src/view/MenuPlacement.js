/**
 * Where a pointer-anchored menu goes: inside the viewport, whole when it fits, and
 * scrolled inside itself when it does not (docs/code_contracts/ui_layout.md
 * "Pointer-Anchored Popovers Clamp Themselves Into the Viewport").
 *
 * In the 3D view it opens above the press, where a finger does not cover it; for a
 * row of the left panel (`below`) under it, so the row stays in sight. It takes the
 * other side when the first has no room, and when neither has, the side with more,
 * scrolled. It never covers the press: a held finger is still there when it opens.
 *
 * @param {{x: number, y: number, w: number, h: number, viewW: number, viewH: number, below?: boolean}} p
 *   the press point, the menu's measured size, the viewport
 * @returns {{left: number, top: number, maxHeight: number, above: boolean}}
 */
export function menuPlacement({ x, y, w, h, viewW, viewH, below = false }) {
  const GAP = 8, OFF = below ? 4 : 12, HEADER = 48
  const roomAbove = y - OFF - HEADER
  const topBelow = Math.max(HEADER, y + OFF)
  const roomBelow = viewH - GAP - topBelow
  const [room, otherRoom] = below ? [roomBelow, roomAbove] : [roomAbove, roomBelow]
  const staysOnItsSide = h <= room || (h > otherRoom && room >= otherRoom)
  const above = staysOnItsSide !== below
  const maxHeight = above ? roomAbove : roomBelow
  return {
    left: Math.max(GAP, Math.min(below ? x : x - 80, viewW - w - GAP)),
    top: above ? y - OFF - Math.min(h, maxHeight) : topBelow,
    maxHeight, above,
  }
}
