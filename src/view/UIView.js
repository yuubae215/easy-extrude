/**
 * UIView — minimal shell retained for ICONS export and canvas-level cursor.
 *
 * All DOM UI has been migrated to React (Phase 0–4). The bridge
 * (UIViewBridge) no longer dual-writes to this class for any DOM
 * sections; only setCanvas / setCursor remain active.
 */

import { COLOR } from '../theme/tokens.js'

const CUBE = `<svg width="22" height="22" viewBox="0 0 24 24" fill="none"><path d="M12 2.5 20.5 7V17L12 21.5 3.5 17V7ZM3.5 7 12 11.5 20.5 7M12 11.5V21.5" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" opacity="0.6"/>`
const STACK_SHAPE  = '<rect x="3" y="16" width="18" height="6" rx="1"/><rect x="7" y="9.5" width="10" height="6.5" rx="1"/><path d="M12 1.5V6M9.5 4 12 6.5 14.5 4"/>'
const MAGNET_SHAPE = '<path d="M4 3h5v9a3 3 0 0 0 6 0V3h5v9a8 8 0 0 1-16 0ZM4 7.5h5M15 7.5h5"/>'
const SLASH        = '<line x1="3" y1="21" x2="21" y2="3" stroke-width="2.5"/>'

const LETTER = Object.freeze({ X: 'M8.5 3 15.5 12M15.5 3 8.5 12', Y: 'M8.5 3 12 7.5 15.5 3M12 7.5V12', Z: 'M8.5 3H15.5L8.5 12H15.5' })
const ALONG  = 'M3 19H21M6 16 3 19 6 22M18 16 21 19 18 22'
const AROUND = 'M4 15C4 21.5 16.5 22 19.5 17M15 17 20 16 21 21'
const axisIcon = (letter, color, way) => `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${LETTER[letter]}"/><path d="${way}" stroke="${color}"/></svg>`

/** SVG icon strings for the mobile toolbar. Pass as `icon` in setMobileToolbar buttons. */
export const ICONS = {
  add:      `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>`,
  edit:     `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>`,
  duplicate:`<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg>`,
  delete:   `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4h6v2"/></svg>`,
  back:     `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/></svg>`,
  confirm:  `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`,
  cancel:   `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`,
  extrude:  `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="19" x2="12" y2="7"/><polyline points="6 13 12 7 18 13"/><rect x="4" y="19" width="16" height="3" rx="1.5" fill="currentColor" stroke="none"/></svg>`,
  // Vertex / Edge / Face: the same box, with the part that can be picked filled in.
  vertex:   `${CUBE}<circle cx="12" cy="11.5" r="4" fill="currentColor"/></svg>`,
  edge:     `${CUBE}<line x1="12" y1="11.5" x2="12" y2="21" stroke="currentColor" stroke-width="4" stroke-linecap="round"/></svg>`,
  face:     `${CUBE}<path d="M12 2.5 20.5 7 12 11.5 3.5 7Z" fill="currentColor"/></svg>`,
  // Stack: a box coming down onto another. Snap: a magnet. A slash = turned off.
  stack:    `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${STACK_SHAPE}</svg>`,
  stackOff: `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><g opacity="0.6">${STACK_SHAPE}</g>${SLASH}</svg>`,
  snap:     `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${MAGNET_SHAPE}</svg>`,
  snapOff:  `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><g opacity="0.6">${MAGNET_SHAPE}</g>${SLASH}</svg>`,
  // Keep: a pin.
  keep:     `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3h8l-1.5 7 3.5 4H6l3.5-4z"/><line x1="12" y1="14" x2="12" y2="21.5"/></svg>`,
  undo:     `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 .49-4"/></svg>`,
  redo:     `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-.49-4"/></svg>`,
  rotate:   `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21.5 2v6h-6"/><path d="M21.34 15.57a10 10 0 1 1-.57-8.38"/></svg>`,
  measure:  `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="3" y1="21" x2="21" y2="3"/><line x1="3" y1="13" x2="7" y2="13"/><line x1="7" y1="9" x2="11" y2="9"/><line x1="11" y1="5" x2="15" y2="5"/></svg>`,
  frame:    `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="2.5" fill="currentColor" stroke="none"/><line x1="12" y1="12" x2="19" y2="12" stroke="#e05252"/><line x1="12" y1="12" x2="8.5" y2="8.5" stroke="#52e052"/><line x1="12" y1="12" x2="12" y2="5" stroke="#5252e0"/></svg>`,
  translate: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="2" x2="12" y2="22"/><line x1="2" y1="12" x2="22" y2="12"/><polyline points="9 5 12 2 15 5"/><polyline points="9 19 12 22 15 19"/><polyline points="5 9 2 12 5 15"/><polyline points="19 9 22 12 19 15"/></svg>`,
  // One axis: the letter, and how the thing goes — straight along it, or round it.
  alongX: axisIcon('X', COLOR.axisX, ALONG),
  alongY: axisIcon('Y', COLOR.axisY, ALONG),
  alongZ: axisIcon('Z', COLOR.axisZ, ALONG),
  turnX:  axisIcon('X', COLOR.axisX, AROUND),
  turnY:  axisIcon('Y', COLOR.axisY, AROUND),
  turnZ:  axisIcon('Z', COLOR.axisZ, AROUND),
}

export class UIView {
  constructor() {
    this._canvas = null
  }

  setCanvas(canvas) { this._canvas = canvas }

  setCursor(style) {
    if (this._canvas) this._canvas.style.cursor = style
  }
}
