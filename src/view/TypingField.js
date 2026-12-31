/**
 * TypingField — is the keyboard writing into a field? (Issue 616)
 *
 * The one-letter shortcuts are heard on the window, so a letter typed into any field
 * reached them unless that field stopped it by itself, and the field that forgot started a
 * measurement or deleted the selection. The question is asked once, at the window's own
 * door, so a field added later needs nothing of its own.
 */

/** Inputs that take no typed text: a press on a letter there is still a shortcut. */
const NOT_TYPED = 'button, checkbox, radio, range, color, file, image, reset, submit'.split(', ')

/**
 * @param {{tagName?: string, type?: string, isContentEditable?: boolean}|null|undefined} element
 * @returns {boolean} true when keys belong to this element
 */
export function takesTyping(element) {
  if (!element) return false
  if (element.isContentEditable) return true
  const tag = element.tagName?.toLowerCase()
  if (tag === 'textarea' || tag === 'select') return true
  return tag === 'input' && !NOT_TYPED.includes(element.type)
}

/** The keys that work on the whole project, wherever the caret is: save, open, export, import. */
const WHOLE_PROJECT = ['s', 'o', 'e', 'i']

/**
 * @param {KeyboardEvent} e
 * @returns {boolean} true when the 3D view must not act on this key. Ctrl+Z in a field is
 *   the field's own: it takes back what was typed there.
 */
export const keyBelongsToField = (e) =>
  takesTyping(e.target) && !(e.ctrlKey && WHOLE_PROJECT.includes(e.key.toLowerCase()))
