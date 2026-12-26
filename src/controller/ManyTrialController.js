/**
 * ManyTrialController — several values tried together under the 3D view (ADR-215): it sends the
 * values to be answered, draws what they move, and puts the answers, the ranges and the
 * proposal on the bar as they arrive. It never writes to the document.
 *
 * Sole owner of the worker, the drawn ghosts and the tried tools; all of them live from `open`
 * to `close` (原則 #9).
 */
import { TrialView } from '../view/TrialView.js'
import { startOf } from '../context/ManyTrial.js'
import { armCheckPose } from '../context/SensingCheckOffers.js'
import { openManyTrial } from '../service/ManyTrialClient.js'

/**
 * @typedef {{kind: 'many', knobs: import('../context/ManyTrial.js').Knob[], places: Record<string, {ref: string, name: string}[]>, values: import('../context/ManyTrial.js').Values, start: import('../context/ManyTrial.js').Values,
 *   answered: boolean, order: string[], requirements: object[], checks: object[], open: string[],
 *   ranges: Record<string, {ranges: {from: number, to: number}[], current: boolean}>,
 *   proposal: {kind: 'not_asked'}|{kind: 'searching'}|import('../context/TrialProposal.js').Found|import('../context/TrialProposal.js').None,
 *   chosen: {kind: 'answer'|'value', ref: string}|null, shown: string|null}} ManyBar
 *   `answered` — false until the first answers are in; `order` — the answers in the order they are shown, set by the first ones and then kept; `current` — false while a range is still the one of the values before;
 *   `chosen` — the answer or the value somebody pressed to read about; `shown` — the check whose pose the arm stands in
 */

const NOT_ASKED = Object.freeze({ kind: 'not_asked' })

export class ManyTrialController {
  /**
   * @param {object} deps
   * @param {import('../service/ContextService.js').ContextService} deps.ctxService
   * @param {(bar: ManyBar) => void} deps.setBar
   * @param {() => void} deps.poseChanged  the check whose pose is shown, or its pose, changed
   * @param {(message: string) => void} deps.failed
   * @param {() => TrialView} deps.createView
   * @param {(ref: string) => string|null} deps.sceneIdOf
   * @param {(refs: string[], drawn: boolean) => void} deps.drawDecided  draw these things where the document has them, or not
   */
  constructor(deps) {
    this._deps = deps
    /** @type {{bar: ManyBar, client: ReturnType<typeof openManyTrial>, view: TrialView, run: number, tools: Map<string|null, object>, away: string[]}|null} 0..1; `away` — the things drawn where they are tried instead */
    this._on = null
  }

  get isOpen() { return this._on !== null }

  /**
   * @param {import('../context/ManyTrial.js').Values|null} [values]  where to begin; null = as decided
   * @returns {ManyBar|null}  null = the document has fewer than two values to move
   */
  open(values = null) {
    this.close()
    const many = this._deps.ctxService.manyTrialOf()
    if (!many) return null
    const start = startOf(many.knobs)
    const kept = Object.fromEntries(Object.entries(values ?? {}).filter(([ref]) => ref in start))
    const client = openManyTrial(reply => this._onReply(reply), e => this._deps.failed(e?.message ?? String(e)))
    this._on = {
      client, view: this._deps.createView(), run: 0, tools: new Map(), away: [],
      bar: { kind: 'many', knobs: many.knobs, places: many.places, start, values: { ...start, ...kept }, answered: false, order: [], requirements: [], checks: [], open: [], ranges: {}, proposal: NOT_ASKED, chosen: null, shown: null },
    }
    client.send(many.request)
    this._ask(null)
    return this._on.bar
  }

  /** One value moved. @param {string} ref @param {number} value */
  setValue(ref, value) {
    if (this._on) this._go({ ...this._on.bar.values, [ref]: value }, ref)
  }

  /** The proposed values, tried like any other. */
  takeProposal() {
    const proposal = this._on?.bar.proposal
    const values = proposal?.kind === 'found' ? proposal.values : proposal?.kind === 'none' ? proposal.concession?.values : null
    if (values) this._go(values, null)
  }

  /** Back to the values it was opened with. */
  startAgain() { if (this._on) this._go(this._on.bar.start, null) }

  /**
   * An answer was pressed: its reasons are said, and the arm takes its pose if it has one. Or a value:
   * what it means and what it moves. Pressed again, it is let go.
   * @param {'answer'|'value'} kind @param {string} ref
   */
  choose(kind, ref) {
    if (!this._on) return
    const { bar } = this._on
    this._show({ chosen: bar.chosen?.kind === kind && bar.chosen.ref === ref ? null : { kind, ref } })
  }

  /** @param {string|null|undefined} tcpId  a scene id @returns {{mount: object, hand: object|null}|null} */
  triedToolOf(tcpId) { return this._on?.tools.get(tcpId ?? null) ?? null }

  tick(camera, renderer) { this._on?.view.tick(camera, renderer) }

  get values() { return this._on?.bar.values ?? null }

  close() {
    if (!this._on) return
    this._on.client.close()
    this._on.view.dispose()
    this._deps.drawDecided(this._on.away, true)
    this._on = null
  }

  _go(values, moved) {
    const { bar } = this._on
    // A knob's range depends on the others only: moving one leaves its own as it is.
    const ranges = Object.fromEntries(Object.entries(bar.ranges).map(([ref, r]) => [ref, { ...r, current: r.current && ref === moved }]))
    this._on.bar = { ...bar, values, ranges, proposal: NOT_ASKED }
    this._ask(moved)
    this._deps.setBar(this._on.bar)
  }

  _ask(moved) {
    const on = this._on, { values } = on.bar
    const { things, tools } = this._deps.ctxService.drawnWith(values)
    on.tools = new Map(tools.map(t => [this._deps.sceneIdOf(t.ref), t]))
    on.view.show(things, '', [])
    // A thing stands in one place: beside itself it would read as two.
    const away = things.filter(t => t.shape.size).map(t => t.ref)
    this._deps.drawDecided(on.away.filter(ref => !away.includes(ref)), true)
    this._deps.drawDecided(away, false)
    on.away = away
    on.client.send({ kind: 'try', run: ++on.run, values, moved })
  }

  /** @param {import('../context/ManyTrialSession.js').Reply} reply */
  _onReply(reply) {
    const on = this._on
    if (!on || reply.run !== on.run) return   // the answer to values that are no longer there
    if (reply.kind === 'answers') {
      const rows = this._deps.ctxService.rowsOfMany(on.bar.values, reply.answers)
      const refused = reply.answers.some(([id, a]) => a.status !== 'pass' && !reply.open.includes(id))
      const all = [...rows.requirements, ...rows.checks]
      // The ones that say no first, once: sorted again with every value, they would move under the finger.
      const order = on.bar.answered ? on.bar.order : all.toSorted((a, b) => Number(a.status === 'pass') - Number(b.status === 'pass')).map(r => r.ref)
      this._show({ ...rows, order, open: reply.open, answered: true, proposal: refused ? { kind: 'searching' } : NOT_ASKED })
    } else if (reply.kind === 'range') {
      this._show({ ranges: { ...on.bar.ranges, [reply.ref]: { ranges: reply.ranges, current: true } } })
    } else {
      this._show({ proposal: reply.proposal ?? NOT_ASKED })
    }
  }

  /** Put it on the bar, with the check whose pose the arm takes: the chosen one, else the first "no" that has one, else the first "yes". */
  _show(more) {
    const on = this._on
    const bar = { ...on.bar, ...more }
    const posed = bar.checks.filter(c => armCheckPose(c) !== null)
    bar.shown = (posed.find(c => bar.chosen?.kind === 'answer' && c.ref === bar.chosen.ref) ?? posed.find(c => c.status === 'fail') ?? posed[0])?.ref ?? null
    const poseChanged = bar.shown !== on.bar.shown || bar.checks !== on.bar.checks
    on.bar = bar
    this._deps.setBar(bar)
    if (poseChanged) this._deps.poseChanged()
  }
}
