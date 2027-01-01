/**
 * Devices of the equipment list, tried in the place of the one a cell has (ADR-267).
 *
 * The list is the app's own (ADR-258) with the rows of any list that lies in the folders: **Equipment → Save the list**
 * makes such a file. What a device changes is `EquipmentTrial`'s to say, and what becomes of it the cell's.
 * Nothing here knows a hand from a camera or an arm.
 */
import { BUILT_IN, equipmentIn, kindOf, mergedLists, modelsOf, rowsOf } from '../src/context/Equipment.js'
import { copyWith, standIn } from '../src/context/EquipmentTrial.js'
import { openCell } from './cell.js'
import { RINGS } from './rings.js'

const entitiesOf = (doc) => doc.specification?.layout?.entities ?? []

/** One line for each: there are many devices, and `try_values` has the rest. */
const short = (answers) => answers.map(({ ref, answer, why }) => ({ ref, answer, ...(why ? { why: why.slice(0, 2).join(' ') } : {}) }))
const told = ({ says, stopsAt, because, fartherOut }) => ({ says, stopsAt: stopsAt ?? 'nowhere: every answer is yes', because: short(because), ...(fartherOut.length ? { fartherOut } : {}) })

/** The thing of the cell that a device of this kind takes the place of. */
function placeFor(doc, kind, on) {
  const there = entitiesOf(doc).filter(e => kindOf(e) === kind).map(e => e.ref)
  if (on !== undefined && !there.includes(on)) throw new Error(`"${on}" is no ${kind} of this cell.${there.length ? ` There is ${there.join(', ')}.` : ''}`)
  if (there.length === 0) throw new Error(`This cell has no ${kind}. It is added in the app.`)
  if (on === undefined && there.length > 1) throw new Error(`This cell has several: say on which one (on): ${there.join(', ')}.`)
  return on ?? there[0]
}

/** @param {ReturnType<typeof import('./files.js').filesIn>} files */
export function equipmentOf(files) {
  /** The newest version of every model, those of the folders with those of the app. */
  function list() {
    const lists = files.equipment(), { rows, differing } = mergedLists([], lists.flatMap(l => l.rows))
    const unread = lists.filter(l => l.unread > 0).map(l => `${l.name}: ${l.unread} rows cannot be read`)
    return { models: modelsOf([...BUILT_IN, ...rows]), notRead: [...unread, ...differing.map(r => `${r.model}, version ${r.rev}: two lists say different things, and the first one counts`)] }
  }
  function newest(models, kind, model) {
    const [row] = rowsOf(models.flatMap(m => m.rows), kind, model)
    if (!row) throw new Error(`The list has no ${kind} "${model}". It has ${models.filter(m => m.kind === kind).map(m => m.model).join(', ')}.`)
    return row
  }

  function standing(source, row, on) {
    const { refusal, ...stand } = standIn(source, placeFor(source, row.kind, on), row)
    if (refusal) throw new Error(`${row.model} cannot stand here. ${refusal}`)
    return { ...stand, open: () => openCell(stand.doc, { held: stand.held, by: row.model }) }
  }

  return {
    /** The row somebody means by `{hand: 'Robotiq 2F-85'}`, or null when nothing is to be changed. */
    named(said) {
      const [one] = Object.entries(said ?? {}).filter(([, model]) => model !== undefined)
      return one ? newest(list().models, one[0], one[1]) : null
    },

    cellWith: (source, row, on) => standing(source, row, on).open(),

    /** The project with that row taken, to be written as a copy, and what that changed. */
    taken(source, row, on, by) {
      const { doc, held, widened, reopened, refusal } = copyWith(source, placeFor(source, row.kind, on), row, by)
      if (refusal) throw new Error(`${refusal} Nothing was written.`)
      return { doc, took: { [row.kind]: row.model, version: row.rev, sets: held, ...(widened.length ? { rangeWidened: widened } : {}), ...(reopened.length ? { openAgain: reopened } : {}) } }
    },

    /**
     * Every device of a kind in turn.
     * @param {object} source
     * @param {{kind: 'arm'|'hand'|'camera', models?: string[], values: Record<string, number>, on?: string, goOn: () => boolean}} how
     * @param {() => Promise<void>} pause
     */
    async tryAll(source, { kind, models: only, values, on, goOn }, pause) {
      const place = placeFor(source, kind, on), { models, notRead } = list()
      const rows = only ? only.map(m => newest(models, kind, m)) : models.filter(m => m.kind === kind).map(m => m.rows[0])
      const reached = [], closeUp = [], cannotStand = [], notTried = []
      const now = (await openCell(source)).reach(values)
      for (const row of rows) {
        if (!goOn()) { notTried.push(row.model); continue }
        await pause()
        const stand = standIn(source, place, row)
        if (stand.refusal) { cannotStand.push({ [kind]: row.model, why: stand.refusal }); continue }
        const moved = Object.fromEntries(Object.entries(values).filter(([v]) => !(v in stand.held)))   // the device says those
        const r = (await openCell(stand.doc, { held: stand.held, by: row.model })).reach(moved)
        if (r.stopsAt === RINGS[0]) { closeUp.push({ [kind]: row.model, because: short(r.because) }); continue }
        reached.push({ far: r, is: { [kind]: row.model, version: row.rev, sets: stand.held, ...told(r), ...(stand.notStated.length ? { notStated: stand.notStated } : {}), ...(row.url ? { dataSheet: row.url } : {}) } })
      }
      const far = (r) => (r.stopsAt === null ? RINGS.length : RINGS.indexOf(r.stopsAt))
      const is = equipmentIn(source, models.flatMap(m => m.rows)).find(e => e.ref === place)?.is
      return {
        askedInThisOrder: RINGS,
        now: { [kind]: is?.model ?? 'as the cell has it, no model named', ...told(now) },
        reached: reached.sort((a, b) => far(b.far) - far(a.far) || b.far.yes - a.far.yes).map(r => r.is),
        stopsCloseUp: closeUp,
        ...(cannotStand.length ? { cannotStand } : {}), ...(notTried.length ? { notTriedForTime: notTried } : {}), ...(notRead.length ? { notRead } : {}),
      }
    },
  }
}
