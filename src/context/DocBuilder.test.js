/**
 * DocBuilder unit tests (ADR-051 Phase 1) — THREE-free, bare `node --test`.
 *
 * Run with: pnpm test:context
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  createBlankDoc,
  addActor,
  addFact,
  addVariable,
  addRequirement,
  updateActor,
  updateVariable,
  updateRequirement,
  removeDocEntry,
  setEntityGraspFeature,
  setEntityGraspTcp,
  setEntityGraspLift,
  removeEntityGraspRelation,
  setEntityHand,
  docFromLayout,
  addConstraint,
  removeConstraint,
  setFrameParent,
  addCheck,
  addLookPlace,
  setCheckTarget,
  setLookArea,
  setPutPlace,
  removeLookPlace,
  setEntityName,
  checksAbout,
} from './DocBuilder.js'
import { validateContext } from './ContextValidator.js'
import { CONTEXT_DSL_VERSION, SUPPORTED_VERSIONS } from './ContextDslSchema.js'
import { resolveGraspTargets } from '../domain/graspTargets.js'

// ── createBlankDoc ─────────────────────────────────────────────────────────────

describe('createBlankDoc', () => {
  it('produces a doc at the current CONTEXT_DSL_VERSION', () => {
    const doc = createBlankDoc()
    assert.equal(doc.version, CONTEXT_DSL_VERSION)
    assert.ok(SUPPORTED_VERSIONS.includes(doc.version))
  })

  it('uses the provided name', () => {
    const doc = createBlankDoc('Test Project')
    assert.equal(doc.meta.name, 'Test Project')
  })

  it('defaults to a non-empty name when omitted', () => {
    const doc = createBlankDoc()
    assert.ok(typeof doc.meta.name === 'string' && doc.meta.name.length > 0)
  })

  it('all entity arrays are empty', () => {
    const doc = createBlankDoc()
    for (const key of ['actors', 'sources', 'given', 'variables', 'requirements', 'obligations', 'decisions']) {
      assert.deepEqual(doc[key], [], `expected ${key} to be empty`)
    }
  })

  it('does not include a specification.layout (blank — no entities to compile)', () => {
    const doc = createBlankDoc()
    assert.equal(doc.specification, undefined)
  })
})

// ── addActor ──────────────────────────────────────────────────────────────────

describe('addActor', () => {
  it('returns a new doc with the actor appended', () => {
    const doc  = createBlankDoc()
    const actor = { ref: 'a_robot', role: 'agent', discipline: 'robot' }
    const next  = addActor(doc, actor)
    assert.equal(next.actors.length, 1)
    assert.deepEqual(next.actors[0], actor)
  })

  it('does not mutate the source doc', () => {
    const doc = createBlankDoc()
    addActor(doc, { ref: 'a_x', role: 'developer' })
    assert.equal(doc.actors.length, 0, 'source doc must be unchanged')
  })

  it('appends to existing actors preserving order', () => {
    let doc = createBlankDoc()
    doc = addActor(doc, { ref: 'a_1', role: 'developer' })
    doc = addActor(doc, { ref: 'a_2', role: 'agent' })
    assert.equal(doc.actors.length, 2)
    assert.equal(doc.actors[0].ref, 'a_1')
    assert.equal(doc.actors[1].ref, 'a_2')
  })

  it('preserves all other top-level arrays unchanged', () => {
    const doc  = createBlankDoc()
    const next = addActor(doc, { ref: 'a_x', role: 'customer' })
    assert.deepEqual(next.given,        [])
    assert.deepEqual(next.variables,    [])
    assert.deepEqual(next.requirements, [])
    assert.deepEqual(next.decisions,    [])
  })
})

// ── addFact ───────────────────────────────────────────────────────────────────

describe('addFact', () => {
  const fact = {
    ref:      'f_room',
    subject:  'room',
    attrs:    { width: { value: 5, unit: 'm' } },
    status:   'measured',
    evidence: [],
  }

  it('returns a new doc with the fact appended', () => {
    const doc  = createBlankDoc()
    const next = addFact(doc, fact)
    assert.equal(next.given.length, 1)
    assert.deepEqual(next.given[0], fact)
  })

  it('does not mutate the source doc', () => {
    const doc = createBlankDoc()
    addFact(doc, fact)
    assert.equal(doc.given.length, 0, 'source doc must be unchanged')
  })

  it('appends to existing given facts', () => {
    let doc = createBlankDoc()
    doc = addFact(doc, { ...fact, ref: 'f_1' })
    doc = addFact(doc, { ...fact, ref: 'f_2' })
    assert.equal(doc.given.length, 2)
    assert.equal(doc.given[1].ref, 'f_2')
  })
})

// ── addVariable ───────────────────────────────────────────────────────────────

describe('addVariable', () => {
  const variable = { ref: 'v_arm', unit: 'mm', domain: [200, 800], description: 'arm reach' }

  it('returns a new doc with the variable appended', () => {
    const doc  = createBlankDoc()
    const next = addVariable(doc, variable)
    assert.equal(next.variables.length, 1)
    assert.deepEqual(next.variables[0], variable)
  })

  it('does not mutate the source doc', () => {
    const doc = createBlankDoc()
    addVariable(doc, variable)
    assert.equal(doc.variables.length, 0, 'source doc must be unchanged')
  })

  it('appends to existing variables preserving order', () => {
    let doc = createBlankDoc()
    doc = addVariable(doc, { ...variable, ref: 'v_1' })
    doc = addVariable(doc, { ...variable, ref: 'v_2' })
    assert.equal(doc.variables.length, 2)
    assert.equal(doc.variables[1].ref, 'v_2')
  })
})

// ── addRequirement ────────────────────────────────────────────────────────────

describe('addRequirement', () => {
  const req = {
    ref:          'r_reach',
    by:           'a_robot',
    kpi:          { name: 'reach', expr: 'arm_length', unit: 'mm' },
    criterion:    { op: '>=', value: 400 },
    constrains:   ['v_arm'],
    negotiability:'must',
    admissible:   { interval: [400, 800], source: 'stated' },
    evidence:     [],
  }

  it('returns a new doc with the requirement appended', () => {
    const doc  = createBlankDoc()
    const next = addRequirement(doc, req)
    assert.equal(next.requirements.length, 1)
    assert.deepEqual(next.requirements[0], req)
  })

  it('does not mutate the source doc', () => {
    const doc = createBlankDoc()
    addRequirement(doc, req)
    assert.equal(doc.requirements.length, 0, 'source doc must be unchanged')
  })

  it('appends to existing requirements', () => {
    let doc = createBlankDoc()
    doc = addRequirement(doc, { ...req, ref: 'r_1' })
    doc = addRequirement(doc, { ...req, ref: 'r_2' })
    assert.equal(doc.requirements.length, 2)
    assert.equal(doc.requirements[1].ref, 'r_2')
  })

  it('preserves other arrays unchanged', () => {
    const doc  = createBlankDoc()
    const next = addRequirement(doc, req)
    assert.deepEqual(next.actors,   [])
    assert.deepEqual(next.given,    [])
    assert.deepEqual(next.variables,[])
    assert.deepEqual(next.decisions,[])
  })
})

// ── composition ───────────────────────────────────────────────────────────────

describe('composition — build a doc from scratch', () => {
  it('addActor + addVariable + addRequirement compose correctly', () => {
    let doc = createBlankDoc('Factory Cell')
    doc = addActor(doc, { ref: 'a_robot', role: 'agent', discipline: 'robot' })
    doc = addVariable(doc, { ref: 'v_reach', unit: 'mm', domain: [100, 1000] })
    doc = addRequirement(doc, {
      ref: 'r_reach', by: 'a_robot',
      kpi: { name: 'reach', expr: 'v_reach', unit: 'mm' },
      criterion: { op: '>=', value: 500 },
      constrains: ['v_reach'], negotiability: 'must',
      admissible: { interval: [500, 1000], source: 'stated' },
      evidence: [],
    })

    assert.equal(doc.meta.name, 'Factory Cell')
    assert.equal(doc.actors.length, 1)
    assert.equal(doc.variables.length, 1)
    assert.equal(doc.requirements.length, 1)
    assert.equal(doc.requirements[0].constrains[0], 'v_reach')
  })

  it('each step returns a new doc object (structural sharing)', () => {
    const doc0 = createBlankDoc()
    const doc1 = addActor(doc0, { ref: 'a_x', role: 'developer' })
    const doc2 = addVariable(doc1, { ref: 'v_x', unit: 'mm', domain: [0, 100] })
    assert.notEqual(doc0, doc1)
    assert.notEqual(doc1, doc2)
    assert.equal(doc0.actors.length, 0)
    assert.equal(doc1.actors.length, 1)
    assert.equal(doc2.actors.length, 1)
    assert.equal(doc2.variables.length, 1)
  })
})

// ── In-place editing (ADR-058 Phase 2) ──────────────────────────────────────────

describe('updateActor / updateVariable / updateRequirement', () => {
  it('replaces the entry sharing the ref, leaving others untouched', () => {
    let doc = createBlankDoc()
    doc = addActor(doc, { ref: 'a_x', role: 'developer' })
    doc = addActor(doc, { ref: 'a_y', role: 'agent' })
    const next = updateActor(doc, { ref: 'a_x', role: 'maintainer', discipline: 'sw' })
    assert.equal(next.actors.length, 2)
    assert.deepEqual(next.actors[0], { ref: 'a_x', role: 'maintainer', discipline: 'sw' })
    assert.deepEqual(next.actors[1], { ref: 'a_y', role: 'agent' })
  })

  it('preserves array position when replacing (identity by ref)', () => {
    let doc = createBlankDoc()
    doc = addVariable(doc, { ref: 'v_a', unit: 'mm', domain: [0, 10] })
    doc = addVariable(doc, { ref: 'v_b', unit: 'mm', domain: [0, 20] })
    const next = updateVariable(doc, { ref: 'v_a', unit: 'cm', domain: [1, 9] })
    assert.equal(next.variables[0].ref, 'v_a')
    assert.equal(next.variables[0].unit, 'cm')
    assert.equal(next.variables[1].ref, 'v_b')
  })

  it('upserts (appends) when no entry matches the ref', () => {
    const doc  = createBlankDoc()
    const next = updateActor(doc, { ref: 'a_new', role: 'developer' })
    assert.equal(next.actors.length, 1)
    assert.equal(next.actors[0].ref, 'a_new')
  })

  it('does not mutate the source doc', () => {
    let doc = createBlankDoc()
    doc = addRequirement(doc, {
      ref: 'r_x', by: 'a_x', kpi: { name: 'reach', expr: 'reach', unit: 'mm' },
      criterion: { op: '>=', value: 400 }, constrains: ['v_x'], negotiability: 'must',
      admissible: { interval: [400, 800], source: 'stated' }, evidence: [],
    })
    const snap = JSON.parse(JSON.stringify(doc))
    updateRequirement(doc, { ...doc.requirements[0], criterion: { op: '>=', value: 999 } })
    assert.deepEqual(doc, snap)
  })

  it('updateRequirement can carry unmanaged fields through unchanged', () => {
    let doc = createBlankDoc()
    doc = addRequirement(doc, {
      ref: 'r_x', by: 'a_x', kpi: { name: 'reach', expr: 'reach', unit: 'mm' },
      criterion: { op: '>=', value: 400 }, constrains: ['v_x'], negotiability: 'must',
      admissible: { interval: [400, 800], source: 'stated' }, evidence: [], note: 'keep me',
    })
    const edited = { ...doc.requirements[0], criterion: { op: '>=', value: 500 } }
    const next = updateRequirement(doc, edited)
    assert.equal(next.requirements[0].criterion.value, 500)
    assert.equal(next.requirements[0].note, 'keep me')
  })
})

describe('removeDocEntry', () => {
  it('removes the entry of the given kind matching ref', () => {
    let doc = createBlankDoc()
    doc = addActor(doc, { ref: 'a_x', role: 'developer' })
    doc = addActor(doc, { ref: 'a_y', role: 'agent' })
    const next = removeDocEntry(doc, 'actor', 'a_x')
    assert.equal(next.actors.length, 1)
    assert.equal(next.actors[0].ref, 'a_y')
  })

  it('maps kind → array (variable, requirement, fact)', () => {
    let doc = createBlankDoc()
    doc = addVariable(doc, { ref: 'v_x', unit: 'mm', domain: [0, 10] })
    doc = addFact(doc, { ref: 'f_x', subject: 's', attrs: {}, status: 'asserted' })
    assert.equal(removeDocEntry(doc, 'variable', 'v_x').variables.length, 0)
    assert.equal(removeDocEntry(doc, 'fact', 'f_x').given.length, 0)
  })

  it('is a safe no-op clone for an unknown ref', () => {
    let doc = createBlankDoc()
    doc = addActor(doc, { ref: 'a_x', role: 'developer' })
    const next = removeDocEntry(doc, 'actor', 'a_missing')
    assert.equal(next.actors.length, 1)
    assert.notEqual(next, doc)
  })

  it('does not mutate the source doc', () => {
    let doc = createBlankDoc()
    doc = addActor(doc, { ref: 'a_x', role: 'developer' })
    const snap = JSON.parse(JSON.stringify(doc))
    removeDocEntry(doc, 'actor', 'a_x')
    assert.deepEqual(doc, snap)
  })
})

// ── setEntityGraspFeature (ADR-119 D2 / ADR-128) ───────────────────────────────
//
// The pure grasp-feature layer proves the DECLARATION behaves; it structurally
// cannot see whether a declaration made in the panel ever lands in the document.
// That is what this block is for — the write path, end to end, in the medium the
// declaration has to survive in (reload, export, undo).

describe('setEntityGraspFeature', () => {
  const docWithSolid = () => ({
    ...createBlankDoc('cell'),
    specification: {
      layout: {
        version: 'layout/1.0',
        entities: [
          { ref: 'widget', type: 'Solid', name: 'Widget',
            position: { x: 0, y: 0, z: 0 }, dimensions: { x: 1, y: 1, z: 1 } },
          { ref: 'pedestal', type: 'Solid', name: 'Pedestal',
            position: { x: 0, y: 0, z: 0 }, dimensions: { x: 1, y: 1, z: 1 } },
        ],
      },
    },
  })

  it('writes the declaration onto the named solid only', () => {
    const feature = { kind: 'faces', faces: [{ face: '+x' }, { face: '-x' }] }
    const next = setEntityGraspFeature(docWithSolid(), 'widget', feature)
    const [widget, pedestal] = next.specification.layout.entities
    assert.deepEqual(widget.graspFeature, feature)
    assert.equal('graspFeature' in pedestal, false)
  })

  it('clearing DELETES the key rather than writing anywhere', () => {
    // The distinction the whole ADR rests on: an absent key is "nobody said",
    // and `{kind:'anywhere'}` is "I looked and chose not to narrow". If clearing
    // wrote `anywhere`, a user could never get back to the first state and the
    // panel would show a choice they never made (原則 #31).
    let doc = setEntityGraspFeature(docWithSolid(), 'widget', { kind: 'anywhere' })
    doc = setEntityGraspFeature(doc, 'widget', null)
    assert.equal('graspFeature' in doc.specification.layout.entities[0], false)
  })

  it('is a safe no-op clone for a ref no entity carries — never appends a carrier', () => {
    // Unlike an actor, a grasp feature has no meaning without the solid it sits
    // on, so upsert semantics would fabricate geometry (PHILOSOPHY #11).
    const doc  = docWithSolid()
    const next = setEntityGraspFeature(doc, 'nothing_here', { kind: 'anywhere' })
    assert.equal(next.specification.layout.entities.length, 2)
    assert.notEqual(next, doc)
  })

  it('is a safe no-op clone for a doc with no layout at all', () => {
    const doc = createBlankDoc('blank')
    assert.doesNotThrow(() => setEntityGraspFeature(doc, 'widget', { kind: 'anywhere' }))
  })

  it('does not mutate the source doc', () => {
    const doc  = docWithSolid()
    const snap = JSON.parse(JSON.stringify(doc))
    setEntityGraspFeature(doc, 'widget', { kind: 'anywhere' })
    assert.deepEqual(doc, snap)
  })

  it('the written declaration is what the domain reads back — the round trip closes', () => {
    const feature = {
      kind: 'specs',
      specs: [{ name: 'top', hand: 'suction', approach: { from: '+z', region: { uMin: 0.2, uMax: 0.8 } } }],
      strategy: { order: 'priority', fallback: 'none' },
    }
    const doc = setEntityGraspFeature(docWithSolid(), 'widget', feature)
    const [target] = resolveGraspTargets(doc.specification.layout.entities)
    assert.equal(target.feature.state, 'declared-specs')
    assert.deepEqual(target.feature.specs[0].approach.region, { uMin: 0.2, uMax: 0.8, vMin: 0, vMax: 1 })
    assert.equal(target.feature.strategyDeclared, true)
  })
})

describe('setEntityHand (ADR-152 D3)', () => {
  const docWithTcp = () => ({
    ...createBlankDoc('hand'),
    specification: { layout: { version: 'layout/1.0', entities: [
      { ref: 'tcp', type: 'CoordinateFrame', name: 'tcp', robotRole: 'tcp', mountedOn: 'flange' },
    ] } },
  })
  it('writes the hand to the tcp entity and clearing deletes the key (undeclared, not a default)', () => {
    const hand = { kind: 'suction', cupDiameter: 40 }
    const doc = setEntityHand(docWithTcp(), 'tcp', hand)
    assert.deepEqual(doc.specification.layout.entities[0].hand, hand)
    const cleared = setEntityHand(doc, 'tcp', null)
    assert.ok(!('hand' in cleared.specification.layout.entities[0]))
  })
  it('is input-immutable and a no-op clone for an unknown ref', () => {
    const doc = docWithTcp()
    const snap = JSON.parse(JSON.stringify(doc))
    setEntityHand(doc, 'nope', { kind: 'suction', cupDiameter: 40 })
    assert.deepEqual(doc, snap)
  })
})

// ── setEntityGraspTcp (ADR-164 D2) ─────────────────────────────────────────────

describe('setEntityGraspTcp', () => {
  const doc = (feature) => ({
    ...createBlankDoc('cell'),
    specification: { layout: { version: 'layout/1.0', entities: [
      { ref: 'widget', type: 'Solid', name: 'Widget', position: { x: 0, y: 0, z: 0 }, dimensions: { x: 1, y: 1, z: 1 },
        ...(feature ? { graspFeature: feature } : {}) },
    ] } },
  })

  it('names the hand on the declaration and keeps the specs', () => {
    const next = setEntityGraspTcp(doc({ kind: 'anywhere' }), 'widget', 'tcp_b')
    assert.deepEqual(next.specification.layout.entities[0].graspFeature, { kind: 'anywhere', tcp: 'tcp_b' })
  })

  it('null DELETES the key — back to "not declared", never a default', () => {
    const next = setEntityGraspTcp(doc({ kind: 'anywhere', tcp: 'tcp_a' }), 'widget', null)
    assert.equal('tcp' in next.specification.layout.entities[0].graspFeature, false)
  })

  it('an object with no grasp declaration has no relation — no-op, nothing invented', () => {
    const next = setEntityGraspTcp(doc(null), 'widget', 'tcp_a')
    assert.equal('graspFeature' in next.specification.layout.entities[0], false)
  })

  it('is input-immutable', () => {
    const d = doc({ kind: 'anywhere' })
    const snap = JSON.parse(JSON.stringify(d))
    setEntityGraspTcp(d, 'widget', 'tcp_a')
    assert.deepEqual(d, snap)
  })
})

// ── 把持の関係の 2 つの半分 — where と、手・引き上げ (ADR-164 D4) ───────────────

describe('grasp relation writers (ADR-164 D4)', () => {
  const doc = (extra = {}) => ({
    ...createBlankDoc('cell'),
    specification: { layout: { version: 'layout/1.0', entities: [
      { ref: 'widget', type: 'Solid', name: 'Widget', position: { x: 0, y: 0, z: 0 }, dimensions: { x: 1, y: 1, z: 1 }, ...extra },
    ] } },
  })
  const widget = (d) => d.specification.layout.entities[0]
  const UP50 = { along: 'worldUp', distance: 50 }

  it('setEntityGraspFeature rewrites the where and carries the hand and the lift through', () => {
    const next = setEntityGraspFeature(doc({ graspFeature: { kind: 'anywhere', tcp: 'tcp_a', lift: UP50 } }), 'widget',
      { kind: 'specs', specs: [{ name: 's', hand: 'parallelJaw', approach: { from: '+z' } }] })
    assert.equal(widget(next).graspFeature.tcp, 'tcp_a')
    assert.deepEqual(widget(next).graspFeature.lift, UP50)
    assert.equal(widget(next).graspFeature.kind, 'specs')
  })

  it('clearing the where keeps a relation that still names its hand or lift', () => {
    const next = setEntityGraspFeature(doc({ graspFeature: { kind: 'anywhere', tcp: 'tcp_a' } }), 'widget', null)
    assert.deepEqual(widget(next).graspFeature, { tcp: 'tcp_a' })
  })

  it('clearing the where of a relation that says nothing else removes the key — never `{}`', () => {
    const next = setEntityGraspFeature(doc({ graspFeature: { kind: 'anywhere' } }), 'widget', null)
    assert.equal('graspFeature' in widget(next), false)
  })

  it('a relation field handed to the where writer throws — each half has one writer', () => {
    assert.throws(() => setEntityGraspFeature(doc(), 'widget', { kind: 'anywhere', tcp: 'tcp_a' }), /where の欄ではない/)
  })

  it('setEntityGraspLift on an object with no declaration creates the relation with the lift only — no invented where', () => {
    const next = setEntityGraspLift(doc(), 'widget', UP50)
    assert.deepEqual(widget(next).graspFeature, { lift: UP50 })
  })

  it('setEntityGraspLift moves a legacy lift: writes the relation, deletes the old key', () => {
    const next = setEntityGraspLift(doc({ lift: UP50, graspFeature: { kind: 'anywhere' } }), 'widget', { along: 'worldUp', distance: 80 })
    assert.equal('lift' in widget(next), false)
    assert.deepEqual(widget(next).graspFeature, { kind: 'anywhere', lift: { along: 'worldUp', distance: 80 } })
  })

  it('clearing the last field of a relation removes the declaration (and the legacy lift)', () => {
    const next = setEntityGraspLift(doc({ lift: UP50 }), 'widget', null)
    assert.equal('graspFeature' in widget(next), false)
    assert.equal('lift' in widget(next), false)
  })

  it('a legacy-lift relation can be given a hand (the relation exists before graspFeature does)', () => {
    const next = setEntityGraspTcp(doc({ lift: UP50 }), 'widget', 'tcp_a')
    assert.deepEqual(widget(next).graspFeature, { tcp: 'tcp_a' })
    assert.deepEqual(widget(next).lift, UP50, 'naming the hand does not move the lift — that is the lift writer')
  })

  it('removeEntityGraspRelation removes every field and the legacy lift that would resurrect it', () => {
    const next = removeEntityGraspRelation(doc({ lift: UP50, graspFeature: { kind: 'anywhere', tcp: 'tcp_a' } }), 'widget')
    assert.equal('graspFeature' in widget(next), false)
    assert.equal('lift' in widget(next), false)
  })

  it('every writer is input-immutable', () => {
    const d = doc({ lift: UP50, graspFeature: { kind: 'anywhere', tcp: 'tcp_a' } })
    const snap = JSON.parse(JSON.stringify(d))
    setEntityGraspFeature(d, 'widget', null)
    setEntityGraspLift(d, 'widget', null)
    setEntityGraspTcp(d, 'widget', null)
    removeEntityGraspRelation(d, 'widget')
    assert.deepEqual(d, snap)
  })
})

describe('claimArrangement (ADR-168 S2-1)', () => {

  it('claimArrangement records one side in the claimant\'s name, input-immutable, with a ref minted from the pair', async () => {
  const { claimArrangement } = await import('./DocBuilder.js')
  const doc = { version: 'context/0.7', actors: [{ ref: 'ann' }], arrangements: [{ ref: 'part_bin_worktable', by: 'ben', subject: 'part_bin', sides: [{ of: 'worktable' }] }] }
  const out = claimArrangement(doc, { by: 'ann', subject: 'part_bin', side: { of: 'worktable', contact: 'touching', toward: '+z' } })
  assert.equal(doc.arrangements.length, 1, 'input untouched')
  assert.deepEqual(out.arrangements[1], {
    ref: 'part_bin_worktable_2', by: 'ann', subject: 'part_bin',
    sides: [{ of: 'worktable', contact: 'touching', toward: '+z' }],
  })
})

  it('claimArrangement refuses a second claim on the same pair by the same person, in either order', async () => {
  const { claimArrangement } = await import('./DocBuilder.js')
  const doc = { arrangements: [{ ref: 'r', by: 'ann', subject: 'part_bin', sides: [{ of: 'worktable' }] }] }
  assert.throws(() => claimArrangement(doc, { by: 'ann', subject: 'part_bin', side: { of: 'worktable' } }), /already claims/)
  assert.throws(() => claimArrangement(doc, { by: 'ann', subject: 'worktable', side: { of: 'part_bin' } }), /already claims/)
  assert.doesNotThrow(() => claimArrangement(doc, { by: 'ben', subject: 'part_bin', side: { of: 'worktable' } }))
})
})

describe('claimUnclaimed (ADR-168 S2-2)', () => {
  const layoutWith = (unclaimed) => ({
    version: 'layout/1.1', strategy: 'manual',
    entities: [
      { ref: 'table', type: 'Solid', name: 'table', dimensions: { x: 100, y: 100, z: 100 }, position: { x: 0, y: 0, z: 50 } },
      { ref: 'bin', type: 'Solid', name: 'bin', dimensions: { x: 100, y: 100, z: 100 }, position: { x: 0, y: 0, z: 150 } },
    ],
    unclaimedRelations: unclaimed,
  })

  it('makes the unclaimed relation the claimant\'s Arrangement saying exactly its cell, and the trace follows', async () => {
    const { claimUnclaimed } = await import('./DocBuilder.js')
    const doc = {
      version: 'context/0.7', actors: [{ ref: 'ann' }],
      specification: {
        layout: layoutWith([
          { subject: 'bin', of: 'table', cell: 'touching:+z', was: 'above', properties: { note: 'on top' } },
          { subject: 'table', of: 'bin', cell: '_:_', was: 'adjacent' },
        ]),
        trace: [{ from: 'g', to: 'unclaimed:bin→table', kind: 'derives' }],
      },
    }
    const out = claimUnclaimed(doc, { by: 'ann', key: 'bin|table|touching:+z' })
    assert.equal(doc.specification.layout.unclaimedRelations.length, 2, 'input untouched')
    assert.deepEqual(out.arrangements, [{ ref: 'bin_table', by: 'ann', subject: 'bin', sides: [{ of: 'table', contact: 'touching', toward: '+z' }] }])
    assert.deepEqual(out.specification.layout.unclaimedRelations.map(u => u.was), ['adjacent'])
    assert.deepEqual(out.specification.trace, [{ from: 'g', to: 'bin_table', kind: 'derives' }])
  })

  it('a cell that says nothing becomes a side that says nothing; the last one removes the list', async () => {
    const { claimUnclaimed } = await import('./DocBuilder.js')
    const doc = { actors: [{ ref: 'ann' }], specification: { layout: layoutWith([{ subject: 'table', of: 'bin', cell: '_:_', was: 'adjacent' }]) } }
    const out = claimUnclaimed(doc, { by: 'ann', key: 'table|bin|_:_' })
    assert.deepEqual(out.arrangements[0].sides, [{ of: 'bin' }])
    assert.equal('unclaimedRelations' in out.specification.layout, false)
  })

  it('refuses an unknown key and a pair the person already claims (in either order)', async () => {
    const { claimUnclaimed } = await import('./DocBuilder.js')
    const doc = {
      actors: [{ ref: 'ann' }],
      arrangements: [{ ref: 'r', by: 'ann', subject: 'table', sides: [{ of: 'bin' }] }],
      specification: { layout: layoutWith([{ subject: 'bin', of: 'table', cell: '_:above', was: 'above' }]) },
    }
    assert.throws(() => claimUnclaimed(doc, { by: 'ann', key: 'nope' }), /No unclaimed relation/)
    assert.throws(() => claimUnclaimed(doc, { by: 'ann', key: 'bin|table|_:above' }), /already claims/)
    assert.doesNotThrow(() => claimUnclaimed(doc, { by: 'ben', key: 'bin|table|_:above' }))
  })

  it('every template that had a retired word: claiming each relation gives a valid document whose every axis matches its layout', async () => {
    const { claimUnclaimed, docFromLayout } = await import('./DocBuilder.js')
    const { validateContext } = await import('./ContextValidator.js')
    const { compileContext } = await import('./ContextCompiler.js')
    const { reportArrangements } = await import('../layout/ArrangementReport.js')
    const { unclaimedKey } = await import('../layout/LegacyRelations.js')
    const { readFileSync } = await import('node:fs')
    const read = (f) => JSON.parse(readFileSync(new URL(`../../examples/${f}.json`, import.meta.url), 'utf8'))
    const docs = {
      factory_context: read('factory_context'),
      ...Object.fromEntries(['factory_layout', 'layout_pick_place_cell', 'layout_palletizing', 'layout_conveyor_line']
        .map(f => [f, docFromLayout(read(f))])),
    }
    for (const [name, start] of Object.entries(docs)) {
      let doc = addActor(start, { ref: 'ann', name: 'Ann', role: 'sier' })
      const keys = doc.specification.layout.unclaimedRelations.map(unclaimedKey)
      assert.ok(keys.length > 0, name)
      for (const key of keys) doc = claimUnclaimed(doc, { by: 'ann', key })
      assert.equal(doc.specification.layout.unclaimedRelations, undefined, `${name}: all claimed`)
      const v = validateContext(doc)
      assert.deepEqual(v.errors, [], name)
      const report = reportArrangements(compileContext(doc).layoutDsl, doc.arrangements, doc.actors)
      assert.deepEqual(report.errors, [], name)
      for (const r of report.reports) {
        for (const side of r.sides) {
          assert.deepEqual(side.status, { contact: 'match', toward: 'match' }, `${name}: ${r.subject} → ${side.of}`)
        }
      }
    }
  })
})

// ── Links and frame parents written from the screen (ADR-207) ───────────────

const cellDoc = () => docFromLayout({
  version: 'layout/1.0', strategy: 'manual',
  entities: [
    { ref: 'bench', type: 'Solid', name: 'Bench', dimensions: { x: 1, y: 1, z: 1 }, position: { x: 0, y: 0, z: 0 },
      frames: [{ ref: 'top', name: 'Top', translation: { x: 0, y: 0, z: 1 }, declaredBy: 'modeller' }] },
    { ref: 'tray', type: 'Solid', name: 'Tray', dimensions: { x: 1, y: 1, z: 1 }, position: { x: 5, y: 0, z: 0 } },
    { ref: 'inlet', type: 'AnnotatedPoint', name: 'Inlet', position: { x: 9, y: 0, z: 0 } },
  ],
  constraints: [{ source: 'inlet', target: 'bench', jointType: null, semanticType: 'connects', properties: {} }],
})
const constraintsOf = (doc) => doc.specification.layout.constraints.map(c => `${c.source}-${c.semanticType}-${c.target}`)
const problems = (doc) => validateContext(doc).errors

it('a link is written, traced and taken out again, and the document stays valid', () => {
  const before = cellDoc(), frozen = JSON.stringify(before)
  const linked = addConstraint(before, { source: 'tray_origin', target: 'top', jointType: 'fixed', semanticType: 'fastened', properties: {} })
  assert.deepEqual(constraintsOf(linked), ['inlet-connects-bench', 'tray_origin-fastened-top'])
  assert.deepEqual(problems(linked), problems(before))
  const parted = removeConstraint(linked, 1)
  assert.deepEqual(parted.specification, before.specification)
  assert.deepEqual(problems(removeConstraint(parted, 0)), problems(before))
  assert.equal(JSON.stringify(before), frozen)
})

it('of two links between the same things, the one left keeps its trace', () => {
  const twice = addConstraint(cellDoc(), { source: 'inlet', target: 'bench', jointType: null, semanticType: 'references', properties: {} })
  const one = removeConstraint(twice, 0)
  assert.deepEqual(constraintsOf(one), ['inlet-references-bench'])
  assert.deepEqual(problems(one), problems(cellDoc()))
})

it('a frame leaves the object it was written in and hangs under another, twice', () => {
  const place = (parentRef) => ({ parentRef, position: { x: 1, y: 2, z: 3 }, rotation: { x: 0, y: 0, z: 0, w: 1 } })
  const moved = setFrameParent(cellDoc(), 'top', place('tray'))
  const top = (doc) => doc.specification.layout.entities.find(e => e.ref === 'top')
  assert.deepEqual(top(moved), { ref: 'top', name: 'Top', declaredBy: 'modeller', type: 'CoordinateFrame', ...place('tray') })
  assert.deepEqual(moved.specification.layout.entities[0].frames, [])
  assert.deepEqual(problems(moved), problems(cellDoc()))
  const again = setFrameParent(moved, 'top', place('bench'))
  assert.equal(top(again).parentRef, 'bench')
  assert.equal(again.specification.layout.entities.length, 4)
  assert.deepEqual(problems(again), problems(cellDoc()))
})

describe('places to look at (ADR-208)', () => {
  const POSE = { position: { x: 0, y: 0, z: 20 }, rotation: { x: 0, y: 0, z: 0, w: 1 } }
  const base = () => docFromLayout({ version: 'layout/1.1', strategy: 'manual', entities: [
    { ref: 'box', type: 'Solid', name: 'Box', dimensions: { x: 40, y: 40, z: 40 }, position: { x: 0, y: 0, z: 20 },
      frames: [{ ref: 'inner', translation: { x: 1, y: 2, z: 3 } }] },
    { ref: 'cam', type: 'CoordinateFrame', name: 'cam', position: { x: 0, y: 0, z: 900 }, camera: { fovHalfAngles: { horizontal: 0.5, vertical: 0.4 } } },
  ] })
  const refs = doc => doc.specification.layout.entities.map(e => e.ref)
  const ask = (doc, ref) => addCheck(doc, { ref: `see_${ref}`, mode: 'static', predicate: { kind: 'camera_sees', camera: 'cam', target: ref } })

  it('adds, sizes, names and removes — and again, leaving the document as it was', () => {
    const start = base()
    const frozen = structuredClone(start)
    const { doc: one, ref } = addLookPlace(start, 'box', POSE)
    const { doc: two, ref: second } = addLookPlace(one, 'box', POSE)
    assert.notEqual(ref, second)
    assert.deepEqual(two.specification.layout.entities.slice(-2).map(e => e.name), ['Place 1', 'Place 2'])
    assert.deepEqual(validateContext(two).errors, validateContext(start).errors)

    let doc = setEntityName(setLookArea(ask(two, ref), ref, { size: [10, 10] }), ref, 'Barcode')
    assert.equal(checksAbout(doc, ref).length, 1)
    assert.deepEqual(validateContext(doc).errors, validateContext(start).errors)
    for (const gone of [ref, second]) doc = removeLookPlace(doc, gone)
    assert.deepEqual(refs(doc), refs(start))
    assert.deepEqual(doc.specification.trace, start.specification.trace)
    assert.deepEqual(doc.acceptance ?? [], start.acceptance ?? [])
    assert.deepEqual(start, frozen, 'the input is not changed')
  })

  it('takes what hangs from it along, and a plain frame again keeps standing without its checks', () => {
    const { doc, ref } = addLookPlace(base(), 'box', POSE)
    const child = structuredClone(doc)
    child.specification.layout.entities.push({ ref: 'child', type: 'CoordinateFrame', name: 'child', parentRef: ref, position: { x: 0, y: 0, z: 0 } })
    assert.deepEqual(refs(removeLookPlace(child, ref)), ['box', 'cam'])
    const plain = setLookArea(ask(doc, ref), ref, null)
    assert.ok(refs(plain).includes(ref))
    assert.equal('lookArea' in plain.specification.layout.entities.find(e => e.ref === ref), false)
    assert.equal(checksAbout(plain, ref).length, 0)
  })

  it('a check is asked about the place instead of the part, and the pixels are said anew (ADR-210)', () => {
    const { doc, ref } = addLookPlace(base(), 'box', POSE, [30, 20])
    assert.deepEqual(doc.specification.layout.entities.find(e => e.ref === ref).lookArea, { size: [30, 20] })
    const asked = addCheck(doc, { ref: 'a', predicate: { kind: 'camera_sees', camera: 'cam', target: 'box', minPixels: 400, margin: 5 } })
    const frozen = structuredClone(asked)
    const place = setCheckTarget(asked, 'a', ref)
    assert.deepEqual(place.acceptance, [{ ...asked.acceptance[0], predicate: { kind: 'camera_sees', camera: 'cam', target: ref, margin: 5 } }])
    assert.deepEqual(setCheckTarget(place, 'a', 'box', 400), asked)
    assert.deepEqual(asked, frozen)
  })

  it('a frame written inside its part can become one', () => {
    const doc = setLookArea(base(), 'inner', { size: [5, 5] })
    const entity = doc.specification.layout.entities.find(e => e.ref === 'inner')
    assert.deepEqual([entity.parentRef, entity.position, entity.lookArea], ['box', { x: 1, y: 2, z: 3 }, { size: [5, 5] }])
  })
})

it('a frame is a place to put down, twice over, and its checks go with it (ADR-214)', () => {
  const start = docFromLayout({ version: 'layout/1.1', strategy: 'manual', entities: [
    { ref: 'box', type: 'Solid', name: 'Box', dimensions: { x: 40, y: 40, z: 40 }, position: { x: 0, y: 0, z: 20 } },
    { ref: 'belt', type: 'Solid', name: 'Belt', dimensions: { x: 400, y: 40, z: 40 }, position: { x: 0, y: 500, z: 20 }, frames: [{ ref: 'spot', translation: { x: 0, y: 0, z: 20 } }] },
  ] })
  const frozen = structuredClone(start)
  const spot = doc => doc.specification.layout.entities.find(e => e.ref === 'spot')
  let doc = start
  for (let i = 0; i < 2; i++) {
    doc = setPutPlace(doc, 'spot', { turns: [180] })
    assert.deepEqual([spot(doc).parentRef, spot(doc).putPlace], ['belt', { turns: [180] }])
    doc = addCheck(doc, { ref: 'put', mode: 'static', predicate: { kind: 'can_place', robot: 'rb', target: 'box', place: 'spot' } })
    doc = addCheck(doc, { ref: 'grip', mode: 'static', predicate: { kind: 'can_grip', robot: 'rb', target: 'box' } })
    assert.deepEqual([checksAbout(doc, 'spot'), checksAbout(doc, 'box')].map(cs => cs.map(c => c.ref)), [['put'], ['put', 'grip']])
    doc = setPutPlace(doc, 'spot', null)
    assert.equal('putPlace' in spot(doc), false)
    assert.deepEqual(doc.acceptance.map(c => c.ref), ['grip'], 'the check that asks another place stays')
    doc = { ...doc, acceptance: [] }
  }
  assert.deepEqual(removeLookPlace(setPutPlace(doc, 'spot', {}), 'spot').specification.layout.entities.map(e => e.ref), ['box', 'belt'])
  assert.deepEqual(start, frozen)
})
