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
import { filesIn } from './files.js'

/** A client commonly gives up on a call after 60 s: the search ends before that, and says so. */
const SEARCH_FOR = 45_000

/** What marks a set as an AI's, where the app shows its note (ADR-263 D4). */
export const BY_AN_AI = 'AI: '

export const HOW_TO_WORK = `easy-extrude lays out a robot work cell. Its values (distances, heights, speeds) hang together: one that helps an answer can spoil another. These tools ask every requirement and check at once, with the same functions as the app.

Work in this order.
1. read_cell. Before you try anything, say which answers must become yes and which values may not move. Ask the person when that is not clear.
2. try_values with values of your own, or find_values for the fewest changes that make every answer yes.
3. keep_values for the sets worth comparing, each with a note that says what it is good for and what it gives up. It writes a copy beside the file; the person opens it in the app and sees the sets side by side.
4. Report each set: what it changes, how many answers say yes, and every "no" and "cannot tell" by name.

partsInTray says how many of the parts that lie in the tray can be taken. It is counted in no answer: every answer can say yes while most parts cannot be taken, so always report it. "cannot tell" is not yes. An answer marked provisional stands on a number nobody has measured (notMeasured in read_cell): say so. Report only numbers a tool gave you. You propose; the person decides, in the app. Do not write decisions or approvals into a file yourself.`

const file = z.string().describe('The file, as list_cells names it')
const values = z.record(z.string(), z.number()).describe('By ref, in the unit read_cell gives. A value left out stays where it starts')
const readOnly = { readOnlyHint: true, openWorldHint: false }

/** @param {{dirs: string[], searchFor?: number}} with_ */
export function createServer({ dirs, searchFor = SEARCH_FOR }) {
  const files = filesIn(dirs)
  const server = new McpServer({ name: 'easy-extrude', version: '0.1.0' }, { instructions: HOW_TO_WORK })

  /** The cell asked about last keeps its answers: the next question is most often about it. */
  let last = { path: '', changed: 0, cell: /** @type {Awaited<ReturnType<typeof openCell>>|null} */ (null) }
  async function cellOf(name) {
    const { path, changed, source } = files.open(name)
    if (last.path !== path || last.changed !== changed) last = { path, changed, cell: await openCell(source()) }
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

  tool('try_values', { description: 'Every answer with these values, all at once. Nothing is written.', input: { file, values }, annotations: readOnly },
    async ({ file, values }) => (await cellOf(file)).answer(values))

  tool('find_values', {
    description: 'Look for the fewest changes that make every answer yes. Takes up to 45 s. When there is none, it says which one requirement would have to give, and how far. Nothing is written.',
    input: { file, values: values.optional(), fixed: z.array(z.string()).optional().describe('Refs of the values that may not move') }, annotations: readOnly,
  }, async ({ file, values = {}, fixed = [] }, ctx) => {
    const cell = await cellOf(file), until = performance.now() + searchFor
    return cell.find(values, { fixed, goOn: () => performance.now() < until }, async () => {
      await new Promise(done => setImmediate(done))
      ctx.mcpReq.signal.throwIfAborted()
    })
  })

  tool('keep_values', {
    description: 'Leave sets of values for the person to compare in the app. Writes a new copy beside the file with the sets added; the file itself and everything decided in it stay as they are.',
    input: { file, sets: z.array(z.object({ values, note: z.string().trim().min(1).max(300).describe('What the set is good for, and what it gives up') })).min(1).max(8) },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  }, async ({ file, sets }) => {
    const cell = await cellOf(file), { path, source } = files.open(file)
    const was = source()
    let copy = was
    const kept = sets.map(({ values, note }) => {
      const { says, values: all, answers, partsInTray } = cell.answer(values)
      if ((copy.valueSets ?? []).some(s => sameValues(s.values, all))) throw new Error(`These values are kept already: ${JSON.stringify(values)}. Nothing was written.`)
      copy = keepValues(copy, all, null, `${BY_AN_AI}${note}`)
      return { name: setLabel(copy.valueSets.at(-1).ref), says, notYes: answers.filter(a => a.answer !== 'yes').map(a => a.ref), ...(partsInTray ? { partsInTray } : {}) }
    })
    const { errors } = validateContext(splitFile(copy).doc)
    if (errors.length) throw Object.assign(new Error('The copy would not open in the app. Nothing was written.'), { errors })
    return { wrote: files.writeBeside(path, copy), kept, next: 'In the app: Open → Open project, then Try values together: the sets stand there under these names. Nothing is decided yet.' }
  })

  return server
}
