/**
 * EquipmentController: the list of arms, hands and cameras, and what the open project takes from it (ADR-258).
 *
 * It is the one writer of the list in the browser, of `equipment` on a layout entity, and of
 * `uiStore.equipment`. A change of the list never writes into the project: that is `take`, pressed
 * by somebody who has seen the lines.
 */
import { createDocEditCommand } from '../command/DocEditCommand.js'
import { EQUIPMENT_KIND, differsFrom, equipmentFile, equipmentIn, mergedLists, modelsOf, nextRow, readEquipmentFile, rowsOf, valuesIn } from '../context/Equipment.js'
import { holdsWith, planSwap } from '../context/EquipmentSwap.js'
import { downloadBlob } from '../service/BrowserDownload.js'
import { fileTimestamp } from '../service/DownloadName.js'
import { allRows, keepRows, ownRows } from '../service/EquipmentShelf.js'
import { useUIStore } from '../store/uiStore.js'
import { SCREEN_CLAIM } from '../view/ScreenClaim.js'

/** @typedef {import('../context/Equipment.js').EquipmentKind} EquipmentKind */

/** Which face the screen shows. */
export const EQUIPMENT_FACE = Object.freeze({ LIST: 'list', TAKE: 'take', EDIT: 'edit' })

/** The day it is for whoever sits here. */
const today = () => fileTimestamp().slice(0, 10)
const count = (/** @type {number} */ n, /** @type {string} */ thing) => `${n} ${thing}${n === 1 ? '' : 's'}`

export class EquipmentController {
  /**
   * @param {{ctxService: import('../service/ContextService.js').ContextService, viewContext: () => object,
   *   run: (command: object, failed: string) => Promise<boolean>, toast: (text: string, options?: object) => void,
   *   pickText: (accept: string, onText: (name: string, text: string) => void) => void, openHome: () => void}} deps
   *   `run`: executes a command and puts it on the undo list
   */
  constructor(deps) {
    this._deps = deps
    this._rows = allRows()
    /** Goes up with every form that is opened: what was typed belongs to one of them. */
    this._drafts = 0
    deps.ctxService.on('contextLoaded', () => { this.close(); this._publish(); this._tellNewer() })
    deps.ctxService.on('contextChanged', () => this._publish())

    const { registerCallback } = useUIStore.getState().actions
    registerCallback('onShowEquipment', () => this.show())
    registerCallback('onCloseEquipment', () => this.close({ back: true }))
    registerCallback('onChooseEquipment', ref => this._list({ pickFor: ref }))
    registerCallback('onCompareEquipment', (ref, model, rev) => this.compare(ref, model, rev))
    registerCallback('onTakeEquipment', () => this.take())
    registerCallback('onDraftEquipment', of => this.draft(of))
    registerCallback('onSaveEquipment', said => this.save(said))
    registerCallback('onRemoveEquipment', (kind, model) => this.remove(kind, model))
    registerCallback('onSaveEquipmentList', () => this.saveList())
    registerCallback('onOpenEquipmentList', () => this.openList())
    useUIStore.getState().actions.setEquipment({ rows: this._rows })
  }

  show() {
    const { stage } = useUIStore.getState()
    this._back = stage?.claim === SCREEN_CLAIM.LAUNCH_HOME
    this._rows = allRows()
    this._list()
  }

  /** What taking this row would change. @param {string} ref @param {string} model @param {number} rev */
  compare(ref, model, rev) {
    const doc = this._deps.ctxService.getDoc(), item = this._itemOf(ref), row = item && rowsOf(this._rows, item.kind, model).find(r => r.rev === rev)
    if (!row) return
    const { doc: _after, ...plan } = planSwap(doc, ref, row), others = rowsOf(this._rows, item.kind, model).map(r => r.rev).filter(r => r !== rev), { open } = useUIStore.getState().equipment
    this._show({ face: EQUIPMENT_FACE.TAKE, ref, name: item.name, is: item.is, row, ...plan, holds: holdsWith(doc, ref, row), others, picking: !!(open?.pickFor ?? open?.picking),
      formulaOfBefore: plan.formulaOfBefore.map(r => doc.requirements.find(q => q.ref === r).kpi.name) })
  }

  async take() {
    const { open } = useUIStore.getState().equipment, before = this._deps.ctxService.getDoc()
    if (open?.face !== EQUIPMENT_FACE.TAKE || open.refusal) return
    const { doc } = planSwap(before, open.ref, open.row), { model, rev } = open.row
    if (await this._deps.run(this._edit(before, doc, `Take ${model}, version ${rev}`), 'Could not take the numbers')) this._list({ told: open.row.kind === EQUIPMENT_KIND.HAND ? `The hand “${open.name}” is ${model}, version ${rev}, now. Undo brings the one before back.` : `${open.name} has the numbers of ${model}, version ${rev}. Undo brings the ones before back.` })
  }

  /**
   * A form for the next row: of a new model, of the next version of one, or of what a thing in the project is.
   * @param {{kind: EquipmentKind}|{kind: EquipmentKind, model: string}|{ref: string}} of
   */
  draft(of) {
    const start = 'ref' in of ? this._draftOfProject(of.ref) : 'model' in of ? this._draftOfModel(of.kind, of.model) : { kind: of.kind, ref: null, model: null, after: 0, values: {}, from: '', basis: null }
    if (start) this._show({ face: EQUIPMENT_FACE.EDIT, key: ++this._drafts, ...start })
  }

  _draftOfModel(kind, model) {
    const [latest] = rowsOf(this._rows, kind, model)
    return latest && { kind, ref: null, model: latest.model, after: 0, values: latest.values, from: latest.from, basis: latest.basis }
  }

  _draftOfProject(ref) {
    const item = this._itemOf(ref)
    if (!item) return null
    const { kind, name, is, row } = item
    return { kind, ref, name, model: is?.model ?? null, after: is?.rev ?? 0, values: valuesIn(this._deps.ctxService.getDoc(), ref), from: row?.from ?? '', basis: null }
  }

  /** @param {{model: string, values: any, basis: any, from: string, why: string}} said */
  async save(said) {
    const { open } = useUIStore.getState().equipment
    if (open?.face !== EQUIPMENT_FACE.EDIT) return
    this._rows = allRows()   // another tab may have added to it
    const { row, refusal } = nextRow(this._rows, { ...said, kind: open.kind, on: today() }, { isNew: open.model === null, after: open.after })
    if (!row) { this._deps.toast(refusal, { type: 'warn' }); return }
    if (!this._keep([...ownRows(), row])) return
    const kept = `${row.model}, version ${row.rev}, is in the list.`
    if (open.ref) {
      // It was made from what the project says, so the project only gets its name, unless a number was changed on the way.
      const before = this._deps.ctxService.getDoc(), { doc, lines, refusal: no } = planSwap(before, open.ref, row)
      if (no || differsFrom(lines)) this.compare(open.ref, row.model, row.rev)
      else if (await this._deps.run(this._edit(before, doc, `Name it ${row.model}, version ${row.rev}`), 'Could not name it in the project')) this._list({ told: kept })
      return
    }
    this._list({ told: `${kept} No project was changed.` })
  }

  /** Out of the list in this browser; projects keep their numbers and the name. @param {EquipmentKind} kind @param {string} model */
  remove(kind, model) {
    const gone = new Set(rowsOf(this._rows, kind, model).map(r => JSON.stringify(r)))
    if (this._keep(ownRows().filter(r => !gone.has(JSON.stringify(r))))) this._list({ told: `${model} is out of the list. Projects that have it keep their numbers.` })
  }

  saveList() {
    downloadBlob(new Blob([JSON.stringify(equipmentFile(ownRows()), null, 2)], { type: 'application/json' }), 'equipment', `-${fileTimestamp()}.equipment.json`, 'equipment')
  }

  openList() {
    this._deps.pickText('.equipment.json,.json', (name, text) => {
      let file = null
      try { file = JSON.parse(text) } catch { /* said below */ }
      const read = readEquipmentFile(file)
      if (!read) { this._deps.toast(`“${name}” is not a file of the equipment list. One ends in .equipment.json.`, { type: 'error', duration: 8000 }); return }
      const { rows, added, differing } = mergedLists(ownRows(), read.rows)
      if (!this._keep(rows)) return
      this._list({ told: [added.length ? `${count(added.length, 'version')} came in.` : 'Nothing new was in it.',
        differing.length ? `Not taken, because the list here says something else of the same version: ${differing.map(r => `${r.model}, version ${r.rev}`).join('; ')}.` : '',
        read.unread ? `${count(read.unread, 'row')} could not be read.` : ''].filter(Boolean).join(' ') })
    })
  }

  /** @param {{back?: boolean}} [options]  `back`: to the start screen it was opened from */
  close({ back = false } = {}) {
    const { equipment, actions } = useUIStore.getState()
    if (!equipment.open) return
    actions.setEquipment({ open: null })
    actions.releaseStage(SCREEN_CLAIM.EQUIPMENT)
    if (back && this._back) this._deps.openHome()
  }

  /** @param {{pickFor?: string|null, told?: string|null}} [more] */
  _list({ pickFor = null, told = null } = {}) {
    this._publish()
    const item = pickFor && this._itemOf(pickFor), doc = this._deps.ctxService.getDoc()
    /** Of each model the newest version, and whether it holds the part where the project asks that. */
    const offers = item ? modelsOf(this._rows).filter(m => m.kind === item.kind).map(({ rows: [row] }) => ({ row, holds: holdsWith(doc, item.ref, row) })) : []
    this._show({ face: EQUIPMENT_FACE.LIST, pickFor: item, offers, told })
  }

  _show(open) {
    const { actions } = useUIStore.getState()
    actions.setEquipment({ open })
    actions.claimStage(SCREEN_CLAIM.EQUIPMENT)
  }

  _itemOf(/** @type {string} */ ref) { return equipmentIn(this._deps.ctxService.getDoc(), this._rows).find(e => e.ref === ref) ?? null }

  _publish() {
    const { ctxService } = this._deps
    useUIStore.getState().actions.setEquipment({ rows: this._rows, project: equipmentIn(ctxService.getDoc(), this._rows).map(e => ({ ...e, id: ctxService.sceneIdForRef(e.ref) })) })
  }

  /** A project that is opened says what has a newer version; nothing is changed by it. */
  _tellNewer() {
    const newer = useUIStore.getState().equipment.project.filter(e => e.newer)
    if (newer.length) this._deps.toast(`Newer in the equipment list: ${newer.map(e => `${e.name} (${e.is.model}, version ${e.is.rev} → ${e.newer.rev})`).join(', ')}. This project keeps its numbers.`, { type: 'info', duration: 8000 })
  }

  _edit(before, after, label) {
    return createDocEditCommand(this._deps.ctxService, before, after, label, this._deps.viewContext())
  }

  _keep(rows) {
    if (!keepRows(rows)) { this._deps.toast('This browser would not keep the equipment list, so nothing was changed.', { type: 'error' }); return false }
    this._rows = allRows()
    return true
  }
}
