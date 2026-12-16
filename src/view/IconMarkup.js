/**
 * IconMarkup — the one way a component hands an **icon's** inline SVG to React's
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
 * ## The input is a closed set (PR #500 review, point 3 — 原則 #9)
 *
 * One frozen object per string is kept **for the life of the page** and never
 * released. That is sound only because the input is the fixed set of icons
 * (`ICONS` / `iconFor()` / a module's own SVG constants): the cache holds at
 * most that many entries. Markup built at run time — a colour or an id spliced
 * in, a fragment of the document — must NOT come here; it would grow the cache
 * without bound. Hoist such markup to a module constant, or memoize it in the
 * component that owns it (`useMemo(() => ({ __html }), [html])`).
 *
 * `src/IconMarkupCensus.test.js` counts the inline `{{ __html` objects in
 * `src/components/` — the expected count is 0.
 */

/** @type {Map<string, {readonly __html: string}>} */
const MARKUP = new Map()

/**
 * @param {string} html one of the app's fixed icon strings
 * @returns {{readonly __html: string}} the same object for the same string
 */
export function iconMarkup(html) {
  let m = MARKUP.get(html)
  if (!m) {
    m = Object.freeze({ __html: html })
    MARKUP.set(html, m)
  }
  return m
}
