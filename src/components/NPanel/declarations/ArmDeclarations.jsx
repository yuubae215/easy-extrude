import { useEffect, useMemo, useState } from 'react'
import { useUIStore, UNDECLARED_REACH } from '../../../store/uiStore.js'
import { COLOR } from '../../../theme/tokens.js'
import { reachPresetsFor } from '../../../context/GraspDeclarationCatalog.js'
import { NumField } from '../../Grasp/GraspFields.jsx'
import { Section } from '../npanelShared.jsx'
import { ROBOT_MODELS, ROBOT_MODEL_STATE, REALISTIC_LOOK } from '../../../domain/robotModel.js'
import { TRANSFER_TASKS, TRANSFER_STEP, TRANSFER_STATE, transferKey } from '../../../domain/transfer.js'

/**
 * ArmDeclarations — what is declared about the ARM itself, on the robot's own
 * panel (its base frame): WHICH ARM it is (ADR-179 D1), the reach envelope
 * (ADR-164 D1, the ARM domain), and what the arm is drawn as (ADR-164 D5).
 *
 * ## Model (ADR-179)
 *
 * The robot's model is a declaration on its base frame, chosen here. A robot
 * whose model is undeclared (an older document — D2) draws no arm and offers no
 * envelope, and this panel is where it says so and where the choice is made.
 * The select has no pre-chosen value for an undeclared robot (no hidden default).
 *
 * ## Reach envelope
 *
 * The values come from the URDF the viewport draws (ADR-141); the only thing a
 * person decides is WHETHER the envelope is declared for the search. OFF by
 * default, and off means the key is omitted from the request — an undeclared
 * envelope stays visibly different from a declared zero (ADR-120 / 原則 #31).
 * The state lives in `context.reachDeclarations[robotId]` (sole writer: this
 * component) so the grasp panel's Run can read what was declared for its subject.
 * Each robot has its own row: with N arms, "which one" is the panel you are on.
 *
 * ## Appearance (ADR-164 D5)
 *
 * The realistic / lightweight toggle is gone. The realistic mesh is the only
 * look the scene asks for; when it cannot be loaded the arm falls back to the
 * lightweight skeleton by itself (`RobotStageSet` — ADR-150 D3), and THIS panel
 * says so for as long as it is true — the toast alone is gone in four seconds,
 * and a skeleton nobody explained is a silent failure (原則 #11).
 */
export function ArmDeclarations({ robotId }) {
  const robots    = useUIStore(s => s.context.robots)
  const reachDecl = useUIStore(s => s.context.reachDeclarations[robotId] ?? UNDECLARED_REACH)
  const write     = useUIStore(s => s.actions.contextSetReachDeclaration)
  const loading   = useUIStore(s => s.robotAppearanceLoading)
  const fellBack  = useUIStore(s => s.robotMeshFallbacks.includes(robotId))
  const declared  = useUIStore(s => s.robotAppearance)

  const callbacks = useUIStore(s => s.callbacks)

  const row = (robots?.list ?? []).find(r => r.id === robotId) ?? null
  const isRobot = !!robotId && row !== null
  // WHICH ARM this robot is (ADR-179 D4) — its own row, never the roster's.
  const model = row?.model ?? null
  const declaredModel = model?.state === ROBOT_MODEL_STATE.DECLARED ? model : null
  const setReach = useMemo(() => (patch) => write(robotId, patch), [write, robotId])
  const reachPresets = useMemo(
    () => reachPresetsFor(declaredModel?.reach, declaredModel?.label),
    [declaredModel?.reach, declaredModel?.label])
  const sceneArmReach = reachPresets[0]?.params ?? null

  // Seed (and re-seed) from the arm once one is in the scene, but never
  // overwrite numbers the user has edited: the card is a DECLARATION, and
  // silently rewriting a declaration is how the two arms got to disagree in the
  // first place. `touched` separates "not filled in yet" from "the user meant
  // this" — a blank field and a deliberate 0.5 are different states (原則 #31).
  useEffect(() => {
    if (!isRobot || reachDecl.touched || !sceneArmReach) return
    const seeded = {
      reachMin:           String(sceneArmReach.reachMin),
      reachMax:           String(sceneArmReach.reachMax),
      wristConeHalfAngle: String(sceneArmReach.wristConeHalfAngle),
    }
    if (seeded.reachMin === reachDecl.reachMin && seeded.reachMax === reachDecl.reachMax
      && seeded.wristConeHalfAngle === reachDecl.wristConeHalfAngle) return
    setReach(seeded)
  }, [isRobot, reachDecl, sceneArmReach, setReach])

  if (!isRobot) return null
  const edit = (patch) => setReach({ ...patch, touched: true })

  // Declaring a DIFFERENT arm than the one on screen is allowed (the user may be
  // modelling hardware we do not ship) but never silent (ADR-141 / 原則 #11).
  const min = Number(reachDecl.reachMin), max = Number(reachDecl.reachMax)
  const mismatch = reachDecl.enabled && sceneArmReach && reachDecl.reachMax !== ''
    && !(min === sceneArmReach.reachMin && max === sceneArmReach.reachMax)
    ? `declared envelope ${reachDecl.reachMin}–${reachDecl.reachMax} m is not the arm in the ` +
      `scene (${declaredModel?.label ?? 'the robot'}: ${sceneArmReach.reachMin}–${sceneArmReach.reachMax} m)`
    : null

  return (
    <>
    <Section title="Declarations (arm)">
      <label data-declaration="robotModel"
        style={{ display: 'flex', alignItems: 'center', gap: '5px', fontSize: '10px', color: COLOR.textSecondary, margin: '0 0 4px' }}>
        model
        <select
          value={declaredModel?.id ?? ''}
          onChange={e => callbacks.onSetRobotModel?.(robotId, e.target.value || null)}
        >
          {!declaredModel && <option value="" disabled>— not declared —</option>}
          {Object.values(ROBOT_MODELS).map(m => <option key={m.id} value={m.id}>{m.label}</option>)}
        </select>
      </label>
      {model?.state === ROBOT_MODEL_STATE.UNDECLARED && (
        <div data-testid="robot-model-undeclared" style={{ fontSize: '10px', color: COLOR.cautionTone, margin: '0 0 6px' }}>
          ⚠ {model.reason} No arm is drawn and no kinematics are sent until it is.
        </div>
      )}
      <label data-declaration="reachEnvelope"
        style={{ display: 'flex', alignItems: 'center', gap: '5px', fontSize: '10px', color: COLOR.textSecondary, margin: '0 0 4px' }}>
        <input
          type="checkbox"
          checked={reachDecl.enabled}
          onChange={e => setReach({ enabled: e.target.checked })}
        />
        declare reach envelope
      </label>
      {!reachDecl.enabled && (
        <div style={{ fontSize: '10px', color: COLOR.textSecondary, marginBottom: '4px' }}>
          undeclared, so reach margin is NOT MEASURED
        </div>
      )}
      {reachDecl.enabled && (
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '4px' }}>
          <NumField label="reach min" value={reachDecl.reachMin} step="0.05"
            onChange={(s) => edit({ reachMin: s })} />
          <NumField label="reach max" value={reachDecl.reachMax} step="0.05"
            onChange={(s) => edit({ reachMax: s })} />
          <NumField label="wrist cone (rad)" value={reachDecl.wristConeHalfAngle} step="0.05"
            onChange={(s) => edit({ wristConeHalfAngle: s })} />
        </div>
      )}
      {mismatch && (
        <div style={{ fontSize: '10px', color: COLOR.cautionTone, margin: '2px 0 6px' }}>⚠ {mismatch}</div>
      )}

      {/* What the arm is drawn as (ADR-164 D5) — a statement, not a control. */}
      <div data-testid="robot-appearance-status" style={{ fontSize: '10px', color: fellBack ? COLOR.cautionTone : COLOR.textSecondary, marginTop: '6px' }}>
        {loading
          ? 'appearance: loading the realistic mesh…'
          : fellBack
            ? '⚠ appearance: lightweight skeleton — the realistic mesh could not be loaded'
            : declared === 'skeleton'
              ? 'appearance: lightweight skeleton (set from the console)'
              // ADR-179 S4 (Q6): said here once, not in a toast — the look is
              // a primitive approximation, and judges nothing.
              : declaredModel && ROBOT_MODELS[declaredModel.id]?.realisticLook === REALISTIC_LOOK.PRIMITIVES
                ? `appearance: realistic — ${declaredModel.label} built from primitive shapes (an approximation; the vendor meshes are not shipped)`
                : 'appearance: realistic mesh'}
      </div>
    </Section>
    <TransferDeclarations robotId={robotId} transfers={row?.transfers ?? null}
      onSet={(list) => callbacks.onSetRobotTransfers?.(robotId, list)} />
    </>
  )
}

const TASK_LABEL = Object.freeze({ palletize: 'palletize', depalletize: 'depalletize' })
const small = { fontSize: '10px', color: COLOR.textSecondary }

/**
 * TransferDeclarations — what this robot moves, FROM where TO where
 * (ADR-178 S2). One row per transfer (0..N); each says its two ends and its
 * task, and a transfer whose end was deleted says which end (never dropped).
 * The ends are chosen from the scene's placed things (the roster's
 * `endpoints` — robot frames and what rides this robot are not offered).
 *
 * Under each whole transfer, its throughput estimate (ADR-178 S3a) — the
 * roster's worded `estimate` (`view/ThroughputEstimateMath`), shown as given:
 * the panel computes nothing. A broken transfer shows its warning instead.
 *
 * Each transfer says its task NAME derived from its two nodes (ADR-181 S3 —
 * the roster's worded `taskName`, `view/TransferTaskMath`): the name, an
 * unnamed combination, or what is undeclared; a caution when the declared
 * task disagrees; and, when only the task is there, what it would need on the
 * nodes (a suggestion — nothing is written).
 *
 * Each transfer also says the steps between pick and put (ADR-181 S2 / D4) —
 * in order, appended at the end and removed one at a time (owner 2026-12-12
 * Q3 (a): no reorder yet). Not declared ≠ "nothing between" (原則 #31): the
 * row says which, and "nothing between" is its own button.
 *
 * The first line says what this is FOR and what it is not: the throughput
 * estimate reads these; whether the robot can grasp the thing is the Grasp
 * Search's judgement (owner 2026-12-10 — the two read alike on screen).
 */
const STEP_LABEL = Object.freeze({
  [TRANSFER_STEP.INSPECT]: 'inspect',
  [TRANSFER_STEP.PROCESS]: 'process',
})

/**
 * The steps between one transfer's pick and put (ADR-181 S2): undeclared /
 * nothing between / an ordered list of chips. `steps` is the roster's list of
 * kinds (null = undeclared); `onChange` gets the new list or null.
 */
function StepsLine({ steps, onChange }) {
  const declared = Array.isArray(steps)
  return (
    <div data-testid="robot-transfer-steps" data-steps={declared ? steps.join(',') || 'none' : 'undeclared'}
      style={{ width: '100%', paddingLeft: '8px', display: 'flex', alignItems: 'center', gap: '4px', flexWrap: 'wrap' }}>
      <span style={{ color: COLOR.textSecondary }}>between:</span>
      {!declared && <span style={{ color: COLOR.textSecondary }}>not declared</span>}
      {declared && steps.length === 0 && <span>nothing (a plain move)</span>}
      {declared && steps.map((kind, j) => (
        <span key={j} data-testid="robot-transfer-step" data-step-kind={kind}
          style={{ display: 'inline-flex', alignItems: 'center', gap: '2px' }}>
          {j > 0 && <span style={{ color: COLOR.textSecondary }}>→</span>}
          {STEP_LABEL[kind] ?? kind}
          <button type="button" title={`Remove this ${STEP_LABEL[kind] ?? kind}`} data-testid="robot-transfer-step-remove"
            onClick={() => onChange(steps.filter((_, k) => k !== j))}>✕</button>
        </span>
      ))}
      {Object.values(TRANSFER_STEP).map(kind => (
        <button key={kind} type="button" data-testid={`robot-transfer-step-add-${kind}`}
          title={`Add ${STEP_LABEL[kind]} at the end`}
          onClick={() => onChange([...(steps ?? []), kind])}>+ {STEP_LABEL[kind]}</button>
      ))}
      {!(declared && steps.length === 0) && (
        <button type="button" data-testid="robot-transfer-steps-none" title="Declare: nothing between pick and put"
          onClick={() => onChange([])}>nothing between</button>
      )}
      {declared && (
        <button type="button" data-testid="robot-transfer-steps-clear" title="Undeclare the steps"
          onClick={() => onChange(null)}>undeclare</button>
      )}
    </div>
  )
}

function TransferDeclarations({ robotId, transfers, onSet }) {
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const list = transfers?.list ?? []
  const endpoints = transfers?.endpoints ?? []
  // The declared value of one row, as `transfers` holds it (no derived fields).
  const plainOf = (t, change = {}) => {
    const task = 'task' in change ? change.task : t.task
    const steps = 'steps' in change ? change.steps : t.steps
    return {
      from: t.from, to: t.to,
      ...(task ? { task } : {}),
      ...(Array.isArray(steps) ? { steps: steps.map(kind => ({ kind })) } : {}),
    }
  }
  const plain = list.map(t => plainOf(t))
  const setRow = (i, change) => onSet(list.map((t, k) => (k !== i ? plain[k] : plainOf(t, change))))
  const taken = new Set(list.map(t => t.key))
  const canAdd = from && to && from !== to && !taken.has(transferKey({ from, to }))
  const label = (id) => endpoints.find(e => e.id === id)?.label ?? id

  return (
    <Section title="Transfers (from → to)">
      <div data-declaration="transfers" data-testid="robot-transfers" style={{ ...small, margin: '0 0 6px' }}>
        What this robot moves, from where to where — read by the throughput estimate.
        Whether it can grasp the thing is judged in Grasp Search.
      </div>
      {list.length === 0 && (
        <div data-testid="robot-transfers-none" style={{ ...small, marginBottom: '4px' }}>
          none declared — no throughput estimate until one is
        </div>
      )}
      {list.map((t, i) => (
        <div key={t.key} data-testid="robot-transfer-row" data-transfer-key={t.key} data-transfer-state={t.state}
          style={{ display: 'flex', alignItems: 'center', gap: '5px', fontSize: '10px', marginBottom: '3px', flexWrap: 'wrap' }}>
          <span style={{ color: t.missing.includes('from') ? COLOR.cautionTone : COLOR.textPrimary }}>{t.fromLabel}</span>
          <span style={{ color: COLOR.textSecondary }}>→</span>
          <span style={{ color: t.missing.includes('to') ? COLOR.cautionTone : COLOR.textPrimary }}>{t.toLabel}</span>
          <select aria-label="task" data-testid="robot-transfer-task" value={t.task ?? ''}
            onChange={e => setRow(i, { task: e.target.value || null })}>
            <option value="">— task not declared —</option>
            {TRANSFER_TASKS.map(k => <option key={k} value={k}>{TASK_LABEL[k] ?? k}</option>)}
          </select>
          <button type="button" title="Remove this transfer" data-testid="robot-transfer-remove"
            onClick={() => onSet(plain.filter((_, k) => k !== i))}>✕</button>
          <StepsLine steps={t.steps ?? null} onChange={(steps) => setRow(i, { steps })} />
          {t.taskName && (
            <div data-testid="robot-transfer-task-name" data-task-name-state={t.taskName.state}
              style={{ width: '100%', paddingLeft: '8px', color: COLOR.textSecondary }}>
              task name: {t.taskName.text}
              {t.taskName.caution && (
                <div data-testid="robot-transfer-task-name-caution" style={{ color: COLOR.cautionTone }}>
                  ⚠ {t.taskName.caution}
                </div>
              )}
              {t.taskName.suggestion && (
                <div data-testid="robot-transfer-task-name-suggestion">{t.taskName.suggestion}</div>
              )}
            </div>
          )}
          {t.state === TRANSFER_STATE.BROKEN && (
            <div style={{ width: '100%', color: COLOR.cautionTone }}>
              ⚠ its {t.missing.join(' and ')} end is not in the scene — deleted or renamed
            </div>
          )}
          {t.state === TRANSFER_STATE.OK && t.estimate && (
            <div data-testid="robot-transfer-estimate" data-estimate-tone={t.estimate.tone}
              title={t.estimate.basis ?? undefined}
              style={{ width: '100%', paddingLeft: '8px',
                color: t.estimate.tone === 'estimate' ? COLOR.textPrimary : COLOR.textSecondary }}>
              {t.estimate.text}
              {t.estimate.basis && (
                <div data-testid="robot-transfer-estimate-basis" style={{ color: COLOR.textSecondary }}>
                  {t.estimate.basis}
                </div>
              )}
              {t.estimate.caution && (
                <div data-testid="robot-transfer-estimate-caution" style={{ color: COLOR.cautionTone }}>
                  ⚠ {t.estimate.caution}
                </div>
              )}
            </div>
          )}
        </div>
      ))}
      {/* The add form is NOT an editor of the rows above (owner 2026-12-13: the
          two selects under a row read as that row's ends, and the row's 90° as
          their answer). Its own heading and a rule set it apart; a choice not yet
          added says so — nothing is written until "add transfer". */}
      <div data-testid="robot-transfer-new" style={{ borderTop: `1px solid ${COLOR.border}`, marginTop: '6px', paddingTop: '5px',
        display: 'flex', alignItems: 'center', gap: '5px', fontSize: '10px', flexWrap: 'wrap' }}>
        <div style={{ width: '100%', color: COLOR.textSecondary }}>New transfer — choose both ends, then add</div>
        <select aria-label="from" data-testid="robot-transfer-from" value={from} onChange={e => setFrom(e.target.value)}>
          <option value="">from…</option>
          {endpoints.map(e => <option key={e.id} value={e.id}>{e.label}</option>)}
        </select>
        <span style={{ color: COLOR.textSecondary }}>→</span>
        <select aria-label="to" data-testid="robot-transfer-to" value={to} onChange={e => setTo(e.target.value)}>
          <option value="">to…</option>
          {endpoints.filter(e => e.id !== from).map(e => <option key={e.id} value={e.id}>{e.label}</option>)}
        </select>
        <button type="button" data-testid="robot-transfer-add" disabled={!canAdd}
          onClick={() => { onSet([...plain, { from, to }]); setFrom(''); setTo('') }}>
          add transfer
        </button>
        {from && to && taken.has(transferKey({ from, to })) && (
          <span style={{ color: COLOR.cautionTone }}>{label(from)} → {label(to)} is already declared</span>
        )}
        {canAdd && (
          <span data-testid="robot-transfer-pending" style={{ width: '100%', color: COLOR.cautionTone }}>
            {label(from)} → {label(to)} is not added yet — no estimate until you press "add transfer"
          </span>
        )}
      </div>
    </Section>
  )
}
