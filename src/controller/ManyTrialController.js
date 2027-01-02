/**
 * ManyTrialController — several values tried together under the 3D view (ADR-215): it sends the
 * values to be answered, draws what they move, and puts the answers, the ranges and the
 * proposal on the bar as they arrive. It never writes to the document.
 *
 * It also has the arm play one cycle with these values (ADR-221): `CyclePlayer` says which moment,
 * and here the arm, the jaw and the part are brought to it.
 *
 * It has the pose of an answer looked at by another tool (ADR-259): asked by a press, told beside the answer, and gone when either changes.
 *
 * Sole owner of the workers, the drawn ghosts, the tried tools and the part a cycle carries; all of them live from `open`
 * to `close` (原則 #9).
 */
import { TrialView } from '../view/TrialView.js'
import { asksTheSame, sameValues, setLabel } from '../context/ValueSets.js'
import { orderOf, orderToAsk } from '../context/PlanOrder.js'
import { WAY, withPlan } from '../context/PlanSearch.js'
import { startOf } from '../context/ManyTrial.js'
import { armCheckPose } from '../context/SensingCheckOffers.js'
import { openManyTrial } from '../service/ManyTrialClient.js'
import { openProof } from '../service/ProofClient.js'
import { EVIDENCE, evidenceOf, poseClaimOf } from '../context/PoseEvidence.js'
import { FLOW_NODE_ARRANGEMENT } from '../domain/flowNode.js'
import { TAKEN } from '../context/SupplySurvey.js'
import { cycleAsked } from '../context/CycleTrial.js'
import { PART_AT } from '../view/CycleMotionMath.js'
import { composePose } from '../domain/carriedFrames.js'
import { prefersReducedMotion } from '../theme/motion.js'
import { CyclePlayer } from './CyclePlayer.js'

/**
 * @typedef {{ref: string, label: string, by: string|null, note: string, values: import('../context/ManyTrial.js').Values, missing: string[], count: {yes: number, asked: number}|null}} KeptSet
 *   `values` — one for every knob: what the set does not name (`missing`) stays as decided; `count` — null while it is asked
 * @typedef {{kind: 'many', knobs: import('../context/ManyTrial.js').Knob[], places: Record<string, {ref: string, name: string}[]>, values: import('../context/ManyTrial.js').Values, following: import('../context/FollowingNumbers.js').FollowingNumber[], numbers: import('../context/MachineNumbers.js').MachineNumber[], drives: import('../context/MachineNumbers.js').JawDrive[], moved: string|null, start: import('../context/ManyTrial.js').Values,
 *   hasCycle: boolean, answered: boolean, fixed: string[], requirements: object[], checks: object[], open: string[],
 *   ranges: Record<string, {ranges: {from: number, to: number}[], current: boolean}>,
 *   proposal: {kind: 'not_asked'}|{kind: 'searching'}|import('../context/TrialProposal.js').Found|import('../context/TrialProposal.js').None,
 *   plans: {shown: boolean, from: import('../context/ManyTrial.js').Values, list: import('../context/PlanSearch.js').Plan[], looking: boolean, stopped: boolean}|null, order: import('../context/PlanOrder.js').PlanOrder, asksOrder: import('../context/PlanOrder.js').PlanOrder|null,
 *   sets: KeptSet[], holder: {ref: string, name: string, arrangement: string|null, seed: number, lean: import('../context/TrayLean.js').Lean|null}|null, supply: ((import('../context/SupplySurvey.js').Supply|{blockedBy: string[]}) & {current: boolean})|null, place: number|null, why: {place: number, current: boolean, why: import('../context/WhyNot.js').Why, changes: import('../context/WhyNot.js').Change[]|null}|null, emptying: {gone: number[], seconds: number|null, left: object[]|null}|null, told: boolean, decided: boolean, refusal: string|null, along: string[], chosen: {kind: 'answer'|'value'|'set'|'decide'|'supply'|'group', ref: string}|null, evidence: import('../context/PoseEvidence.js').Evidence|null, shown: string|null}} ManyBar
 *   `following` — the numbers the values decide by a formula; `numbers` — what only the real machine can tell; `drives` — what closes each jaw; `holder` — the tray the carried part lies in, `supply` — the part at every place it may lie at, `place` — the one of them the arm goes for, `why` — what stops that one, null while it is a yes or not told yet; `emptying` — the tray while one after another is taken: those `gone`, in how long, and `left` once no more can be; `moved` — the value somebody moved last, null when all were set at once; `hasCycle` — the document says where a part is put down, so a cycle can be played; `answered` — false until the first answers are in; `fixed` — the values somebody locked: nothing proposed moves them, nor a slider; `current` — false while a range is still the one of the values before;
 *   `plans` — the plans that pass (ADR-273), found from the values `from`, in the order they were found; null = nobody asked, or the values were moved since; `shown` — they stand where the sliders do; `order` — the order of the document they are listed in; `asksOrder` — the order that would have put the plan just decided on first: asked whether to keep to it;
 *   `evidence` — what another tool says about the pose of the answer that is read about; null = nobody has asked (ADR-259)
 *   `told` — the answers are about these values, not the ones before; `decided` — the values it was opened with are decided and approved; `refusal` — what stands in the way of deciding on these values (ADR-219); `along` — what is decided along with them; `sets` — the kept sets of the document; `chosen` — the answer, the value, the set or the group of answers somebody pressed to read about; `shown` — the check whose pose the arm stands in
 */

/** Before the first part is taken out. */
const NOTHING_GONE = Object.freeze({ gone: [], seconds: 0, left: null })
const askedFor = (run, gone) => `${run}:${gone.join()}`
const isLoose = (holder) => holder?.arrangement === FLOW_NODE_ARRANGEMENT.SCATTERED || holder?.arrangement === FLOW_NODE_ARRANGEMENT.BULK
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
   * @param {(ref: string, size: object, look?: import('../view/CyclePartView.js').PartLook) => import('../view/CyclePartView.js').CyclePartView} deps.createPart
   * @param {(refs: string[], drawn: boolean) => void} deps.drawDecided  draw these things where the document has them, or not
   */
  constructor(deps) {
    this._deps = deps
    /** @type {{bar: ManyBar, client: ReturnType<typeof openManyTrial>, view: TrialView, run: number, tools: Map<string|null, object>, away: string[], doc: object, things: object[], frame: object|null, part: import('../view/CyclePartView.js').CyclePartView|null, lying: {places: object[]|null, goes: number|null, emptying: object|null, target: string|null, parts: import('../view/CyclePartView.js').CyclePartView[]}}|null} 0..1; `away` — the things drawn where they are tried instead; `doc` — the document the answers are about;
     *  `things` — what the values move; `frame` — the moment of a cycle the arm is in; `part` — the part of that cycle, `0..1`; `finders` — the workers that look for plans, `0..2`, one for each way on from the first plan; `own` — the values somebody set themselves, and which of them last: what is proposed changes these, and `proposed` is what was; `next` — the part to take after the one in the hand, `asked` — for which it was asked; `lying` — the others in the tray, and the part that is not drawn while they are */
    this._on = null
    this._player = new CyclePlayer({
      ask: () => this._askCycle(),
      ended: () => this._cycleEnded(),
      // Off: the next one is the drawn part's again.
      show: shown => { if (shown === null && this._on && (this._on.bar.place !== null || this._on.bar.emptying)) { this._show({ place: null, emptying: null }); this._askWhy() } deps.setCycle(shown) },
      draw: frame => this._drawCycle(frame),
      reduced: prefersReducedMotion,
    })
  }

  get isOpen() { return this._on !== null }

  /**
   * @param {import('../context/ManyTrial.js').Values|null} [values]  where to begin; null = as decided
   * @param {string|null} [moved]  the one of them somebody moved last
   * @returns {ManyBar|null}  null = the document has fewer than two values to move
   */
  open(values = null, moved = null) {
    this.close()
    const many = this._deps.ctxService.manyTrialOf()
    if (!many) return null
    const start = startOf(many.knobs)
    // A range drawn anew may leave a tried value outside (ADR-270): that one begins as decided.
    const scales = new Map(many.knobs.map(k => [k.ref, k.scale])), kept = Object.fromEntries(Object.entries(values ?? {}).filter(([ref, v]) => ref in start && v >= scales.get(ref).from && v <= scales.get(ref).to))
    const client = openManyTrial(reply => this._onReply(reply), e => this._deps.failed(e.message), () => this._deps.inPlace())
    this._on = {
      client, proof: openProof(), view: this._deps.createView(), run: 0, finders: [], tools: new Map(), away: [], doc: this._deps.ctxService.getDoc(), things: [], frame: null, part: null, next: null, asked: '', lying: { places: null, goes: null, emptying: null, target: null, parts: [] },
      bar: { kind: 'many', knobs: many.knobs, places: many.places, start, values: { ...start, ...kept }, following: this._deps.ctxService.followingOf({ ...start, ...kept }), numbers: this._deps.ctxService.machineNumbersOf(), drives: this._deps.ctxService.jawDrivesOf(), moved: moved !== null && moved in start ? moved : null, hasCycle: cycleAsked(this._deps.ctxService.getDoc()) !== null, answered: false, fixed: [], requirements: [], checks: [], open: [], ranges: {}, proposal: NOT_ASKED, holder: this._deps.ctxService.holderOfCarried(), supply: null, place: null, why: null, emptying: null, sets: [], plans: null, order: orderOf(this._deps.ctxService.getDoc()), asksOrder: null, told: false, ...this._deps.ctxService.standingOf(start, { ...start, ...kept }), chosen: null, evidence: null, shown: null },
    }
    this._on.own = { values: this._on.bar.values, moved: this._on.bar.moved, proposed: null }
    client.send(many.request)
    this._ask(this._on.bar.moved)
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
      const { chosen, fixed, holder, supply, place, emptying } = on.bar, now = this._deps.ctxService.holderOfCarried()
      const asBefore = holder?.ref === now?.ref && holder?.arrangement === now?.arrangement, sameHeap = asBefore && holder?.seed === now?.seed
      const opened = () => {
        const bar = this.open(on.bar.values, on.bar.moved)
        if (!bar) return null
        if (holder && asBefore) Object.assign(bar, { ...(sameHeap ? { place, emptying: emptying && NOTHING_GONE } : {}), supply: supply && { ...supply, current: false } })
        bar.chosen = chosen?.kind === 'answer' || chosen?.kind === 'supply' || chosen?.kind === 'group' || (chosen?.kind === 'value' && chosen.ref in bar.values) ? chosen : null
        this._fix(fixed.filter(ref => ref in bar.values))
        return this._on.bar
      }
      return cycleAsked(doc) && sameHeap ? this._player.through(opened) : opened()
    }
    on.doc = doc
    const sets = this._keptSets(), { chosen } = on.bar
    on.client.send({ kind: 'sets', sets })
    on.bar = { ...on.bar, sets, order: orderOf(doc), chosen: chosen?.kind === 'set' && !sets.some(s => s.ref === chosen.ref) ? null : chosen }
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
    else this._go(set.values, null, { kind: 'set', ref }, { leavesPlans: false })
  }

  /** One value moved. @param {string} ref @param {number} value */
  setValue(ref, value) {
    if (this._on && !this._on.bar.fixed.includes(ref)) this._go({ ...this._on.bar.values, [ref]: value }, ref)
  }

  /**
   * Lock a value where it stands, or let it go: what is proposed from here on leaves it alone. The answers and the
   * ranges stay, for no value moved. A kept set or `Start again` is all of its values, a locked one too. @param {string} ref
   */
  toggleFixed(ref) {
    if (!this._on || !(ref in this._on.bar.values)) return
    const { fixed, told, open, requirements, checks } = this._on.bar
    this._fix(fixed.includes(ref) ? fixed.filter(f => f !== ref) : [...fixed, ref])
    if (told && [...requirements, ...checks].some(r => r.status !== 'pass' && !open.includes(r.ref))) this._on.bar.proposal = { kind: 'searching' }
    this._deps.setBar(this._on.bar)
    this._askWhy()
  }

  _fix(fixed) {
    this._on.bar = { ...this._on.bar, fixed }
    this._on.client.send({ kind: 'fix', fixed })
    this._dropPlans()
  }

  /** The proposed values, tried like any other. */
  takeProposal() {
    const proposal = this._on?.bar.proposal
    const values = proposal?.kind === 'found' ? proposal.values : proposal?.kind === 'none' ? proposal.concession?.values : null
    if (values) this._go(values, null, undefined, { proposed: proposal.kind === 'found' })
  }

  /**
   * The plans that pass, where the sliders stand; pressed again, the sliders are back (ADR-273). They are looked for once, in
   * two workers of their own, from the values somebody set themselves: a proposal taken before is the first of them.
   */
  pressPlans() {
    const on = this._on
    if (!on) return
    const chosen = on.bar.chosen?.kind === 'set' ? on.bar.chosen : null
    if (on.bar.plans) { this._show({ plans: { ...on.bar.plans, shown: !on.bar.plans.shown }, chosen }); return }
    const { fixed, values } = on.bar, from = { ...on.own.values, ...Object.fromEntries(fixed.map(ref => [ref, values[ref]])) }
    const asked = { kind: /** @type {const} */ ('plans'), run: 1, values: from, moved: on.own.moved, fixed, proposed: fixed.every(ref => on.own.proposed?.[ref] === from[ref]) ? on.own.proposed : null }
    const open = (/** @type {(reply: import('../context/ManyTrialSession.js').Reply) => void} */ told) => {
      const finder = openManyTrial(reply => { if (this._on?.finders.includes(finder)) told(reply) }, e => this._deps.failed(e.message), () => this._deps.inPlace())
      on.finders.push(finder)
      finder.send(this._deps.ctxService.askingRequest())
      return finder
    }
    const done = (/** @type {ReturnType<typeof openManyTrial>} */ finder, /** @type {boolean} */ stopped) => {
      finder.close()
      on.finders = on.finders.filter(f => f !== finder)
      const { plans } = on.bar
      this._show({ plans: { ...plans, looking: on.finders.length > 0, stopped: plans.stopped || stopped } })
    }
    let first = /** @type {import('../context/PlanSearch.js').Plan|null} */ (null)
    const roomier = open(reply => {
      if (reply.kind === 'plan') {
        this._addPlan(reply.plan)
        if (first) return
        first = reply.plan
        faster.send({ ...asked, ways: [WAY.FAST], first })
      } else if (reply.kind === 'plans') {
        if (!first) done(faster, false)   // no way on from nothing
        done(roomier, reply.stopped)
      }
    })
    const faster = open(reply => {
      if (reply.kind === 'plan') this._addPlan(reply.plan)
      else if (reply.kind === 'plans') done(faster, reply.stopped)
    })
    roomier.send({ ...asked, ways: [WAY.ROOM] })
    this._show({ plans: { shown: true, from, list: [], looking: true, stopped: false }, asksOrder: null, chosen })
  }

  /** A plan is tried like any other values. @param {import('../context/PlanSearch.js').Plan} plan */
  takePlan(plan) { if (this._on && !sameValues(plan.values, this._on.bar.values)) this._go(plan.values, null, null, { proposed: true, leavesPlans: false }) }

  /** @param {import('../context/PlanSearch.js').Plan} plan */
  _addPlan(plan) {
    const { plans, values } = this._on.bar
    this._show({ plans: { ...plans, list: withPlan(plans.list, plan, p => sameValues(p.values, values)) } })
  }

  /** They were about other values, or about others being fixed. */
  _dropPlans() {
    for (const finder of this._on.finders ?? []) finder.close()
    if (this._on.own) this._on.own.proposed = null
    this._on.finders = []
    this._on.bar = { ...this._on.bar, plans: null }
  }

  /** The order that puts the plan in the bar first, where the one in use does not; null = nothing to ask. */
  orderToAsk() {
    const { plans, values, order } = this._on?.bar ?? {}
    return plans ? orderToAsk(plans.list, plans.list.find(p => sameValues(p.values, values)), order) : null
  }

  /** Ask whether to keep to this order from now on; null = it was answered. @param {import('../context/PlanOrder.js').PlanOrder|null} order */
  askOrder(order) { if (this._on && this._on.bar.asksOrder !== order) this._show({ asksOrder: order, chosen: null }) }

  /** All of these at once, and what is read about then. @param {import('../context/ManyTrial.js').Values} values @param {string|null} answer  an answer's ref */
  tryThese(values, answer) { if (this._on) this._go(values, null, answer === null ? null : { kind: 'answer', ref: answer }) }

  /** Back to the values it was opened with. */
  startAgain() { if (this._on) this._go(this._on.bar.start, null, undefined, { leavesPlans: false }) }

  /**
   * An answer was pressed: its reasons are said, and the arm takes its pose if it has one. Or a value:
   * what it means and what it moves. Pressed again, it is let go.
   * @param {'answer'|'value'|'set'|'decide'|'supply'|'group'} kind @param {string} ref
   */
  choose(kind, ref) {
    if (!this._on) return
    const { bar } = this._on
    if (kind === 'answer') this._player.stop()   // its pose is asked for
    this._show({ chosen: bar.chosen?.kind === kind && bar.chosen.ref === ref ? null : { kind, ref } })
  }

  /** The pose of the answer that is read about is looked at by another tool. The answer and the count stay what they are. */
  async checkPose() {
    const on = this._on, check = on?.bar.told && on.bar.chosen?.kind === 'answer' && on.bar.checks.find(c => c.ref === on.bar.chosen.ref), claim = check && poseClaimOf(check)
    if (!claim || on.bar.evidence?.kind === EVIDENCE.ASKING) return
    this._player.stop()   // the pose that is asked about is the one that is shown
    const asking = { kind: EVIDENCE.ASKING }
    this._show({ evidence: asking })
    let evidence
    try {
      const { question, notHanded } = this._deps.ctxService.poseQuestionOf(check, on.bar.values)
      evidence = evidenceOf(claim, await on.proof.ask(question), notHanded)
    } catch (e) {
      evidence = { kind: EVIDENCE.CANNOT_TELL, reason: e.message }
    }
    // Another value, another answer or a closed bar since: this is about nothing that is there.
    if (this._on === on && on.bar.evidence === asking) this._show({ evidence })
  }

  /** @param {string|null|undefined} tcpId  a scene id @returns {{mount: object, hand: object|null, carried: Map<string, import('../domain/carriedFrames.js').Pose>}|null}  `carried` by scene id */
  triedToolOf(tcpId) {
    const tool = this._on?.tools.get(tcpId ?? null) ?? null, frame = this._on?.frame
    if (!tool?.hand || !frame?.grip || frame.plan.width === null || this._deps.sceneIdOf(frame.plan.tcp) !== tcpId) return tool
    // The jaw closes on the part. By whole mm: each size is a hand built anew.
    const { maxOpening } = tool.hand
    return { ...tool, hand: { ...tool.hand, opening: Math.round(maxOpening + (frame.plan.width - maxOpening) * frame.grip) } }
  }

  /** The pose a cycle has the arm in, or null while none is played. @returns {{robot: string, joints: number[]}|null} */
  cyclePose() {
    const frame = this._on?.frame
    return frame?.joints ? { robot: frame.plan.robot, joints: frame.joints } : null
  }

  /** The cycle's one button. Where parts lie loose it empties the tray (ADR-229): the drawn one alone would be a cycle nobody sees there. */
  pressCycle() {
    if (!this._on?.bar.hasCycle) return
    const { supply, place, holder, emptying } = this._on.bar, stopped = this._on.frame?.plan.kind === 'none' && place !== null
    if (isLoose(holder) && !emptying && !supply?.blockedBy && (!this._player.isOn || stopped)) this.emptyTray()
    else this._player.press()
  }

  /** One part after another, from the top; pressed again it ends, and all of them lie there again. */
  emptyTray() {
    if (!this._on) return
    if (this._on.bar.emptying) { this._player.stop(); return }
    this._on.next = null
    this._show({ emptying: NOTHING_GONE, place: null })
    this._askWhy()
    this._player.restart()
  }

  /** Ask for the cycle to play: the next part of a tray that is emptied, or the one that is pressed, or the drawn one. */
  _askCycle() {
    const { client, run, bar: { values, place, emptying }, next } = this._on
    if (!emptying) client.send({ kind: 'cycle', run, values, place })
    else if (next?.gone.length === emptying.gone.length) this._takeNext(next)
    else if (this._on.asked !== askedFor(run, emptying.gone)) this._askNext(emptying.gone)
  }

  _askNext(gone) {
    const { client, run, bar: { values } } = this._on
    this._on.asked = askedFor(run, gone)
    client.send({ kind: 'empty', run, values, gone })
  }

  /** Go for it, and have the one after it worked out meanwhile. */
  _takeNext({ gone, plan }) {
    const way = plan.kind === 'way'
    this._on.next = null
    this._show({ place: way ? plan.index : null, ...(way ? {} : { emptying: { ...this._on.bar.emptying, left: plan.left ?? [] } }) })
    this._player.planned(way ? plan : { ...plan, taken: gone.length, seconds: this._on.bar.emptying.seconds })
    if (way) this._askNext([...gone, plan.index])
  }

  /** A cycle was played to its end. @returns {boolean}  does another part follow? */
  _cycleEnded() {
    const { emptying } = this._on.bar, plan = this._on.frame?.plan
    if (!emptying || plan?.index === undefined) return false
    this._show({ emptying: { ...emptying, gone: [...emptying.gone, plan.index], seconds: plan.seconds === null || emptying.seconds === null ? null : emptying.seconds + plan.seconds } })
    this._player.restart()
    return true
  }

  /** The part at one of the places it may lie at: the arm goes for that one (ADR-229). Pressed again, the drawn one is played no more. @param {number} index */
  playPlace(index) {
    if (!this._on) return
    if (this._on.bar.place === index && !this._on.bar.emptying) { this._player.stop(); return }
    this._show({ place: index, emptying: null })
    this._askWhy()
    this._player.restart()
  }

  /** Have it told what stops the part that is gone for, once it is known to be no yes; with none, the asking ends. */
  _askWhy() {
    const { client, run, bar: { supply, place, values, why, emptying } } = this._on
    if (place !== null && !supply?.current) return   // asked when that is told
    const no = place !== null && !emptying && supply.places && supply.places[place]?.how !== TAKEN.YES
    client.send({ kind: 'why', run, values, place: no ? place : null })
    // What was pressed last is read about: what was read before makes room for it.
    if (no ? why?.place !== place : why) this._show({ why: null, ...(no ? { chosen: null } : {}) })
  }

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
      on.part = frame && this._deps.createPart(target, cycle.size)
    }
    on.frame = frame
    this._drawThings()
    this._deps.poseChanged()
    if (!frame) return
    const { partAt } = frame, stand = partAt === PART_AT.PUT ? cycle.put : cycle.pick
    const hand = partAt === PART_AT.HAND ? this._deps.handOf(this._deps.sceneIdOf(frame.plan.tcp)) : null
    const held = hand && composePose(hand, cycle.held)
    on.part.stand(held ? { ...held, position: { ...held.position, z: held.position.z - frame.fallen } } : { position: stand.center, rotation: stand.rotation })
  }

  /** What the values move, and which things of the scene are not drawn for it. A thing stands in one place: beside itself it would read as two. */
  _drawThings() {
    this._drawLying()
    const on = this._on, played = on.frame?.plan.target ?? on.lying.target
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

  /**
   * The parts that lie in the tray, all but the one the arm goes for, each in the colour of its answer (ADR-229); while the tray is emptied no colour, for the answers were of a full one. Not
   * while the answers are of other values, for the tray may stand elsewhere, nor while the drawn part is carried, for that is asked alone.
   */
  _drawLying() {
    const on = this._on, { supply, emptying } = on.bar, plan = on.frame?.plan, goes = plan?.index ?? null
    const shown = supply?.current && supply.places && (!plan || goes !== null) ? supply.places : null
    if (on.lying.places === shown && on.lying.goes === goes && on.lying.emptying === emptying) return
    for (const part of on.lying.parts) part.dispose()
    const target = cycleAsked(on.doc)?.carry.predicate.target
    on.lying = { places: shown, goes, emptying, target: shown ? target : null, parts: (shown ?? []).filter((_, i) => i !== goes && !emptying?.gone.includes(i)).map(({ stand, how }) => {
      const part = this._deps.createPart(target, supply.size, { tone: emptying ? (emptying.left ? 'fail' : null) : how === TAKEN.YES ? 'pass' : 'fail', faint: goes !== null })
      part.stand(stand)
      return part
    }) }
  }

  get values() { return this._on?.bar.values ?? null }

  close() {
    if (!this._on) return
    this._player.stop()
    this._on.client.close()
    for (const finder of this._on.finders) finder.close()
    this._on.proof.close()
    for (const part of this._on.lying.parts) part.dispose()
    this._on.view.dispose()
    this._deps.drawDecided(this._on.away, true)
    this._on = null
  }

  /**
   * @param {ManyBar['chosen']} [chosen]  what is read about from here on; a set is let go when its values are left
   * @param {{proposed?: boolean, leavesPlans?: boolean}} [how]  `proposed` — the values are an answer to those somebody set, which stay what plans are found from
   */
  _go(values, moved, chosen = this._on.bar.chosen?.kind === 'set' ? null : this._on.bar.chosen, { proposed = false, leavesPlans = !proposed } = {}) {
    if (!proposed) this._on.own = { values, moved, proposed: null }
    if (leavesPlans) this._dropPlans()
    const { bar } = this._on
    // A knob's range depends on the others only: moving one leaves its own as it is.
    const ranges = Object.fromEntries(Object.entries(bar.ranges).map(([ref, r]) => [ref, { ...r, current: r.current && ref === moved }]))
    this._on.bar = { ...bar, values, evidence: null, following: this._deps.ctxService.followingOf(values), moved, ranges, proposal: NOT_ASKED, asksOrder: null, supply: bar.supply && { ...bar.supply, current: false }, why: bar.why && { ...bar.why, current: false }, emptying: bar.emptying && NOTHING_GONE, chosen, told: false, ...this._deps.ctxService.standingOf(bar.start, values) }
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
    if (reply.kind === 'supply') { this._show({ supply: { ...reply.supply, current: true } }); this._askWhy(); return }
    if (reply.kind === 'why') { if (reply.place === on.bar.place && !on.bar.emptying) this._show({ why: { place: reply.place, current: true, why: reply.why, changes: reply.changes } }); return }
    if (reply.kind === 'cycle') { if (!on.bar.emptying) this._player.planned(reply.plan); return }
    if (reply.kind === 'next') {
      if (!on.bar.emptying) return
      if (reply.gone.length === on.bar.emptying.gone.length && this._player.isAsking) this._takeNext(reply)
      else on.next = reply
      return
    }
    if (reply.kind === 'answers') {
      const rows = this._deps.ctxService.rowsOfMany(on.bar.values, reply.answers)
      const refused = reply.answers.some(([id, a]) => a.status !== 'pass' && !reply.open.includes(id))
      this._show({ ...rows, open: reply.open, answered: true, told: true, proposal: refused ? { kind: 'searching' } : NOT_ASKED })
      this._player.answered()
    } else if (reply.kind === 'range') {
      this._show({ ranges: { ...on.bar.ranges, [reply.ref]: { ranges: reply.ranges, current: true } } })
    } else {
      if (reply.proposal?.kind === 'found' && on.own.values === on.bar.values) on.own.proposed = reply.proposal.values
      this._show({ proposal: reply.proposal ?? NOT_ASKED })
    }
  }

  /** Put it on the bar, with the check whose pose the arm takes: the chosen one, or the one the chosen requirement's picture is read from (ADR-226), else the first "no" that has one, else the first "yes". */
  _show(more) {
    const on = this._on
    const bar = { ...on.bar, ...more }
    if (bar.chosen !== on.bar.chosen || bar.checks !== on.bar.checks) bar.evidence = null
    const posed = bar.checks.filter(c => armCheckPose(c) !== null)
    const pressed = bar.chosen?.kind === 'answer' ? bar.chosen.ref : null
    const pictured = bar.requirements.find(r => r.ref === pressed)?.requirement.kpi, readFrom = pictured?.shows?.check ?? pictured?.measuredBy
    bar.shown = (posed.find(c => c.ref === pressed || c.ref === readFrom) ?? posed.find(c => c.status === 'fail') ?? posed[0])?.ref ?? null
    const poseChanged = bar.shown !== on.bar.shown || bar.checks !== on.bar.checks
    on.bar = bar
    this._deps.setBar(bar)
    this._drawThings()
    if (poseChanged) this._deps.poseChanged()
  }
}
