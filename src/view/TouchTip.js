/**
 * TouchTip (rule) — what a finger reads of an element's `title` (Issue #490).
 *
 * A `title` is a mouse's: touch has no hover (原則 #13). Some sixty controls and
 * texts explain themselves only there. Instead of a second copy of each sentence,
 * one handler (`components/Chrome/TouchTip.jsx`) shows the title that is already
 * there, and this module decides when:
 *
 * - **tap** — where a tap does nothing else: a disabled control (its title is the
 *   reason), or a text that is not pressable;
 * - **hold** — on a pressable control. The hold only reads; the press that ends it
 *   does not fire the control.
 *
 * Pure: the component reads the DOM and passes facts.
 */

export const TIP_GESTURE = Object.freeze({ TAP: 'tap', HOLD: 'hold' })

/**
 * @param {object} facts
 * @param {string}  facts.gesture    a `TIP_GESTURE` value
 * @param {string}  facts.title      the nearest title
 * @param {string}  facts.text       what the element already shows
 * @param {boolean} facts.clipped    its text is cut off on screen
 * @param {boolean} facts.disabled   a native `disabled` control — it answers nothing itself
 * @param {boolean} facts.pressable  a tap on it does something (an `aria-disabled`
 *                                   control counts: it answers with its reason)
 * @param {boolean} facts.ownHold    a hold on it already means something (`data-own-hold`)
 * @returns {string|null} the sentence to show, or null
 */
export function tipFor({ gesture, title, text, clipped, disabled, pressable, ownHold }) {
  const sentence = title?.trim()
  if (!sentence) return null
  // A title that repeats the visible words says nothing — unless they are cut off.
  if (!clipped && sentence === text?.trim()) return null
  if (gesture === TIP_GESTURE.TAP) return disabled || !pressable ? sentence : null
  if (gesture === TIP_GESTURE.HOLD) return ownHold ? null : sentence
  throw new Error(`[TouchTip] undeclared gesture "${gesture}"`)
}

/** Space between the element and the bubble, and between the bubble and the screen edge. */
const GAP = 8

/**
 * Where the bubble goes: above the element, where the finger does not hide it;
 * below when there is no room. Always inside the screen.
 *
 * @param {{left:number, top:number, bottom:number, width:number}} anchor
 * @param {{width:number, height:number}} bubble
 * @param {{width:number, height:number}} viewport
 * @returns {{left:number, top:number}}
 */
export function tipPlacement(anchor, bubble, viewport) {
  const clamp = (v, size, room) => Math.max(GAP, Math.min(v, room - size - GAP))
  const above = anchor.top - GAP - bubble.height
  return {
    left: clamp(anchor.left + anchor.width / 2 - bubble.width / 2, bubble.width, viewport.width),
    top:  clamp(above >= GAP ? above : anchor.bottom + GAP, bubble.height, viewport.height),
  }
}
