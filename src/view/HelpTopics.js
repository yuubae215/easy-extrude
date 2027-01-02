/**
 * HelpTopics — how to do what one wants to do (ADR-249).
 *
 * Looked up by the wish, not by the name of the button: whoever forgot where a thing is
 * does not know what it is called either. One row is one wish and the few presses it takes.
 *
 * In a step, `[Save]` is a word on the screen and `<G>` a key. `src/HelpCensus.test.js` asks
 * both ways: a `[word]` here has to be on the screen, and a menu row, a tool button or a panel
 * form nobody explains here fails — an operation cannot be added without its help. A step for
 * a finger names no key.
 *
 * Pure: no React, no DOM. The words a person may type to find a row, in either language, are
 * in `HelpSearchWords.js`.
 */
import { HELP_SEARCH_WORDS } from './HelpSearchWords.js'
import { glossary, TERM } from './Glossary.js'
import { HELP_GO_JA, HELP_GROUPS_JA, HELP_PAGE_JA, HELP_SAYS_JA, HELP_TOPICS_JA } from './HelpTopicsJa.js'

/** Where a row can take the person (`AppController._goTo`). */
export const HELP_PLACE = Object.freeze({ LIST: 'list', GRAPH: 'graph', FLOW: 'flow', ADD: 'add', PROPERTIES: 'properties' })

/**
 * @typedef {{touch: boolean, narrow: boolean}} HelpFacts
 *   touch = no mouse and keyboard; narrow = the header's menus are behind More
 * @typedef {{id: string, group: string, want: string, steps: (f: HelpFacts) => string[],
 *   go?: {place: string, label: string}|{callback: string, label: string}}} HelpTopic
 */

const more = (/** @type {HelpFacts} */ f, /** @type {string} */ path) => (f.narrow ? `[More] → ${path}` : path)
const add = (/** @type {HelpFacts} */ f, /** @type {string} */ what) => `Press ${f.touch ? '[Add]' : '<Shift+A> over the 3D view'} and choose ${what}.`
const list = (/** @type {HelpFacts} */ f) => (f.narrow ? 'Press [Scene] at the top left' : 'Look at the panel on the left')
const properties = (/** @type {HelpFacts} */ f) => `Select it, then open [Properties]${f.touch ? '' : ' or press <N>'}`
const menu = (/** @type {HelpFacts} */ f) => (f.touch ? 'Tap it, then hold a finger on it' : 'Right-click it')
const finish = (/** @type {HelpFacts} */ f) => (f.touch ? '[Confirm] keeps it, [Cancel] puts it back.' : '<Enter> keeps it, <Esc> puts it back.')
const flow = (/** @type {HelpFacts} */ f) => `${list(f)} and choose [Flow].`

export const HELP_GROUPS = Object.freeze(['Start', 'Files', 'Look around', 'Add', 'Move and shape', 'Put together', 'What moves where', 'Check', 'Requirements'])

const GO_FLOW = Object.freeze({ place: HELP_PLACE.FLOW, label: 'Open Flow' })
const GO_ADD = Object.freeze({ place: HELP_PLACE.ADD, label: 'Open Add' })
const GO_PROPERTIES = Object.freeze({ place: HELP_PLACE.PROPERTIES, label: 'Open Properties' })

/** A thing leaves what stands on it where it is, unless asked (ADR-170 S6). */
const BRING_ALONG = 'What stands on it stays. Press [Take them along], or tick [A move takes along what stands on it] in [Properties].'

/** @type {ReadonlyArray<HelpTopic>} */
export const HELP_TOPICS = Object.freeze([
  { id: 'start', group: 'Start', want: 'Start a new cell',
    steps: f => [`${more(f, '[Start]')} → [From a layout template]: pick the closest one, then move things.`, `To start from who needs what instead: [From a requirements template (New Project)].`],
    go: { callback: 'onOpenHome', label: 'Choose a layout' } },
  { id: 'learn', group: 'Start', want: 'Practise the basics',
    steps: f => [`${more(f, '[Start]')} → [Quest tour]: add, move and shape a box. In a scene with a robot, ask whether it reaches the box.`, '[Guided story (tutorial)] shows how requirements and conflicts work.'],
    go: { callback: 'onTourRestart', label: 'Start the tour' } },

  { id: 'save', group: 'Files', want: 'Save, and go on later',
    steps: f => [`${more(f, '[Save]')} → [Save project]${f.touch ? '' : ', or <Ctrl+S>'}. Everything is in this one file.`, `Later: ${more(f, '[Open]')} → [Open project].`],
    go: { callback: 'onExportCtxJson', label: 'Save now' } },
  { id: 'reuse', group: 'Files', want: 'Use these shapes in another project',
    steps: f => [`${more(f, '[Save]')} → [Export model only].`, `In the other project: ${more(f, '[Open]')} → [Import a model].`],
    go: { callback: 'onExportJson', label: 'Export now' } },
  { id: 'to-cad', group: 'Files', want: 'Give the layout to someone who uses CAD',
    steps: f => [`${more(f, '[Save]')} → [Export as STEP].`, 'Boxes go out as solids, a shape that came in as STEP goes out as it was, and a robot as plain cylinders.'],
    go: { callback: 'onExportStep', label: 'Export now' } },
  { id: 'from-cad', group: 'Files', want: 'Bring in a part from CAD',
    steps: f => [`${more(f, '[Open]')} → [Import STEP], and choose the file.`, 'A shape read from triangles, such as STL, cannot go out as STEP later. Ask for the STEP file.'],
    go: { callback: 'onStepImportStart', label: 'Choose a file' } },
  { id: 'flow-file', group: 'Files', want: 'Give someone the flow as a diagram',
    steps: f => [`${more(f, '[Save]')} → [Export the flow].`, 'The file opens at bpmn.io. What is changed there does not come back here.'],
    go: { callback: 'onExportFlow', label: 'Export now' } },
  { id: 'server', group: 'Files', want: 'Keep a scene on the server',
    steps: f => [`${more(f, '[Save]')} → [Scene to server], and ${more(f, '[Open]')} → [Scene from server].`, 'Only when the app runs with its server. [Nodes] is there then too, on a wide screen.'] },

  { id: 'view', group: 'Look around', want: 'Turn, move and zoom the view',
    steps: f => (f.touch
      ? ['Drag with one finger to turn. Pinch to zoom, and drag with two fingers to move.', 'Double-tap a thing to bring it to the middle.']
      : ['Drag with the right button to turn, and use the wheel to zoom.', '<F> brings what is selected to the middle.']) },
  { id: 'from-above', group: 'Look around', want: 'Look straight from above or from the side',
    steps: () => ['Press a ball of the axis mark at the top right: Z is from above.', '[PERSP] under it changes to a view without perspective.'] },
  { id: 'find', group: 'Look around', want: 'Find a thing, or see what stands on what',
    steps: f => [`${list(f)}: [List] is every thing by name.`, '[Graph] shows what holds what.'], go: { place: HELP_PLACE.GRAPH, label: 'Open Graph' } },
  { id: 'hide', group: 'Look around', want: 'Hide a thing for a while',
    steps: f => [`${menu(f)} and choose [Hide].`, `To see it again: ${list(f)}, and press the eye in its row, or [Show] in its menu.`], go: { place: HELP_PLACE.LIST, label: 'Open List' } },

  { id: 'add-box', group: 'Add', want: 'Add a box', steps: f => [add(f, '[Box]'), '[+ Add] in the panel on the left opens the same menu.'], go: GO_ADD },
  { id: 'add-robot', group: 'Add', want: 'Add a robot',
    steps: f => [add(f, 'its model under [Robot]'), 'The model can be changed later in [Properties].'], go: GO_ADD },
  { id: 'add-asset', group: 'Add', want: 'Add a conveyor or a robot stand',
    steps: f => [add(f, 'one under [Assets]'), 'Set its sizes in [Properties].'], go: GO_ADD },
  { id: 'add-sketch', group: 'Add', want: 'Draw a shape and pull it up',
    steps: f => [add(f, '[Sketch]'), 'Drag a rectangle on the ground.', f.touch ? 'Press [Extrude], drag for the height, then [Confirm].' : '<Enter>, drag or type the height, then <Enter> again.'], go: GO_ADD },
  { id: 'add-place', group: 'Add', want: 'Mark a passage, a fence or an area on the ground',
    steps: f => [add(f, 'one under [Place]'), '[Route] is where things or people pass, [Boundary] a line not to cross, [Zone] an area, [Hub] where things change hands or paths meet, [Anchor] a point others are placed from.', f.touch ? 'Draw it, then press [Done].' : 'Draw it, then press <Esc>.'], go: GO_ADD },
  { id: 'add-person', group: 'Add', want: 'Add a person',
    steps: f => [add(f, '[Person]'), 'A person has a lane in [Flow], and is whose left and right can be meant.'], go: GO_ADD },
  { id: 'add-camera', group: 'Add', want: 'Add a camera, and ask what it sees',
    steps: f => [add(f, '[Camera]'), 'Select the part it has to see: [Checks] in [Properties] answers.'], go: GO_ADD },

  { id: 'move', group: 'Move and shape', want: 'Move a thing',
    steps: f => (f.touch
      ? ['Tap it, press [Grab], and drag.', '[Along X], [Along Y] and [Along Z] keep it on one line. [Snap] lays its face against another; press it for [No snap].', finish(f), BRING_ALONG]
      : ['Drag it, or press <G> and move the mouse.', '<X>, <Y> or <Z> keeps it on one line. Then a number is the distance in mm.', finish(f), BRING_ALONG]) },
  { id: 'exact', group: 'Move and shape', want: 'Put a thing at an exact place, or give it an exact size',
    steps: f => [`${properties(f)}.`, 'Type the numbers under [Shape & position].'], go: GO_PROPERTIES },
  { id: 'stack', group: 'Move and shape', want: 'Stop things from landing on top of others',
    steps: f => (f.touch ? ['Press [Stack] before you grab: it says [No stack]. Press again to have it back.'] : ['Press <S> while you move it.']) },
  { id: 'turn', group: 'Move and shape', want: 'Turn a thing',
    steps: f => (f.touch
      ? ['Tap it, press [Rotate], and drag.', '[Turn X], [Turn Y] and [Turn Z] choose the axis.', finish(f)]
      : ['Select it, press <R>, then <X>, <Y> or <Z>. A number is the angle.', finish(f)]) },
  { id: 'pull', group: 'Move and shape', want: 'Change the shape of a box',
    steps: f => (f.touch
      ? ['Tap it, press [Edit], and drag a face.', '[Vertex], [Edge] and [Face] choose what you select. [Back] ends it.']
      : ['Select it and press <Tab>. Select a face, then <E> to pull it out.', '<1> <2> <3> choose corners, edges or faces. <Tab> ends it.']) },
  { id: 'copy', group: 'Move and shape', want: 'Make a copy',
    steps: f => [`${menu(f)} and choose [Duplicate]${f.touch ? '' : ', or press <Shift+D>'}. The copy moves with you until you put it down.`] },
  { id: 'rename', group: 'Move and shape', want: 'Change a name',
    steps: f => [`${menu(f)} and choose [Rename]${f.touch ? '' : ', or press <F2>'}.`, 'A robot is named after its model.'] },
  { id: 'delete', group: 'Move and shape', want: 'Delete a thing, or take back a mistake',
    steps: f => (f.touch ? ['Tap it and press [Delete].', '[Undo] at the top takes back the last step, and [Redo] does it again.'] : ['Select it and press <X>.', '<Ctrl+Z> takes back the last step, and <Ctrl+Y> does it again.']) },
  { id: 'measure', group: 'Move and shape', want: 'Measure a distance or a diameter',
    steps: f => [add(f, '[Measure Line]'), 'Press two corners, edges or faces. A round edge gives its diameter.', f.touch ? '[Keep] saves it in the scene, [Done] ends it.' : '<Enter> saves it in the scene, <Esc> ends it.'], go: GO_ADD },
  { id: 'several', group: 'Move and shape', want: 'Select several things at once',
    steps: f => (f.touch ? ['Things that are fixed together: hold a finger on one, then [Select assembly].', 'Selecting any others together needs a mouse.'] : ['Drag a frame around them, from an empty place.', 'Things that are fixed together: right-click one, then [Select assembly].']) },

  { id: 'link', group: 'Put together', want: 'Make two things move together, or say how they relate',
    steps: f => [`${menu(f)} and choose [Link to…]. Then press the other one and choose how.`, 'A passage or an area: [Mount on frame].'] },
  { id: 'unlink', group: 'Put together', want: 'Take things apart again',
    steps: f => [`${menu(f)}. What holds it is listed: [Unfasten from], [Unmount from] or [Disconnect].`, '[Relations] in [Properties] lists them too.'] },
  { id: 'frame', group: 'Put together', want: 'Mark a point on a thing, such as where to grip',
    steps: f => [`${menu(f)} and choose [Add interface frame].`, `To put it where you press: with the thing selected, ${f.touch ? '[Add]' : '<Shift+A>'} and [Coordinate Frame].${f.touch ? ' With a frame selected, [+ Frame] adds one under it.' : ''}`, 'To hang it from something else: [Change parent…] in its menu.'] },

  { id: 'flow-say', group: 'What moves where', want: 'Say what a robot or a person moves, from where to where',
    steps: f => [flow(f), 'Choose who, from and to, then [Add this move].', 'Someone new: choose [+ a new person] as who.'], go: GO_FLOW },
  { id: 'flow-next', group: 'What moves where', want: 'Hand things on to the next robot or person',
    steps: f => [flow(f), 'Press the place where the first one puts them.', 'Choose who takes from it next, and where to. Then [Add this move].', 'There has to be a place in between. From hand to hand cannot be said.'], go: GO_FLOW },
  { id: 'flow-hub', group: 'What moves where', want: 'Say where things change hands when nothing stands there yet',
    steps: f => [flow(f), 'Choose [+ a new hub] as from or to, then [Add this move].', 'Move the hub in the 3D view to where it is.', 'A place in the flow is where things change hands, or where they start or end.'], go: GO_FLOW },
  { id: 'flow-steps', group: 'What moves where', want: 'Say what happens on the way, or remove a move',
    steps: f => [flow(f), 'Press the box between two places.', 'Add an inspection or a process, or press [Remove].'], go: GO_FLOW },
  { id: 'flow-node', group: 'What moves where', want: 'Say that something is a pallet, a conveyor or a machine',
    steps: f => [`${properties(f)}.`, 'Open [Declarations] and find [Flow node].'], go: GO_PROPERTIES },

  { id: 'tray-measured', group: 'Check', want: 'Check with the tray as it was measured',
    steps: f => [`${properties(f)}.`, 'Press [Enter measured sizes and stops].', 'Choose a size. The picture shows where 1, 2 and 3 are measured, and so does the tray in the 3D view. Leave empty what nobody measured.', 'On the second picture, press the sides it is pushed against. They stay, and its middle moves.'], go: GO_PROPERTIES },
  { id: 'draw-range', group: 'Check', want: 'Find where a thing may stand',
    steps: f => [`${properties(f)}.`, 'Press [Draw where it may stand].', 'Drag a rectangle for its middle. Pull an arrow to give what it stands on a range of heights.', 'Green: every answer is yes there. Press a mark to try it. [Shrink to where all say yes] makes the range smaller.'], go: GO_PROPERTIES },
  { id: 'grasp', group: 'Check', want: 'Ask whether the robot can pick a part up',
    steps: () => ['Select the robot.', 'Press [Grasp candidates…] under [Checks] in [Properties].'], go: GO_PROPERTIES },
  { id: 'gap', group: 'Check', want: 'Ask whether two things stand far enough apart',
    steps: () => ['Select one of them.', 'Under [Checks] in [Properties], choose the other one below [How much room is there to another box?].', 'Type how many mm there have to be.'], go: GO_PROPERTIES },
  { id: 'checks', group: 'Check', want: 'See what does not pass',
    steps: () => ['[Checks] in [Properties] has the answers for what is selected.', '[Unresolved] at the top right counts conflicts, changes to decide and questions to answer. Press it to see them, and press a line to go there.'], go: GO_PROPERTIES },

  { id: 'require', group: 'Requirements', want: 'Write down what the cell has to do',
    steps: f => [`${more(f, '[Start]')} → [Guided intake (wizard)] asks one question at a time.`, `[Collect the criteria (end users)] asks each person when they would be content.`] },
  { id: 'conflict', group: 'Requirements', want: 'Decide between requirements that disagree',
    steps: f => [`${more(f, '[Context]')} → [Resolve conflicts].`, 'Look at who wants what, choose a value and press [Decide].'],
    go: { callback: 'onContextNegotiate', label: `Open ${glossary(TERM.RESOLVE_CONFLICTS).label}` } },
  { id: 'approvals', group: 'Requirements', want: 'See who approved what, when, and on what condition',
    steps: f => [`${more(f, '[Context]')} → [Resolve conflicts], then [Floor]. [Approvals on record] is at the end.`, 'One more person approves the same value: [Add an approval].', 'An approval from before dates were kept is listed with no date.'],
    go: { callback: 'onContextNegotiate', label: `Open ${glossary(TERM.RESOLVE_CONFLICTS).label}` } },
  { id: 'ranges', group: 'Requirements', want: 'See or change what is still open, in 3D',
    steps: f => [`${more(f, '[Context]')} → [Undecided ranges] shows them.`, '[Adjust ranges in 3D] lets you drag them.'],
    go: { callback: 'onContextRegionGhost', label: 'Show them' } },
  { id: 'results', group: 'Requirements', want: 'Keep how a project turned out, and compare it with others',
    steps: f => [`${more(f, '[Context]')} → [Resolve conflicts], then [Record result]. Enter what you know and press [Save this result].`, 'When the cell runs, open the project again and record it once more with [After running].', `All of them: ${more(f, '[Start]')} → [From a layout template], then [Results] at the top.`, 'Earlier projects whose people cared about the same: fill in D, Q, C and S in [Record result], then press [Show].'],
    go: { callback: 'onContextNegotiate', label: `Open ${glossary(TERM.RESOLVE_CONFLICTS).label}` } },
  { id: 'equipment', group: 'Requirements', want: 'Keep the numbers of a hand, an arm or a camera in one place, for every project',
    steps: f => [`${more(f, '[Start]')} → [From a layout template], then [Equipment] at the top. Or select the arm, the hand or the camera: [Declarations] in [Properties] has [Equipment list…].`, 'Under [In this project], [Put its numbers in the list…] keeps what this project has, and [Choose from the list…] takes what the list has.', 'To change the hand: press it in the 3D view, or Hand under the robot in the list of things. In [Choose from the list…] press a model to see what changes, then [Use this hand]. Its length and opening become those of the product.', 'A number was wrong: open the model, press [New version…] and put it right. No project changes by itself.', 'A project with an older version says so. [See what differs] shows what differs, and [Take these numbers] takes it.'],
    go: { callback: 'onShowEquipment', label: 'Open the equipment list' } },
])

/** The languages the help is read in (ADR-253). The rest of the screen is in English (ADR-161). */
export const HELP_LANG = Object.freeze({ JA: 'ja', EN: 'en' })

/** The page's own words; the last ones are for the page on GitHub (`scripts/gen-help.mjs`). */
export const HELP_PAGE = Object.freeze({
  title: 'What do you want to do?', close: 'Close the help', search: 'Search the help', hint: 'Search, in English or Japanese', none: 'Nothing here says that. Try one shorter word, or ', all: 'see everything',
  file: 'How do I …?', app: 'app', intro: ['The same help is in the ', ': press [Help] at the top (on a phone, [More] → [Help]), or <?>. There you can search it, in English or Japanese, and a button takes you to the place.'], mouse: 'With a mouse', phone: 'On a phone',
})

/**
 * The help in one language: a row, a group, a drawing's words, the page's own.
 * @param {string} lang one of `HELP_LANG`
 */
export function helpIn(lang) {
  const ja = lang === HELP_LANG.JA
  const from = (/** @type {Readonly<Record<string, string>>} */ table) => (/** @type {string} */ said) => {
    if (!ja) return said
    if (!table[said]) throw new Error(`[HelpTopics] "${said}" が HelpTopicsJa.js に無い`)
    return table[said]
  }
  return {
    page: ja ? HELP_PAGE_JA : HELP_PAGE,
    row: (/** @type {HelpTopic} */ t) => (ja ? HELP_TOPICS_JA[t.id] : t),
    group: from(HELP_GROUPS_JA), go: from(HELP_GO_JA), says: from(HELP_SAYS_JA),
  }
}

/** The language to begin with: what was chosen before, else the device's. @param {string|null} chosen @param {string|undefined} device */
export const firstHelpLang = (chosen, device) => (
  Object.values(HELP_LANG).find(l => l === chosen) ?? (device?.toLowerCase().startsWith('ja') ? HELP_LANG.JA : HELP_LANG.EN))

/** One step in pieces: words, words on the screen, keys. @returns {{kind: 'text'|'label'|'key', text: string}[]} */
export function stepPieces(/** @type {string} */ step) {
  return step.split(/(\[[^\]]+\]|<[^>]+>)/).filter(Boolean).map(s => (
    s[0] === '[' ? { kind: 'label', text: s.slice(1, -1) } : s[0] === '<' ? { kind: 'key', text: s.slice(1, -1) } : { kind: 'text', text: s }))
}

const plain = (/** @type {string} */ s) => s.normalize('NFKC').toLowerCase()

/**
 * The rows that answer what was typed, in either language, the best one first. A row answers
 * when each typed word is in it, or when one of its search words is in what was typed (Japanese
 * has no spaces). Nothing typed = every row, in the order of the groups.
 * @param {string} typed
 * @param {HelpFacts} facts
 * @returns {readonly HelpTopic[]}
 */
export function helpFor(typed, facts) {
  const said = plain(typed).trim()
  if (!said) return HELP_TOPICS
  const words = said.split(/\s+/), each = (/** @type {string} */ text) => words.every(w => text.includes(w))
  const score = (/** @type {HelpTopic} */ t) => {
    const find = HELP_SEARCH_WORDS[/** @type {keyof typeof HELP_SEARCH_WORDS} */ (t.id)].map(plain), want = plain(t.want), ja = HELP_TOPICS_JA[t.id]
    const heard = find.filter(w => said.includes(w)).reduce((n, w) => n + w.length, 0)
    return heard + (each(`${want}\n${find.join('\n')}`) ? 20 : each([want, ...t.steps(facts), ja.want, ...ja.steps(facts)].map(plain).join('\n')) ? 5 : 0)
  }
  return HELP_TOPICS.map(t => ({ t, n: score(t) })).filter(r => r.n > 0).sort((a, b) => b.n - a.n).map(r => r.t)
}
