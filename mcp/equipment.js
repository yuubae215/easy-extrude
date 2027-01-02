/**
 * Devices of the equipment list, tried in the place of the ones a cell has (ADR-267, ADR-268).
 *
 * The list is the app's own (ADR-258) with the rows of any list that lies in the folders: **Equipment → Save the list**
 * makes such a file. What a device changes is `EquipmentTrial`'s to say, and what becomes of it the cell's.
 * Nothing here knows a hand from a camera or an arm.
 */
import { BUILT_IN, equipmentIn, kindOf, mergedLists, modelsOf, rowsOf } from '../src/context/Equipment.js'
import { copyWith, standIn } from '../src/context/EquipmentTrial.js'
import { withPlaces } from '../src/context/PlaceTrial.js'
import { openCell } from './cell.js'
import { RING_OF_KIND, RINGS } from './rings.js'

const entitiesOf = (doc) => doc.specification?.layout?.entities ?? []

/** One line for each: there are many devices, and `try_values` has the rest. */
const short = (answers) => answers.map(({ ref, answer, why }) => ({ ref, answer, ...(why ? { why: why.slice(0, 2).join(' · ') } : {}) }))
const told = ({ says, stopsAt, because, fartherOut }) => ({ says, stopsAt: stopsAt ?? 'nowhere: every answer is yes', because: short(because), ...(fartherOut.length ? { fartherOut } : {}) })

/** The thing of the cell that a device of this kind takes the place of. */
function placeFor(doc, kind, on = {}) {
  const said = on[kind], there = entitiesOf(doc).filter(e => kindOf(e) === kind).map(e => e.ref)
  if (said !== undefined && !there.includes(said)) throw new Error(`"${said}" is no ${kind} of this cell.${there.length ? ` There is ${there.join(', ')}.` : ''}`)
  if (there.length === 0) throw new Error(`This cell has no ${kind}. It is added in the app.`)
  if (said === undefined && there.length > 1) throw new Error(`This cell has more than one ${kind}: say which (on): ${there.join(', ')}.`)
  return said ?? there[0]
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

  /** All these devices in the cell, one after the other. */
  function standing(source, rows, on) {
    let doc = source, held = {}, unclear = {}
    for (const row of rows) {
      const stand = standIn(doc, placeFor(doc, row.kind, on), row)
      if (stand.refusal) throw new Error(`${row.model} cannot stand here. ${stand.refusal}`)
      doc = stand.doc; held = { ...held, ...stand.held }; unclear = { ...unclear, ...stand.unclear }
    }
    return { doc, held, unclear, by: rows.map(r => r.model).join(' and ') }
  }
  /** The places somebody may move are made before the devices stand in: a copy is made in the same order. */
  const placed = (source, move) => (move.length ? withPlaces(source, move, 'AI: ') : { doc: source, places: [] })
  const cellWith = async (source, rows, on, move = []) => {
    const { doc: moved, ...told } = placed(source, move), { doc, ...with_ } = standing(moved, rows, on)
    return { ...await openCell(doc, with_), ...told }
  }

  return {
    /** The rows somebody means by `{hand: 'Robotiq 2F-85'}`, the nearest to the part first. */
    named(said) {
      const asked = Object.entries(said ?? {}).filter(([, model]) => model !== undefined)
      if (asked.length === 0) return []
      const { models } = list()
      return Object.keys(RING_OF_KIND).flatMap(kind => asked.filter(([k]) => k === kind).map(([, model]) => newest(models, kind, model)))
    },

    cellWith,

    /** The project with those rows taken, to be written as a copy, and what each one changed. */
    taken(source, rows, on, by, move = []) {
      let { doc } = placed(source, move)
      const took = rows.map(row => {
        const { refusal, held, ...copy } = copyWith(doc, placeFor(doc, row.kind, on), row, by)
        if (refusal) throw new Error(`${refusal} Nothing was written.`)
        doc = copy.doc
        const said = Object.entries({ rangeWidened: copy.widened, openAgain: copy.reopened, formulaRewritten: copy.rewritten, givesNoNumber: copy.unclear, formulaOfTheDeviceBefore: copy.formulaOfBefore }).filter(([, refs]) => refs.length)
        return { [row.kind]: row.model, version: row.rev, sets: held, ...Object.fromEntries(said) }
      })
      return { doc, took }
    },

    /**
     * Every device of a kind in turn.
     * @param {object} source
     * @param {{kind: 'arm'|'hand'|'camera', models?: string[], values: Record<string, number>, beside: import('../src/context/Equipment.js').EquipmentRow[], on?: Record<string, string>, goOn: () => boolean}} how  `beside`: devices of other kinds that stand in all the while
     * @param {() => Promise<void>} pause
     */
    async tryAll(source, { kind, models: only, values, beside, on, goOn }, pause) {
      const place = placeFor(source, kind, on), first = RING_OF_KIND[kind], base = standing(source, beside.filter(r => r.kind !== kind), on), { models, notRead } = list()
      const rows = only ? only.map(m => newest(models, kind, m)) : models.filter(m => m.kind === kind).map(m => m.rows[0])
      const reached = [], closeUp = [], cannotStand = [], notTried = []
      const reachOf = async ({ doc, ...with_ }) => (await openCell(doc, with_)).reach(Object.fromEntries(Object.entries(values).filter(([v]) => !(v in with_.held))), first)   // the device says the others
      const now = await reachOf(base)
      for (const row of rows) {
        if (!goOn()) { notTried.push(row.model); continue }
        await pause()
        const stand = standIn(base.doc, place, row)
        if (stand.refusal) { cannotStand.push({ [kind]: row.model, why: stand.refusal }); continue }
        const r = await reachOf({ doc: stand.doc, held: { ...base.held, ...stand.held }, unclear: { ...base.unclear, ...stand.unclear }, by: row.model })
        // What an arm cannot do here, other places may make up for: it is told with the others.
        if (r.stopsAt === first && kind !== 'arm') { closeUp.push({ [kind]: row.model, because: short(r.because), ...(Object.keys(r.oneMove).length ? { wouldDo: r.oneMove } : {}) }); continue }
        reached.push({ far: r, is: { [kind]: row.model, version: row.rev, sets: stand.held, ...told(r), ...(stand.notStated.length ? { notStated: stand.notStated } : {}), ...(row.url ? { dataSheet: row.url } : {}) } })
      }
      const far = (r) => (r.stopsAt === null ? RINGS.length : RINGS.indexOf(r.stopsAt))
      const is = equipmentIn(source, models.flatMap(m => m.rows)).find(e => e.ref === place)?.is
      return {
        askedInThisOrder: RINGS.slice(RINGS.indexOf(first)),
        ...(beside.length ? { with: base.by } : {}), ...(now.nearer.length ? { nearerNotYes: now.nearer } : {}),
        now: { [kind]: is?.model ?? 'as the cell has it, no model named', ...told(now) },
        reached: reached.sort((a, b) => far(b.far) - far(a.far) || b.far.yes - a.far.yes).map(r => r.is),
        stopsCloseUp: closeUp.sort((a, b) => Number('wouldDo' in b) - Number('wouldDo' in a)),
        ...(cannotStand.length ? { cannotStand } : {}), ...(notTried.length ? { notTriedForTime: notTried } : {}), ...(notRead.length ? { notRead } : {}),
      }
    },
  }
}
