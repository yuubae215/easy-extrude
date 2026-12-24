/**
 * Where a pointer-anchored menu goes: inside the viewport, whole when it fits, and
 * scrolled inside itself when it does not (docs/code_contracts/ui_layout.md
 * "Pointer-Anchored Popovers Clamp Themselves Into the Viewport").
 *
 * In the 3D view it opens above the press, where a finger does not cover it; for a
 * row of the left panel (`below`) under it, so the row stays in sight. It takes the
 * other side when the first has no room.
 *
 * @param {{x: number, y: number, w: number, h: number, viewW: number, viewH: number, below?: boolean}} p
 *   the press point, the menu's measured size, the viewport
 * @returns {{left: number, top: number, maxHeight: number, above: boolean}}
 */
export function menuPlacement({ x, y, w, h, viewW, viewH, below = false }) {
  const GAP = 8, OFF = below ? 4 : 12, HEADER = 48
  const maxHeight = viewH - HEADER - GAP
  const height = Math.min(h, maxHeight)
  const fitsAbove = y - OFF - height >= HEADER
  const fitsBelow = y + OFF + height <= viewH - GAP
  const above = below ? !fitsBelow && fitsAbove : fitsAbove
  const top = above ? y - OFF - height : y + OFF
  return {
    left: Math.max(GAP, Math.min(below ? x : x - 80, viewW - w - GAP)),
    top: Math.max(HEADER, Math.min(top, viewH - GAP - height)),
    maxHeight, above,
  }
}
