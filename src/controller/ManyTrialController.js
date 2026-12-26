/**
 * ManyTrialController — several values tried together under the 3D view (ADR-215): it sends the
 * values to be answered, draws what they move, and puts the answers, the ranges and the
 * proposal on the bar as they arrive. It never writes to the document.
 *
 * Sole owner of the worker, the drawn ghosts and the tried tools; all of them live from `open`
 * to `close` (原則 #9).
 */
import { TrialView } from '../view/TrialView.js'
import { asksTheSame, sameValues, setLabel } from '../context/ValueSets.js'
import { startOf } from '../context/ManyTrial.js'
import { armCheckPose } from '../context/SensingCheckOffers.js'
import { openManyTrial } from '../service/ManyTrialClient.js'

/**
 * @typedef {{ref: string, label: string, by: string|null, note: string, values: import('../context/ManyTrial.js').Values, missing: string[], count: {yes: number, asked: number}|null}} KeptSet
 *   `values` — one for every knob: what the set does not name (`missing`) stays as decided; `count` — null while it is asked
 * @typedef {{kind: 'many', knobs: import('../context/ManyTrial.js').Knob[], places: Record<string, {ref: string, name: string}[]>, values: import('../context/ManyTrial.js').Values, start: import('../context/ManyTrial.js').Values,
 *   answered: boolean, order: string[], requirements: object[], checks: object[], open: string[],
 *   ranges: Record<string, {ranges: {from: number, to: number}[], current: boolean}>,
 *   proposal: {kind: 'not_asked'}|{kind: 'searching'}|import('../context/TrialProposal.js').Found|import('../context/TrialProposal.js').None,
 *   sets: KeptSet[], told: boolean, decided: boolean, refusal: string|null, along: string[], chosen: {kind: 'answer'|'value'|'set'|'decide', ref: string}|null, shown: string|null}} ManyBar
 *   `answered` — false until the first answers are in; `order` — the answers in the order they are shown, set by the first ones and then kept; `current` — false while a range is still the one of the values before;
 *   `told` — the answers are about these values, not the ones before; `decided` — the values it was opened with are decided and approved; `refusal` — what stands in the way of deciding on these values (ADR-219); `along` — what is decided along with them; `sets` — the kept sets of the document; `chosen` — the answer, the value or the set somebody pressed to read about; `shown` — the check whose pose the arm stands in
 */

const NOT_ASKED = Object.freeze({ kind: 'not_asked' })

export class ManyTrialController {
  /**
   * @param {object} deps
   * @param {import('../service/ContextService.js').ContextService} deps.ctxService
   * @param {(bar: ManyBar) => void} deps.setBar
   * @param {() => void} deps.poseChanged  the check whose pose is shown, or its pose, changed
   * @param {(message: string) => void} deps.failed
   * @param {() => void} deps.inPlace  the worker did not load: the page itself answers, slower
   * @param {() => TrialView} deps.createView
   * @param {(ref: string) => string|null} deps.sceneIdOf
   * @param {(refs: string[], drawn: boolean) => void} deps.drawDecided  draw these things where the document has them, or not
   */
  constructor(deps) {
    this._deps = deps
    /** @type {{bar: ManyBar, client: ReturnType<typeof openManyTrial>, view: TrialView, run: number, tools: Map<string|null, object>, away: string[], doc: object}|null} 0..1; `away` — the things drawn where they are tried instead; `doc` — the document the answers are about */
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
    const client = openManyTrial(reply => this._onReply(reply), e => this._deps.failed(e.message), () => this._deps.inPlace())
    this._on = {
      client, view: this._deps.createView(), run: 0, tools: new Map(), away: [], doc: this._deps.ctxService.getDoc(),
      bar: { kind: 'many', knobs: many.knobs, places: many.places, start, values: { ...start, ...kept }, answered: false, order: [], requirements: [], checks: [], open: [], ranges: {}, proposal: NOT_ASKED, sets: [], told: false, ...this._deps.ctxService.standingOf(start, { ...start, ...kept }), chosen: null, shown: null },
    }
    client.send(many.request)
    this._ask(null)
    this._on.bar.sets = this._keptSets()
    client.send({ kind: 'sets', sets: this._on.bar.sets })
    return this._on.bar
  }

  /**
   * The document changed. Where only the kept sets did, every answer still holds and stays.
   * @returns {ManyBar|null}  as `open`
   */
  refresh() {
    const on = this._on, doc = this._deps.ctxService.getDoc()
    if (!on) return null
    if (!asksTheSame(on.doc, doc)) {
      const bar = this.open(on.bar.values)
      if (bar) bar.order = on.bar.order   // the same buttons stay in their places
      return bar
    }
    on.doc = doc
    const sets = this._keptSets(), { chosen } = on.bar
    on.client.send({ kind: 'sets', sets })
    on.bar = { ...on.bar, sets, chosen: chosen?.kind === 'set' && !sets.some(s => s.ref === chosen.ref) ? null : chosen }
    return on.bar
  }

  /** The document's sets for the knobs at hand; a count known for the same values is kept until it is told again. */
  _keptSets() {
    const { start, sets: before } = this._on.bar
    return this._deps.ctxService.valueSets().map(set => {
      const known = Object.entries(set.values).filter(([ref]) => ref in start)
      const values = { ...start, ...Object.fromEntries(known) }
      const same = before.find(s => s.ref === set.ref && sameValues(s.values, values))
      return { ref: set.ref, label: setLabel(set.ref), by: set.by ?? null, note: set.note ?? '', values, missing: Object.keys(start).filter(ref => !(ref in set.values)), count: same?.count ?? null }
    })
  }

  /**
   * A kept set was pressed: its values are tried, and it is said what it is. Pressed again, the
   * words are let go and the values stay.
   * @param {string} ref
   */
  takeSet(ref) {
    const set = this._on?.bar.sets.find(s => s.ref === ref)
    if (!set) return
    if (sameValues(set.values, this._on.bar.values)) this.choose('set', ref)
    else this._go(set.values, null, { kind: 'set', ref })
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
   * @param {'answer'|'value'|'set'|'decide'} kind @param {string} ref
   */
  choose(kind, ref) {
    if (!this._on) return
    const { bar } = this._on
    this._show({ chosen: bar.chosen?.kind === kind && bar.chosen.ref === ref ? null : { kind, ref } })
  }

  /** @param {string|null|undefined} tcpId  a scene id @returns {{mount: object, hand: object|null, carried: Map<string, import('../domain/carriedFrames.js').Pose>}|null}  `carried` by scene id */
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

  /** @param {ManyBar['chosen']} [chosen]  what is read about from here on; a set is let go when its values are left */
  _go(values, moved, chosen = this._on.bar.chosen?.kind === 'set' ? null : this._on.bar.chosen) {
    const { bar } = this._on
    // A knob's range depends on the others only: moving one leaves its own as it is.
    const ranges = Object.fromEntries(Object.entries(bar.ranges).map(([ref, r]) => [ref, { ...r, current: r.current && ref === moved }]))
    this._on.bar = { ...bar, values, ranges, proposal: NOT_ASKED, chosen, told: false, ...this._deps.ctxService.standingOf(bar.start, values) }
    this._ask(moved)
    this._deps.setBar(this._on.bar)
  }

  _ask(moved) {
    const on = this._on, { values } = on.bar
    const { things, tools } = this._deps.ctxService.drawnWith(values)
    on.tools = new Map(tools.map(t => [this._deps.sceneIdOf(t.ref), { ...t, carried: new Map([...t.carried].map(([ref, pose]) => [this._deps.sceneIdOf(ref), pose])) }]))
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
    if (on && reply.kind === 'count') {
      this._show({ sets: on.bar.sets.map(s => (s.ref === reply.ref ? { ...s, count: { yes: reply.yes, asked: reply.asked } } : s)) })
      return
    }
    if (!on || reply.run !== on.run) return   // the answer to values that are no longer there
    if (reply.kind === 'answers') {
      const rows = this._deps.ctxService.rowsOfMany(on.bar.values, reply.answers)
      const refused = reply.answers.some(([id, a]) => a.status !== 'pass' && !reply.open.includes(id))
      const all = [...rows.requirements, ...rows.checks]
      // The ones that say no first, once: sorted again with every value, they would move under the finger.
      const kept = on.bar.order.filter(ref => all.some(r => r.ref === ref))
      const added = all.filter(r => !kept.includes(r.ref))
        .toSorted((a, b) => Number(a.status === 'pass') - Number(b.status === 'pass')).map(r => r.ref)
      this._show({ ...rows, order: [...kept, ...added], open: reply.open, answered: true, told: true, proposal: refused ? { kind: 'searching' } : NOT_ASKED })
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
