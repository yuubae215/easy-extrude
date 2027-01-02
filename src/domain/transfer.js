/**
 * transfer — what a robot moves, from where to where (ADR-178 S2).
 *
 * ## The word
 *
 * A TRANSFER is one directed edge of the material flow:
 *
 *   from ──(transfer, by this robot)──▶ to
 *
 * The objects on either side are the edge's NODES (ADR-181 D1 — not
 * "terminals": a buffer is one transfer's `to` and the next one's `from`).
 * What a node IS — pallet, conveyor, how things lie on it, whether it moves —
 * is the node's own declaration (`src/domain/flowNode.js`), never the edge's.
 * Below, "end" means "the node on that side".
 *
 * The robot picks at the `from` end and puts at the `to` end. "pick" and
 * "place" are not field names: they say what happens AT an end, while
 * `from` / `to` say which way the edge points — two facts, two words
 * (原則 #33; owner 2026-12-10, S2 俯瞰 Q1). They are also taken elsewhere:
 * the verb `place` (move an object) and the grasp side's pickable /
 * pick-sequence. Chained, transfers are the material-flow graph
 * (conveyor → robot A → buffer → robot B → pallet).
 *
 * ## Where it lives, how many
 *
 * Declared on the robot's base frame, or on a person's standpoint (ADR-248 D3), as `transfers: [{from, to, steps?}]` — the
 * robot owns "I move things from X to Y" (ADR-164: a declaration lives on the
 * entity that owns the fact). 0, 1 or many per robot (owner 2026-12-10, Q2).
 * Which one is said by the pair (`from`, `to`): the same pair twice is refused
 * (`transferKey`). The swing, and so the estimate, is per transfer; nothing
 * here adds transfers up — no word says whether two transfers alternate or
 * overlap, and no row was measured that way.
 *
 * In the DOCUMENT `from` / `to` are layout refs; on the SCENE they are scene
 * ids (the compiler maps one to the other, as for `parentRef`). An end whose
 * id names nothing on the scene is kept, never dropped: the transfer is BROKEN
 * and says which end (the grasp relation's discipline — ADR-164 D2).
 *
 * ## Task name
 *
 * What a transfer does is not declared on it: its NAME is derived from the two
 * nodes (`taskNameOf` — `src/domain/transferTask.js`, ADR-181 D5). The steps
 * between are the transfer's own (`steps`, D4). Until ADR-181 S4 a transfer
 * also carried a declared `task` word (ADR-178 S2); S4 retired it — a
 * document that still has one is refused with the reason and what to declare
 * on the nodes instead (S4 Q1 (a)): there is no migration rule, as nothing
 * was in operation yet (ADR-181 D6, the same judgement as ADR-179 D2).
 *
 * Pure: no THREE, no DOM — loads under bare `node --test`.
 *
 * @module domain/transfer
 */

import { ESTIMATE_KIND, estimateThroughput, cameraConfigurationFor, swingOf, azimuthJ1Error } from './throughputEstimate.js'
import { mToMM } from './worldUnits.js'
import { isRobotBaseFrame, isRobotFlangeFrame, isRobotTcpFrame } from './robotFrames.js'
import { isViewerFrame } from './viewerFrame.js'
import { taskNameOf, namesStillPossible, movingOf, pairPatternOfName, TASK_NAME_STATE } from './transferTask.js'

/**
 * What may happen between `from` and `to` (ADR-181 D4) — closed. An ordered
 * list of these is the transfer's `steps`: inspection can come before a
 * process, after it, or both (owner 2026-12-11). Read in IPO terms (owner
 * 2026-12-12): the `from` node is the input, the `to` node the output, and the
 * steps are what stands between them, in order.
 */
export const TRANSFER_STEP = Object.freeze({
  /** look at the thing — it comes out unchanged */
  INSPECT: 'inspect',
  /** change the thing (which change — screwing, deburring — is not said yet: DEF-088) */
  PROCESS: 'process',
})
export const TRANSFER_STEPS = Object.freeze(Object.values(TRANSFER_STEP))

/**
 * A transfer's state — derived, never stored (no transitions: it is read off
 * the declaration and the scene each time).
 *
 *   ok     — both ends are on the scene
 *   broken — an end names nothing on the scene (deleted); `missing` says which
 */
export const TRANSFER_STATE = Object.freeze({
  OK:     'ok',
  BROKEN: 'broken',
})

/**
 * Which transfer — the identity of a transfer within its robot is its pair of
 * ends. The one place that says so (src/IdentityContainment.test.js).
 * @param {{from: string, to: string}} t
 */
export function transferKey(t) {
  return `${t.from}→${t.to}`
}

/**
 * Why a transfer's `task` field is refused (ADR-181 S4 Q1 (a)): the field is
 * retired, and the reason says what to declare instead — on the nodes, read
 * through the name table when the word is one of its names.
 * @param {unknown} task
 */
export function retiredTaskReason(task) {
  const p = typeof task === 'string' ? pairPatternOfName(task) : null
  const side = (s) => `${s.kinds.join(' or ')} (${s.arrangement})`
  return '"task" is retired (ADR-181 S4) — the task name is derived from the two nodes; '
    + (p ? `for ${task}, declare flowNode on the from node as ${side(p.from)} and on the to node as ${side(p.to)}, then remove "task"`
      : 'declare flowNode (kind, arrangement) on the from and to nodes, then remove "task"')
}

/**
 * What is wrong with a `transfers` declaration, as reasons — empty when it is
 * well formed. Checks shape only (the ends' existence is a STATE, not an error:
 * a deleted end makes the transfer broken, it does not make the file unreadable).
 *
 * @param {unknown} transfers
 * @returns {string[]}
 */
export function transferDeclarationErrors(transfers) {
  if (transfers == null) return []
  if (!Array.isArray(transfers)) return ['transfers must be a list']
  const errors = []
  const seen = new Set()
  transfers.forEach((t, i) => {
    const at = `transfer ${i + 1}`
    if (t === null || typeof t !== 'object') { errors.push(`${at}: not an object`); return }
    const known = new Set(['from', 'to', 'steps'])
    for (const k of Object.keys(t)) {
      if (k === 'task') errors.push(`${at}: ${retiredTaskReason(t.task)}`)
      else if (!known.has(k)) errors.push(`${at}: unknown field "${k}"`)
    }
    const endOk = v => typeof v === 'string' && v.length > 0
    if (!endOk(t.from)) errors.push(`${at}: "from" must name the end it picks at`)
    if (!endOk(t.to)) errors.push(`${at}: "to" must name the end it puts at`)
    if (endOk(t.from) && t.from === t.to) errors.push(`${at}: "from" and "to" are the same — a transfer moves something somewhere else`)
    for (const issue of stepsIssues(t.steps)) errors.push(`${at}: ${issue}`)
    if (endOk(t.from) && endOk(t.to)) {
      const key = transferKey(t)
      if (seen.has(key)) errors.push(`${at}: the same from → to is declared twice`)
      seen.add(key)
    }
  })
  return errors
}

/**
 * Throw with every reason when `transfers` is malformed (the writers' gate —
 * a malformed declaration never reaches the scene or the document).
 * @param {unknown} transfers
 */
export function assertTransfers(transfers) {
  const errors = transferDeclarationErrors(transfers)
  if (errors.length > 0) throw new Error(`transfers: ${errors.join('; ')}`)
}

/**
 * A copy of a well-formed declaration with absent steps left absent (never
 * filled in) — what the writers store.
 * @param {ReadonlyArray<{from: string, to: string, steps?: ReadonlyArray<{kind: string}>|null}>} transfers
 */
export function normalizeTransfers(transfers) {
  assertTransfers(transfers)
  return (transfers ?? []).map(t => ({
    from: t.from,
    to: t.to,
    // absent = UNDECLARED, [] = nothing between (declared) — kept apart (原則 #31)
    ...(t.steps == null ? {} : { steps: t.steps.map(s => ({ kind: s.kind })) }),
  }))
}

/**
 * What is wrong with a transfer's `steps` (ADR-181 D4), as reasons — empty when
 * well formed. Absent (`null` / `undefined`) is well formed: undeclared.
 * @param {unknown} steps
 * @returns {string[]}
 */
export function stepsIssues(steps) {
  if (steps == null) return []
  if (!Array.isArray(steps)) return ['"steps" must be a list (in order, from → to)']
  const out = []
  steps.forEach((s, i) => {
    const at = `step ${i + 1}`
    if (s === null || typeof s !== 'object' || Array.isArray(s)) { out.push(`${at}: not an object { kind }`); return }
    for (const k of Object.keys(s)) if (k !== 'kind') out.push(`${at}: unknown field "${k}"`)
    if (!TRANSFER_STEPS.includes(s.kind)) out.push(`${at}: unknown step "${s.kind}" (known: ${TRANSFER_STEPS.join(', ')})`)
  })
  return out
}

/** Does `frame` hang (through `parentId`) from `ancestorId`? Guarded against cycles. */
function hangsFrom(obj, ancestorId, byId) {
  const seen = new Set()
  let node = obj
  while (node && node.parentId != null && !seen.has(node.id)) {
    if (node.parentId === ancestorId) return true
    seen.add(node.id)
    node = byId.get(node.parentId) ?? null
  }
  return false
}

/**
 * Why `endpoint` cannot be an end of a transfer of `robot`, or null when it can.
 * Asked when the end is CHOSEN (the panel's list and the writers), not on read.
 *
 *   - a robot's own frames (base / flange / tcp of any robot) are not places, nor is a person (ADR-248 D3)
 *   - anything hanging from THIS robot moves with it — its azimuth from the base
 *     never changes, so no swing could be read off it
 *
 * @param {{id: string, parentId?: string|null, name?: string, robotRole?: string|null}|null|undefined} endpoint
 * @param {{baseFrame: {id: string}}} robot  a `resolveRobots` aggregate
 * @param {Iterable<{id: string, parentId?: string|null}>} objects  the scene
 * @returns {string|null}
 */
export function transferEndpointRefusal(endpoint, robot, objects) {
  if (!endpoint) return 'it is not on the scene'
  if (isRobotBaseFrame(endpoint) || isRobotFlangeFrame(endpoint) || isRobotTcpFrame(endpoint)) return 'a robot\'s own frame is not a place to pick at or put to'
  if (isViewerFrame(/** @type {any} */ (endpoint))) return 'a person is not a place — name what they put it on'
  const byId = new Map([...(objects ?? [])].map(o => [o.id, o]))
  if (hangsFrom(endpoint, robot.baseFrame.id, byId)) return 'it moves with this robot, so the robot never swings toward it'
  return null
}

/**
 * Refuse a transfer list whose ends cannot be ends on this scene — **the one
 * check both writers run** (the scene's `SceneService.setRobotTransfers` and the
 * document's `ContextController.declareRobotTransfers` — ADR-129 split, 原則 #25).
 * An end that names nothing on the scene is NOT refused: undo may restore a
 * transfer whose end was deleted since, and it reads as broken.
 *
 * @param {ReadonlyArray<{from: string, to: string}>|null|undefined} transfers  ends are scene ids
 * @param {{baseFrame: {id: string}}} robot
 * @param {Iterable<{id: string, parentId?: string|null, name?: string}>} objects  the scene
 * @throws {Error} `transfers: "<name>" cannot be an end — <why>`
 */
export function assertTransferEndpoints(transfers, robot, objects) {
  const all = [...(objects ?? [])]
  const byId = new Map(all.map(o => [o.id, o]))
  for (const t of transfers ?? []) {
    for (const end of [t.from, t.to]) {
      const obj = byId.get(end)
      if (!obj) continue
      const why = transferEndpointRefusal(obj, robot, all)
      if (why) throw new Error(`transfers: "${obj.name ?? end}" cannot be an end — ${why}`)
    }
  }
}

/** A scene object's label — its name, or its id when nameless. */
function labelOf(obj, id) {
  return (obj && typeof obj.name === 'string' && obj.name) ? obj.name : id
}

/**
 * @typedef {Readonly<{
 *   key: string, from: string, to: string,
 *   steps: ReadonlyArray<string>|null,
 *   taskName: ReturnType<typeof taskNameOf>, moving: boolean|null,
 *   possibleNames: ReturnType<typeof namesStillPossible>|null,
 *   state: 'ok'|'broken', missing: ReadonlyArray<'from'|'to'>,
 *   fromLabel: string, toLabel: string,
 * }>} ResolvedTransfer
 */

/**
 * The robot's transfers, read off its base frame and the scene. The population
 * is the DECLARATION (not the scene's entities), so a transfer whose end was
 * deleted stays a row that says so (原則 #31).
 *
 * @param {{transfers?: ReadonlyArray<{from: string, to: string, steps?: ReadonlyArray<{kind: string}>|null}>|null}} baseFrame
 * @param {Iterable<{id: string, name?: string, flowNode?: object|null}>} objects  the scene
 * @returns {ReadonlyArray<ResolvedTransfer>}
 */
export function resolveTransfers(baseFrame, objects) {
  const declared = baseFrame?.transfers ?? []
  if (declared.length === 0) return Object.freeze([])
  const byId = new Map([...(objects ?? [])].map(o => [o.id, o]))
  return Object.freeze(declared.map(t => {
    const from = byId.get(t.from) ?? null
    const to   = byId.get(t.to) ?? null
    /** @type {Array<'from'|'to'>} */
    const missing = []
    if (!from) missing.push('from')
    if (!to) missing.push('to')
    const taskName = taskNameOf(from, to)
    return Object.freeze({
      key: transferKey(t),
      from: t.from,
      to: t.to,
      // ADR-181 S3: the name derived from the two nodes, and whether a node
      // moves (a modifier — D5)
      taskName,
      moving: movingOf(from, to),
      // ADR-181 S4 Q2 (a): when the nodes cannot name it yet, the names that
      // what they DO declare still allows (a suggestion — never written)
      possibleNames: taskName.state === TASK_NAME_STATE.UNDERIVABLE ? namesStillPossible(from, to) : null,
      // null = UNDECLARED; [] = nothing between; otherwise the step kinds in order
      steps: t.steps == null ? null : Object.freeze(t.steps.map(s => s.kind)),
      state: missing.length === 0 ? TRANSFER_STATE.OK : TRANSFER_STATE.BROKEN,
      missing: Object.freeze(missing),
      fromLabel: labelOf(from, t.from),
      toLabel: labelOf(to, t.to),
    })
  }))
}

/**
 * The estimate of each of the robot's transfers (ADR-178 D7), built from the
 * declaration and the live scene. A broken end is passed as missing, so the
 * estimate says `notDeclared` with the missing end — the fifth answer is never
 * invented; the transfer row says "broken" on its own.
 *
 * @param {{baseFrame: any, tcpFrame: any}} robot  a `resolveRobots` aggregate
 * @param {Iterable<any>} objects  the scene
 * @param {{
 *   basePose: {position: {x:number,y:number,z:number}, quaternion?: {x:number,y:number,z:number,w:number}|null},
 *   positionOf: (id: string) => ({x:number,y:number,z:number}|null),
 *   shoulderOffsetM?: number|null,
 * }} geometry  world poses read off the scene (the caller owns the scene);
 *   `shoulderOffsetM` is the arm's DH d4 in metres, when its kinematics are known
 * @returns {ReadonlyArray<Readonly<{key: string, estimate: object, azimuthError: object|null}>>}
 *   `azimuthError` (ADR-178 D3, owner 2026-12-11 — (b)): how far the azimuth
 *   swing the estimate read misses this arm's J1 swing (`azimuthJ1Error`), or
 *   null when there is no estimate to qualify or no d4 to measure with. It sits
 *   BESIDE the estimate — the four answers stay four.
 */
export function transferEstimates(robot, objects, { basePose, positionOf, shoulderOffsetM = null }) {
  const all = [...(objects ?? [])]
  const transfers = resolveTransfers(robot.baseFrame, all)
  if (transfers.length === 0) return Object.freeze([])
  const cameraConfiguration = cameraConfigurationFor(robot, all)
  return Object.freeze(transfers.map(t => {
    const from = t.missing.includes('from') ? null : positionOf(t.from)
    const to   = t.missing.includes('to') ? null : positionOf(t.to)
    const estimate = estimateThroughput({
      basePose, from, to,
      // ADR-181 D7: the declared node pair (undeclared finds no row — S4)
      nodePair: t.taskName.state === TASK_NAME_STATE.UNDERIVABLE ? null : t.taskName.pair,
      steps: t.steps,
      moving: t.moving,
      robotModel: robot.baseFrame.robotModel ?? null,
      cameraConfiguration,
    })
    let azimuthError = null
    if (estimate.kind === ESTIMATE_KIND.ESTIMATED && Number.isFinite(shoulderOffsetM) && from && to) {
      const s = swingOf(basePose, from, to)
      if (s) azimuthError = azimuthJ1Error(mToMM(shoulderOffsetM), s.fromRadius, s.toRadius)
    }
    return Object.freeze({ key: t.key, estimate, azimuthError })
  }))
}
