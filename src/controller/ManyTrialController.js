/**
 * ManyTrialController — several values tried together under the 3D view (ADR-215): it sends the
 * values to be answered, draws what they move, and puts the answers, the ranges and the
 * proposal on the bar as they arrive. It never writes to the document.
 *
 * It also has the arm play one cycle with these values (ADR-221): `CyclePlayer` says which moment,
 * and here the arm, the jaw and the part are brought to it.
 *
 * Sole owner of the worker, the drawn ghosts, the tried tools and the part a cycle carries; all of them live from `open`
 * to `close` (原則 #9).
 */
import { TrialView } from '../view/TrialView.js'
import { asksTheSame, sameValues, setLabel } from '../context/ValueSets.js'
import { startOf } from '../context/ManyTrial.js'
import { armCheckPose } from '../context/SensingCheckOffers.js'
import { openManyTrial } from '../service/ManyTrialClient.js'
import { cycleAsked } from '../context/CycleTrial.js'
import { PART_AT } from '../view/CycleMotionMath.js'
import { composePose } from '../domain/carriedFrames.js'
import { prefersReducedMotion } from '../theme/motion.js'
import { CyclePlayer } from './CyclePlayer.js'

/**
 * @typedef {{ref: string, label: string, by: string|null, note: string, values: import('../context/ManyTrial.js').Values, missing: string[], count: {yes: number, asked: number}|null}} KeptSet
 *   `values` — one for every knob: what the set does not name (`missing`) stays as decided; `count` — null while it is asked
 * @typedef {{kind: 'many', knobs: import('../context/ManyTrial.js').Knob[], places: Record<string, {ref: string, name: string}[]>, values: import('../context/ManyTrial.js').Values, start: import('../context/ManyTrial.js').Values,
 *   hasCycle: boolean, answered: boolean, order: string[], requirements: object[], checks: object[], open: string[],
 *   ranges: Record<string, {ranges: {from: number, to: number}[], current: boolean}>,
 *   proposal: {kind: 'not_asked'}|{kind: 'searching'}|import('../context/TrialProposal.js').Found|import('../context/TrialProposal.js').None,
 *   sets: KeptSet[], told: boolean, decided: boolean, refusal: string|null, along: string[], chosen: {kind: 'answer'|'value'|'set'|'decide', ref: string}|null, shown: string|null}} ManyBar
 *   `hasCycle` — the document says where a part is put down, so a cycle can be played; `answered` — false until the first answers are in; `order` — the answers in the order they are shown, set by the first ones and then kept; `current` — false while a range is still the one of the values before;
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
   * @param {(shown: import('./CyclePlayer.js').CycleShown|null) => void} deps.setCycle
   * @param {(tcpId: string|null) => import('../domain/carriedFrames.js').Pose|null} deps.handOf  where the arm shows its hand, by the tcp's scene id
   * @param {(ref: string, size: object, stands: import('../domain/carriedFrames.js').Pose) => import('../view/CyclePartView.js').CyclePartView} deps.createPart
   * @param {(refs: string[], drawn: boolean) => void} deps.drawDecided  draw these things where the document has them, or not
   */
  constructor(deps) {
    this._deps = deps
    /** @type {{bar: ManyBar, client: ReturnType<typeof openManyTrial>, view: TrialView, run: number, tools: Map<string|null, object>, away: string[], doc: object, things: object[], frame: object|null, part: import('../view/CyclePartView.js').CyclePartView|null}|null} 0..1; `away` — the things drawn where they are tried instead; `doc` — the document the answers are about;
     *  `things` — what the values move; `frame` — the moment of a cycle the arm is in; `part` — the part of that cycle, `0..1` */
    this._on = null
    this._player = new CyclePlayer({
      ask: () => this._on.client.send({ kind: 'cycle', run: this._on.run, values: this._on.bar.values }),
      show: shown => deps.setCycle(shown),
      draw: frame => this._drawCycle(frame),
      reduced: prefersReducedMotion,
    })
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
      client, view: this._deps.createView(), run: 0, tools: new Map(), away: [], doc: this._deps.ctxService.getDoc(), things: [], frame: null, part: null,
      bar: { kind: 'many', knobs: many.knobs, places: many.places, start, values: { ...start, ...kept }, hasCycle: cycleAsked(this._deps.ctxService.getDoc()) !== null, answered: false, order: [], requirements: [], checks: [], open: [], ranges: {}, proposal: NOT_ASKED, sets: [], told: false, ...this._deps.ctxService.standingOf(start, { ...start, ...kept }), chosen: null, shown: null },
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
    if (kind === 'answer') this._player.stop()   // its pose is asked for
    this._show({ chosen: bar.chosen?.kind === kind && bar.chosen.ref === ref ? null : { kind, ref } })
  }

  /** @param {string|null|undefined} tcpId  a scene id @returns {{mount: object, hand: object|null, carried: Map<string, import('../domain/carriedFrames.js').Pose>}|null}  `carried` by scene id */
  triedToolOf(tcpId) {
    const tool = this._on?.tools.get(tcpId ?? null) ?? null, frame = this._on?.frame
    if (!tool?.hand || !frame?.grip || frame.plan.width === null || this._deps.sceneIdOf(frame.plan.tcp) !== tcpId) return tool
    // The jaw closes on the part. By whole mm: each size is a hand built anew.
    const { maxOpening } = tool.hand
    return { ...tool, hand: { ...tool.hand, maxOpening: Math.round(maxOpening + (frame.plan.width - maxOpening) * frame.grip) } }
  }

  /** The pose a cycle has the arm in, or null while none is played. @returns {{robot: string, joints: number[]}|null} */
  cyclePose() {
    const frame = this._on?.frame
    return frame ? { robot: frame.plan.robot, joints: frame.joints } : null
  }

  /** The cycle's one button. */
  pressCycle() { if (this._on?.bar.hasCycle) this._player.press() }

  /** @param {number} at  seconds */
  scrubCycle(at) { this._player.scrub(at) }

  stopCycle() { this._player.stop() }

  /** @param {number} t  seconds */
  tick(t, camera, renderer) {
    if (!this._on) return
    this._player.tick(t)
    this._on.view.tick(camera, renderer)
  }

  /** Bring the arm and the part to one moment of a cycle, or let both go. */
  _drawCycle(frame) {
    const on = this._on
    const { cycle, target } = frame?.plan ?? {}
    if (on.frame?.plan !== frame?.plan) {
      on.part?.dispose()
      on.part = frame && this._deps.createPart(target, cycle.size, { position: cycle.pick.center, rotation: cycle.pick.rotation })
    }
    on.frame = frame
    this._drawThings()
    this._deps.poseChanged()
    if (!frame) return
    const { partAt } = frame, stand = partAt === PART_AT.PUT ? cycle.put : cycle.pick
    const hand = partAt === PART_AT.HAND ? this._deps.handOf(this._deps.sceneIdOf(frame.plan.tcp)) : null
    on.part.stand(hand ? composePose(hand, cycle.held) : { position: stand.center, rotation: stand.rotation })
  }

  /** What the values move, and which things of the scene are not drawn for it. A thing stands in one place: beside itself it would read as two. */
  _drawThings() {
    const on = this._on, played = on.frame?.plan.target ?? null
    const things = on.things.filter(t => t.ref !== played)
    if (on.drawn?.things !== on.things || on.drawn.played !== played) {
      on.view.show(things, '', [])
      const away = [...things.filter(t => t.shape.size).map(t => t.ref), ...(played ? [played] : [])]
      this._deps.drawDecided(on.away.filter(ref => !away.includes(ref)), true)
      this._deps.drawDecided(away, false)
      on.away = away
      on.drawn = { things: on.things, played }
    }
  }

  get values() { return this._on?.bar.values ?? null }

  close() {
    if (!this._on) return
    this._player.stop()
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
    on.things = things
    this._player.valuesMoved()
    this._drawThings()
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
    if (reply.kind === 'cycle') { this._player.planned(reply.plan); return }
    if (reply.kind === 'answers') {
      const rows = this._deps.ctxService.rowsOfMany(on.bar.values, reply.answers)
      const refused = reply.answers.some(([id, a]) => a.status !== 'pass' && !reply.open.includes(id))
      const all = [...rows.requirements, ...rows.checks]
      // The ones that say no first, once: sorted again with every value, they would move under the finger.
      const kept = on.bar.order.filter(ref => all.some(r => r.ref === ref))
      const added = all.filter(r => !kept.includes(r.ref))
        .toSorted((a, b) => Number(a.status === 'pass') - Number(b.status === 'pass')).map(r => r.ref)
      this._show({ ...rows, order: [...kept, ...added], open: reply.open, answered: true, told: true, proposal: refused ? { kind: 'searching' } : NOT_ASKED })
      this._player.answered()
    } else if (reply.kind === 'range') {
      this._show({ ranges: { ...on.bar.ranges, [reply.ref]: { ranges: reply.ranges, current: true } } })
    } else {
      this._show({ proposal: reply.proposal ?? NOT_ASKED })
    }
  }

  /** Put it on the bar, with the check whose pose the arm takes: the chosen one, or the one the chosen requirement's picture is read from (ADR-226), else the first "no" that has one, else the first "yes". */
  _show(more) {
    const on = this._on
    const bar = { ...on.bar, ...more }
    const posed = bar.checks.filter(c => armCheckPose(c) !== null)
    const pressed = bar.chosen?.kind === 'answer' ? bar.chosen.ref : null
    const pictured = bar.requirements.find(r => r.ref === pressed)?.requirement.kpi?.shows?.check
    bar.shown = (posed.find(c => c.ref === pressed || c.ref === pictured) ?? posed.find(c => c.status === 'fail') ?? posed[0])?.ref ?? null
    const poseChanged = bar.shown !== on.bar.shown || bar.checks !== on.bar.checks
    on.bar = bar
    this._deps.setBar(bar)
    if (poseChanged) this._deps.poseChanged()
  }
}
