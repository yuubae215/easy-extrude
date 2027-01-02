/**
 * TrayStopsController — while a tray is selected, where it is held is drawn on it (ADR-271): three
 * points under it, two at its long side, one at its short side. And the size that is looked at in the
 * panel: the three lines it is measured along, with the numbers of its fields. Read each frame from the
 * document and the live pose, so both follow a drag and an undo; a view is only touched when they differ.
 */
import { rotateVec3 } from '../domain/rotateVec3.js'
import { measureLines, stopPoints } from '../domain/trayRecord.js'

/** @typedef {{shell: 'outer'|'inner', axis: 'x'|'y'|'z', place?: 'low'|'middle'|'high'}} TrayLook */

const NOTHING = '[[],[]]'

export class TrayStopsController {
  /** @param {{selected: () => any, trayOf: (id: string) => import('../domain/trayRecord.js').TrayRecord|null, isTrying: () => boolean, createView: () => {show: (points: object[]) => void}, createLines: () => {showMeasured: (lines: object[]) => void, tick: (camera: any, renderer: any, rect: object) => void}}} deps */
  constructor(deps) {
    this._deps = deps
    this._view = null
    this._lines = null
    this._drawn = NOTHING
    /** @type {{id: string, at: TrayLook}|null} */
    this._look = null
  }

  /** Which size of a tray is looked at in the panel; null = none. @param {string} id @param {TrayLook|null} at */
  look(id, at) { this._look = at && { id, at } }

  /** @returns {[object[], object[]]} the points, the lines */
  _toDraw() {
    const body = this._deps.selected()
    // While a size is written nothing is selected for a moment: only another thing ends the look.
    if (this._look && body && this._look.id !== body.id) this._look = null
    const record = body?.innerDimensions && !this._deps.isTrying() ? this._deps.trayOf(body.id) : null
    if (!record) return [[], []]
    const { orientation: q, corners } = body, mid = (/** @type {'x'|'y'|'z'} */ a) => corners.reduce((sum, c) => sum + c[a], 0) / corners.length
    const p = { x: mid('x'), y: mid('y'), z: mid('z') }, size = Math.max(...Object.values(body.innerDimensions)) * 0.028
    const inWorld = (/** @type {any} */ local) => { const v = rotateVec3(local, { x: q.x, y: q.y, z: q.z, w: q.w }); return { x: p.x + v.x, y: p.y + v.y, z: p.z + v.z } }
    const held = stopPoints(record), at = this._look?.at
    return [
      held ? [...held.bottom, ...held.long, ...held.short].map(local => ({ ...inWorld(local), size })) : [],
      at ? measureLines(record, at.shell, at.axis).map(({ place, from, to }) => ({ place, from: inWorld(from), to: inWorld(to), isAsked: place === at.place })) : [],
    ]
  }

  /** @param {any} camera @param {any} renderer */
  tick(camera, renderer) {
    const [points, lines] = this._toDraw(), key = JSON.stringify([points, lines])
    if (key !== this._drawn) {
      this._drawn = key
      this._view ??= this._deps.createView()
      this._view.show(points)
      if (lines.length) this._lines ??= this._deps.createLines()
      this._lines?.showMeasured(lines)
    }
    this._lines?.tick(camera, renderer, {})
  }
}
