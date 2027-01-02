/**
 * TrayStopsController — while a tray is selected, where it is held is drawn on it (ADR-271): three
 * points under it, two at its long side, one at its short side. Read each frame from the document and
 * the live pose, so the points follow a drag and an undo; the view is only touched when they differ.
 */
import { rotateVec3 } from '../domain/rotateVec3.js'
import { stopPoints } from '../domain/trayRecord.js'

export class TrayStopsController {
  /** @param {{selected: () => any, trayOf: (id: string) => import('../domain/trayRecord.js').TrayRecord|null, isTrying: () => boolean, createView: () => {show: (points: object[]) => void}}} deps */
  constructor(deps) {
    this._deps = deps
    this._view = null
    this._drawn = '[]'
  }

  _toDraw() {
    const body = this._deps.selected(), record = body?.innerDimensions && !this._deps.isTrying() ? this._deps.trayOf(body.id) : null, held = record && stopPoints(record)
    if (!held) return []
    const { orientation: q, corners } = body, mid = (/** @type {'x'|'y'|'z'} */ a) => corners.reduce((sum, c) => sum + c[a], 0) / corners.length
    const p = { x: mid('x'), y: mid('y'), z: mid('z') }, size = Math.max(...Object.values(body.innerDimensions)) * 0.028
    return [...held.bottom, ...held.long, ...held.short].map(local => { const v = rotateVec3(local, { x: q.x, y: q.y, z: q.z, w: q.w }); return { x: p.x + v.x, y: p.y + v.y, z: p.z + v.z, size } })
  }

  tick() {
    const points = this._toDraw(), key = JSON.stringify(points)
    if (key === this._drawn) return
    this._drawn = key
    this._view ??= this._deps.createView()
    this._view.show(points)
  }
}
