/**
 * DrawnBoxController — the box a thing may stand in while values are tried (ADR-270): it has every
 * place of it asked about in a session of its own, so the tried values never wait for it, and hands
 * a pulled height on to be written. It writes no document itself.
 *
 * Sole owner of that session and of the view, and sole writer of `context.drawnBox` (原則 #1 / #4 / #9).
 */
import { boxOf, boxedThings, standingOf, whyNotHigher, worldPlace } from '../context/DrawnRange.js'
import { boxCount, smallerBox } from '../context/BoxSurvey.js'
import { layoutForChecks } from '../context/LayoutReferences.js'
import { isRobotBaseFrame } from '../domain/robotFrames.js'
import { asksTheSame } from '../context/ValueSets.js'
import { openManyTrial } from '../service/ManyTrialClient.js'

/** A pulled height stops at the top of another thing from this near (mm), else at a round 10. */
const CATCH = 12
const LEAST = 10
/**
 * @typedef {{ref: string, name: string, on: string, box: import('../context/DrawnRange.js').Box, fromArm: {x: [number, number], y: [number, number]}|null, count: ReturnType<typeof boxCount>, done: boolean, mayShrink: 'all'|'around'|null, higher: string|null}} DrawnBox
 *   `on` — what it stands on; `fromArm` — the sides from the foot of the one robot, null with none or several; `mayShrink` — to where all asked places say yes, or closely around the few that do; `higher` — why no height can be pulled, null = it can
 */

export class DrawnBoxController {
  /**
   * @param {object} deps
   * @param {import('../service/ContextService.js').ContextService} deps.ctxService
   * @param {(hands: object) => import('../view/DrawnBoxView.js').DrawnBoxView} deps.createView
   * @param {(shown: DrawnBox|null) => void} deps.setShown
   * @param {(ref: string, box: import('../context/DrawnRange.js').Box, label: string) => void} deps.write  ask for the box to be written
   * @param {(values: import('../context/ManyTrial.js').Values, no: string|null) => void} deps.stand  try the thing at one place; `no` — the question that says no there
   * @param {(points: object[]) => void} deps.bringIntoView
   * @param {typeof openManyTrial} [deps.openSession]
   */
  constructor(deps) {
    this._deps = deps
    /** The thing whose box was drawn last; it is shown where several have one. @type {string|null} */
    this._last = null
    this._bring = false
    this._reading = false
    /** @type {{doc: object, client: ReturnType<typeof openManyTrial>, view: import('../view/DrawnBoxView.js').DrawnBoxView, ref: string, box: NonNullable<ReturnType<typeof boxOf>>, higher: string|null, run: number, others: string, values: object, places: import('../context/BoxSurvey.js').Place[], done: boolean, smaller: ReturnType<typeof smallerBox>, pulled: import('../context/DrawnRange.js').Box|null}|null} */
    this._on = null
  }

  /** From here on this thing's box is the one that is shown. @param {string} ref @param {boolean} bring  into view, once it is there */
  prefer(ref, bring) { this._last = ref; this._bring = bring }

  /** The bar changed: the box follows, or leaves with it. @param {{kind: string, values: object, chosen?: {kind: string}|null}|null} bar */
  sync(bar) {
    const doc = bar?.kind === 'many' ? this._deps.ctxService.getDoc() : null
    // Values kept to compare change no answer: the places stay told.
    if (doc && this._on && this._on.doc !== doc && asksTheSame(this._on.doc, doc)) this._on.doc = doc
    const boxed = doc && (doc === this._on?.doc ? [this._on.ref] : boxedThings(doc))
    const ref = boxed?.includes(this._last) ? this._last : boxed?.[0] ?? null
    if (ref === null) { this.close(); return }
    if (this._on?.doc !== doc || this._on.ref !== ref) this._open(doc, ref)
    const on = this._on, sides = this._sides(), values = bar.values
    // An answer being read about has its own numbers where the arrows are.
    const reading = bar.chosen?.kind === 'answer'
    const others = JSON.stringify(Object.entries(values).filter(([v]) => !sides.includes(v)))
    if (on.values === values && reading === this._reading) return
    on.values = values
    this._reading = reading
    if (others !== on.others) {
      Object.assign(on, { others, places: [], done: false, smaller: null })
      on.client.send({ kind: 'box', run: ++on.run, values, sides })
    }
    this._draw()
    if (this._bring) { this._bring = false; this._deps.bringIntoView(on.view.points()) }
  }

  _open(doc, ref) {
    const before = this._on
    before?.client.close()
    const view = before?.view ?? this._deps.createView({ onPull: (which, by, done) => this._pull(which, by, done), onStep: (which, by) => { this._pull(which, by, false); this._pull(which, by, true) } })
    // The bar says it when the workers cannot be loaded, and what fails.
    const client = (this._deps.openSession ?? openManyTrial)(reply => this._onReply(client, reply), e => console.error('[DrawnBoxController]', e.message))
    this._on = { doc, client, view, ref, box: boxOf(doc, ref), higher: whyNotHigher(doc, ref), run: 0, others: '', values: null, places: [], done: false, smaller: null, pulled: null }
    client.send(this._deps.ctxService.askingRequest())
  }

  close() {
    if (!this._on) return
    this._on.client.close()
    this._on.view.dispose()
    this._on = null
    this._deps.setShown(null)
  }

  /** The values that are the sides of the box. @returns {string[]} */
  _sides() { const { x, y, height } = this._on.box.values; return height === null ? [x, y] : [x, y, height] }

  /** A value of a side as the number written there: a place may have a fixed number beside its value. */
  _written(at) {
    const { box } = this._on, { variables } = this._on.doc
    return at.map((v, i) => v + [box.x, box.y, box.height][i][0] - variables.find(d => d.ref === this._sides()[i]).domain[0])
  }

  _onReply(client, reply) {
    const on = this._on
    if (!on || client !== on.client || reply.kind !== 'box' || reply.run !== on.run) return
    on.places = [...on.places, ...reply.places]
    on.done = reply.done
    on.smaller = on.done ? smallerBox(on.places) : null
    this._draw()
  }

  _draw() {
    const on = this._on, standing = standingOf(on.doc, on.ref, on.values)
    if (!standing) { on.view.show(null, []); return }
    const box = on.pulled ?? on.box, height = standing.on.size.z, [low, high] = box.height ?? [height, height]
    const world = (x, y, h) => worldPlace(standing, x, y, h)
    const corners = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([i, j]) => world(box.x[i], box.y[j], 0))
    // While a height is pulled the old places would stand outside it.
    const places = on.pulled ? [] : on.places.map(p => { const [x, y, h = height] = this._written(p.at); return { at: world(x, y, h), yes: p.no === null, apart: 0 } })
    const across = new Set(on.places.map(p => p.at[0])).size, apart = Math.min(...[box.x, box.y].map(([a, b]) => b - a)) / Math.max(1, across - 1)
    for (const p of places) p.apart = apart
    on.view.show({ corners, low: world(0, 0, low).z, high: world(0, 0, high).z, mayPull: on.higher === null && !this._reading, words: on.pulled ? (low === high ? `Height ${high}` : `Height ${low} to ${high} mm`) : '' }, places)
    const count = boxCount(on.places)
    this._deps.setShown({ ref: on.ref, name: on.doc.specification.layout.entities.find(e => e.ref === on.ref).name ?? on.ref, on: standing.on.name, box, fromArm: this._fromArm(world, box), count, done: on.done, mayShrink: on.smaller?.kind ?? null, higher: on.higher })
  }

  _fromArm(world, box) {
    const feet = (layoutForChecks(this._on.doc)?.entities ?? []).filter(e => isRobotBaseFrame(e) && typeof e.position?.x === 'number')
    if (feet.length !== 1) return null
    const [a, b] = [world(box.x[0], box.y[0], 0), world(box.x[1], box.y[1], 0)], from = k => /** @type {[number, number]} */ ([a[k], b[k]].map(v => Math.round(v - feet[0].position[k])).sort((p, q) => p - q))
    return { x: from('x'), y: from('y') }
  }

  /** One end of the height pulled by so many mm. Let go, it is asked to be written. */
  _pull(which, by, done) {
    const on = this._on
    if (!on || on.higher !== null) return
    const now = standingOf(on.doc, on.ref, on.values).on.size.z, [low, high] = on.box.height ?? [now, now], to = this._caught((which === 'high' ? high : low) + by)
    const height = which === 'high' ? [low, Math.max(low, to)] : [Math.min(high, Math.max(LEAST, to)), high]
    on.pulled = { ...on.box, height: /** @type {[number, number]} */ (height) }
    if (!done) { this._draw(); return }
    const { pulled } = on, same = height[0] === low && height[1] === high
    on.pulled = null
    this._draw()
    if (!same) this._deps.write(on.ref, height[1] > height[0] ? pulled : { ...pulled, height: null }, 'Pull the range of heights')
  }

  /** The tops of the other things are where heights meet. */
  _caught(height) {
    const { doc, ref, values } = this._on, { on } = standingOf(doc, ref, values), floor = on.pose.position.z - on.size.z / 2
    const tops = (layoutForChecks(doc).entities ?? []).filter(e => e.type === 'Solid' && ![ref, on.ref].includes(e.ref) && typeof e.position?.z === 'number' && typeof e.dimensions?.z === 'number').map(e => e.position.z + e.dimensions.z / 2 - floor)
    const near = tops.filter(t => Math.abs(t - height) < CATCH).sort((a, b) => Math.abs(a - height) - Math.abs(b - height))[0]
    return near === undefined ? Math.round(height / 10) * 10 : Math.round(near * 1000) / 1000
  }

  /** Make the box as small as `mayShrink` says. */
  shrink() {
    const on = this._on, found = on?.smaller?.sides
    if (!found) return
    const ends = [0, 1].map(i => this._written(found.map(side => side[i]))), side = i => /** @type {[number, number]} */ ([ends[0][i], ends[1][i]])
    this._deps.write(on.ref, { x: side(0), y: side(1), height: found.length === 3 ? side(2) : null }, 'Shrink the range')
  }

  /** A finger on the canvas: does it touch a place of the box? @param {number} x @param {number} y @returns {boolean} */
  isOnPlace(x, y) { return this._on !== null && this._on.pulled === null && this._on.view.placeAt(x, y) !== null }

  /** Put the thing there, and have the answer that says no read about. */
  standAt(x, y) {
    const on = this._on, index = on?.view.placeAt(x, y) ?? null
    if (index === null) return
    const { at, no } = on.places[index]
    this._deps.stand({ ...on.values, ...Object.fromEntries(this._sides().map((ref, i) => [ref, at[i]])) }, no)
  }

  tick(camera, renderer, drawing) { this._on?.view.tick(camera, renderer, drawing) }
}
