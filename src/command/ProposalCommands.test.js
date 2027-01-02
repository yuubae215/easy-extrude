/**
 * ProposalCommands.test.js — ADR-104 Phase 4 の縫い目 (service + command)。
 *
 * 純粋層の規律は `src/OwnershipProposalCensus.test.js` が個数で焼いている。
 * ここで問うのはその**外側**、つまり「文書の唯一の書き手を通ったか」:
 *
 *   - 承認は 1 コマンドで主張・状態・証憑を動かし、undo が 3 つとも巻き戻すか
 *   - 署名を service が作り、guard に落ちたら `null` を返して**コマンドが
 *     組み立てられない**か (原則 #1 — 入口を迂回して承認できない)
 *   - 「鍵ゼロで他人のものを触る → 提案」「鍵を全部持つ → 単独決定、証憑は
 *     増えない」という ADR-104 Phase 4 の完了条件そのもの
 *
 * THREE-free — importFromJson はモック。
 *
 * Run with:  pnpm test:context
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

import { validateContext } from '../context/ContextValidator.js'
import { openItems } from '../view/OpenItems.js'
import { ContextService } from '../service/ContextService.js'
import { createProposeChangeCommand } from './ProposeChangeCommand.js'
import { createApproveProposalCommand } from './ApproveProposalCommand.js'
import { createWithdrawProposalCommand } from './WithdrawProposalCommand.js'
import { createRejectProposalCommand } from './RejectProposalCommand.js'
import { createTableConflictCommand } from './TableConflictCommand.js'
import { createSettleAgendaCommand, createCloseUndecidedCommand } from './CloseAgendaCommand.js'
import { makeProposal, PROPOSAL_STATE } from '../context/Proposal.js'
import { AGENDA_STATE, AGENDA_SOURCE, outcomeProblems } from '../context/Agenda.js'
import { rangePictures } from '../view/RangePictureMath.js'
import { isSettled } from '../context/PersonaProjection.js'
import { TARGET_KIND, EDIT_PERMISSION, OWNER_NONE_DECLARED } from '../context/Ownership.js'
import { keyringOf, emptyKeyring } from '../context/Keyring.js'

const VC = { camera: null, renderer: null, container: null }

function fakeScene() {
  const calls = []
  return {
    calls,
    async importFromJson(scene, vc, opts) {
      calls.push({ scene, vc, opts })
      return { imported: 0, skipped: 0 }
    },
  }
}

/**
 * 同梱の衝突シナリオ (ADR-049) を 0.5 へ上げ、所有者を宣言した文書。
 *
 * 手書きの最小文書にしないのは、KPI が閉形式だと stated→derived 昇格が働いて
 * 区間が動き、R6 が衝突を出さなくなるため — 検査の前提が実装の都合で崩れる。
 * 実在のフィクスチャを使えば「衝突が在る」ことは他のスイートが既に保証している。
 * 所有者は `by` から**明示的に写す** (validator は写さない — 由来は権限ではない)。
 */
const here = dirname(fileURLToPath(import.meta.url))
const doc = () => {
  const base = JSON.parse(readFileSync(join(here, '../../examples/cell_conflict_context.json'), 'utf8'))
  return {
    ...base,
    version: 'context/0.5',
    requirements: base.requirements.map(r => ({ ...r, owner: r.by })),
  }
}

const camTarget = { kind: TARGET_KIND.REQUIREMENT_ADMISSIBLE, ref: 'r_cam_resolution' }

const proposal = () => makeProposal({
  ref: 'prop_wd', by: 'robot_engineer', target: camTarget,
  from: { interval: [200, 350], source: 'stated' },
  to:   { interval: [220, 380], source: 'stated' },
  // 区間は robot 側 ([500,900]) と重ならないままにしてある。承認で衝突が
  // *消える* と、その衝突を resolves している既存 Decision が孤児になり
  // compileContext が投げる (ADR-049 invariant 7) — それは既存の正しい振る舞い
  // なので、ここでは踏まない差分を選ぶ。
  rationale: 'レンズ f=16→25mm で WD を少し伸ばしても 10px/mm を確保できる',
})

async function loaded() {
  const svc = new ContextService(fakeScene())
  await svc.loadContext(doc(), VC)
  return svc
}

// ── 完了条件 1: 鍵ゼロで他人のものを触ると提案になる ─────────────────────────

test('鍵ゼロ: 他人の主張は PROPOSE_ONLY で、理由が一緒に返る (ADR-104 D1/D3)', async () => {
  const svc = await loaded()
  const { permission, reason } = svc.editPermission(emptyKeyring(), camTarget)
  assert.equal(permission, EDIT_PERMISSION.PROPOSE_ONLY)
  assert.match(reason, /you hold no keys/)
})

test('提案は誰の鍵も要らず、主張を動かさない (D3)', async () => {
  const svc = await loaded()
  const cmd = createProposeChangeCommand(svc, proposal(), VC)
  await cmd.execute()

  assert.equal(svc.getDoc().proposals.length, 1)
  assert.deepEqual(svc.getDoc().requirements.find(r => r.ref === 'r_cam_resolution').admissible.interval, [200, 350],
    '提案は主張を動かしてはいけない — 動かすなら承認が要らなくなる')
  // 場に上がっている (議題 = 議題化された衝突 ∪ 提案)
  const rows = svc.projectAgenda()
  assert.equal(rows.filter(r => r.source === AGENDA_SOURCE.PROPOSAL).length, 1)
})

test('提案の undo は取り下げではなく削除 — 履歴の巻き戻しは記録を残さない', async () => {
  const svc = await loaded()
  const cmd = createProposeChangeCommand(svc, proposal(), VC)
  await cmd.execute()
  await cmd.undo()
  assert.equal(svc.getDoc().proposals.length, 0)
})

test('取り下げは記録に残る — 人の行為は保存する (D4)', async () => {
  const svc = await loaded()
  await createProposeChangeCommand(svc, proposal(), VC).execute()
  await createWithdrawProposalCommand(svc, 'prop_wd', VC).execute()

  const p = svc.getDoc().proposals[0]
  assert.equal(p.state, PROPOSAL_STATE.WITHDRAWN)
  // 場からは消えるが、文書には在る
  assert.equal(svc.projectAgenda().filter(r => r.ref === 'prop_wd').length, 0)
})

// ── 完了条件 2: 証憑が読める形で残る ──────────────────────────────────────────

test('承認は主張・状態・証憑を 1 コマンドで動かす (U1)', async () => {
  const svc = await loaded()
  await createProposeChangeCommand(svc, proposal(), VC).execute()

  const signature = svc.signatureForProposal('prop_wd', keyringOf(['vision_engineer']))
  assert.deepEqual(signature, { decidedBy: ['vision_engineer'], keyCardinality: 1 })

  const cmd = createApproveProposalCommand(svc, 'prop_wd', signature, VC)
  await cmd.execute()

  const after = svc.getDoc()
  assert.deepEqual(after.requirements.find(r => r.ref === 'r_cam_resolution').admissible.interval, [220, 380])
  assert.equal(after.proposals[0].state, PROPOSAL_STATE.APPROVED)
  const receipt = after.decisions.find(d => d.resolves === 'prop_wd')
  assert.ok(receipt, '証憑が無い')
  assert.equal(receipt.rationale, proposal().rationale)
  assert.equal(receipt.keyCardinalityAtDecision, 1, '決定時点の鍵の基数が焼かれていない (U4)')

  // 承認は主張を動かす = 幾何が変わりうるので再生成する
  assert.ok(svc.getValidatorResult().valid !== undefined)
})

test('承認の undo は 3 つまとめて戻る (U1 の逆向き)', async () => {
  const svc = await loaded()
  await createProposeChangeCommand(svc, proposal(), VC).execute()
  const signature = svc.signatureForProposal('prop_wd', keyringOf(['vision_engineer']))
  const cmd = createApproveProposalCommand(svc, 'prop_wd', signature, VC)
  await cmd.execute()
  await cmd.undo()

  const after = svc.getDoc()
  assert.deepEqual(after.requirements.find(r => r.ref === 'r_cam_resolution').admissible.interval, [200, 350])
  assert.equal(after.proposals[0].state, PROPOSAL_STATE.PROPOSED)
  assert.equal(after.decisions?.filter(d => d.resolves === 'prop_wd').length ?? 0, 0)
})

// ── 入口の唯一性 (原則 #1) ────────────────────────────────────────────────────

test('guard に落ちた承認は署名が作られず、コマンドが組み立てられない (原則 #1/#11)', async () => {
  const svc = await loaded()
  await createProposeChangeCommand(svc, proposal(), VC).execute()

  // 所有者 (vision_engineer) の鍵を持っていない
  const keys = keyringOf(['robot_engineer'])
  assert.equal(svc.signatureForProposal('prop_wd', keys), null)

  const { ok, reasons } = svc.approvalGuards('prop_wd', keys)
  assert.equal(ok, false)
  assert.ok(reasons.some(r => /Only a holder of "vision_engineer"'s key/.test(r)),
    `理由が出ていない: ${JSON.stringify(reasons)}`)

  // 署名を迂回してコマンドを作ることもできない
  assert.throws(() => createApproveProposalCommand(svc, 'prop_wd', null, VC),
    /refusing to build an approval/)
})

test('楽観ロック: 承認までに主張が動いていたら拒否され、提案は残る (U2)', async () => {
  const svc = await loaded()
  await createProposeChangeCommand(svc, proposal(), VC).execute()

  // 所有者が自分で直接編集した (鍵を持つので DIRECT)
  await svc.applyAdmissible('r_cam_resolution', { interval: [210, 360] }, VC)

  const keys = keyringOf(['vision_engineer'])
  assert.equal(svc.signatureForProposal('prop_wd', keys), null)
  assert.ok(svc.approvalGuards('prop_wd', keys).reasons.some(r => /has moved since/.test(r)))
  // 4 つ目の状態は作らない — 提案は提案のまま
  assert.equal(svc.getDoc().proposals[0].state, PROPOSAL_STATE.PROPOSED)
})

// ── 完了条件 3: 鍵を全部持つと単独決定になり、証憑は増えない (D5) ─────────────

test('鍵を全部持つと直接編集になり、証憑は 1 件も増えない (D5)', async () => {
  const svc = await loaded()
  const all = keyringOf(['vision_engineer', 'robot_engineer'])

  assert.equal(svc.editPermission(all, camTarget).permission, EDIT_PERMISSION.DIRECT)
  assert.equal(svc.editPermission(all, { kind: TARGET_KIND.REQUIREMENT_ADMISSIBLE, ref: 'r_wrist_singularity' }).permission,
    EDIT_PERMISSION.DIRECT)

  const before = (svc.getDoc().decisions ?? []).length
  await svc.applyAdmissible('r_cam_resolution', { interval: [220, 380] }, VC)
  assert.equal((svc.getDoc().decisions ?? []).length, before,
    '単独決定で証憑が増えないのは欠落ではなく正しい姿 (ADR-104 D5) — '
    + '通常の編集は CommandStack が扱い、文書には残らない')
  assert.equal((svc.getDoc().proposals ?? []).length, 0, '提案も生まれない')
})

test('所有者なしと宣言された主張は誰でも直接編集できる — 宣言済みの 0 (D2)', async () => {
  const svc = await loaded()
  await svc.declareOwner('r_cam_resolution', OWNER_NONE_DECLARED, VC)
  assert.equal(svc.editPermission(emptyKeyring(), camTarget).permission, EDIT_PERMISSION.DIRECT)
})

// ── 議題 (ADR-104 D4 / U3) ────────────────────────────────────────────────────

test('衝突は議題化されるまで記録されない — 見ているだけでは何も残らない (D4)', async () => {
  const svc = await loaded()
  assert.ok(svc.getValidatorResult().conflicts.length > 0, 'R6 が衝突を出していない (前提が壊れている)')
  assert.equal(svc.getDoc().agenda, undefined, '衝突が勝手に保存されている')
  assert.equal(svc.projectAgenda().length, 0)
  assert.equal(svc.agendaCounters().conflicts, svc.getValidatorResult().conflicts.length)
  assert.equal(svc.agendaCounters().agenda, 0, '0 は正当 — 隠さず出す')
})

test('承認し終えた衝突はヘッダーの数に入れない — R6 が導出し続けても (#483)', async () => {
  const svc = await loaded()
  const conflict = svc.getValidatorResult().conflicts.find(c => c.resolvedBy)
  const before = svc.agendaCounters().conflicts
  await svc.approveDecision(conflict.resolvedBy, { by: 'vision_engineer', at: '2026-12-31T00:00:00Z' }, VC)
  assert.ok(svc.getValidatorResult().conflicts.some(c => c.ref === conflict.ref), '衝突の導出そのものは消えない')
  assert.equal(svc.agendaCounters().conflicts, before - 1)
  await svc.unapproveDecision(conflict.resolvedBy, '2026-12-31T00:00:00Z', VC)
  assert.equal(svc.agendaCounters().conflicts, before)
})

test('議題化 → 決着は関与者全員の鍵を要る (D5 / n-ary)', async () => {
  const svc = await loaded()
  const conflictRef = svc.getValidatorResult().conflicts[0].ref
  const totalBefore = openItems(svc.agendaCounters()).total
  await createTableConflictCommand(svc, 'ag_1', conflictRef, 'vision_engineer', {}, VC).execute()

  assert.equal(svc.projectAgenda().length, 1)
  assert.equal(svc.agendaCounters().agenda, 1)
  // 議題に上げても、同じ衝突を 2 回は数えない (ADR-272)。
  assert.equal(svc.agendaCounters().raised, 1)
  assert.equal(openItems(svc.agendaCounters()).total, totalBefore)

  // 片方の鍵だけでは足りない
  const half = keyringOf(['vision_engineer'])
  assert.equal(svc.signatureForSettlement('ag_1', half), null)
  assert.ok(svc.settlementGuards('ag_1', half).reasons.some(r => /missing robot_engineer/.test(r)))

  // 全員ぶんの鍵で決着
  const all = keyringOf(['vision_engineer', 'robot_engineer'])
  const signature = svc.signatureForSettlement('ag_1', all)
  assert.deepEqual(signature.decidedBy.sort(), ['robot_engineer', 'vision_engineer'])
  const before = svc.getDoc()
  const cmd = createSettleAgendaCommand(svc, 'ag_1', signature, null, VC)
  await cmd.execute()

  const item = svc.getDoc().agenda[0]
  assert.equal(item.state, AGENDA_STATE.SETTLED)
  assert.equal(item.keyCardinalityAtDecision, 2)

  // 決着は衝突そのものを解決済みにする — 在る決定案を承認するだけで、値は書き換えない (ADR-199 D1)
  assert.equal(item.decision, 'd_standoff')
  const step = () => svc.projectOrder().find(s => s.ref === conflictRef)
  assert.equal(isSettled(step()), true)
  assert.equal(svc.getDoc().decisions.length, before.decisions.length)
  assert.equal(svc.decisionForItem('ag_1').nominal, before.decisions[0].nominal)
  assert.deepEqual(svc.getValidatorResult().errors, [])

  // 取り消しは 1 回で両方戻り、もう一度やり直せる
  await cmd.undo()
  assert.deepEqual(svc.getDoc(), before)
  assert.equal(isSettled(step()), false)
  await cmd.execute()
  assert.equal(isSettled(step()), true)
})

/** 決定案を持たない衝突の文書 — 同梱の衝突シナリオから決定案だけを外す。 */
async function loadedWithoutDecision() {
  const svc = new ContextService(fakeScene())
  const d = doc()
  // 決定の値で置かれたカメラと、その検査も一緒に外す (読む先の無い参照は文書の誤り)。
  const { layout, trace } = d.specification
  await svc.loadContext({
    ...d,
    decisions: d.decisions.filter(x => typeof x.resolves !== 'string'),
    acceptance: d.acceptance.filter(a => a.predicate.camera !== 'imaging_camera'),
    specification: {
      layout: { ...layout, entities: layout.entities.filter(e => e.ref !== 'imaging_camera') },
      trace: trace.filter(t => t.to !== 'imaging_camera'),
    },
  }, VC)
  const conflict = svc.getValidatorResult().conflicts[0]
  await createTableConflictCommand(svc, 'ag_1', conflict.ref, 'vision_engineer', {}, VC).execute()
  const signature = svc.signatureForSettlement('ag_1', keyringOf(['vision_engineer', 'robot_engineer']))
  return { svc, conflict, signature }
}

test('決定案の無い衝突は、値と理由を持つ決定を書いて決着する (ADR-199 D2)', async () => {
  const { svc, conflict, signature } = await loadedWithoutDecision()
  assert.equal(svc.decisionForItem('ag_1'), null)

  // 値か理由が欠けた決着は作れず、文書も動かない
  const before = svc.getDoc()
  for (const outcome of [null, { nominal: 400, rationale: ' ' }, { nominal: null, rationale: 'x' }]) {
    assert.ok(outcomeProblems(conflict, outcome).length > 0)
    assert.throws(() => createSettleAgendaCommand(svc, 'ag_1', signature, outcome, VC).execute(), /needs a value and a reason/)
  }
  assert.equal(svc.getDoc(), before)

  const outcome = { nominal: 400, rationale: 'レンズを替えれば解像度は足りる' }
  assert.deepEqual(outcomeProblems(conflict, outcome), [])
  const requirements = svc.getDoc().requirements
  const cmd = createSettleAgendaCommand(svc, 'ag_1', signature, outcome, VC)
  await cmd.execute()

  const decision = svc.decisionForItem('ag_1')
  assert.deepEqual(decision, {
    ref: 'd_ag_1', resolves: conflict.ref, nominal: 400, decidedBy: signature.decidedBy,
    status: 'agreed', rationale: outcome.rationale, keyCardinalityAtDecision: 2,
  })
  assert.equal(isSettled(svc.projectOrder().find(s => s.ref === conflict.ref)), true)
  assert.equal(svc.projectAgenda()[0].decision.nominal, 400)
  assert.equal(svc.getDoc().requirements, requirements, '要求の範囲は書き換えない (D3)')
  assert.deepEqual(svc.getValidatorResult().errors, [])
  assert.equal(svc.raiseGuards(conflict.ref).settled, true)

  await cmd.undo()
  assert.deepEqual(svc.getDoc(), before)
})

test('決めた値が外れる要求を名指しする — 半開区間なので上端は外れ、必ず 1 つは外れる (ADR-199 D3)', () => {
  const scalar = { variable: 'v', admissibleSets: { a: [200, 350], b: [500, 900] } }
  // 外れる要求 = どれかの軸の図で「外」と出る要求 (Floor の範囲の図)
  const missed = (c, v) => Object.keys(c.admissibleSets).filter(ref =>
    rangePictures(c.admissibleSets, v).some(p => p.bars.find(b => b.requirement === ref).inside === false))
  assert.deepEqual(missed(scalar, 200), ['b'])
  assert.deepEqual(missed(scalar, 350), ['a', 'b'])
  assert.deepEqual(missed(scalar, 500), ['a'])
  const region = { variable: 'v', admissibleSets: { a: { x: [0, 10], y: [0, 10] }, b: { x: [20, 30], y: [0, 10] } } }
  assert.deepEqual(missed(region, { x: 5, y: 5 }), ['b'])
  assert.deepEqual(missed(region, { x: 5, y: 50 }), ['a', 'b'])
  assert.deepEqual(outcomeProblems(region, { nominal: { x: 5 }, rationale: 'r' }), ['Enter the value to decide (x, y).'])
})

test('決めた後に範囲が動いて衝突が消えても、決定は記録として残る (ADR-199 D4)', async () => {
  const { svc, conflict, signature } = await loadedWithoutDecision()
  await createSettleAgendaCommand(svc, 'ag_1', signature, { nominal: 400, rationale: 'r' }, VC).execute()
  const overlapping = { ...svc.getDoc(), requirements: svc.getDoc().requirements.map(r =>
    conflict.between.includes(r.ref) ? { ...r, admissible: { interval: [100, 900], source: 'stated' } } : r) }
  const result = validateContext(overlapping)
  assert.equal(result.conflicts.some(c => c.ref === conflict.ref), false, '前提: 衝突が消えている')
  assert.deepEqual(result.errors, [])
  // 載せたことの無い衝突を解く決定は、今までどおり誤り (ADR-049 invariant 7)
  assert.ok(validateContext({ ...overlapping, agenda: [] }).errors.some(e => /R6 does not produce/.test(e)))
})

test('議題が指す決定は、その衝突の承認済みの決定に限る。指さない古い記録は有効 (ADR-199 D1)', async () => {
  const { svc, conflict, signature } = await loadedWithoutDecision()
  await createSettleAgendaCommand(svc, 'ag_1', signature, { nominal: 400, rationale: 'r' }, VC).execute()
  const d = svc.getDoc()
  const errorsOf = (item, decision) => validateContext({ ...d,
    agenda: [{ ...d.agenda[0], ...item }],
    decisions: d.decisions.map(x => (x.ref === 'd_ag_1' ? { ...x, ...decision } : x)) }).errors
  assert.ok(errorsOf({ state: 'open' }, {}).some(e => /only a settled item/.test(e)))
  assert.ok(errorsOf({ decision: 'd_none' }, {}).some(e => /does not reference any decision/.test(e)))
  assert.ok(errorsOf({}, { status: 'proposed' }).some(e => /in the same step/.test(e)))
  assert.ok(errorsOf({}, { resolves: 'v_camera_standoff' }).some(e => /not this item's conflict/.test(e)))
  const old = { ...d, agenda: [{ ...d.agenda[0], decision: undefined }], decisions: d.decisions.filter(x => x.ref !== 'd_ag_1') }
  delete old.agenda[0].decision
  delete old.approvals
  assert.deepEqual(validateContext(old).errors, [])
  assert.equal(validateContext(old).conflicts.some(c => c.ref === conflict.ref), true)
})

test('未決のまま閉会も証憑として残る (D4)', async () => {
  const svc = await loaded()
  const conflictRef = svc.getValidatorResult().conflicts[0].ref
  await createTableConflictCommand(svc, 'ag_1', conflictRef, 'vision_engineer', {}, VC).execute()
  await createCloseUndecidedCommand(svc, 'ag_1', { by: 'vision_engineer', note: '来週の実測待ち' }, VC).execute()

  const item = svc.getDoc().agenda[0]
  assert.equal(item.state, AGENDA_STATE.CLOSED_UNDECIDED)
  assert.equal(item.closedBy, 'vision_engineer')
  assert.equal(item.note, '来週の実測待ち')
})

test('再燃は supersedes を持つ新しい議題 — 証憑は追記のみの線形列 (U3)', async () => {
  const svc = await loaded()
  const conflictRef = svc.getValidatorResult().conflicts[0].ref
  await createTableConflictCommand(svc, 'ag_1', conflictRef, 'vision_engineer', {}, VC).execute()
  await createCloseUndecidedCommand(svc, 'ag_1', { by: 'vision_engineer' }, VC).execute()
  await createTableConflictCommand(svc, 'ag_2', conflictRef, 'robot_engineer', { supersedes: 'ag_1' }, VC).execute()

  const agenda = svc.getDoc().agenda
  assert.equal(agenda.length, 2, '古い行を書き換えず、新しい行として追記されること')
  assert.equal(agenda[1].supersedes, 'ag_1')
  assert.equal(svc.getValidatorResult().errors.length, 0,
    `再燃の形が validator に拒否された: ${JSON.stringify(svc.getValidatorResult().errors)}`)
})

test('1 つの衝突の決定待ちは 0..1 — 開いている間は載せられず、手書きの文書でも拒否される (U3 / #483)', async () => {
  const svc = await loaded()
  const conflictRef = svc.getValidatorResult().conflicts[0].ref
  assert.equal(svc.raiseGuards(conflictRef).ok, true)
  await createTableConflictCommand(svc, 'ag_1', conflictRef, 'vision_engineer', {}, VC).execute()

  const guards = svc.raiseGuards(conflictRef)
  assert.equal(guards.ok, false)
  assert.equal(guards.openItem.ref, 'ag_1')
  assert.ok(guards.reasons.length > 0, '拒否には理由が付く (原則 #11)')
  assert.throws(() => createTableConflictCommand(svc, 'ag_2', conflictRef, 'robot_engineer', {}, VC).execute(), /already awaiting decision/)
  assert.equal(svc.getDoc().agenda.length, 1)

  const handWritten = { ...svc.getDoc(), agenda: [...svc.getDoc().agenda,
    { ref: 'ag_2', conflict: conflictRef, by: 'robot_engineer', state: 'open', supersedes: 'ag_1' }] }
  const { errors } = validateContext(handWritten)
  assert.ok(errors.some(e => /at most one open item/.test(e)), '同じ問いが場に 2 つ在る状態が通ってしまう')
  assert.ok(errors.some(e => /still open/.test(e)))
})

test('載せる → undo → 載せ直す → 閉じる → もう一度: supersedes は記録から導かれる (#483)', async () => {
  const svc = await loaded()
  const conflictRef = svc.getValidatorResult().conflicts[0].ref
  const first = createTableConflictCommand(svc, 'ag_1', conflictRef, 'vision_engineer', {}, VC)
  await first.execute()
  await first.undo()
  assert.equal(svc.raiseGuards(conflictRef).ok, true)
  assert.equal(svc.raiseGuards(conflictRef).supersedes, null, '取り消した議題は引き継がない')
  await first.execute()
  await createCloseUndecidedCommand(svc, 'ag_1', { by: 'vision_engineer' }, VC).execute()
  assert.equal(svc.raiseGuards(conflictRef).supersedes, 'ag_1')
  assert.equal(svc.raiseGuards('conflict_v_nowhere').ok, false, '衝突でないものは載せられない')
})

// ── ADR-165 §PR2: rejection, and a line approval through the service ─────────

test('却下は記録に残り、undo で提案へ戻る — 主張は動かない (ADR-165 §PR2 C / D)', async () => {
  const svc = await loaded()
  await createProposeChangeCommand(svc, proposal(), VC).execute()
  // 所有者 (vision_engineer) の鍵だけが却下できる
  assert.equal(svc.rejectionGuards('prop_wd', keyringOf(['robot_engineer'])).ok, false)
  const g = svc.rejectionGuards('prop_wd', keyringOf(['vision_engineer']))
  assert.deepEqual(g.by, ['vision_engineer'])
  const cmd = createRejectProposalCommand(svc, 'prop_wd', g.by, VC)
  await cmd.execute()
  assert.equal(svc.getDoc().proposals[0].state, PROPOSAL_STATE.REJECTED)
  assert.deepEqual(svc.getDoc().proposals[0].rejectedBy, ['vision_engineer'])
  assert.equal(svc.projectAgenda().filter(r => r.source === AGENDA_SOURCE.PROPOSAL).length, 0, '却下された提案は場を降りる')
  await cmd.undo()
  assert.equal(svc.getDoc().proposals[0].state, PROPOSAL_STATE.PROPOSED)
  assert.equal(svc.getDoc().proposals[0].rejectedBy, undefined)
  assert.throws(() => createRejectProposalCommand(svc, 'prop_wd', [], VC), /without naming who/)
})

test('線の変更: 署名は他のエンドユーザの鍵だけで作られ、1 人目では線が動かない (ADR-165 D5)', async () => {
  const svc = new ContextService(fakeScene())
  const elements = ['takt', 'positionAccuracy', 'holdMargin', 'equipmentCost', 'maintainability', 'humanClearance', 'stoppingDistance']
  const reqs = (o) => elements.map(k => ({ ref: `crit_${o}_${k}`, by: o, owner: o, kpi: { name: k }, criterion: { op: '<=', value: 10 }, weight: 1 }))
  const actors = ['a', 'b', 'c'].map(ref => ({ ref, role: 'maintainer', endUser: true, mix: { D: 1, Q: 1, C: 1, S: 1 } }))
  const line = Object.fromEntries(['a', 'b', 'c'].map(o => [o, {
    mix: { D: 1, Q: 1, C: 1, S: 1 },
    elements: Object.fromEntries(elements.map(k => [k, { criterion: { op: '<=', value: 10 }, weight: 1 }])),
  }]))
  await svc.loadContext({
    version: 'context/0.6', actors, requirements: ['a', 'b', 'c'].flatMap(reqs),
    specification: { layout: { version: 'layout/0.1', entities: [] } },
    criteriaAgreement: { agreed: { line, version: 1, by: ['a', 'b', 'c'] } },
  }, VC)
  const target = { kind: TARGET_KIND.REQUIREMENT_CRITERION, ref: 'crit_a_takt' }
  assert.equal(svc.editPermission(keyringOf(['a']), target).permission, EDIT_PERMISSION.PROPOSE_ONLY)
  await createProposeChangeCommand(svc, makeProposal({
    ref: 'prop_line', by: 'a', target, from: { op: '<=', value: 10 }, to: { op: '<=', value: 12 }, rationale: 'takt',
  }), VC).execute()
  assert.equal(svc.criteriaLine().status, 'changeProposed')
  assert.equal(svc.signatureForProposal('prop_line', keyringOf(['a'])), null, '提案者の鍵では署名できない')

  const sigB = svc.signatureForProposal('prop_line', keyringOf(['a', 'b']))
  assert.deepEqual(sigB.decidedBy, ['b'])
  const first = createApproveProposalCommand(svc, 'prop_line', sigB, VC)
  await first.execute()
  assert.equal(svc.getDoc().requirements.find(r => r.ref === 'crit_a_takt').criterion.value, 10)
  const { approvals, required, margin } = svc.projectAgenda().find(r => r.ref === 'prop_line').line
  assert.deepEqual({ approvals, required }, { approvals: ['b'], required: ['b', 'c'] })
  assert.equal(margin, null, 'raised without the solver here: no margin recorded (pre-PR4 shape)')

  const sigC = svc.signatureForProposal('prop_line', keyringOf(['c']))
  const second = createApproveProposalCommand(svc, 'prop_line', sigC, VC)
  await second.execute()
  assert.equal(svc.getDoc().requirements.find(r => r.ref === 'crit_a_takt').criterion.value, 12)
  assert.equal(svc.criteriaLine().version, 2)
  assert.equal(svc.criteriaLine().history[0].version, 2)

  await second.undo()
  assert.equal(svc.getDoc().requirements.find(r => r.ref === 'crit_a_takt').criterion.value, 10)
  assert.deepEqual(svc.getDoc().proposals[0].approvals, ['b'])
  assert.equal(svc.criteriaLine().version, 1)
})
