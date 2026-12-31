/**
 * OutcomeController — records how a project turned out, and shows the results of all of them (ADR-254).
 *
 * It is the one writer of `outcomes[]`, of the shelf in the browser and of `uiStore.outcome`.
 * The shelf follows the open document: what it gains goes in, what it loses (also by an undo)
 * goes out. A document that is only replaced by another one takes nothing out.
 */
import { createDocEditCommand } from '../command/DocEditCommand.js'
import { standingOf } from '../context/AlikeOutcomes.js'
import { decidedValue, draftOutcome, OUTCOME_STAGE, outcomeFrom, whyNotSave, withOutcome, withoutOutcome, withRatios } from '../context/Outcomes.js'
import { openManyTrial } from '../service/ManyTrialClient.js'
import { changeShelf, readShelf } from '../service/ResultsShelf.js'
import { useUIStore } from '../store/uiStore.js'
import { SCREEN_CLAIM } from '../view/ScreenClaim.js'

/** Which face the screen shows. */
export const OUTCOME_FACE = Object.freeze({ RECORD: 'record', LIST: 'list' })

/** The day it is for whoever sits here, not in Greenwich. */
const today = (now = new Date()) => [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(n => String(n).padStart(2, '0')).join('-')

export class OutcomeController {
  /**
   * @param {{ctxService: import('../service/ContextService.js').ContextService, viewContext: () => object,
   *   run: (command: object, failed: string) => Promise<boolean>, toast: (text: string, options?: object) => void, openHome: () => void}} deps
   *   `run` — executes a command and puts it on the undo list
   */
  constructor(deps) {
    this._deps = deps
    /** @type {{close: () => void}|null} what works out the numbers, 0..1 */
    this._asking = null
    /** The outcomes of the open document, as the shelf last saw them. @type {import('../context/Outcomes.js').Outcome[]} */
    this._inFile = []
    /** Goes up with every document that is opened: what was typed belongs to one of them. */
    this._docs = 0
    deps.ctxService.on('contextLoaded', () => { this._docs++; this._inFile = []; this.close(); this._follow() })
    deps.ctxService.on('contextChanged', () => this._follow())

    const { registerCallback } = useUIStore.getState().actions
    registerCallback('onRecordOutcome', () => this.record())
    registerCallback('onShowResults', said => this.showResults({ ratios: said?.ratios, toRecord: said !== undefined }))
    registerCallback('onCloseOutcomes', () => this.leave())
    registerCallback('onSaveOutcome', said => this.save(said))
    registerCallback('onRemoveOutcome', ref => this.remove(ref))
  }

  /** Record how the open document turned out. The numbers the checks can tell come in when they are worked out. */
  record() {
    const doc = this._deps.ctxService.getDoc()
    if (!doc) return
    this._stopAsking()
    this._show({ face: OUTCOME_FACE.RECORD, draft: draftOutcome(doc, null), told: 'asking', project: doc.meta?.name ?? '', docKey: this._docs, back: false, kept: null, results: readShelf(), inFile: this._inFile.map(o => o.ref) })
    this._ask(doc, (told, draft) => { const on = useUIStore.getState().outcome; if (on?.face === OUTCOME_FACE.RECORD) this._show({ ...on, draft: draft ?? on.draft, told }) })
  }

  /** What the checks can tell of the document as it is decided. @param {(told: 'told'|'failed', draft: import('../context/Outcomes.js').OutcomeDraft|null) => void} answer */
  _ask(doc, answer) {
    const values = Object.fromEntries((doc.variables ?? []).flatMap(v => { const value = decidedValue(doc, v.ref); return value === null ? [] : [[v.ref, value]] }))
    const done = (told, draft) => { this._stopAsking(); answer(told, draft) }
    const client = openManyTrial(reply => { if (reply.kind === 'now') done('told', draftOutcome(doc, reply.told)) }, () => done('failed', null))
    this._asking = client
    client.send(this._deps.ctxService.askingRequest())
    client.send({ kind: 'now', values })
  }

  /**
   * The results of every project opened here, beside the open one where there is one.
   * @param {{kept?: string|null, ratios?: Record<string, Record<string, number>>, toRecord?: boolean}} [just]  `kept` the one recorded this
   *   moment · `ratios` typed on the recording face and not saved · `toRecord` closing leads back there
   */
  showResults({ kept = null, ratios = {}, toRecord = false } = {}) {
    this._stopAsking()
    const { stage, outcome } = useUIStore.getState(), doc = this._deps.ctxService.getDoc()
    const now = (/** @type {import('../context/Outcomes.js').OutcomeDraft} */ draft) =>
      standingOf(outcomeFrom(draft, { stage: OUTCOME_STAGE.DECIDED, project: '', entered: {}, why: '', ref: '', on: '', ratios }), readShelf().filter(o => this._inFile.some(i => i.ref === o.ref)))
    this._show({ face: OUTCOME_FACE.LIST, results: readShelf(), inFile: this._inFile.map(o => o.ref), kept, here: doc ? now(draftOutcome(doc, null)) : null, told: doc ? 'asking' : 'told', ratios, toRecord, back: stage?.claim === SCREEN_CLAIM.LAUNCH_HOME || (outcome?.back ?? false) })
    if (doc) this._ask(doc, (told, draft) => { const on = useUIStore.getState().outcome; if (on?.face === OUTCOME_FACE.LIST) this._show({ ...on, here: draft ? now(draft) : on.here, told }) })
  }

  /** ✕: back to where the face was opened from. */
  leave() {
    if (useUIStore.getState().outcome?.toRecord) this.record()
    else this.close({ back: true })
  }

  /** @param {{stage: string, project: string, entered: Record<string, number>, why: string, ratios: Record<string, Record<string, number>>}} said  `ratios` go to the people of the document too, in the same step */
  async save(said) {
    const on = useUIStore.getState().outcome, { ctxService } = this._deps
    if (on?.face !== OUTCOME_FACE.RECORD || (on.told === 'asking' && said.stage === OUTCOME_STAGE.DECIDED) || whyNotSave(on.draft, said)) return
    const outcome = outcomeFrom(on.draft, { ...said, ref: `out_${crypto.randomUUID()}`, on: today() }), before = ctxService.getDoc()
    const ok = await this._deps.run(this._edit(before, withOutcome(withRatios(before, on.draft, said.ratios), outcome), 'Record result'), 'Could not record the result')
    if (ok) this.showResults({ kept: outcome.ref })
  }

  /** Out of the open document where it is there, which can be undone; else only out of this list. @param {string} ref */
  async remove(ref) {
    const before = this._deps.ctxService.getDoc(), { ratios, toRecord } = useUIStore.getState().outcome ?? {}
    if (this._inFile.some(o => o.ref === ref)) await this._deps.run(this._edit(before, withoutOutcome(before, ref), 'Remove result'), 'Could not remove the result')
    else this._keep({ remove: [ref] })
    this.showResults({ ratios, toRecord })
  }

  /** @param {{back?: boolean}} [options]  `back` — to the start screen it was opened from */
  close({ back = false } = {}) {
    this._stopAsking()
    const { outcome, actions } = useUIStore.getState()
    if (!outcome) return
    actions.setOutcome(null)
    actions.releaseStage(SCREEN_CLAIM.RESULTS)
    if (back && outcome.back) this._deps.openHome()
  }

  _show(outcome) {
    const { actions } = useUIStore.getState()
    actions.setOutcome(outcome)
    actions.claimStage(SCREEN_CLAIM.RESULTS)
  }

  _stopAsking() {
    this._asking?.close()
    this._asking = null
  }

  /** No geometry reads an outcome, so nothing is drawn anew. */
  _edit(before, after, label) {
    return createDocEditCommand(this._deps.ctxService, before, after, label, this._deps.viewContext(), { regenerate: false })
  }

  /** The shelf after the document changed. */
  _follow() {
    const now = this._deps.ctxService.getDoc()?.outcomes ?? [], before = this._inFile
    if (now === before) return
    const has = (list, o) => list.some(x => x.ref === o.ref)
    this._inFile = now
    this._keep({ add: now.filter(o => !has(before, o)), remove: before.filter(o => !has(now, o)).map(o => o.ref) })
  }

  _keep(change) {
    if (!changeShelf(change)) this._deps.toast('This browser would not keep the list of results. They are safe in the project once you save it.', { type: 'warn' })
  }
}
