/**
 * LookPlaceController — keeps the places to look at of the selected part drawn on it
 * (ADR-208 D4).
 *
 * Which places there are and how big is the document's; where they stand is the live
 * frame's. Both are read each frame, so the rectangles follow a drag, a turn and an undo
 * without an event for each. The view is only rebuilt when what it would draw differs.
 * No copy is held: with nothing selected, or the document closed, nothing is drawn. While a
 * value is tried on the Floor tab, `TrialView` draws them with the answer's colour instead.
 *
 * @module controller/LookPlaceController
 */
import { lookRectangle } from '../domain/lookPlace.js'

const xyz = ({ x, y, z }) => ({ x, y, z })

export class LookPlaceController {
  /**
   * @param {{
   *   selectedId: () => string|null,
   *   ctxService: {getDoc: () => object|null, refForSceneId: (id: string) => string|null, lookPlaces: () => object[]},
   *   worldPoseOf: (id: string) => {position: any, quaternion: any}|null,
   *   isTrying: () => boolean,
   *   createView: () => {show: Function},
   * }} deps
   */
  constructor({ selectedId, ctxService, worldPoseOf, isTrying, createView }) {
    this._selectedId = selectedId
    this._ctx = ctxService
    this._worldPoseOf = worldPoseOf
    this._isTrying = isTrying
    this._createView = createView
    this._view = null
    this._drawnKey = '[]'
  }

  /** The sized places of the selected part, or of the part the selected place is on. */
  _toDraw() {
    const id = this._selectedId()
    if (!id || !this._ctx.getDoc() || this._isTrying()) return []
    const places = this._ctx.lookPlaces()
    if (places.length === 0) return []
    const partRef = places.find(p => p.id === id)?.partRef ?? this._ctx.refForSceneId(id)
    return places.filter(p => p.size && p.id && partRef !== null && p.partRef === partRef).flatMap(p => {
      const pose = this._worldPoseOf(p.id)
      if (!pose) return []
      const at = { position: xyz(pose.position), rotation: { ...xyz(pose.quaternion), w: pose.quaternion.w } }
      return [{
        frame: lookRectangle(p.size, at).corners,
        margin: p.margin ? lookRectangle(p.size, at, p.margin).corners : null,
      }]
    })
  }

  /** Once per frame. */
  tick() {
    const drawn = this._toDraw()
    const key = JSON.stringify(drawn)
    if (key === this._drawnKey) return
    this._drawnKey = key
    this._view ??= this._createView()
    this._view.show(drawn)
  }
}
