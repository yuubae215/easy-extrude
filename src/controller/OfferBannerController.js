/**
 * OfferBannerController — the offer banner after a drop (ADR-183). The one
 * writer of the banner's state (原則 #4): what is offered, which is selected,
 * and the move it was offered on.
 *
 * States (docs/STATE_TRANSITIONS.md §提案の帯): hidden / ready / needs-speaker —
 * derived by `offerPhase` from the choice and the speaker, never stored.
 *
 *   open(offers, moveRecord)   hidden → ready | needs-speaker
 *   pick(i) / step(±1)          change the selection (the phase follows it)
 *   chooseSpeaker(ref)          needs-speaker → ready (the session speaker — ADR-183 D3)
 *   take()                      ready → hidden, through `onTake` (the one accept entry)
 *                               needs-speaker: refused, the banner stays (forbidden transition)
 *   dismiss()                   → hidden, remembering what was shown (Esc / ×)
 *   close()                     → hidden, remembering nothing (the next grab, a mode
 *                               change, a selection change, undo / redo)
 *
 * There is no timer: the banner waits for the person (Issue #477 S2).
 *
 * @module controller/OfferBannerController
 */
import {
  offerChoice, selectOffer, stepOffer, offerPhase, takeOffer, withoutClaimed, becauseWords, seenFromWords,
} from '../service/OfferChoice.js'

export class OfferBannerController {
  /**
   * @param {{
   *   uiView: {showOfferBanner: (model: object) => void, hideOfferBanner: () => void},
   *   speakers: {
   *     speaker: string|null,
   *     setSpeaker: (ref: string) => void,
   *     claimedPairs: () => Set<string>,
   *     choices: () => ReadonlyArray<{ref: string, label: string}>,
   *     dismissals: {remember: (offers: ReadonlyArray<object>) => void},
   *   },
   *   onTake: (offer: object, moveRecord: object|null) => void,
   * }} deps
   */
  constructor({ uiView, speakers, onTake }) {
    this._ui = uiView
    this._speakers = speakers
    this._onTake = onTake
    /** @type {import('../service/OfferChoice.js').Choice|null} */
    this._choice = null
    /** @type {object|null} */
    this._moveRecord = null
    /** @type {{ref: string|null, id: string|null}|null} the moved thing the offers are about */
    this._subject = null
  }

  get isOpen() { return this._choice !== null }

  /** The moved thing the open banner is about — by layout ref, else scene id. */
  get subject() { return this._subject }

  /** @returns {import('../service/OfferChoice.js').OfferPhase} */
  get phase() { return offerPhase(this._choice, this._speakers.speaker) }

  /**
   * @param {ReadonlyArray<object>} offers  in rank order, with `sourceName`/`targetName`
   * @param {object|null} moveRecord        the move they were offered on
   * @param {{ref: string|null, id: string|null}|null} [subject]  the moved thing
   */
  open(offers, moveRecord, subject = null) {
    this._choice = offerChoice(offers)
    this._moveRecord = this._choice ? moveRecord : null
    this._subject = this._choice ? subject : null
    this._render()
  }

  pick(index) { this._set(selectOffer(this._choice, index)) }
  step(n)     { this._set(stepOffer(this._choice, n)) }

  /** Choose who is speaking from the banner — it is the session's speaker from then on. */
  chooseSpeaker(ref) {
    if (!this._choice) return
    this._speakers.setSpeaker(ref)
    this._set(withoutClaimed(this._choice, this._speakers.claimedPairs()))
  }

  /** @returns {boolean} whether an offer was taken */
  take() {
    const t = takeOffer(this._choice, this._speakers.speaker)
    if (!t.ok) return false
    const record = this._moveRecord
    this.close()
    this._onTake(t.offer, record)
    return true
  }

  /** Esc / ×: close, and do not offer these again until the two are seen apart. */
  dismiss() {
    if (!this._choice) return
    this._speakers.dismissals.remember(this._choice.offers)
    this.close()
  }

  close() {
    if (!this._choice) return
    this._choice = null
    this._moveRecord = null
    this._subject = null
    this._render()
  }

  /**
   * The banner's keys (docs/EVENTS.md §提案の帯). Only while open.
   * @param {KeyboardEvent} e
   * @returns {boolean} consumed
   */
  onKeyDown(e) {
    if (!this._choice || e.ctrlKey || e.metaKey || e.altKey) return false
    switch (e.key) {
      case 'Enter':
        e.preventDefault()
        // needs-speaker: refused — the banner stays, still asking who speaks.
        this.take()
        return true
      case 'Escape':     this.dismiss(); return true
      case 'ArrowLeft':  e.preventDefault(); this.step(-1); return true
      case 'ArrowRight': e.preventDefault(); this.step(1);  return true
      case '1': case '2': case '3':
        this.pick(Number(e.key) - 1)
        return true
    }
    return false
  }

  _set(choice) {
    if (!choice) { this.close(); return }
    if (choice === this._choice) return
    this._choice = choice
    this._render()
  }

  _render() {
    if (!this._choice) { this._ui.hideOfferBanner(); return }
    const speaker = this._speakers.speaker
    this._ui.showOfferBanner({
      offers: this._choice.offers.map(o => ({
        key: o.key, kind: o.kind, label: o.label, sourceName: o.sourceName, targetName: o.targetName,
        because: o.because ? becauseWords(o.because) : null,
        seen: seenFromWords(o.seenFrom),
      })),
      selected: this._choice.selected,
      phase: offerPhase(this._choice, speaker),
      speaker,
      speakerChoices: this._speakers.choices(),
      onPick:          (i) => this.pick(i),
      onTake:          () => this.take(),
      onDismiss:       () => this.dismiss(),
      onChooseSpeaker: (ref) => this.chooseSpeaker(ref),
    })
  }
}
