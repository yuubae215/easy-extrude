/**
 * ContextService.test.js — ADR-050 Phase 1: canonical-document service + load
 * pipeline.
 *
 * Run with:  pnpm test:context  (THREE-free — importFromJson is mocked)
 *
 * The service is a side-effect coordinator over the pure `src/context/*` layer;
 * these tests verify the seams ADR-050 §3 specifies: single-entry load, document
 * immutability, decision approval as a doc mutation, doc-derived projection gate,
 * derivation bookkeeping, and the event contract. The pure projections themselves
 * are covered by ContextPhase4.test.js — here we only assert the wiring.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

import { ContextService } from './ContextService.js'
import { createBlankDoc, addActor, addCheck, addLookPlace, setCheckTarget } from '../context/DocBuilder.js'

const here = dirname(fileURLToPath(import.meta.url))
const exampleDir = join(here, '../../examples')

const load = name => JSON.parse(readFileSync(join(exampleDir, name), 'utf8'))
const factory  = () => load('factory_context.json')
const conflict = () => load('cell_conflict_context.json')
const region   = () => load('cell_region_context.json')
/** Requirements only: the Simple sample with an empty layout and no checks. */
const phase2   = () => {
  const doc = load('cell_phase2_context.json')
  doc.specification = { ...doc.specification, layout: { ...doc.specification.layout, entities: [] }, trace: [] }
  doc.acceptance = []
  return doc
}

/** A fake SceneService recording importFromJson calls; no THREE, no DOM. */
function fakeScene() {
  const calls = []
  return {
    calls,
    async importFromJson(scene, vc, opts) {
      calls.push({ scene, vc, opts })
      return { imported: scene.objects?.length ?? 0, skipped: 0 }
    },
  }
}

const VC = { camera: null, renderer: null, container: null }

// ── loadContext: the single authoritative entry ─────────────────────────────

test('loadContext compiles, imports {clear:true}, and stores doc/result/compiled', async () => {
  const scene = fakeScene()
  const svc = new ContextService(scene)
  const doc = factory()

  const res = await svc.loadContext(doc, VC)

  assert.equal(svc.loaded, true)
  assert.strictEqual(svc.getDoc(), doc)
  assert.ok(svc.getValidatorResult())
  assert.ok(svc.getCompiled().layoutDsl)
  assert.equal(scene.calls.length, 1)
  assert.equal(scene.calls[0].opts.clear, true)
  assert.equal(res.imported, scene.calls[0].scene.objects.length)
})

test('loadContext emits contextLoaded with the payload', async () => {
  const svc = new ContextService(fakeScene())
  let payload = null
  svc.on('contextLoaded', p => { payload = p })

  const doc = factory()
  await svc.loadContext(doc, VC)

  assert.ok(payload)
  assert.strictEqual(payload.doc, doc)
  assert.ok(payload.compiled.layoutDsl)
  assert.ok(payload.importResult)
})

test('loadContext rebuilds derivation bookkeeping (refToId / linkIds / traceByFrom)', async () => {
  const svc = new ContextService(fakeScene())
  await svc.loadContext(factory(), VC)

  // factory_context has a workbench entity and fastened/connects constraints.
  assert.ok(svc.getRefToId().size > 0)
  assert.ok(svc.getRefToId().has('workbench'))
  assert.ok(svc.getLinkIds().length > 0)
  // Trace map keys are requirement/decision refs (trace.from).
  assert.ok(svc.getTraceByFrom().size > 0)
})

test('loadContext rejects (does not mutate state) on an invalid document', async () => {
  const svc = new ContextService(fakeScene())
  await assert.rejects(() => svc.loadContext({ version: 'context/0.3', specification: 42 /* malformed layout */ }, VC))
  assert.equal(svc.loaded, false)
  assert.equal(svc.getDoc(), null)
})

// ── replaceWithScene: a scene file takes the place of the document (ADR-242 D3) ──

const FROM_FILE = { version: '1.5', objects: [{ type: 'Solid', id: 'from_file', name: 'From file' }], links: [] }

test('a scene file in place of everything closes the open document, and leaves nothing of it to come back', async () => {
  const scene = fakeScene()
  const svc = new ContextService(scene)
  await svc.loadContext(factory(), VC)
  assert.equal(svc.saysSomething, true)
  let told = null
  svc.on('contextLoaded', p => { told = p })

  const res = await svc.replaceWithScene(FROM_FILE, VC)

  assert.deepEqual([scene.calls.at(-1).scene, scene.calls.at(-1).opts.clear, scene.calls.at(-1).opts.preserve ?? null], [FROM_FILE, true, null])
  assert.deepEqual([svc.loaded, svc.getDoc(), svc.getCompiled(), svc.getRefToId().size, svc.saysSomething], [false, null, null, 0, false])
  assert.deepEqual(told, { doc: null, validatorResult: null, compiled: null, importResult: res, onScreen: false })
  assert.equal(res.imported, 1)
})

test('a scene file that cannot be read leaves the open document as it was', async () => {
  const scene = fakeScene()
  const svc = new ContextService(scene)
  const doc = factory()
  await svc.loadContext(doc, VC)
  scene.importFromJson = async () => { throw new Error('unreadable') }
  await assert.rejects(svc.replaceWithScene(FROM_FILE, VC), /unreadable/)
  assert.strictEqual(svc.getDoc(), doc)
  assert.ok(svc.getRefToId().size > 0)
})

test('a blank document says nothing yet; one actor is something', async () => {
  const svc = new ContextService(fakeScene())
  await svc.adoptDoc(createBlankDoc(), VC)
  assert.equal(svc.saysSomething, false)
  await svc.adoptDoc(addActor(createBlankDoc(), { id: 'a', name: 'A', discipline: 'mech' }), VC)
  assert.equal(svc.saysSomething, true)
})

// ── Blank / requirements-only docs (no renderable layout) ────────────────────

test('adoptDoc accepts a blank doc, imports an empty scene, and emits contextLoaded', async () => {
  const scene = fakeScene()
  const svc = new ContextService(scene)
  let payload = null
  svc.on('contextLoaded', p => { payload = p })

  const doc = createBlankDoc()
  const res = await svc.adoptDoc(doc, VC)

  assert.equal(svc.loaded, true)
  assert.strictEqual(svc.getDoc(), doc)
  assert.equal(svc.getCompiled(), null)           // no layout compiled for a blank doc
  assert.equal(scene.calls.length, 1)
  assert.equal(scene.calls[0].opts.clear, true)
  assert.equal(scene.calls[0].scene.objects.length, 0)
  assert.equal(res.imported, 0)
  assert.ok(payload)
  assert.strictEqual(payload.doc, doc)
  assert.equal(payload.compiled, null)
  // Derivation bookkeeping is reset to empty (no entities to map).
  assert.equal(svc.getRefToId().size, 0)
  assert.equal(svc.getLinkIds().length, 0)
})

test('loadContext imports an empty scene for a requirements-only (empty-layout) doc', async () => {
  const scene = fakeScene()
  const svc = new ContextService(scene)

  // A valid doc whose specification.layout has entities:[] must load without throwing.
  const doc = phase2()
  const res = await svc.loadContext(doc, VC)

  assert.equal(svc.loaded, true)
  assert.ok(svc.getCompiled().layoutDsl)
  assert.equal(scene.calls.length, 1)
  assert.equal(scene.calls[0].scene.objects.length, 0)
  assert.equal(res.imported, 0)
})

test('applyContextDoc({regenerate}) on a spec-less doc imports an empty scene without compiling', async () => {
  const scene = fakeScene()
  const svc = new ContextService(scene)
  await svc.adoptDoc(createBlankDoc(), VC)              // _compiled = null

  // Adding the first intake entry (AddDocEntryCommand always passes regenerate:true).
  const after = addActor(svc.getDoc(), { id: 'a_eng', name: 'Engineer', discipline: 'mech' })
  await assert.doesNotReject(() => svc.applyContextDoc(after, VC, { regenerate: true }))

  assert.strictEqual(svc.getDoc(), after)
  assert.equal(svc.getCompiled(), null)                 // still spec-less → no layout
  assert.equal(scene.calls.length, 2)                   // adoptDoc + this regenerate
  assert.equal(scene.calls[1].scene.objects.length, 0)  // empty scene, not a compile throw
  assert.equal(svc.getRefToId().size, 0)
})

test('applyContextDoc({regenerate}) on a requirements-only doc imports an empty scene', async () => {
  const scene = fakeScene()
  const svc = new ContextService(scene)
  const doc = phase2()                                  // specification.layout.entities: []
  await svc.loadContext(doc, VC)

  // A doc with a specification but an empty layout must regenerate to an empty
  // scene, not throw "entities array must not be empty".
  const after = addActor(svc.getDoc(), { id: 'a_extra', name: 'Extra', discipline: 'mech' })
  await assert.doesNotReject(() => svc.applyContextDoc(after, VC, { regenerate: true }))

  assert.equal(scene.calls[scene.calls.length - 1].scene.objects.length, 0)
})

// ── Decision approval is a document mutation (PoC parity → production) ────────

test('approveDecision flips status proposed→agreed in a NEW doc, never mutating the input', async () => {
  const svc = new ContextService(fakeScene())
  const doc = conflict()
  await svc.loadContext(doc, VC)

  const before = svc.getDoc()
  await svc.approveDecision('d_standoff', { by: 'vision_engineer', at: '2026-12-31T00:00:00Z' }, VC)

  // input doc untouched (PHILOSOPHY #6)
  assert.equal(doc.decisions.find(d => d.ref === 'd_standoff').status, 'proposed')
  // new doc adopted
  assert.notStrictEqual(svc.getDoc(), before)
  assert.equal(svc.getDoc().decisions.find(d => d.ref === 'd_standoff').status, 'agreed')
})

test('approveDecision does NOT regenerate the scene (geometry invariant under status flip)', async () => {
  const scene = fakeScene()
  const svc = new ContextService(scene)
  await svc.loadContext(conflict(), VC)
  assert.equal(scene.calls.length, 1) // only the initial load

  await svc.approveDecision('d_standoff', { by: 'vision_engineer', at: '2026-12-31T00:00:00Z' }, VC)
  assert.equal(scene.calls.length, 1) // no re-import
})

test('approveDecision emits contextChanged and decisionApproved', async () => {
  const svc = new ContextService(fakeScene())
  await svc.loadContext(conflict(), VC)

  const events = []
  svc.on('contextChanged',  () => events.push('contextChanged'))
  svc.on('decisionApproved', ({ ref }) => events.push(`decisionApproved:${ref}`))
  await svc.approveDecision('d_standoff', { by: 'vision_engineer', at: '2026-12-31T00:00:00Z' }, VC)

  assert.ok(events.includes('contextChanged'))
  assert.ok(events.includes('decisionApproved:d_standoff'))
})

test('approvedRefs gate is doc-derived: matrix cell goes proposed → resolved on approval', async () => {
  const svc = new ContextService(fakeScene())
  await svc.loadContext(conflict(), VC)

  const cellKey = 'vision_engineer|v_camera_standoff'
  assert.equal(svc.projectMatrix().cells[cellKey].state, 'proposed')

  await svc.approveDecision('d_standoff', { by: 'vision_engineer', at: '2026-12-31T00:00:00Z' }, VC)
  assert.equal(svc.projectMatrix().cells[cellKey].state, 'resolved')
})

test('unapproveDecision reverses approval (agreed → proposed) — the undo path', async () => {
  const svc = new ContextService(fakeScene())
  await svc.loadContext(conflict(), VC)
  await svc.approveDecision('d_standoff', { by: 'vision_engineer', at: '2026-12-31T00:00:00Z' }, VC)
  assert.equal(svc.getDoc().decisions.find(d => d.ref === 'd_standoff').status, 'agreed')

  await svc.unapproveDecision('d_standoff', '2026-12-31T00:00:00Z', VC)
  assert.equal(svc.getDoc().decisions.find(d => d.ref === 'd_standoff').status, 'proposed')
  assert.equal(svc.projectMatrix().cells['vision_engineer|v_camera_standoff'].state, 'proposed')
})

// ── applyAdmissible: region edit regenerates + reports conflict changes ───────

test('applyAdmissible regenerates the scene and re-validates against the new doc', async () => {
  const scene = fakeScene()
  const svc = new ContextService(scene)
  await svc.loadContext(region(), VC)
  assert.equal(scene.calls.length, 1)

  // Move one footprint to a benign location; the call must re-import + re-validate.
  const req = region().requirements.find(r => (r.constrains?.length ?? 0) === 1 && r.admissible?.region)
  const result = await svc.applyAdmissible(req.ref, { region: req.admissible.region }, VC)
  assert.equal(scene.calls.length, 2)
  assert.ok(Array.isArray(result.conflicts))
})

test('conflictsChanged fires only when the conflict set actually differs', async () => {
  const svc = new ContextService(fakeScene())
  await svc.loadContext(conflict(), VC)

  let fired = 0
  svc.on('conflictsChanged', () => { fired++ })
  // Approving a decision does not change validateContext().conflicts (resolvedBy
  // is set independent of status) → no conflictsChanged.
  await svc.approveDecision('d_standoff', { by: 'vision_engineer', at: '2026-12-31T00:00:00Z' }, VC)
  assert.equal(fired, 0)
})

// ── projection wrappers thread through doc + validatorResult ──────────────────

test('projection wrappers return populated structures for the conflict scenario', async () => {
  const svc = new ContextService(fakeScene())
  await svc.loadContext(conflict(), VC)

  const matrix = svc.projectMatrix()
  assert.deepStrictEqual(matrix.actors, ['mech_engineer', 'robot_engineer', 'vision_engineer'])
  assert.ok(svc.projectOrder().length > 0)
  assert.ok(Array.isArray(svc.projectForm()))
})

// ── whyTree / recoverProvenance accessors (ADR-052) ───────────────────────────

test('whyTree returns null before load and the tree after load', async () => {
  const svc = new ContextService(fakeScene())
  assert.equal(svc.whyTree(), null)
  await svc.loadContext(factory(), VC)
  const tree = svc.whyTree()
  assert.ok(tree.nodes.length > 0)
  assert.ok(tree.roots.includes('intent:g_automate'))
})

test('recoverProvenance maps a scene entity id back to its Why provenance', async () => {
  const svc = new ContextService(fakeScene())
  await svc.loadContext(factory(), VC)

  // _refToId maps the layout ref → scene id; reverse it for a known ref.
  const sceneId = svc.getRefToId().get('container_a')
  assert.ok(sceneId, 'container_a was compiled into the scene')

  const p = svc.recoverProvenance(sceneId)
  assert.equal(p.found, true)
  assert.ok(p.intents.includes('g_automate'))
})

test('recoverProvenance returns null with no doc loaded', () => {
  const svc = new ContextService(fakeScene())
  assert.equal(svc.recoverProvenance('anything'), null)
})

test('recoverProvenance joins the R6 Gap by variable (additive `gaps` field, ADR-052 Phase 2)', async () => {
  const svc = new ContextService(fakeScene())
  await svc.loadContext(conflict(), VC)

  const sceneId = svc.getRefToId().get('robot_zone')
  assert.ok(sceneId, 'robot_zone was compiled into the scene')

  const p = svc.recoverProvenance(sceneId)
  assert.equal(p.found, true)
  // `gaps` is always present (additive contract) and every entry is a validator
  // R6 conflict on one of the entity's constrained variables — the service joins
  // the gap in; recoverProvenance itself never re-implements R6.
  assert.ok(Array.isArray(p.gaps))
  const conflictVars = new Set(svc.getValidatorResult().conflicts.map(c => c.variable))
  for (const g of p.gaps) {
    assert.ok(p.variables.includes(g.variable), 'gap variable is among the constrained variables')
    assert.ok(conflictVars.has(g.variable), 'gap variable is a live R6 conflict')
    assert.equal(typeof g.resolved, 'boolean')
  }
})

test('a gap with a decision waiting for approval is not settled on Why; approved, it is (#499)', async () => {
  const svc = new ContextService(fakeScene())
  const doc = conflict()
  await svc.loadContext(doc, VC)
  const gapOf = () => {
    for (const id of svc.getRefToId().values()) {
      const gap = svc.recoverProvenance(id)?.gaps.find(g => g.variable === 'v_camera_standoff')
      if (gap) return gap
    }
  }
  assert.deepEqual([gapOf().resolution, gapOf().resolved], ['proposed', false])

  const agreed = structuredClone(doc)
  agreed.decisions.find(d => d.ref === 'd_standoff').status = 'agreed'
  await svc.loadContext(agreed, VC)
  assert.deepEqual([gapOf().resolution, gapOf().resolved], ['resolved', true])
})

test('recoverProvenance returns found:false (with empty gaps) for a non-derived id', async () => {
  const svc = new ContextService(fakeScene())
  await svc.loadContext(conflict(), VC)
  const p = svc.recoverProvenance('not-a-context-entity')
  assert.equal(p.found, false)
  assert.deepEqual(p.gaps, [])
})

// ── projectChecks: acceptance verdicts joined with baked predicates (ADR-062 Phase 4) ──

test('projectChecks joins checkResults with the doc predicate (verdict + operands in one row)', async () => {
  const svc = new ContextService(fakeScene())
  await svc.loadContext(load('cell_robotics_context.json'), VC)

  const checks = svc.projectChecks()
  const byRef = new Map(checks.map(c => [c.ref, c]))

  const reach = byRef.get('a_tcp_reach')
  assert.equal(reach.status, 'pass')
  assert.equal(reach.kind, 'robot_reach')
  assert.equal(reach.predicate.marginMin, 25)          // baked operands ride along
  assert.deepEqual(reach.blockedBy, [])

  const fence = byRef.get('a_fence_clearance')
  assert.equal(fence.status, 'fail')
  assert.equal(fence.violations.length, 1)             // validator-owned verdict, verbatim

  const gripper = byRef.get('a_gripper_env')
  assert.equal(gripper.status, 'blocked')
  assert.deepEqual(gripper.blockedBy, ['oq_unknown_f_gripper_stroke'])
})

test('projectChecks returns [] before a doc is loaded and for a doc without acceptance', async () => {
  const svc = new ContextService(fakeScene())
  assert.deepEqual(svc.projectChecks(), [])
  await svc.loadContext(phase2(), VC)                  // acceptance: []
  assert.deepEqual(svc.projectChecks(), [])
})

// ── ADR-168 S2-2: an older document's retired relation words ────────────────

test('loadContext reads a retired word into an unclaimed relation, holds the moved doc, and the scene carries it', async () => {
  const scene = fakeScene()
  const svc = new ContextService(scene)
  const old = factory()
  // The factory example as it was before S2-2: one `above` constraint, traced.
  const u = old.specification.layout.unclaimedRelations.shift()
  old.specification.layout.constraints.unshift({ source: u.subject, target: u.of, jointType: null, semanticType: 'above', properties: u.properties })
  old.specification.layout.version = 'layout/1.0'
  for (const t of old.specification.trace) if (t.to === `unclaimed:${u.subject}→${u.of}`) t.to = `constraint:${u.subject}→${u.of}`

  await svc.loadContext(old, VC)
  const held = svc.getDoc()
  assert.notStrictEqual(held, old, 'the moved document is held, so a save writes the new form')
  assert.equal(held.specification.layout.version, 'layout/1.1')
  assert.ok(held.specification.layout.constraints.every(c => c.semanticType !== 'above'))
  assert.deepEqual(held.specification.layout.unclaimedRelations.at(-1),
    { subject: u.subject, of: u.of, cell: '_:above', was: 'above', properties: u.properties })
  assert.ok(held.specification.trace.some(t => t.to === `unclaimed:${u.subject}→${u.of}`))
  assert.equal(scene.calls[0].scene.unclaimedRelations.length, 3)
})

test('loadContext refuses an older document whose retired word also has a joint, before touching the scene', async () => {
  const scene = fakeScene()
  const svc = new ContextService(scene)
  const old = factory()
  old.specification.layout.constraints.push({ source: 'container_a', target: 'workbench', jointType: 'fixed', semanticType: 'above' })
  await assert.rejects(() => svc.loadContext(old, VC), /cannot be moved/)
  assert.equal(scene.calls.length, 0)
  assert.equal(svc.loaded, false)
})

test('a link is found in the document past one whose thing still waits for a value (ADR-206 / ADR-207)', async () => {
  const doc = load('cell_phase2_context.json')
  const { layout } = doc.specification
  const [waiting, a, b] = ['imaging_camera', 'workpiece', 'table']
  layout.entities.push({ ...layout.entities.find(e => e.ref === a), ref: b, name: b, position: { x: 500, y: 0, z: 30 } })
  const traced = doc.specification.trace.find(t => t.to === a)
  for (const to of [b, ...[[waiting, a], [a, b], [waiting, b]].map(ends => `constraint:${ends.join('→')}`)]) doc.specification.trace.push({ ...traced, to })
  const joins = (source, target, semanticType) => ({ source, target, semanticType })
  layout.constraints = [joins(waiting, a, 'references'), joins(a, b, 'references'), joins(waiting, b, 'references'), joins(a, b, 'represents')]

  const scene = fakeScene()
  const svc = new ContextService(scene)
  await svc.loadContext(doc, VC)
  const ids = scene.calls[0].scene.links.map(l => l.id)
  assert.equal(ids.length, 2)
  assert.deepEqual(ids.map(id => svc.constraintIndexOfLink(id)), [1, 3])
  assert.deepEqual(svc.getLinkIds(), ids)
  assert.equal(svc.constraintIndexOfLink('sl_9_x_y'), -1)
})

// ── What a camera's check looks at, in the try bar (ADR-210) ────────────────

test('the bar offers the whole part or one place, and nothing to a camera asked about both', async () => {
  const looksOf = async (doc) => {
    const service = new ContextService(fakeScene())
    await service.loadContext(doc, VC)
    return service.trialOf('v_working_distance').looks.map(({ check, partRef, isPlace, placeRef }) => ({ check, partRef, isPlace, placeRef }))
  }
  const whole = load('cell_phase2_context.json')
  const row = { check: 'a_sees_workpiece', partRef: 'workpiece' }
  assert.deepEqual(await looksOf(whole), [{ ...row, isPlace: false, placeRef: null }])

  const POSE = { position: { x: 0, y: 0, z: 30 }, rotation: { x: 0, y: 0, z: 0, w: 1 } }
  const unsized = addLookPlace(whole, 'workpiece', POSE).doc
  assert.equal((await looksOf(unsized))[0].placeRef, null, 'a place nobody gave a size is drawn, not taken')
  const { doc: drawn, ref } = addLookPlace(whole, 'workpiece', POSE, [30, 20])
  assert.deepEqual(await looksOf(drawn), [{ ...row, isPlace: false, placeRef: ref }])
  assert.deepEqual(await looksOf(setCheckTarget(drawn, 'a_sees_workpiece', ref)), [{ ...row, isPlace: true, placeRef: ref }])

  const both = addCheck(drawn, { ref: 'b', predicate: { kind: 'camera_sees', camera: 'imaging_camera', target: ref } })
  assert.deepEqual(await looksOf(both), [])
})

// ── The value to approve under the 3D view (ADR-211) ────────────────────────

test('approving walks from the single value to the joint one, with what each variable means', async () => {
  const service = new ContextService(fakeScene())
  assert.equal(service.approvalOf('v_camera_standoff'), null, 'no document')
  await service.loadContext(conflict(), VC)
  const first = service.approvalOf('v_robot_base_x')
  assert.equal(first.decision, 'd_standoff')
  assert.equal(first.left, 1)
  assert.deepEqual(first.values.map(v => v.ref), ['v_camera_standoff'])
  assert.ok(first.values[0].description && first.values[0].unit && first.rationale)
  await service.approveDecision('d_standoff', { by: 'vision_engineer', at: '2026-12-31T00:00:00Z' }, VC)
  const joint = service.approvalOf('v_robot_base_x')
  assert.equal(joint.decision, 'd_cell_joint')
  assert.equal(joint.left, 0)
  assert.ok(joint.values.length > 1)
  await service.approveDecision('d_cell_joint', { by: 'vision_engineer', at: '2026-12-31T00:00:00Z' }, VC)
  assert.equal(service.approvalOf('v_robot_base_x'), null)
})
