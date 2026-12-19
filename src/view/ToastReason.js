/**
 * toastReason — the part of a thrown error that may be shown in a toast (#481).
 *
 * A `throw` is written for the developer: in this repo its text may be Japanese
 * (ADR-161 keeps design prose and throw arguments out of the UI-language rule)
 * and usually cites an ADR. Toasts used to print `err.message` as is, so a bad
 * file could put `interval は $decision 経由でのみ確定できる (ADR-…)` on screen.
 *
 * Every toast that reports an exception goes through here (the census
 * `GlossaryCensus.test.js` fails on `showToast(… err.message …)`):
 *
 *   - ADR citations are dropped — an index into design records is not something
 *     the user can act on.
 *   - A message written in the developer's script is not shown at all; the user
 *     gets a plain fallback and the full error goes to the console, so nothing
 *     is lost (PHILOSOPHY #11 — the failure is still announced).
 */

/** The developer's script (same range as `census/uiText.js` JAPANESE — a test pins the two together). */
export const DEVELOPER_SCRIPT = /[\u3000-\u30ff\u3400-\u9fff\uff00-\uffef]/

/** What the user reads when the error text was not written for them. */
export const FALLBACK_REASON = 'an error this app cannot describe in plain words yet (details are in the browser console)'

/** `(ADR-104 D3)`, `(see ADR-050 §5.3 / ADR-107)`, `— ADR-059 stage 2`. */
const ADR_PAREN = /\s*\([^()]*\bADR-\d+[^()]*\)/g
const ADR_TAIL  = /\s*[—–-]\s*ADR-\d+[^,.;:)]*/g

/**
 * @param {unknown} err  whatever was caught
 * @returns {string}  text safe to show to the user
 */
export function toastReason(err) {
  const raw = err instanceof Error ? err.message : typeof err === 'string' ? err : ''
  if (!raw.trim() || DEVELOPER_SCRIPT.test(raw)) {
    console.error('[toast]', err)
    return FALLBACK_REASON
  }
  const text = raw.replace(ADR_PAREN, '').replace(ADR_TAIL, '').trim()
  return text || FALLBACK_REASON
}
