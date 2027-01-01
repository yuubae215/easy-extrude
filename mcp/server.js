/**
 * The tools an AI is given (ADR-263): read a cell, try values, look for values that do, and leave
 * sets of values for a person. There is no tool that decides, approves or changes a file.
 */
import { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import { keepValues, sameValues, setLabel } from '../src/context/ValueSets.js'
import { validateContext } from '../src/context/ContextValidator.js'
import { splitFile } from '../src/context/OnScreenPart.js'
import { openCell } from './cell.js'
import { equipmentOf } from './equipment.js'
import { filesIn } from './files.js'
import { RINGS } from './rings.js'

/** A client commonly gives up on a call after 60 s: the search ends before that, and says so. */
const SEARCH_FOR = 45_000

/** What marks a set as an AI's, where the app shows its note (ADR-263 D4). */
export const BY_AN_AI = 'AI: '

export const HOW_TO_WORK = `easy-extrude lays out a robot work cell. Its values (distances, heights, speeds) hang together: one that helps an answer can spoil another. These tools ask every requirement and check at once, with the same functions as the app.

Work in this order.
1. read_cell. Before you try anything, say which answers must become yes and which values may not move. Ask the person when that is not clear.
2. try_values with values of your own, or find_values for the fewest changes that make every answer yes.
3. keep_values for the sets worth comparing, each with a note that says what it is good for and what it gives up. It writes a copy beside the file; the person opens it in the app and sees the sets side by side.
4. When another hand may be the answer, go from close up to far off. try_equipment puts every hand of the list into the cell in turn and says how far out from the part everything is a yes: ${RINGS.join(', ')}. One that says "no" at "${RINGS[0]}" is not helped by moving anything else: leave it. For the ones that come farthest, call find_values with equipment, one at a time. keep_values with equipment writes one copy for each hand. Cameras go the same way, after the hand: try_equipment with kind camera, and with equipment naming the hand that was found. A camera that stops at the camera may still do at another distance: wouldDo says which value alone does it.
5. The arm comes last. When it is still to be chosen, try_equipment with kind arm compares them, with equipment naming the hand and the camera that were found. When it is given, leave it, and move what stands around: ask the person which things may move and how far (things in read_cell), say them in move, and call find_values. Only those places are searched, and the values you name in free. Move one or two things at a time: with more the time runs out. Never widen what the person allowed. Nothing is turned, and heights stay for what stands on something.
6. Report each set: what it changes, how many answers say yes, and every "no" and "cannot tell" by name.

partsInTray says how many of the parts that lie in the tray can be taken. It is counted in no answer: every answer can say yes while most parts cannot be taken, so always report it. A requirement that gives no number with another camera says why, and is no yes. An answer marked formulaOfTheDeviceBefore was worked out for the hand the cell had, and notStated names what the list does not say of a hand, so that the cell still has the number of the one before: say both. The list states no greatest grip force and no payload, of a hand or of an arm, and nothing checks them: give the person the data sheet and tell them to compare. "cannot tell" is not yes. An answer marked provisional stands on a number nobody has measured (notMeasured in read_cell): say so. Report only numbers a tool gave you. You propose; the person decides, in the app. Do not write decisions or approvals into a file yourself.`

const file = z.string().describe('The file, as list_cells names it')
const values = z.record(z.string(), z.number()).describe('By ref, in the unit read_cell gives. A value left out stays where it starts')
const KINDS = z.enum(['hand', 'camera', 'arm'])
const equipment = z.strictObject({ hand: z.string().optional().describe('A model, as try_equipment names it, in the place of the hand the cell has'), camera: z.string().optional().describe('The same for the camera'), arm: z.string().optional().describe('The same for the arm') }).optional()
  .describe('What stands in for this question. Its own numbers (length, opening, cups) are held')
const on = z.strictObject({ hand: z.string().optional(), camera: z.string().optional(), arm: z.string().optional() }).optional().describe('The ref of the one it takes the place of: needed only when the cell has more than one')
const way = (axis) => z.tuple([z.number(), z.number()]).optional().describe(`From where to where along ${axis}, mm from where it stands now, such as [-100, 200]`)
const move = z.array(z.strictObject({ things: z.array(z.string()).min(1).describe('Refs (things in read_cell) that go together'), x: way('x'), y: way('y'), z: way('z') })).min(1).optional()
  .describe('What the person allows to be moved, and how far. Each way becomes a value, named v_move_…, 0 where it stands')
const readOnly = { readOnlyHint: true, openWorldHint: false }

/** What moving things brought with it, where something may move: what was cut off, and what keeps its room. */
const aboutPlaces = ({ places, narrowed = [], keepsRoomTo = [], touching = [] }) => (places.length ? { places, ...Object.fromEntries(Object.entries({ narrowed, keepsRoomTo, touchingNow: touching }).filter(([, l]) => l.length)) } : {})

const until = (ms) => { const end = performance.now() + ms; return () => performance.now() < end }
/** Lets a cancelled call be heard; it throws to end the work. */
const breath = (ctx) => async () => {
  await new Promise(done => setImmediate(done))
  ctx.mcpReq.signal.throwIfAborted()
}

/** @param {{dirs: string[], searchFor?: number}} with_ */
export function createServer({ dirs, searchFor = SEARCH_FOR }) {
  const files = filesIn(dirs)
  const server = new McpServer({ name: 'easy-extrude', version: '0.1.0' }, { instructions: HOW_TO_WORK })

  const devices = equipmentOf(files)

  /** The cell asked about last keeps its answers: the next question is most often about it. */
  let last = { key: '', cell: /** @type {Awaited<ReturnType<typeof openCell>>|null} */ (null) }
  async function cellOf(name, equipment = {}, on = undefined, move = []) {
    const { path, changed, source } = files.open(name), rows = devices.named(equipment), key = JSON.stringify([path, changed, rows, on, move])
    if (last.key !== key) last = { key, cell: await devices.cellWith(source(), rows, on, move) }
    return last.cell
  }

  const tool = (name, { description, input, annotations }, run) => server.registerTool(name, { description, inputSchema: z.object(input), annotations }, async (args, ctx) => {
    try {
      return { content: [{ type: /** @type {const} */ ('text'), text: JSON.stringify(await run(args, ctx)) }] }
    } catch (err) {
      const more = (err.errors ?? []).slice(0, 10)
      return { isError: true, content: [{ type: /** @type {const} */ ('text'), text: [err.message, ...more].join('\n') }] }
    }
  })

  tool('list_cells', { description: 'The requirements files that can be asked about.', input: {}, annotations: readOnly },
    () => ({ folders: files.roots, ...files.list() }))

  tool('read_cell', { description: 'The values of a cell that can be moved, every question asked of them with its answer now, and the sets of values kept before.', input: { file }, annotations: readOnly },
    async ({ file }) => (await cellOf(file)).describe())

  tool('try_values', { description: 'Every answer with these values, all at once. Nothing is written.', input: { file, values, equipment, on, move }, annotations: readOnly },
    async ({ file, values, equipment, on, move }) => { const cell = await cellOf(file, equipment, on, move); return { ...aboutPlaces(cell), ...cell.answer(values) } })

  tool('find_values', {
    description: 'Look for the fewest changes that make every answer yes. Takes up to 45 s. When there is none, it says which one requirement would have to give, and how far. Nothing is written.',
    input: { file, values: values.optional(), fixed: z.array(z.string()).optional().describe('Refs of the values that may not move'), free: z.array(z.string()).optional().describe('Only with move: refs of the values that may change besides the places. Left out: none, so that only what the person allowed is moved'), equipment, on, move }, annotations: readOnly,
  }, async ({ file, values = {}, fixed = [], free, equipment, on, move }, ctx) => {
    if (free && !move) throw new Error('free goes with move. Without move every value may change: name those that may not in fixed.')
    const cell = await cellOf(file, equipment, on, move)
    const still = move ? [...fixed, ...cell.values.filter(v => !cell.places.includes(v) && !(free ?? []).includes(v))] : fixed
    for (const ref of free ?? []) cell.whole({ [ref]: cell.whole({})[ref] })   // says so when it is no value of this cell
    return { ...aboutPlaces(cell), ...await cell.find(values, { fixed: still, goOn: until(searchFor) }, breath(ctx)) }
  })

  tool('try_equipment', {
    description: 'Put the devices of the equipment list into the cell in turn, the newest version of each, and say how far out from the part everything is a yes: part and hand first, then camera, arm, surroundings; a camera begins at the camera, an arm at the arm. Takes some seconds. Nothing is written.',
    input: { file, kind: KINDS, models: z.array(z.string()).optional().describe('Only these. Left out: all of the list'), values: values.optional(), equipment: equipment.describe('What else stands in all the while, such as the hand that was found before'), on }, annotations: readOnly,
  }, async ({ file, kind, models, values = {}, equipment, on }, ctx) => devices.tryAll(files.open(file).source(), { kind, models, values, beside: devices.named(equipment), on, goOn: until(searchFor) }, breath(ctx)))

  tool('keep_values', {
    description: 'Leave sets of values for the person to compare in the app. Writes a new copy beside the file with the sets added; the file itself and everything decided in it stay as they are. With equipment, the copy has that device, and its own numbers in the values that stand for them.',
    input: { file, sets: z.array(z.object({ values, note: z.string().trim().min(1).max(300).describe('What the set is good for, and what it gives up') })).min(1).max(8), equipment, on, move },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  }, async ({ file, sets, equipment, on, move }) => {
    const cell = await cellOf(file, equipment, on, move), { path, source } = files.open(file), rows = devices.named(equipment)
    const taken = rows.length || move ? devices.taken(source(), rows, on, BY_AN_AI, move) : null
    let copy = taken?.doc ?? source()
    const kept = sets.map(({ values, note }) => {
      const { says, values: all, answers, partsInTray } = cell.answer(values)
      if ((copy.valueSets ?? []).some(s => sameValues(s.values, all))) throw new Error(`These values are kept already: ${JSON.stringify(values)}. Nothing was written.`)
      copy = keepValues(copy, all, null, `${BY_AN_AI}${rows.length ? `${rows.map(r => r.model).join(' and ')}: ` : ''}${note}`)
      return { name: setLabel(copy.valueSets.at(-1).ref), says, notYes: answers.filter(a => a.answer !== 'yes').map(a => a.ref), ...(partsInTray ? { partsInTray } : {}) }
    })
    const { errors } = validateContext(splitFile(copy).doc)
    if (errors.length) throw Object.assign(new Error('The copy would not open in the app. Nothing was written.'), { errors })
    return { wrote: files.writeBeside(path, copy), ...(taken?.took.length ? { took: taken.took } : {}), ...aboutPlaces(cell), kept, next: 'In the app: Open → Open project, then Try values together: the sets stand there under these names. Nothing is decided yet.' }
  })

  return server
}
