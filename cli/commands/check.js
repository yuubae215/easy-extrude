/**
 * check command — judge the checks of a requirements file, or ask about one robot
 * and one part of any layout, without a screen (ADR-197 S2).
 *
 *   check cell.ctx.json                          every check the file holds
 *   check layout.json --target box_1             can the robot reach it, and does it touch anything there?
 *   check layout.json --target box_1 --pre-grasp 100 --clearance 10
 *   check layout.json --target box_1 --grip-depth 30 --put-at belt_place     can it take hold of it, and put it down there?
 *   check layout.json --target box_1 --move box_1=50,0,0     the same, with the box 50 mm further
 *
 * Options:
 *   --target <ref>         ask these questions about this part instead of the file's checks
 *   --robot <ref>          which robot; may be left out when the layout has exactly one
 *   --pre-grasp <mm>       also ask the MOVL over this distance, and the MOVJ from the rest pose to its start
 *   --clearance <mm>       how far the arm must stay from everything (default: it may not touch)
 *   --people-clearance <mm> how far it must stay from where people walk (default: the same)
 *   --grip-depth <mm>      also ask whether the hand takes hold of it, its fingers this deep
 *   --put-at <ref>         also ask whether it can be put down at this frame (`putPlace`) without changing the hold
 *   --move <ref>=dx,dy,dz  move a thing by this many mm first; repeatable; the file is not written
 *   --json                 the whole answer as JSON on stdout
 *
 * Exit code: 0 all pass · 1 the file could not be judged · 2 something fails ·
 * 3 nothing fails, but something is blocked.
 *
 * The judging is the app's own (`validateContext` / `judgeInLayout`) — nothing is
 * decided here.
 */
import { layoutForChecks } from '../../src/context/LayoutReferences.js'
import { readFileSync } from 'node:fs'
import { loadProofsOf } from '../../src/context/ProofFunctions.js'
import { validateContext } from '../../src/context/ContextValidator.js'
import { ARM_PREDICATE_KINDS, armFromUrdf, isNamedArmPredicate, withUnseenBodies } from '../../src/context/ArmPreconditions.js'
import { judgeInLayout } from '../../src/context/PoseChecks.js'
import { cameraCheckLines, gapCheckLines, gripCheckLines, peopleLines } from '../../src/context/SensingCheckOffers.js'
import { GRIP_PREDICATE_KINDS } from '../../src/context/GripPreconditions.js'
import { isRobotBaseFrame } from '../../src/domain/robotFrames.js'
import { PHASE } from '../../src/robotics/approachSurvey.js'
import { robotModelById } from '../../src/domain/robotModel.js'
import { migrateDocRelations, migrateLayoutRelations } from '../../src/layout/LegacyRelations.js'
import { LAYOUT_DSL_VERSION } from '../../src/layout/LayoutDslSchema.js'
import { validateLayoutDsl } from '../../src/layout/LayoutValidator.js'
import { splitFile } from '../../src/context/OnScreenPart.js'
import { notReadWhole, unknownFields } from '../../src/context/UnknownFields.js'
import { unseenBodies } from '../unseenBodies.js'

const EXIT = Object.freeze({ pass: 0, fail: 2, blocked: 3 })

function parseArgs(args) {
  const opts = { input: null, json: false, target: null, robot: null, preGrasp: null, clearance: null, peopleClearance: null, gripDepth: null, putAt: null, moves: [] }
  const value = (i, name) => {
    const v = args[i]
    if (v === undefined || v.startsWith('--')) throw new Error(`${name} needs a value`)
    return v
  }
  const number = (i, name) => {
    const text = value(i, name)
    const n = Number(text)
    if (text.trim() === '' || !Number.isFinite(n)) throw new Error(`${name} needs a number of mm — got "${text}"`)
    return n
  }
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if      (a === '--json')      opts.json = true
    else if (a === '--target')    opts.target = value(++i, a)
    else if (a === '--robot')     opts.robot = value(++i, a)
    else if (a === '--pre-grasp') opts.preGrasp = number(++i, a)
    else if (a === '--clearance') opts.clearance = number(++i, a)
    else if (a === '--people-clearance') opts.peopleClearance = number(++i, a)
    else if (a === '--grip-depth') opts.gripDepth = number(++i, a)
    else if (a === '--put-at')    opts.putAt = value(++i, a)
    else if (a === '--move')      opts.moves.push(parseMove(value(++i, a)))
    else if (a.startsWith('--'))  throw new Error(`unknown option ${a}`)
    else if (opts.input === null) opts.input = a
    else throw new Error(`one file at a time — got "${opts.input}" and "${a}"`)
  }
  if (opts.input === null) throw new Error('usage: check <input.json> [--target <ref>] [--json] …')
  if (opts.target === null && [opts.robot, opts.preGrasp, opts.clearance, opts.peopleClearance, opts.gripDepth, opts.putAt].some(v => v !== null)) {
    throw new Error('--robot, --pre-grasp, --clearance, --people-clearance, --grip-depth and --put-at go with --target; the file\'s own checks carry their own values')
  }
  return opts
}

function parseMove(text) {
  const m = text.match(/^(.+)=([^,=]+),([^,=]+),([^,=]+)$/)
  const by = m ? m.slice(2).map(Number) : []
  if (!m || by.some(n => !Number.isFinite(n))) throw new Error(`--move needs <ref>=<dx>,<dy>,<dz> in mm — got "${text}"`)
  return { ref: m[1], by }
}

/** @returns {{doc: object|null, layout: object, unseen: object[]}} `doc` null when the file is a layout alone; `unseen` = what the file shows and its layout does not hold (ADR-243) */
function readInput(path) {
  let source
  try {
    source = JSON.parse(readFileSync(path, 'utf8'))
  } catch (err) {
    throw new Error(`cannot read ${path}: ${err.message}`)
  }
  if (source?.specification) {
    const { doc: said, onScreen } = splitFile(source)
    const missed = notReadWhole({ unknown: unknownFields(source), skipped: onScreen?.unread })
    if (missed) console.error(missed)   // beside the answer: stdout is the answer's
    const { doc } = migrateDocRelations(said, LAYOUT_DSL_VERSION)
    // Judged and moved where the document's own values put things (ADR-201 D3).
    if (doc.specification.layout) doc.specification.layout = layoutForChecks(doc)
    return { doc, layout: doc.specification.layout ?? { entities: [] }, unseen: unseenBodies(onScreen) }
  }
  if (Array.isArray(source?.entities)) {
    const { dsl } = migrateLayoutRelations(source, LAYOUT_DSL_VERSION)
    const { valid, errors } = validateLayoutDsl(dsl)
    if (!valid) throw Object.assign(new Error('the layout is not valid'), { errors })
    return { doc: null, layout: dsl, unseen: [] }
  }
  throw new Error(`${path} is neither a requirements file (specification) nor a layout (entities)`)
}

function move(layout, { ref, by }) {
  const e = layout.entities.find(x => x?.ref === ref)
  if (!e) throw new Error(`--move: "${ref}" is not in the layout`)
  if (Array.isArray(e.vertices)) {
    if (!e.vertices.every(v => Number.isFinite(v?.x) && Number.isFinite(v?.y))) throw new Error(`--move: "${ref}" has no line written in the layout`)
    e.vertices = e.vertices.map(v => ({ x: v.x + by[0], y: v.y + by[1], z: (v.z ?? 0) + by[2] }))
    return
  }
  if (![e.position?.x, e.position?.y, e.position?.z].every(Number.isFinite)) throw new Error(`--move: "${ref}" has no position written in the layout`)
  e.position = { x: e.position.x + by[0], y: e.position.y + by[1], z: e.position.z + by[2] }
}

function theRobot(layout, asked) {
  if (asked !== null) return asked
  const bases = layout.entities.filter(e => e?.type === 'CoordinateFrame' && isRobotBaseFrame({ ...e, parentId: e.parentRef ?? null }))
  if (bases.length !== 1) throw new Error(`the layout has ${bases.length} robots — say which with --robot <ref>${bases.length ? ` (${bases.map(b => b.ref).join(', ')})` : ''}`)
  return bases[0].ref
}

/** The arm's shape, read from the URDF the app draws. */
function armReader() {
  const read = new Map()
  return (modelId) => {
    if (!read.has(modelId)) read.set(modelId, armFromUrdf(modelId, readFileSync(new URL(`../../${robotModelById(modelId).urdf}`, import.meta.url), 'utf8')))
    return read.get(modelId)
  }
}

/** One answer per check, whichever way it was asked. */
async function judge(opts) {
  const { doc, layout, unseen } = readInput(opts.input)
  for (const m of opts.moves) move(layout, m)
  const armOf = armReader()
  const around = (result, predicate) => withUnseenBodies(result, unseen, more => judgeInLayout(predicate, layout, armOf, more))

  if (opts.target !== null) {
    const robot = theRobot(layout, opts.robot)
    const kinds = [...ARM_PREDICATE_KINDS, ...(opts.gripDepth !== null || opts.putAt !== null ? ['can_grip'] : []), ...(opts.putAt !== null ? ['can_place'] : [])]
    return kinds.map(kind => {
      const holds = GRIP_PREDICATE_KINDS.includes(kind)
      const touches = holds || kind === 'collision_free'
      const predicate = { kind, robot, target: opts.target,
        ...(opts.preGrasp !== null ? { preGraspDistance: opts.preGrasp } : {}),
        ...(touches && opts.clearance !== null ? { clearance: opts.clearance } : {}),
        ...(touches && opts.peopleClearance !== null ? { peopleClearance: opts.peopleClearance } : {}),
        ...(holds && opts.gripDepth !== null ? { gripDepth: opts.gripDepth } : {}),
        ...(kind === 'can_place' ? { place: opts.putAt } : {}) }
      const r = judgeInLayout(predicate, layout, armOf)
      return r.blockedBy
        ? { check: kind, kind, from: 'layout', status: 'blocked', needs: r.blockedBy }
        : around({ check: kind, kind, from: 'layout', status: r.pass ? 'pass' : 'fail', violations: r.violations, detail: r.detail }, predicate)
    })
  }

  if (doc === null) throw new Error('a layout alone holds no checks — ask about a part with --target <ref>')
  await loadProofsOf(doc)
  const result = validateContext(doc, { armOf })
  if (!result.valid) throw Object.assign(new Error('the requirements file is not valid'), { errors: result.errors })
  if (result.checkResults.length === 0) throw new Error('the file holds no check that can be judged — add one, or ask about a part with --target <ref>')
  const predicateOf = new Map(doc.acceptance.map(a => [a.ref, a.predicate]))
  return result.checkResults.map(r => {
    const p = predicateOf.get(r.check)
    // Numbers written in the file do not follow a --move: say which these are.
    const recorded = ARM_PREDICATE_KINDS.includes(p.kind) && !isNamedArmPredicate(p)
    return { check: r.check, kind: p.kind, from: recorded ? 'numbersInFile' : 'layout', ...around(r, p) }
  })
}

const ASKED = Object.freeze({
  [PHASE.AT_PART]: 'the pose at the part',
  [PHASE.LINE]: 'MOVL to it',
  [PHASE.JOINT_MOVE]: 'MOVJ from the rest pose',
})
const share = (n, of) => `${Math.round(100 * n / of)}%`

function describe(r) {
  const head = `${{ pass: 'PASS   ', fail: 'FAIL   ', blocked: 'BLOCKED' }[r.status]} ${r.check}${r.check === r.kind ? '' : ` (${r.kind})`}`
  const lines = []
  const d = r.detail
  if (d?.directions) {
    lines.push(`reached from ${share(d.reached, d.directions)} of ${d.directions} directions${r.kind === 'collision_free' ? `, without touching anything from ${share(d.ok, d.directions)}` : d.asked.length > 1 ? `, on the straight line too from ${share(d.ok, d.directions)}` : ''}`)
    lines.push(`asked: ${d.asked.map(phase => ASKED[phase]).join(', ')}${d.asked.length === 1 ? ' only' : ''}`)
    if (d.obstacles?.length === 0) lines.push('there is nothing else in the layout to touch')
    lines.push(...peopleLines(d))
    if (d.notJudged?.length) lines.push(`not judged: ${d.notJudged.join(', ')}`)
  }
  if (Number.isFinite(d?.ways)) lines.push(...gripCheckLines(r))
  lines.push(...gapCheckLines(r))
  if (r.kind === 'camera_sees' && d) lines.push(...cameraCheckLines(r))
  if (r.from === 'numbersInFile') lines.push('from numbers written in the file, not measured from the layout')
  for (const x of r.violations ?? []) lines.push(JSON.stringify(x))
  for (const n of r.needs ?? []) lines.push(`needs: ${n}`)
  if (r.blockedBy?.length) lines.push(`waits on: ${r.blockedBy.map(b => (typeof b === 'string' ? b : JSON.stringify(b))).join(', ')}`)
  return [head, ...lines.map(l => `          ${l}`)].join('\n')
}

export async function check(args) {
  const opts = parseArgs(args)
  const results = await judge(opts)
  const status = ['fail', 'blocked'].find(s => results.some(r => r.status === s)) ?? 'pass'
  if (opts.json) process.stdout.write(JSON.stringify({ status, moved: opts.moves, results }, null, 2) + '\n')
  else process.stdout.write(results.map(describe).join('\n') + '\n')
  process.exitCode = EXIT[status]
}
