/**
 * SvgMarkup — the one way a component hands inline SVG to React's
 * `dangerouslySetInnerHTML` (Issue #497).
 *
 * React 19 decides whether to rewrite `innerHTML` by the **identity** of the
 * `{ __html }` object, not by its string. An inline `{{ __html: icon }}` is a new
 * object on every render, so each re-render replaced the `<svg>` node. A button
 * that re-renders on its own pointer events (the press spring, the hover tint)
 * then lost its icon between `pointerdown` and `pointerup`: the pressed node was
 * gone, and the browser fired no `click`. With a mouse that was every press on
 * the icon of a mobile toolbar button — Confirm during a grab included.
 *
 * Icons are a small, fixed set of strings, so one frozen object per string is
 * kept for the life of the page. Same string → same object → React leaves the
 * DOM alone.
 *
 * `src/SvgMarkupCensus.test.js` counts the inline `{{ __html` objects in
 * `src/components/` — the expected count is 0.
 */

/** @type {Map<string, {readonly __html: string}>} */
const MARKUP = new Map()

/**
 * @param {string} html
 * @returns {{readonly __html: string}} the same object for the same string
 */
export function svgMarkup(html) {
  let m = MARKUP.get(html)
  if (!m) {
    m = Object.freeze({ __html: html })
    MARKUP.set(html, m)
  }
  return m
}
