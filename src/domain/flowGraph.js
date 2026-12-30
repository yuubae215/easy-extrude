/**
 * flowGraph — what is moved, by whom, from place to place, as one graph (ADR-248).
 *
 * The one reading of the declared flow for whoever draws it: the panel's Flow picture and
 * the BPMN file. Lanes are who carries. A place is where things change hands, or where they
 * start or end — Lynch's node, asked of what is carried (ADR-250): whatever a move names. And
 * two carriers that name the same place are joined through it. Ranks say how far down the
 * chain something stands; they are for drawing, never an order somebody declared.
 *
 * Pure: no THREE, no DOM.
 * @module domain/flowGraph
 */
import { resolveRobots, isRobotBaseFrame, robotNameOf } from './robotFrames.js'
import { resolveTransfers } from './transfer.js'
import { robotModelOf, ROBOT_MODEL_STATE } from './robotModel.js'
import { isViewerFrame } from './viewerFrame.js'

/** Who a lane is. */
export const CARRIER = Object.freeze({ ROBOT: 'robot', PERSON: 'person' })

/** Can this thing say what it moves? A robot's base, or a person's standpoint. */
export const carriesThings = (/** @type {any} */ obj) => isRobotBaseFrame(obj) || isViewerFrame(obj)

/** Where a hub added for a move stands: on the ground beside `near`, each beside the last (mm). */
export const hubSeedPoint = (/** @type {{x: number, y: number}|null} */ near, count = 0) => ({ x: (near?.x ?? 0) + 900, y: (near?.y ?? 0) + count * 500, z: 0 })

/**
 * @typedef {{id: string, name: string, kind: 'robot'|'person', model: string|null}} FlowLane
 * @typedef {{id: string, name: string, node: {kind?: string, arrangement?: string}|null, placeType: string|null, missing: boolean,
 *   rank: number, lane: number, slot: number}} FlowPlace
 *   `slot` = its number among the places of its lane and rank
 * @typedef {{lane: number, key: string, from: string, to: string, steps: ReadonlyArray<string>|null, order: number, rank: number, slot: number}} FlowMove
 *   `order` = its number in what its carrier declared; stands between the places of `rank` and those of the next
 * @typedef {{lanes: FlowLane[], places: FlowPlace[], moves: FlowMove[]}} FlowGraph
 */

/** The moves that lead back to a place the chain already passed. */
function backwards(/** @type {{from: string, to: string}[]} */ moves) {
  const back = new Set(), done = new Set(), open = new Set()
  const visit = (/** @type {string} */ place) => {
    open.add(place)
    for (const m of moves) if (m.from === place) {
      if (open.has(m.to)) back.add(m)
      else if (!done.has(m.to)) visit(m.to)
    }
    open.delete(place)
    done.add(place)
  }
  for (const { from } of moves) if (!done.has(from) && !moves.some(m => m.to === from)) visit(from)
  for (const { from } of moves) if (!done.has(from)) visit(from)   // a ring has no first place
  return back
}

/**
 * @param {Iterable<any>} objects  the scene's
 * @returns {FlowGraph}  every carrier has a lane, also one that moves nothing yet
 */
export function flowGraph(objects) {
  const all = [...objects], byId = new Map(all.map(o => [o.id, o]))
  const nameOf = (/** @type {string} */ id) => byId.get(id)?.name || id
  const carriers = [
    ...resolveRobots(all).map(r => ({ frame: /** @type {any} */ (r.baseFrame), kind: CARRIER.ROBOT })),
    ...all.filter(isViewerFrame).map(frame => ({ frame, kind: CARRIER.PERSON })),
  ].map(c => ({ ...c, transfers: resolveTransfers(c.frame, all) }))

  const edges = carriers.flatMap(c => c.transfers), back = backwards(/** @type {any} */ (edges)), ahead = edges.filter(e => !back.has(e))
  const rank = new Map(edges.flatMap(e => [e.from, e.to]).map(id => [id, 0]))
  for (let moved = true; moved;) {   // ends: what goes round was taken out
    moved = false
    for (const { from, to } of ahead) if (rank.get(to) <= rank.get(from)) { rank.set(to, rank.get(from) + 1); moved = true }
  }

  // Lanes in the order things pass; who moves nothing yet stands last.
  const first = (/** @type {typeof carriers[0]} */ c) => (c.transfers.length ? Math.min(...c.transfers.map(t => rank.get(t.from))) : Infinity)
  const ordered = carriers.map((c, i) => ({ c, i, at: first(c) })).sort((a, b) => (a.at === b.at ? a.i - b.i : a.at - b.at)).map(o => o.c)

  const taken = new Map()
  const slotAt = (/** @type {string} */ spot) => { const n = taken.get(spot) ?? 0; taken.set(spot, n + 1); return n }
  const moves = ordered.flatMap((c, lane) => c.transfers.map((t, order) => ({ t, lane, order, rank: rank.get(t.from) })))
    .sort((a, b) => a.rank - b.rank)
    .map(({ t, lane, order, rank }) => ({ lane, order, rank, slot: slotAt(`move ${lane} ${rank}`), key: t.key, from: t.from, to: t.to, steps: t.steps }))
  const places = [...rank].sort((a, b) => a[1] - b[1]).map(([id, r]) => {
    // Where it is put, or, for the first ones, where it is taken from.
    const lane = (moves.find(m => m.to === id && m.rank < r) ?? moves.find(m => m.from === id) ?? moves.find(m => m.to === id)).lane
    return { id, name: nameOf(id), node: byId.get(id)?.flowNode ?? null, placeType: byId.get(id)?.placeType ?? null, missing: !byId.has(id), rank: r, lane, slot: slotAt(`place ${lane} ${r}`) }
  })
  return {
    lanes: ordered.map(({ frame, kind }) => {
      const model = kind === CARRIER.ROBOT ? robotModelOf(frame) : null
      return { id: frame.id, name: kind === CARRIER.ROBOT ? robotNameOf(frame) : nameOf(frame.id), kind, model: model?.state === ROBOT_MODEL_STATE.DECLARED ? model.model.label : null }
    }),
    places, moves,
  }
}
