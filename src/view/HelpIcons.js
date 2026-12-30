/**
 * HelpIcons — the picture that stands beside a word on the screen, for the help (ADR-251 D1).
 *
 * Whoever forgot a button remembers its picture. The markup is the button's own: the header's
 * rows are read from `HeaderEntrances`, and the tool row's pairs below are compared with
 * `UIStateManager.js` by `src/HelpCensus.test.js`, so a changed icon changes here too.
 *
 * A word whose button shows no picture has none here.
 */
import { ICONS } from './UIView.js'
import { ICON, iconFor } from '../components/Header/HeaderIcons.js'
import { OVERFLOW_VERBS, menuFor, SURFACE_TOGGLES } from './HeaderEntrances.js'
import { glossary, TERM } from './Glossary.js'

/** Word of the tool row → its icon in `ICONS`. @type {Readonly<Record<string, keyof typeof ICONS>>} */
export const TOOL_ICON = Object.freeze({
  Add: 'add', '+ Frame': 'frame', Grab: 'translate', Rotate: 'rotate', Delete: 'delete', Stack: 'stack', 'No stack': 'stackOff', Edit: 'edit',
  Vertex: 'vertex', Edge: 'edge', Face: 'face', Extrude: 'extrude', Snap: 'snap', 'No snap': 'snapOff', Keep: 'keep',
  'Along X': 'alongX', 'Along Y': 'alongY', 'Along Z': 'alongZ', 'Turn X': 'turnX', 'Turn Y': 'turnY', 'Turn Z': 'turnZ',
  Back: 'back', Confirm: 'confirm', Done: 'confirm', Cancel: 'cancel',
})

/** Word of the header → its icon in `ICON`. @type {Readonly<Record<string, keyof typeof ICON>>} */
export const HEADER_ICON = Object.freeze({
  Scene: 'tree', Undo: 'undo', Redo: 'redo', More: 'more', [glossary(TERM.PROPERTIES_PANEL).label]: 'npanel',
})

const small = (/** @type {string} */ svg) => svg.replace(/width="\d+" height="\d+"/, 'width="16" height="16"')

/** @type {ReadonlyMap<string, string>} */
const MARKUP = new Map([
  ...Object.entries(TOOL_ICON).map(([word, key]) => /** @type {[string, string]} */ ([word, small(ICONS[key])])),
  ...Object.entries(HEADER_ICON).map(([word, key]) => /** @type {[string, string]} */ ([word, small(iconFor(key))])),
  ...[...OVERFLOW_VERBS.map(v => menuFor(v)), ...OVERFLOW_VERBS.flatMap(v => menuFor(v).items), ...Object.values(SURFACE_TOGGLES)]
    .filter(r => r.icon).map(r => /** @type {[string, string]} */ ([r.label, small(iconFor(r.icon))])),
])

/** @param {string} word @returns {string|null} */
export const helpIcon = word => MARKUP.get(word) ?? null
