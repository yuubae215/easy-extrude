/**
 * Object Mode operation handler for direct mouse-drag on a selected object.
 * Covers both plain translate-drag and Ctrl+drag (in-plane rotation).
 *
 * Sub-states during drag (internal, not tracked by the outer FSM):
 *   DRAGGING   — normal drag; no suggestion active
 *   SUGGESTING — an offer is live (tooltip; a ghost link for a link offer)
 *
 * The sub-state is pure data: `_choice` — the gesture's offers (at most 3, in the
 * SemanticInferencer's order) and which is selected (`service/OfferChoice.js`).
 * SUGGESTING ⇔ `_choice !== null`. Tab steps the selection; the selection is kept
 * frame to frame while its offer is still there (ADR-183).
 * All side effects (ghost link, tooltip) are delegated to ctx methods so this
 * class stays dependency-free.
 *
 * Lifecycle:
 *   enter()       — pointerdown on object; disables OrbitControls and sets cursor
 *   onPointerMove — pointermove; moves object via ctx.applyMove, runs inference
 *   onKeyDown     — Enter takes the selected offer (refused with nobody speaking for a
 *                   relation — ADR-183 D3), Tab steps it; returns true if key consumed
 *   confirm()     — pointerup; re-enables controls and finalises via ctx.finish
 *   cancel()      — mode exit; re-enables controls
 *
 * Called by AppController when _opState is S_QUICK_DRAG.
 * All drag-plane and snapshot state stays on AppController; this class is a thin
 * lifecycle coordinator that enforces the FSM boundary.
 *
 * ctx shape:
 *   controls, uiView
 *   closeOfferBanner()                 — a new gesture closes the last drop's banner
 *   applyMove(e)
 *   finish()
 *   runInference()                     → Suggestion[] (rank order; [] = none)
 *   speaker()                          → string|null  who would claim a relation
 *   showDragSuggestion(choice)         — ghost link + tooltip for the selected offer
 *   updateDragSuggestion(choice)       — reposition ghost link each frame
 *   hideDragSuggestion()               — dispose ghost link + tooltip
 *   acceptSuggestion(suggestion)       — confirm drag + create the link or claim the arrangement
 *
 * A suggestion carries its own `key` (SemanticInferencer) — the choice keeps the
 * selection by it.
 */
import { followOffers, stepOffer, takeOffer } from '../../service/OfferChoice.js'

export class QuickDragState {
  /** @param {ContextDoc} ctx */
  enter(ctx) {
    ctx.controls.enabled = false
    ctx.uiView.setCursor('grabbing')
    ctx.closeOfferBanner()
    /** @type {import('../../service/OfferChoice.js').Choice|null} */
    this._choice = null
  }

  /** SUGGESTING (an offer is live). */
  get isSuggesting() { return this._choice !== null }

  /** @param {ContextDoc} ctx  @param {PointerEvent} e */
  onPointerMove(ctx, e) {
    ctx.applyMove(e)
    // 【遷移】DRAGGING ⇄ SUGGESTING — show / update / hide follow the offers
    const { choice, change } = followOffers(this._choice, ctx.runInference())
    this._choice = choice
    if (change === 'show')   ctx.showDragSuggestion(choice)
    if (change === 'update') ctx.updateDragSuggestion(choice)
    if (change === 'hide')   ctx.hideDragSuggestion()
  }

  /**
   * Handles keydown during the drag.
   * @param {ContextDoc}    ctx
   * @param {KeyboardEvent} e
   * @returns {boolean} true if the key was consumed
   */
  onKeyDown(ctx, e) {
    if (!this._choice) return false
    if (e.key === 'Tab') {
      e.preventDefault()
      this._choice = stepOffer(this._choice, e.shiftKey ? -1 : 1)
      ctx.showDragSuggestion(this._choice)
      return true
    }
    if (e.key === 'Enter') {
      // Nobody speaking: a relation is not taken here — the banner asks after
      // the drop (ADR-183 D3). The key is left alone.
      const t = takeOffer(this._choice, ctx.speaker())
      if (!t.ok) return false
      e.preventDefault()
      this._choice = null
      ctx.hideDragSuggestion()        // ゴースト消去してから確定
      ctx.acceptSuggestion(t.offer)
      return true
    }
    return false
  }

  /** @param {ContextDoc} ctx */
  confirm(ctx) {
    this._clearSuggestion(ctx)
    ctx.controls.enabled = true
    ctx.finish()
  }

  /** @param {ContextDoc} ctx */
  cancel(ctx) {
    this._clearSuggestion(ctx)
    ctx.controls.enabled = true
    ctx.uiView.setCursor('default')
  }

  /** Cleans up suggestion state if active. Safe to call when not suggesting. */
  _clearSuggestion(ctx) {
    if (this._choice) {
      this._choice = null
      ctx.hideDragSuggestion()
    }
  }
}

/** @typedef {import('../../types/context-file').ContextDoc} ContextDoc */
