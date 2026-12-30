/**
 * HelpCensus — the help says what is on the screen, and everything on the screen has help (ADR-249 D4).
 *
 * Both ways: a menu row, a tool button or a panel form nobody explains fails here, and so does a
 * word the help puts in [brackets] that is no longer on the screen.
 *
 * What it does not see: a step whose words exist but whose order is wrong. The e2e lane
 * `e2e/help-phone.spec.js` follows a few of them.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, repoPath } from './census/sources.js'
import { assertCoversPopulation, assertDeclarationsExist } from './census/partition.js'
import { HELP_TOPICS, HELP_GROUPS, HELP_PLACE, helpFor, stepPieces } from './view/HelpTopics.js'
import { HELP_SEARCH_WORDS } from './view/HelpSearchWords.js'
import { OVERFLOW_VERBS, menuFor, SURFACE_TOGGLES } from './view/HeaderEntrances.js'
import { SCENE_FORMS } from './view/NavigatorSides.js'
import { PROPERTIES_GROUPS } from './view/PropertiesGroups.js'
import { PLACE_TOOLS } from './controller/place/PlaceToolController.js'

const devices = [false, true].flatMap(touch => [false, true].map(narrow => ({ touch, narrow })))
const source = file => readFileSync(repoPath(file), 'utf8')
/** The words after `label:` in a file, up to where a name is filled in. */
const labelsIn = (file) => [
  ...[...source(file).matchAll(/(?:along|around|only)\('\w+',\s*[\w.]+,\s*'([^']+)'\)/g)].map(m => m[1]),
  ...[...source(file).matchAll(/label: (?:\w+ \? '([^']+)' : )?['`]([^'`$]+?)(?: "?\$|['`])/g)].flatMap(m => [m[1], m[2]]).filter(Boolean).map(s => s.trim())]

/** Every operation somebody may look for, read from where the screen reads it. */
const OPERATIONS = new Set([
  ...OVERFLOW_VERBS.flatMap(v => menuFor(v).items.map(i => i.label)),
  ...Object.values(SURFACE_TOGGLES).map(t => t.label), ...Object.values(SCENE_FORMS).map(f => f.label),
  ...PROPERTIES_GROUPS.map(g => g.label), ...PLACE_TOOLS.map(t => t.label),
  ...labelsIn('src/components/AddMenu/AddMenu.jsx'), ...labelsIn('src/controller/UIStateManager.js'),
  ...labelsIn('src/controller/handler/ContextMenuHandler.js'),
])

/** On the screen, but not an operation with a row in the tables above: word → where it is written. */
const ALSO_ON_SCREEN = [
  { word: 'Start', file: 'src/view/HeaderEntrances.js' },
  { word: 'Save', file: 'src/view/HeaderEntrances.js' },
  { word: 'Open', file: 'src/view/HeaderEntrances.js' },
  { word: 'Context', file: 'src/view/HeaderEntrances.js' },
  { word: 'More', file: 'src/components/Header/HeaderMenus.jsx' },
  { word: 'Scene', file: 'src/components/Header/Header.jsx' },
  { word: 'Undo', file: 'src/components/Header/Header.jsx' },
  { word: 'Redo', file: 'src/components/Header/Header.jsx' },
  { word: 'Properties', file: 'src/view/Glossary.js' },
  { word: '+ Add', file: 'src/view/InputWords.js' },
  { word: 'PERSP', file: 'src/components/ProjectionToggle/ProjectionToggle.jsx' },
  { word: 'Robot', file: 'src/components/AddMenu/AddMenu.jsx' },
  { word: 'Assets', file: 'src/components/AddMenu/AddMenu.jsx' },
  { word: 'Place', file: 'src/components/AddMenu/AddMenu.jsx' },
  { word: '+ a new hub', file: 'src/components/Outliner/FlowView.jsx' },
  { word: '+ a new person', file: 'src/components/Outliner/FlowView.jsx' },
  { word: 'Add this move', file: 'src/components/Outliner/FlowView.jsx' },
  { word: 'Remove', file: 'src/components/Outliner/FlowView.jsx' },
  { word: 'Flow node', file: 'src/components/NPanel/declarations/WorkDeclarations.jsx' },
  { word: 'Grasp candidates…', file: 'src/components/NPanel/EntityChecks.jsx' },
  { word: 'Decide', file: 'src/view/Glossary.js' },
]
/** Commands of the undo list, not things on the screen. */
const NOT_AN_OPERATION = [
  { key: 'Unfasten frame', why: 'a name in the undo list, in ContextMenuHandler.js' },
  { key: 'Unmount from frame', why: 'a name in the undo list, in ContextMenuHandler.js' },
]

const piecesOf = (kind) => new Set(HELP_TOPICS.flatMap(t => devices.flatMap(f => t.steps(f))).flatMap(stepPieces).filter(p => p.kind === kind).map(p => p.text))

test('every operation on the screen is explained by some help row', () => {
  assert.ok(OPERATIONS.size > 60, `the operations are read from the screen's own tables (${OPERATIONS.size})`)
  const said = piecesOf('label')
  assertCoversPopulation({
    what: 'operations on the screen', population: [...OPERATIONS], declared: [...said].filter(w => OPERATIONS.has(w)), excluded: NOT_AN_OPERATION,
    howDerived: "the header's menus, the Add menu, the tool row, an object's menu, the panel's forms and groups",
    onNew: 'name it in [brackets] in the row of src/view/HelpTopics.js whose wish it serves, or add a wish',
  })
})

test('every word the help puts in brackets is on the screen', () => {
  assertDeclarationsExist({
    what: 'words that are on the screen outside those tables', declarations: ALSO_ON_SCREEN.map(r => ({ key: `${r.file}::${r.word}`, why: "a panel or a button outside the tables" })),
    exists: key => { const [file, word] = key.split('::'); return source(file).includes(word) }, onStale: 'the word is gone from the screen — change the help row, then delete this one',
  })
  const said = piecesOf('label'), also = new Set(ALSO_ON_SCREEN.map(r => r.word))
  assert.deepEqual([...said].filter(w => !OPERATIONS.has(w) && !also.has(w)), [], 'these are not on the screen any more')
  assert.deepEqual([...also].filter(w => !said.has(w)), [], 'nothing says these — delete the row')
})

test('a finger is never told of a key, and a mouse is told of one the app listens to', () => {
  for (const t of HELP_TOPICS) for (const f of devices.filter(f => f.touch)) {
    for (const s of t.steps(f)) assert.ok(!stepPieces(s).some(p => p.kind === 'key') && !/\bclick|mouse\b(?!\.)/i.test(s), `${t.id}: ${s}`)
  }
  const keys = source('docs/EVENTS.md')
  for (const key of piecesOf('key')) assert.ok(key.split('+').length > 1 ? keys.includes(`\`${key}\``) : keys.includes(`\`${key}\``) || key === 'Esc', `<${key}> is not in docs/EVENTS.md`)
})

test('each row has a group, search words, and a way to go that exists', () => {
  const ids = HELP_TOPICS.map(t => t.id)
  assert.equal(new Set(ids).size, ids.length)
  assert.deepEqual(Object.keys(HELP_SEARCH_WORDS).sort(), [...ids].sort())
  assert.deepEqual([...new Set(HELP_TOPICS.map(t => t.group))], [...HELP_GROUPS], 'rows stand in the order of their groups')
  const callbacks = new Set(OVERFLOW_VERBS.flatMap(v => menuFor(v).items.map(i => i.callback)))
  for (const { id, go } of HELP_TOPICS) if (go) assert.ok(go.place ? Object.values(HELP_PLACE).includes(go.place) : callbacks.has(go.callback), id)
})

test('a row is found by what one would say, in either language', () => {
  const found = (typed) => helpFor(typed, { touch: true, narrow: true }).map(t => t.id)
  for (const [typed, id] of [
    ['保存したい', 'save'], ['スイムレーンを跨ぐ', 'flow-next'], ['CADで開きたい', 'to-cad'], ['元に戻す', 'delete'], ['距離を測りたい', 'measure'], ['人を追加', 'add-person'],
    ['move a thing', 'move'], ['STEP', 'from-cad'], ['ｓｔｅｐ', 'to-cad'],
  ]) assert.ok(found(typed).slice(0, 2).includes(id), `${typed}: ${found(typed)}`)
  assert.equal(found('').length, HELP_TOPICS.length)
  assert.deepEqual(found('zzz'), [])
})
