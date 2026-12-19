/**
 * FloorMode — the modes the requirements panel opens in (`uiStore.context.mode`,
 * ADR-050 §4.3). The one source: `ContextController` writes these members when it
 * opens the panel (`contextStart({ mode })` / `this._mode`), and tables keyed by
 * mode (e.g. `COACH_BY_FLOOR_MODE`, ADR-188) are checked against it, so a new mode
 * fails in CI, not on the screen of the first person who opens it (PR #511 review).
 *
 * Asked by `src/view/TermCoach.test.js` (the controller never writes a bare string).
 *
 * @module view/FloorMode
 */
export const FLOOR_MODE = Object.freeze({ NEGOTIATE: 'negotiate', AUTHOR: 'author', GHOST: 'ghost' })
