/**
 * OfferChoice — which of a move's offers is chosen, and whether it can be taken
 * (ADR-183). Pure: no scene, no store, no DOM.
 *
 * One model for both places an offer is shown:
 *   - during the gesture (the drag tooltip — Tab steps, Enter takes)
 *   - after the drop (the banner — 1/2/3 pick, ←/→ step, Enter takes, Esc closes)
 *
 * A choice is `null` (nothing to offer — hidden) or `{offers, selected, pinned}`
 * with at most `OFFER_CAP` offers in the SemanticInferencer's order (ADR-182), a
 * selected index inside them, and whether the PERSON chose it (`pinned`). Until
 * they do, the selection is the first offer and follows the ranking as the move
 * goes on; once they pick, their pick is kept while it is still offered. Its phase is derived, never stored:
 *
 *   hidden         choice === null
 *   needs-speaker  the selected offer is a relation and nobody is speaking
 *   ready          otherwise
 *
 * Forbidden: taking an offer in `needs-speaker` (`takeOffer` refuses with its
 * reason) — a claim needs a claimant (ADR-168 D5), and none is guessed (ADR-183 D3).
 *
 * The dismissal memory (`DismissalMemory`) is what Esc / × leaves behind: the
 * relation offers the person saw and closed, by (subject, partner, cell), not
 * offered again until the two are seen apart (ADR-183 D5). `dismissalKey` is the
 * one place that identity is written (IDENTITY_RULES).
 *
 * @module service/OfferChoice
 */
import { evidenceRank } from './SemanticInferencer.js'

/** At most this many offers are shown at once (Issue #477 S2). */
export const OFFER_CAP = 3

/** The words each kind of evidence is shown in (ADR-182 D1's 4 kinds — one each). */
const BECAUSE_WORDS = Object.freeze({
  'snap':         'snapped onto it',
  'stack':        'landed on it',
  'new-contact':  'moved into contact',
  'kept-contact': 'kept in contact',
})

/**
 * The words for why an offer was made. Throws on an unknown kind — a new kind of
 * evidence must say how it is shown (原則 #31).
 * @param {string} because
 * @returns {string}
 */
export function becauseWords(because) {
  evidenceRank(because)   // throws on a kind ADR-182 does not know
  return BECAUSE_WORDS[because]
}

/**
 * The words for how the declared viewers see an offer's side face (ADR-184 D6) —
 * shown beside the face word, never written. 0 viewers → null (nothing is
 * added); N viewers → each named, in the order given (no one is picked).
 * @param {ReadonlyArray<{viewer: string, dirs: ReadonlyArray<string>}>|null|undefined} seenFrom
 * @returns {string|null}
 */
export function seenFromWords(seenFrom) {
  if (!seenFrom || seenFrom.length === 0) return null
  return seenFrom.map(v => `${v.dirs.join(' and ')} as seen from ${v.viewer}`).join('; ')
}

/**
 * @typedef {{offers: ReadonlyArray<object>, selected: number, pinned: boolean}} Choice
 * @typedef {'hidden'|'ready'|'needs-speaker'} OfferPhase
 */

/**
 * A choice over the offers. With `keepKey` — a pick the person made — that offer
 * stays selected (and pinned) if it is still among them; otherwise the first.
 * @param {ReadonlyArray<object>} offers  in rank order
 * @param {string|null} [keepKey]
 * @returns {Choice|null}
 */
export function offerChoice(offers, keepKey = null) {
  const shown = offers.slice(0, OFFER_CAP)
  if (shown.length === 0) return null
  const kept = keepKey == null ? -1 : shown.findIndex(o => o.key === keepKey)
  return Object.freeze({ offers: Object.freeze(shown), selected: Math.max(kept, 0), pinned: kept >= 0 })
}

/** The selected offer, or null. @param {Choice|null} choice */
export function selectedOffer(choice) {
  return choice ? choice.offers[choice.selected] : null
}

/**
 * Select the offer at `index` (0-based). Out of range changes nothing — the key
 * "3" with two offers is not an error, just nothing to pick.
 * @param {Choice|null} choice  @param {number} index
 * @returns {Choice|null}
 */
export function selectOffer(choice, index) {
  if (!choice || !Number.isInteger(index) || index < 0 || index >= choice.offers.length) return choice
  return index === choice.selected && choice.pinned ? choice
    : Object.freeze({ offers: choice.offers, selected: index, pinned: true })
}

/**
 * Step the selection by `step`, wrapping (Tab / ← / →).
 * @param {Choice|null} choice  @param {number} step
 * @returns {Choice|null}
 */
export function stepOffer(choice, step) {
  if (!choice) return choice
  const n = choice.offers.length
  return selectOffer(choice, (((choice.selected + step) % n) + n) % n)
}

/**
 * @param {Choice|null} choice
 * @param {string|null} speaker  who is speaking (an actor ref), or null
 * @returns {OfferPhase}
 */
export function offerPhase(choice, speaker) {
  const offer = selectedOffer(choice)
  if (!offer) return 'hidden'
  return offer.kind === 'arrangement' && !speaker ? 'needs-speaker' : 'ready'
}

/**
 * Take the selected offer in the speaker's name. A relation is claimed by the
 * speaker AT THE TIME IT IS TAKEN — the speaker may have been chosen after the
 * offer was made (ADR-183 D3).
 * @param {Choice|null} choice
 * @param {string|null} speaker
 * @returns {{ok: true, offer: object} | {ok: false, reason: 'hidden'|'needs-speaker'}}
 */
export function takeOffer(choice, speaker) {
  const phase = offerPhase(choice, speaker)
  if (phase !== 'ready') return { ok: false, reason: phase }
  const offer = selectedOffer(choice)
  return { ok: true, offer: offer.kind === 'arrangement' ? { ...offer, by: speaker } : offer }
}

/**
 * The choice once a speaker is chosen in the banner: relations that speaker
 * already claims are no longer offered (they were offered when nobody spoke).
 * @param {Choice|null} choice
 * @param {Set<string>} claimedPairs  "subjectRef|ofRef" the new speaker claims
 * @returns {Choice|null}
 */
export function withoutClaimed(choice, claimedPairs) {
  if (!choice) return choice
  const keepKey = choice.pinned ? selectedOffer(choice).key : null
  const left = choice.offers.filter(o => o.kind !== 'arrangement'
    || !(claimedPairs.has(`${o.subjectRef}|${o.partnerRef}`) || claimedPairs.has(`${o.partnerRef}|${o.subjectRef}`)))
  return offerChoice(left, keepKey)
}

/**
 * Follow the gesture's offers frame to frame: what the tooltip has to do.
 * The person's pick survives while its offer is still there (Issue #477 S2);
 * with no pick, the selection is whatever ranks first now (ADR-182).
 * @param {Choice|null} prev
 * @param {ReadonlyArray<object>} offers
 * @returns {{choice: Choice|null, change: 'show'|'update'|'hide'|'none'}}
 */
export function followOffers(prev, offers) {
  const choice = offerChoice(offers, prev?.pinned ? selectedOffer(prev).key : null)
  if (!choice) return { choice: null, change: prev ? 'hide' : 'none' }
  if (!prev) return { choice, change: 'show' }
  const same = prev.selected === choice.selected && prev.pinned === choice.pinned
    && prev.offers.length === choice.offers.length
    && prev.offers.every((o, i) => o.key === choice.offers[i].key)
  return { choice: same ? prev : choice, change: same ? 'update' : 'show' }
}

// ── dismissal memory (ADR-183 D5) ─────────────────────────────────────────────

/**
 * The identity of a dismissed offer: (subject, partner, cell) by layout ref. A
 * link offer is not remembered (null) — once taken it is an existing link and
 * not offered again anyway; until then each move may offer it.
 * @param {object} offer
 * @returns {string|null}
 */
export function dismissalKey(offer) {
  if (offer?.kind !== 'arrangement') return null
  return `${offer.subjectRef}|${offer.partnerRef}|${offer.cell}`
}

/**
 * The offers the person closed (Esc / ×), for this session only. 0..N entries;
 * an entry goes when its two things are seen apart.
 */
export class DismissalMemory {
  constructor() {
    /** @type {Map<string, {subjectRef: string, partnerRef: string}>} */
    this._held = new Map()
  }

  get size() { return this._held.size }

  /** Remember every relation offer that was shown when the person closed it. */
  remember(offers) {
    for (const o of offers) {
      const k = dismissalKey(o)
      if (k) this._held.set(k, { subjectRef: o.subjectRef, partnerRef: o.partnerRef })
    }
  }

  /** The offers not dismissed. @param {ReadonlyArray<object>} offers */
  filter(offers) {
    return offers.filter(o => { const k = dismissalKey(o); return !k || !this._held.has(k) })
  }

  /**
   * Forget every entry whose two things are no longer touching — moved apart, or
   * gone (undo). `isTouching` is asked once per held pair.
   * @param {(subjectRef: string, partnerRef: string) => boolean} isTouching
   * @returns {number} how many were forgotten
   */
  releaseApart(isTouching) {
    let n = 0
    for (const [k, { subjectRef, partnerRef }] of this._held) {
      if (!isTouching(subjectRef, partnerRef)) { this._held.delete(k); n++ }
    }
    return n
  }

  clear() { this._held.clear() }
}
