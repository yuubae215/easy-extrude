/**
 * InputWordsCensus — no screen string tells a phone to press a key (Issue #490).
 *
 * `src/view/InputWords.js` holds every sentence that names a gesture, with a
 * wording per input. This asks the rest of `src/`: a string that names a key, a
 * hover or a scroll wheel must be in that table, or be declared here as text only
 * a mouse-and-keyboard user meets.
 *
 * What it does not see: a bare "click" (fine on a button), and a sentence whose
 * touch wording is present but wrong about what the finger does — the e2e lane
 * `e2e/touch-guidance-phone.spec.js` drives a few of those.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { collectSources, readFileSync, relPath } from './census/sources.js'
import { assertDeclarationsExist } from './census/partition.js'
import { userFacingSource } from './census/uiText.js'
import { INPUT_WORDS, inputWords } from './view/InputWords.js'
import { getInfoText, getTouchInfoText } from './utils/infoBarText.js'

/** Names a key, a hover or a wheel. (`'Escape'` as an event key has no space after it.) */
const NAMES_A_KEY = /\b(Shift|Ctrl|Alt)\s?\+\s?\w|\bEsc\b|\bESC\b|\bPress (Enter|Tab|Esc|[A-Z])\b|\bEnter (to|confirm|\/)|\bhover to\b|\bScroll to\b|\bAlt:/

/** Text that only a mouse-and-keyboard user meets. `has` must still be in the file. */
const KEYBOARD_ONLY = [
  { file: 'src/view/InputWords.js', has: 'INPUT_WORDS', any: true, why: 'the table itself — each row carries the touch wording' },
  { file: 'src/utils/infoBarText.js', has: 'getTouchInfoText', any: true, why: 'keyboard hints; InfoBar draws getTouchInfoText on touch' },
  { file: 'src/view/TourMath.js', has: 'TOUR', any: true, why: 'each step and detour carries its own touch wording; TourMath.test.js asks that it names no key' },
  { file: 'src/view/HelpTopics.js', has: 'HELP_TOPICS', any: true, why: 'each step is worded per input; HelpCensus.test.js asks that the touch wording names no key' },
  { file: 'src/view/HelpTopicsJa.js', has: 'HELP_TOPICS', any: true, why: 'each step is worded per input; HelpCensus.test.js asks that the touch wording names no key' },
  { file: 'src/components/AddMenu/AddMenu.jsx', has: "hint: 'Shift+A'", why: 'drawn only under hasFinePointer()' },
  { file: 'src/components/Onboarding/EmptyScenePrompt.jsx', has: 'Shift+A lists everything', why: 'drawn only under hasFinePointer()' },
  { file: 'src/controller/handler/ContextMenuHandler.js', has: "shortcut: 'Shift+D'", why: 'ContextMenu draws shortcuts only under hasFinePointer()' },
  { file: 'src/view/HeaderEntrances.js', has: "shortcut: 'Ctrl+E'", why: 'the shortcut column of a menu row, not an instruction' },
  { file: 'src/view/HeaderEntrances.js', has: "shortcut: 'Ctrl+S'", why: 'the shortcut column of a menu row, not an instruction' },
  { file: 'src/view/HeaderEntrances.js', has: "shortcut: 'Ctrl+O'", why: 'the shortcut column of a menu row, not an instruction' },
  { file: 'src/view/HeaderEntrances.js', has: "shortcut: 'Ctrl+I'", why: 'the shortcut column of a menu row, not an instruction' },
  { file: 'src/controller/handler/GrabOperationHandler.js', has: "'Scroll to change'", why: 'shown while Ctrl is held' },
  { file: 'src/controller/handler/GrabOperationHandler.js', has: "'Esc to cancel'", why: 'pivot pick — entered by the V key' },
  { file: 'src/controller/handler/RotationHandler.js', has: "'Scroll to change'", why: 'shown while Ctrl is held' },
  { file: 'src/controller/place/PlaceToolController.js', has: 'Enter / RMB = done', why: 'the branch for a mouse; touch draws a line by one drag' },
]

const declared = (file, text) => KEYBOARD_ONLY.some(d => d.file === file && (d.any || text.includes(d.has)))

test('a string that names a key is in InputWords, or declared keyboard-only', () => {
  const found = []
  for (const abs of collectSources()) {
    const file = relPath(abs)
    userFacingSource(readFileSync(abs, 'utf8')).split('\n').forEach((text, i) => {
      if (NAMES_A_KEY.test(text) && !declared(file, text)) found.push(`${file}:${i + 1}  ${text.trim()}`)
    })
  }
  assert.deepEqual(found, [], 'a phone has no such key — add a row to src/view/InputWords.js')
})

test('every declaration still points at something', () => {
  const sources = new Map(collectSources().map(abs => [relPath(abs), readFileSync(abs, 'utf8')]))
  assertDeclarationsExist({
    what: 'keyboard-only text',
    declarations: KEYBOARD_ONLY.map(d => ({ key: `${d.file}::${d.has}`, why: d.why })),
    exists: key => { const [file, has] = key.split('::'); return !!sources.get(file)?.includes(has) },
    onStale: 'the text is gone — delete its row',
  })
})

test('every row has both wordings, and the touch one names no key', () => {
  for (const [key, row] of Object.entries(INPUT_WORDS)) {
    assert.ok(row.fine.trim() && row.coarse.trim(), `${key}: a wording is empty`)
    assert.doesNotMatch(row.coarse, NAMES_A_KEY, key)
    assert.doesNotMatch(row.coarse, /\bclick\b/i, key)
    assert.equal(inputWords(key, true), row.fine)
    assert.equal(inputWords(key, false), row.coarse)
  }
  assert.throws(() => inputWords('NOPE', true), /undeclared key/)
  assert.throws(() => inputWords('toString', true), /undeclared key/)
})

test('the touch hints: what the finger can do, nothing while an operation runs', () => {
  const at = facts => getTouchInfoText({ mode: 'object', selected: false, exitRow: false, ...facts })
  assert.deepEqual(at({}).map(h => h[0]), ['Tap', 'Drag', '2 fingers'])
  assert.deepEqual(at({ selected: true })[0], ['Hold it', 'Menu'])
  assert.deepEqual(at({ mode: 'edit' }), [['Back', 'Done editing']])
  assert.deepEqual(at({ selected: true, exitRow: true }), [])
  assert.ok(getInfoText('object').some(h => h[0] === 'Shift+A'), 'the keyboard hints name keys')
})
