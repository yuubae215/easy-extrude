/** ADR-262: a check that a proof function answers counts, and is found for, like any other; one that gives no answer never says yes or no. */
import { afterEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { ADDED_CHECKS, judgeAdded } from './AddedChecks.js'
import { answerCheck } from './PoseChecks.js'
import { askProof, loadProofsOf, PROOF_STATE, proofState, withProofFunctions } from './ProofFunctions.js'
import { armFromUrdf } from './ArmPreconditions.js'
import { MalformedSensingPredicate } from './SensingPreconditions.js'
import { validateContext } from './ContextValidator.js'
import { manyTrialSession } from './ManyTrialSession.js'
import { knobsOf, questionsOf, startOf } from './ManyTrial.js'
import { proposalFrom } from './TrialProposal.js'
import { addCheck, checksAbout, setCheckValue } from './DocBuilder.js'
import { gapCheckLines, sensingCheckFor, sensingCheckRows } from './SensingCheckOffers.js'
import { checkNumber } from '../view/ManyTrialWords.js'
import { robotModelById } from '../domain/robotModel.js'

const read = path => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')
const RAPIER = ADDED_CHECKS.gap_between.by, OTHER = { id: 'somebody-elses', version: '1.0.0' }
const box = (ref, x, more = {}) => ({ ref, name: ref, type: 'Solid', dimensions: { x: 100, y: 100, z: 100 }, position: { x, y: 0, z: 50 }, ...more })
const TURNED = { x: 0, y: 0, z: Math.sin(Math.PI / 8), w: Math.cos(Math.PI / 8) }
const TRAY = { ref: 'tray', name: 'tray', type: 'Solid', dimensions: { x: 300, y: 200, z: 60 }, innerDimensions: { x: 280, y: 180, z: 50 }, position: { x: 0, y: 0, z: 30 } }
const asks = (more = {}) => ({ kind: 'gap_between', target: 'a', other: 'b', gap: 235, by: RAPIER, ...more })
const docWith = (entities, predicate) => ({ version: 'context/0.7', acceptance: [{ ref: 'a_gap', mode: 'static', requires: [], predicate }], specification: { layout: { version: 'layout/1.1', entities } } })
const loadFor = predicate => loadProofsOf(docWith([], predicate))

let putBack = () => {}
afterEach(() => { putBack(); putBack = () => {} })
const theOther = load => { putBack = withProofFunctions({ [OTHER.id]: load }) }
const said = (value, needed, more = {}) => ({ contractVersion: 2, question: 'gap_between', status: value >= needed ? 'pass' : 'fail', by: OTHER, method: { kind: 'measurement', name: 'A ruler' }, numbers: [{ name: 'gap', value, needed, unit: 'mm', between: { one: 'a', other: 'b' } }], assumes: [], leavesOut: [], ...more })

test('the gap is the one worked out by hand: two boxes, a turned one, a part in a tray', async () => {
  await loadFor(asks())
  const gap = (entities, predicate) => judgeAdded(predicate, { entities }).detail.gap
  assert.equal(gap([box('a', 0), box('b', 335)], asks()), 235)
  assert.ok(Math.abs(gap([box('a', 0), box('b', 300, { rotation: TURNED })], asks()) - (250 - 50 * Math.SQRT2)) < 0.01)
  const part = { ...box('a', 100), dimensions: { x: 40, y: 40, z: 40 }, position: { x: 100, y: 0, z: 30 } }
  assert.equal(gap([part, TRAY], asks({ other: 'tray' })), 0, 'it lies on the floor of the tray')
  assert.equal(gap([{ ...part, position: { x: 100, y: 0, z: 45 } }, TRAY], asks({ other: 'tray' })), 15, 'over the floor, not in a full block')
})

test('just as much room as was asked for is a yes; less is a no that says how much there is', async () => {
  await loadFor(asks())
  const at = x => answerCheck(asks(), { entities: [box('a', 0), box('b', x)] }, null)
  assert.equal(at(335).status, 'pass')
  const no = at(320)
  assert.deepEqual([no.status, no.violations], ['fail', [{ kind: 'too_near', gap: 220, needed: 235 }]])
  const row = { ...no, kind: 'gap_between', predicate: asks() }
  assert.deepEqual(gapCheckLines(row).slice(0, 2), ['220 mm between them, 235 mm needed', 'measured by Rapier'])
  assert.deepEqual(checkNumber(row), { number: '220', unit: 'mm' })
  assert.match(gapCheckLines({ ...row, predicate: asks({ by: { ...RAPIER, version: '0.1.9' } }) })[1], /first asked of 0\.1\.9/)
})

test('it cannot tell: no number, a thing without a place, a tool that is not here, not loaded, or could not be', async () => {
  const layout = { entities: [box('a', 0), box('b', 400)] }
  const needs = p => { const a = answerCheck(p, layout, null); assert.equal(a.status, 'blocked'); return a.needs.join(' ') }
  assert.match(needs(asks({ by: OTHER })), /somebody-elses”, which this version of the app does not have/)
  theOther(() => Promise.reject(new Error('404')))
  assert.match(needs(asks({ by: OTHER })), /has not been loaded/)
  const loading = loadFor(asks({ by: OTHER }))
  assert.equal(proofState(OTHER.id), PROOF_STATE.LOADING)
  assert.match(needs(asks({ by: OTHER })), /is being loaded/)
  await loading
  assert.match(needs(asks({ by: OTHER })), /could not be loaded/)
  assert.ok(loadFor(asks({ by: OTHER })), 'it is tried again')
  assert.match(needs(asks({ gap: undefined })), /how much room/)
  assert.equal(answerCheck(asks(), { entities: [box('a', 0), box('b', 0, { position: undefined })] }, null).status, 'blocked')
})

test('what stops, or sends something else than an answer, is neither a yes nor a no', async () => {
  const layout = { entities: [box('a', 0), box('b', 400)] }
  for (const [reply, words] of /** @type {const} */ ([
    [() => { throw new Error('out of memory') }, /stopped: out of memory/],
    [() => undefined, /not one/], [() => ({ status: 'pass' }), /not one/],
    [() => ({ ...said(300, 235), status: 'fail' }), /not one/],
    [() => ({ ...said(300, 235), numbers: [] }), /not one/],
    [() => ({ ...said(300, 235), numbers: [], status: 'blocked', reason: 'too small to measure' }), /too small to measure/],
  ])) {
    theOther(async () => reply)
    await loadFor(asks({ by: OTHER }))
    const a = answerCheck(asks({ by: OTHER }), layout, null)
    assert.equal(a.status, 'blocked')
    assert.match(a.needs[0], words)
    putBack()
  }
})

test('any function in the list can answer, and it is asked nothing but the contract', async () => {
  const asked = []
  theOther(async () => q => { asked.push(q); return said(300, q.needed) })
  await loadFor(asks({ by: OTHER }))
  assert.equal(answerCheck(asks({ by: OTHER }), { entities: [box('a', 0), box('b', 400)] }, null).status, 'pass')
  assert.deepEqual(asked, [{ contractVersion: 2, question: 'gap_between', unit: 'mm', needed: 235,
    one:   { name: 'a', solids: [{ shape: { kind: 'box', size: { x: 100, y: 100, z: 100 } }, position: { x: 0, y: 0, z: 50 }, rotation: { x: 0, y: 0, z: 0, w: 1 } }] },
    other: { name: 'b', solids: [{ shape: { kind: 'box', size: { x: 100, y: 100, z: 100 } }, position: { x: 400, y: 0, z: 50 }, rotation: { x: 0, y: 0, z: 0, w: 1 } }] } }])
  assert.match(askProof('nobody', {}).lacks, /does not have/)
})

test('a check that names nothing, or one thing twice, is not a check; a missing tool leaves the document open', () => {
  const entities = [box('a', 0), box('b', 400)]
  for (const bad of [{ by: undefined }, { other: 'nobody' }, { other: 'a' }, { gap: -1 }, { target: undefined }]) assert.throws(() => judgeAdded(asks(bad), { entities }), MalformedSensingPredicate, JSON.stringify(bad))
  const doc = cell()
  doc.acceptance.push({ ref: 'a_gap', mode: 'static', requires: [], predicate: { ...PEDESTAL_TO_BENCH, gap: 225, by: OTHER } })
  const { valid, checkResults } = validateContext(doc, { armOf })
  assert.equal(valid, true)
  assert.equal(checkResults.find(c => c.check === 'a_gap').status, 'blocked')
  assert.ok(checkResults.filter(c => c.status !== 'blocked').length > 3, 'the others are answered')
})

test('it is offered from either of the two, once, and goes with either', () => {
  const { ref, predicate } = sensingCheckFor('gap_between', 'b', 'a')
  assert.deepEqual(predicate, { kind: 'gap_between', other: 'b', target: 'a', by: RAPIER })
  const row = { ref, kind: 'gap_between', status: 'blocked', needs: [], predicate }
  const from = (me, it) => sensingCheckRows({ partId: me, partRef: me, devices: [{ kind: 'gap_between', id: it, ref: it, label: it }, { kind: 'gap_between', id: 'c', ref: 'c', label: 'c' }] }, [row]).map(r => r.check?.ref ?? null)
  assert.deepEqual([from('a', 'b'), from('b', 'a')], [[ref, null], [ref, null]])
  const doc = setCheckValue(addCheck(docWith([box('a', 0), box('b', 400)], null), { ref, predicate }), ref, 'gap', 50)
  assert.equal(doc.acceptance.at(-1).predicate.gap, 50)
  assert.deepEqual(['a', 'b', 'c'].map(r => checksAbout(doc, r).length), [1, 1, 0])
})

const arm = armFromUrdf('ur5e', read(robotModelById('ur5e').urdf)), armOf = () => arm
const cell = () => JSON.parse(read('examples/cell_together_context.json'))
const PEDESTAL_TO_BENCH = { kind: 'gap_between', target: 'robot_pedestal', other: 'bench', by: RAPIER }
const withGap = gap => addCheck(cell(), { ref: 'a_gap', predicate: { ...PEDESTAL_TO_BENCH, gap } })

test('it reads only the values that move its two things', () => {
  assert.deepEqual(questionsOf(withGap(235), { armOf }).questions.find(q => q.id === 'a_gap').reads, ['v_robot_distance'])
})

test('while its tool comes the others are answered, then it counts; what to change is found where it is narrow', async () => {
  // The room it needs begins between two of the places the search tries, and what the arm can do ends soon after.
  putBack = withProofFunctions({ [RAPIER.id]: () => new Promise(done => setTimeout(done, 1500)).then(() => import('@easy-extrude/proof-rapier')).then(m => m.load()) })
  const doc = withGap(235), told = []
  const session = manyTrialSession(r => told.push(r), () => new Promise(done => setImmediate(done)))
  const opened = session({ kind: 'open', doc, arms: { ur5e: arm }, waiting: [], unseen: [] })
  await Promise.all([opened, session({ kind: 'try', run: 1, values: startOf(knobsOf(doc)), moved: null })])
  const answers = told.filter(t => t.kind === 'answers').map(t => ({ gap: Object.fromEntries(t.answers).a_gap, open: t.open, of: t.answers.length }))
  assert.deepEqual(answers.map(a => [a.gap.status, a.open, a.of]), [['blocked', ['a_gap'], 12], ['fail', [], 12]])
  assert.equal(answers[1].gap.detail.gap, 220)
  const { proposal } = told.findLast(t => t.kind === 'proposal')
  assert.equal(proposal.kind, 'found')
  assert.equal(proposal.values.v_robot_distance, 666)
})

test('the search tries the edge of a question that reads one value, and stops when the time is up', () => {
  // v_a has to be 41 to 43, between two of the nine places (37.5 and 50), and v_b then more than it is.
  const doc = {
    version: 'context/0.7', given: [], decisions: [{ ref: 'd', resolves: ['v_a', 'v_b'], nominals: { v_a: 10, v_b: 10 } }],
    variables: [{ ref: 'v_a', unit: 'mm', domain: [0, 100] }, { ref: 'v_b', unit: 'mm', domain: [0, 100] }],
    requirements: [
      { ref: 'r_a', constrains: ['v_a'], admissible: { source: 'stated', interval: [41, 60] } },
      { ref: 'r_most', kpi: { name: 'most', expr: 'v_a * 1' }, criterion: { op: '<=', value: 43 }, constrains: ['v_a', 'v_b'] },
      { ref: 'r_sum', kpi: { name: 'sum', expr: 'v_a + v_b' }, criterion: { op: '>=', value: 70 }, constrains: ['v_a', 'v_b'] },
    ],
  }
  const search = goOn => { const steps = proposalFrom(questionsOf(doc, { armOf: null }), { v_a: 10, v_b: 10 }, new Set(), doc.requirements, null, goOn); for (;;) { const s = steps.next(); if (s.done) return s.value } }
  const found = search()
  assert.equal(found.kind, 'found')
  assert.ok(found.values.v_a >= 41 && found.values.v_a <= 43)
  assert.deepEqual([search(() => false).kind, search(() => false).stopped], ['none', true])
})
