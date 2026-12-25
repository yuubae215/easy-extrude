/**
 * ArrangementController — puts the declared relations on screen (ADR-168 S1b).
 *
 * Two inputs, one output each way:
 *
 *   document edge (`contextLoaded` / `contextChanged`) → `refresh()` re-reads the
 *       relations against the layout (`ContextService.arrangementReport`)
 *   selection (SelectionManager step 8, via AppController) → `setFocus(refs)`
 *   the speaker choice (Relations section) → `setSpeaker(ref)` — who a drag's
 *       offer would be claimed by (ADR-168 S2-1). 0..1, no default: nobody
 *       speaking offers nothing. Not saved — it is who sits at the screen now,
 *       not a fact of the document.
 *   unclaimed relations (ADR-168 S2-2) — the document's when there is one,
 *       else the scene's (`unclaimedRelationsChanged`) — listed with what may
 *       claim them; claiming goes through `ContextController.claimUnclaimed`.
 *
 *   the offers the person closed (ADR-183 D5) — `dismissals`, session-only like
 *       the speaker: who sits here said "no" to these, the document did not.
 *
 *   → the Relations section's model (`context.arrangements` — sole writer)
 *   → the 3D picture (`ArrangementStatusView` — sole owner)
 *   → the declared supports by scene id (`supports()` — ADR-168 S3), and a
 *     `onDeclarationsChanged` call whenever they may have moved, so the left
 *     panel's rows (ADR-205) follow the event that changed them (原則 #32), not on a poll.
 *
 * Holds no logic of its own: which relations a focus brings, what each word
 * draws and how a status is toned are all `view/ArrangementStatusMath.js`; the
 * statuses themselves are the domain's (原則 #3). The view is built on first
 * use through an injected factory, so this controller runs THREE-free in tests.
 *
 * @module controller/ArrangementController
 */
import { arrangementPanel, arrangementPicture, speakerPanel, unclaimedPanel } from '../view/ArrangementStatusMath.js'
import { supportsOf } from '../domain/support.js'
import { DismissalMemory } from '../service/OfferChoice.js'

export class ArrangementController {
  /**
   * @param {{
   *   ctxService: {arrangementReport: () => object|null, getDoc?: () => object|null, on: Function},
   *   store: {getState: () => any},
   *   createView: () => {show: (pic: object|null) => void, dispose: () => void},
   *   scene?: {getUnclaimedRelations: () => ReadonlyArray<object>, on: Function, nameOf?: (id: string) => string},
   *   onDeclarationsChanged?: () => void,
   * }} deps
   */
  constructor({ ctxService, store, createView, scene = null, onDeclarationsChanged = () => {} }) {
    this._onDeclarationsChanged = onDeclarationsChanged
    this._ctx = ctxService
    this._scene = scene
    this._store = store
    this._createView = createView
    /** @type {object|null} the last report — null = no document */
    this._result = null
    /** @type {readonly string[]} the selected things' layout refs, sorted ([] = none) */
    this._focus = []
    /** @type {{show: Function, dispose: Function}|null} */
    this._view = null
    /** @type {object|null} the picture last handed to the view (read by `snapshot`) */
    this._picture = null
    /** @type {string|null} who is speaking (an actor ref) — null = nobody */
    this._speaker = null
    /** @type {string|null} a speaker the document dropped, named once in the panel */
    this._lostSpeaker = null
    /** The relation offers closed with Esc / × (ADR-183 D5) — 0..N, not saved. */
    this._dismissed = new DismissalMemory()
    ctxService.on('contextLoaded',  () => this.refresh())
    ctxService.on('contextChanged', () => this.refresh())
    scene?.on('unclaimedRelationsChanged', () => {
      this._render()
      this._onDeclarationsChanged()
    })
  }

  /** Re-read the relations from the document (the document edge). */
  refresh() {
    this._result = this._ctx.arrangementReport()
    const actors = this._doc()?.actors ?? []
    if (this._speaker && !actors.some(a => a.ref === this._speaker)) {
      this._lostSpeaker = this._speaker
      this._speaker = null
    }
    this._render()
    this._onDeclarationsChanged()
  }

  _doc() { return this._ctx.getDoc?.() ?? null }

  /** Who is speaking (an actor ref), or null. */
  get speaker() { return this._speaker }

  /**
   * Choose who is speaking. Throws on a ref that is not an actor of the
   * document — the selector only offers actors, so another value is a bug.
   * @param {string|null} ref
   */
  setSpeaker(ref) {
    if (ref !== null && !(this._doc()?.actors ?? []).some(a => a.ref === ref)) {
      throw new Error(`ArrangementController: "${ref}" is not an actor of the document`)
    }
    this._speaker = ref
    this._lostSpeaker = null
    this._render()
  }

  /** The closed offers (ADR-183 D5). Read and released by the offer path. */
  get dismissals() { return this._dismissed }

  /** Who may speak — the document's actors, as the speaker picker lists them. */
  speakerChoices() {
    return speakerPanel(this._doc(), this._speaker, null)?.choices ?? []
  }

  /**
   * The pairs the speaker already claims, as "subject|of" — a drag does not
   * offer them again. Empty when nobody is speaking.
   * @returns {Set<string>}
   */
  claimedPairs() {
    const out = new Set()
    if (!this._speaker) return out
    for (const arr of this._doc()?.arrangements ?? []) {
      if (arr.by !== this._speaker) continue
      for (const side of arr.sides ?? []) out.add(`${arr.subject}|${side.of}`)
    }
    return out
  }

  /**
   * Which thing rests on which, by scene id (ADR-168 S3) — read from the same
   * declarations the Relations section lists: the document's claims and
   * unclaimed relations when there is a document, else the scene's unclaimed
   * relations (already scene ids). A ref the projection made no entity for is
   * left out here; the Relations section is where it is named (原則 #11).
   * @returns {{supports: Array<{subject: string, of: string}>, contested: Array<{a: string, b: string}>}}
   */
  supports() {
    const doc = this._doc()
    if (!doc) return supportsOf({ unclaimed: this._scene?.getUnclaimedRelations() ?? [] })
    const held = supportsOf({
      arrangements: doc.arrangements ?? [],
      unclaimed:    doc.specification?.layout?.unclaimedRelations ?? [],
    })
    const id = (ref) => this._ctx.sceneIdForRef?.(ref) ?? null
    const supports = []
    for (const s of held.supports) {
      const subject = id(s.subject), of = id(s.of)
      if (subject && of) supports.push({ subject, of })
    }
    const contested = []
    for (const c of held.contested) {
      const a = id(c.a), b = id(c.b)
      if (a && b) contested.push({ a, b })
    }
    return { supports, contested }
  }

  /**
   * The things the panel and the picture are about, by layout ref — every
   * selected thing the document declares (N selected = the union; [] = none).
   * A ref survives re-projection, so the focus does too.
   * @param {Iterable<string|null>} refs
   */
  setFocus(refs) {
    const next = [...new Set([...(refs ?? [])].filter(r => r != null))].sort()
    if (next.length === this._focus.length && next.every((r, i) => r === this._focus[i])) return
    this._focus = Object.freeze(next)
    this._render()
  }

  _render() {
    this._store.getState().actions.contextSetArrangements({
      ...arrangementPanel(this._result, this._focus),
      speaker: speakerPanel(this._doc(), this._speaker, this._lostSpeaker),
      unclaimed: unclaimedPanel({
        doc: this._doc(),
        sceneList: this._scene?.getUnclaimedRelations() ?? [],
        speaker: this._speaker,
        claimedPairs: this.claimedPairs(),
        nameOf: this._scene?.nameOf,
      }),
    })
    const pic = arrangementPicture(this._result, this._focus)
    this._picture = pic
    if (!pic && !this._view) return
    this._view ??= this._createView()
    this._view.show(pic)
  }

  /**
   * Read-only: what the section and the viewport are showing — the e2e reads
   * the picture here rather than from pixels (the grasp declaration precedent).
   */
  snapshot() {
    return { focusRefs: this._focus, speaker: this._speaker, model: this._store.getState().context?.arrangements ?? null, picture: this._picture }
  }

  dispose() {
    this._view?.dispose()
    this._view = null
  }
}
