/**
 * KpiPictureController — which KPI is shown in the 3D view, and that what is drawn follows the values
 * and the answers (ADR-226). `0..1` at a time. In the bar that tries values together it is the
 * requirement or the check somebody pressed there; in the requirements panel it is the one asked for with `toggle`.
 *
 * Sole owner of the picture and sole writer of `context.kpiShown` (原則 #1 / #4 / #9).
 */
import { pictureSays } from '../view/KpiPictureWords.js'

/**
 * @typedef {{ref: string, kind: import('../context/KpiPicture.js').KpiPicture['kind'], says: string, things: {ref: string, name: string}[],
 *   pose: {robot: string, joints: number[]}|null}} KpiShown
 *   `pose` — the arm that takes the picture, while nothing else has the arm (the panel; in the bar the answers have it)
 */

export class KpiPictureController {
  /**
   * @param {object} deps
   * @param {() => import('./ManyTrialController.js').ManyBar|null} deps.bar  the bar that tries several values, while it is open
   * @param {() => boolean} deps.isPanelOpen
   * @param {() => string|null} deps.tab  the open tab of the panel
   * @param {() => boolean} deps.isCyclePlayed
   * @param {(ref: string, values: object|null, checks: object[]|null) => import('../context/KpiPicture.js').KpiPicture|null} deps.pictureOf  null = nothing is drawn for it
   * @param {(ref: string) => {x: number, y: number, z: number}|null} deps.standsOnScreen  now; asked each frame, for the arm may still be on its way
   * @param {() => import('../view/KpiPictureView.js').KpiPictureView} deps.createView
   * @param {(points: object[], room: {around: number, under: {width: number, height: number}|null, farOff: number|undefined}) => void} deps.bringIntoView  `around` — mm to be shown around them at least; `under` — the plate they stand clear of, px; `farOff` — as in `reframed`
   * @param {(shown: KpiShown|null) => void} deps.setShown
   */
  constructor(deps) {
    this._deps = deps
    /** @type {{ref: string, tab: string|null}|null} pressed in the panel */
    this._asked = null
    /** @type {{ref: string, shows: string, view: import('../view/KpiPictureView.js').KpiPictureView}|null} */
    this._on = null
  }

  get isShown() { return this._on !== null }

  /** A KPI's name was pressed in the panel; pressed again, it is let go. @param {string|null} ref  null = let go of any */
  toggle(ref) {
    this._asked = ref === null || this._asked?.ref === ref ? null : { ref, tab: this._deps.tab() }
    this.sync()
  }

  /** The values, the answers, the document or what is pressed may have changed. */
  sync() {
    const bar = this._deps.bar()
    if (bar || !this._deps.isPanelOpen()) this._asked = null
    // Between a moved value and its answers the picture stays that of the answers on the bar.
    if (bar && !bar.told && this._on?.ref === bar.chosen?.ref) return
    const ref = !bar ? this._asked?.ref ?? null
      : bar.chosen?.kind === 'answer' && bar.told && !this._deps.isCyclePlayed() ? bar.chosen.ref : null
    const from = bar && ref !== null ? [ref, bar.values, bar.checks] : null
    if (from && this._from?.every((x, i) => x === from[i])) return
    this._from = from
    const picture = ref === null ? null : this._deps.pictureOf(ref, bar?.values ?? null, bar?.checks ?? null)
    if (!picture) {
      if (!this._on) return
      this._on.view.dispose()
      this._on = null
      this._deps.setShown(null)
      return
    }
    // Another picture of the same KPI too: with a value moved a way is there that was not.
    // And another thing the arm cannot do, for it stands somewhere else.
    const shows = picture.kind === 'ways_to_hold' && picture.stuck ? `${picture.kind} ${picture.stuck.why}` : picture.kind
    const fresh = this._on?.ref !== ref || this._on.shows !== shows, view = this._on?.view ?? this._deps.createView()
    this._on = { ref, shows, view }
    view.show(picture, this._deps.standsOnScreen)
    this._deps.setShown({ ref, kind: picture.kind, says: pictureSays(picture), things: picture.kind === 'things' ? picture.things.map(t => ({ ref: t.ref, name: t.name })) : [],
      pose: !bar && 'pose' in picture ? picture.pose : null })
    if (fresh) this._deps.bringIntoView(view.points(), { around: view.around(), under: view.plate(), farOff: view.farOff() })
  }

  tick(camera, renderer, rect) {
    // The name it was asked with is gone with its tab.
    if (this._asked && this._asked.tab !== this._deps.tab()) this.toggle(null)
    this._on?.view.tick(camera, renderer, rect)
  }
}
