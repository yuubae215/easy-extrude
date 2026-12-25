import { useEffect, useMemo, useRef } from 'react'
import { useUIStore } from '../../store/uiStore.js'
import {
  WIZARD_CATALOG,
  CRITERIA_HEARING_WIZARD,
  wizardStepGaps,
  wizardTrail,
} from '../../context/WizardCatalog.js'
import { buildSeedIndex } from '../../context/SeedAnchor.js'
import {
  IntakeSharedDefs,
  ActorForm,
  VariableForm,
  RequirementForm,
  EntryCard,
  ActorSummary,
  VariableSummary,
  RequirementSummary,
} from './IntakePanel.jsx'
import { GuidedEntry } from './GuidedEntry.jsx'
import { ParametricAssetPanel } from './ParametricAssetPanel.jsx'
import {
  EndUsersStep, MixStep, ExpectationsStep, TrialStep, AgreementReview,
} from './CriteriaHearingSteps.jsx'
import { HEARING_STEP } from '../../context/CriteriaHearing.js'
import { COLOR } from '../../theme/tokens.js'
import { Mark } from '../Chrome/Mark.jsx'

/**
 * WizardPanel — the guided-intake wizard tab (ADR-063 Phase 3, "選択優先
 * インテーク"). The canonical entry route for a user who cannot yet fill the
 * blank forms: each step asks ONE question, embeds the SAME intake form the
 * Intake tab uses (same submit predicate, same `onAddDocEntry` commit path —
 * the wizard is an ordered vessel, not a new write path), and gates "Next" on
 * the pure WizardCatalog step predicate whose reasons are always printed
 * (no silent disabled — PHILOSOPHY #11).
 *
 * The panel only READS `context.wizard` and fires onWizard* callbacks;
 * ContextController is the sole writer of the FSM state via the pure
 * transition functions (same discipline as the grasp tab — ADR-057).
 * Step drafts live inside the embedded form components (transient), and every
 * "+ Add" commit lands in the doc immediately through the CommandStack, so
 * leaving mid-wizard keeps all progress (partial progress IS the deliverable).
 */

const btnStyle = (primary = false, disabled = false) => ({
  padding: '5px 14px', borderRadius: '3px', fontSize: '11px',
  cursor: disabled ? 'default' : 'pointer', border: 'none',
  fontFamily: 'system-ui, -apple-system, sans-serif',
  background: primary ? (disabled ? '#2a4a72' : '#3a7bd5') : '#3a3a3a',
  color: primary ? (disabled ? '#89a5c5' : '#fff') : '#ccc',
  opacity: disabled ? 0.7 : 1,
})

// What to press next stays in sight while the rest scrolls (#480): the form's own
// Add and Cancel while a form is open, else Next once the step may be left. Never both
// — on a half-height phone sheet two pinned rows would leave no room to read.
const WIZARD_CSS = `
[data-guided-form] [data-create-footer],
[data-wizard-step="ready"]:not(:has([data-guided-form])) [data-wizard-nav] {
  position: sticky; bottom: 0; z-index: 1;
}
[data-wizard-step="ready"]:not(:has([data-guided-form])) [data-wizard-nav] { background: ${COLOR.surface}; box-shadow: 0 12px 0 ${COLOR.surface}; }
[data-guided-form] [data-create-footer] { background: ${COLOR.surface}; box-shadow: 0 0 0 6px ${COLOR.surface}, 0 12px 0 ${COLOR.surface}; }
[data-guided-form] [data-create-footer] > button:first-child { flex: 1; }
[data-guided-form] :is(input, select) { scroll-margin-bottom: 60px; }
`

// ── Progress trail (chips per step + review) ───────────────────────────────────

function Trail({ nodes }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '3px', marginBottom: '10px', flexWrap: 'wrap' }}>
      {nodes.map((n, i) => (
        <div key={n.id} style={{ display: 'flex', alignItems: 'center', gap: '3px' }}>
          {i > 0 && <span style={{ color: '#555', fontSize: '9px' }}>→</span>}
          <span style={{
            fontSize: '9px', borderRadius: '9px', padding: '1px 7px',
            color:  n.status === 'current' ? '#5a9bf5' : n.status === 'done' ? '#22C55E' : '#777',
            border: `1px solid ${n.status === 'current' ? '#3a7bd5' : n.status === 'done' ? '#22C55E44' : '#3a3a3a'}`,
            background: n.status === 'current' ? 'rgba(58,123,213,0.12)' : 'transparent',
          }}>
            {n.status === 'done' ? '✓ ' : `${i + 1}. `}{n.id}
          </span>
        </div>
      ))}
    </div>
  )
}

// ── Start screen (wizard inactive) ─────────────────────────────────────────────

function StartScreen({ onStart, onStartHearing }) {
  return (
    <div>
      <div style={{ fontSize: '11px', color: '#bbb', lineHeight: 1.6, marginBottom: '10px' }}>
        One question at a time: <b>who</b> is involved, <b>what</b> is being decided,
        and <b>what must hold</b>. What you add is kept if you leave part way.
      </div>
      <button onClick={onStart} style={btnStyle(true)}><Mark name="play" /> Start guided intake</button>
      <div style={{ fontSize: '10px', color: COLOR.textSecondary, lineHeight: 1.6, margin: '14px 0 6px' }}>
        Ask each end user what they expect of speed, quality, cost and safety, then agree on it.
      </div>
      <button onClick={onStartHearing} style={btnStyle(false)}><Mark name="play" /> Collect the criteria</button>
    </div>
  )
}

// ── Committed-entry readout for the current step ───────────────────────────────

/**
 * The entries each step kind lists under "added in this document". Every kind
 * is declared — the hearing's steps declare that they list nothing (their
 * answers are shown by the step itself) — and an undeclared kind throws.
 */
const COMMITTED_BY_KIND = Object.freeze({
  actor:       (lists) => lists.actors,
  variable:    (lists) => lists.variables,
  requirement: (lists) => lists.requirements,
  [HEARING_STEP.END_USERS]:    () => [],
  [HEARING_STEP.MIX]:          () => [],
  [HEARING_STEP.EXPECTATIONS]: () => [],
  [HEARING_STEP.TRIAL]:        () => [],
})

function CommittedList({ kind, actors, variables, requirements, onRemove }) {
  // The else-branch used to fall through to `requirements`, so the criteria
  // hearing's steps rendered every requirement as an empty card — found in
  // the browser run of ADR-165 PR3 (a fall-through default is the absence of a
  // decision — PHILOSOPHY #31).
  const list = COMMITTED_BY_KIND[kind]
  if (!list) throw new Error(`[WizardPanel] no committed-entry list declared for step kind "${kind}"`)
  const items = list({ actors, variables, requirements })
  if (!items || items.length === 0) return null
  return (
    <div style={{ marginBottom: '8px' }}>
      <div style={{ fontSize: '9px', color: '#22C55E', marginBottom: '3px' }}>
        ✓ added in this document:
      </div>
      {items.map(e => (
        <EntryCard key={e.ref} editable={false} remove={{ name: e.ref, run: () => onRemove(e.ref) }}>
          {kind === 'actor'    && <ActorSummary a={e} />}
          {kind === 'variable' && <VariableSummary v={e} />}
          {kind === 'requirement' && <RequirementSummary r={e} />}
        </EntryCard>
      ))}
    </div>
  )
}

// ── Step screen ────────────────────────────────────────────────────────────────

/** The criteria hearing's step bodies, by step kind (ADR-165 D3). */
const HEARING_STEP_BODY = Object.freeze({
  [HEARING_STEP.END_USERS]:    EndUsersStep,
  [HEARING_STEP.MIX]:          MixStep,
  [HEARING_STEP.EXPECTATIONS]: ExpectationsStep,
  [HEARING_STEP.TRIAL]:        TrialStep,
})

function StepScreen({ def, wizard, docLike, actors, variables, requirements, seedIndex, callbacks }) {
  const step = def.steps[wizard.index]
  const gaps = wizardStepGaps(def, wizard, docLike)
  const HearingBody = HEARING_STEP_BODY[step.kind]
  const isLast = wizard.index === def.steps.length - 1

  const onAdd = data => callbacks.onAddDocEntry?.(step.kind, data)

  return (
    <div data-wizard-step={gaps.length > 0 ? 'open' : 'ready'}>
      <div style={{ fontSize: '12px', fontWeight: 'bold', color: '#e0e0e0', marginBottom: '3px' }}>
        {step.title}
      </div>
      <div style={{ fontSize: '10px', color: '#999', lineHeight: 1.6, marginBottom: '8px' }}>
        {step.prompt}
      </div>

      {HearingBody && (
        <HearingBody key={wizard.respondent ?? ''} doc={docLike} respondent={wizard.respondent ?? null} callbacks={callbacks} />
      )}

      <CommittedList kind={step.kind} actors={actors} variables={variables} requirements={requirements}
        onRemove={ref => callbacks.onRemoveDocEntry?.(step.kind, ref)} />

      {/* Pick an example, then the same form the Expert tab uses, filled in (#480). */}
      {step.kind === 'actor' && (
        <GuidedEntry key={step.id} kind="actor" lists={{ actors, variables, requirements }}
          startOpen={seedIndex.actors.length > 0} onAdd={onAdd}
          renderForm={p => <ActorForm {...p} actors={actors} seedActors={seedIndex.actors} />} />
      )}
      {step.kind === 'variable' && (
        <>
          <GuidedEntry key={step.id} kind="variable" lists={{ actors, variables, requirements }}
            startOpen={seedIndex.variables.length > 0} onAdd={onAdd}
            renderForm={p => <VariableForm {...p} variables={variables} seedVariables={seedIndex.variables} />} />
          {/* ADR-063 Phase 5 — the parametric viewer embedded as this step's
              richest choice source: shape an asset in 3-D, commit numbers, and
              the committed variables satisfy the same step gate. Declared by
              the wizard definition (`assetSource`), not hard-coded here. */}
          {step.assetSource && (
            <div style={{
              border: '1px solid #3a3a3a', borderRadius: '5px',
              padding: '7px 8px', margin: '8px 0',
            }}>
              <div style={{ fontSize: '9px', color: '#5a9bf5', marginBottom: '4px' }}>
                ◇ Or shape it in 3-D — pick an asset, drag sliders, commit the numbers:
              </div>
              <ParametricAssetPanel embedded />
            </div>
          )}
        </>
      )}
      {step.kind === 'requirement' && (
        <GuidedEntry key={step.id} kind="requirement" lists={{ actors, variables, requirements }}
          startOpen={seedIndex.requirements.length > 0} onAdd={onAdd}
          renderForm={p => (
            <RequirementForm {...p}
              actors={actors} variables={variables} requirements={requirements}
              seedReqs={seedIndex.requirements}
              onPreview={spec => callbacks.onIntakePreview?.(spec)}
            />
          )} />
      )}

      {/* Step gate — the same pure predicate the controller enforces on Next;
          the reason line and the disabled button are two projections of it. */}
      {gaps.length > 0 && (
        <div style={{ fontSize: '9px', color: '#c99a3a', margin: '8px 0 4px', lineHeight: 1.4 }}>
          <Mark name="warning" /> {gaps.join(' · ')}
        </div>
      )}
      <div data-wizard-nav style={{ display: 'flex', gap: '6px', marginTop: '8px' }}>
        <button onClick={() => callbacks.onWizardBack?.()} style={btnStyle(false)}
          disabled={wizard.index === 0}>
          ← Back
        </button>
        <button onClick={() => callbacks.onWizardNext?.()} style={btnStyle(true, gaps.length > 0)}
          disabled={gaps.length > 0}>
          {isLast ? 'Review →' : 'Next →'}
        </button>
        <button onClick={() => callbacks.onWizardExit?.()} title="Leave the wizard — added entries stay"
          style={{ ...btnStyle(false), marginLeft: 'auto', background: 'transparent', border: '1px solid #3a3a3a', color: '#888' }}>
          Exit
        </button>
      </div>
    </div>
  )
}

// ── Review screen ──────────────────────────────────────────────────────────────

function ReviewScreen({ actors, variables, requirements, callbacks }) {
  return (
    <div>
      <div style={{ fontSize: '12px', fontWeight: 'bold', color: '#e0e0e0', marginBottom: '3px' }}>
        Review
      </div>
      <div style={{ fontSize: '10px', color: '#999', lineHeight: 1.6, marginBottom: '8px' }}>
        Everything below is already committed to the document (each addition is
        undoable). Finish closes this form — or go back to add more.
      </div>
      <div style={{ fontSize: '10px', color: '#bbb', marginBottom: '4px' }}>
        {actors.length} actor{actors.length !== 1 ? 's' : ''} · {variables.length} variable{variables.length !== 1 ? 's' : ''} · {requirements.length} requirement{requirements.length !== 1 ? 's' : ''}
      </div>
      {actors.map(a => <EntryCard key={`a-${a.ref}`} editable={false}><ActorSummary a={a} /></EntryCard>)}
      {variables.map(v => <EntryCard key={`v-${v.ref}`} editable={false}><VariableSummary v={v} /></EntryCard>)}
      {requirements.map(r => <EntryCard key={`r-${r.ref}`} editable={false}><RequirementSummary r={r} /></EntryCard>)}
      <div style={{ display: 'flex', gap: '6px', marginTop: '10px' }}>
        <button onClick={() => callbacks.onWizardBack?.()} style={btnStyle(false)}>← Back</button>
        <button onClick={() => callbacks.onWizardFinish?.()} style={btnStyle(true)}>✓ Finish</button>
      </div>
    </div>
  )
}

// ── Criteria hearing review = the agreement (ADR-165 D3 Step 5) ───────────────

function HearingReviewScreen({ doc, callbacks }) {
  return (
    <div>
      <div style={{ fontSize: '12px', fontWeight: 'bold', color: COLOR.textPrimary, marginBottom: '3px' }}>
        Everyone answered? → Agree
      </div>
      <div style={{ fontSize: '10px', color: COLOR.textSecondary, lineHeight: 1.6, marginBottom: '8px' }}>
        When every end user has answered everything, each of them agrees to the
        criteria. After that, the criteria change only by a proposal the others approve.
      </div>
      <AgreementReview doc={doc} callbacks={callbacks} />
      <div style={{ display: 'flex', gap: '6px', marginTop: '10px' }}>
        <button onClick={() => callbacks.onWizardBack?.()} style={btnStyle(false)}>← Back</button>
        <button onClick={() => callbacks.onWizardFinish?.()} style={btnStyle(true)}>✓ Finish</button>
      </div>
    </div>
  )
}

// ── WizardPanel (public) ───────────────────────────────────────────────────────

export function WizardPanel() {
  const ctx       = useUIStore(s => s.context)
  const callbacks = useUIStore(s => s.callbacks)

  const actors       = ctx.actors       ?? []
  const variables    = ctx.variables    ?? []
  const requirements = ctx.requirements ?? []
  const seedIndex    = useMemo(() => buildSeedIndex(ctx.authorSeed), [ctx.authorSeed])

  const wizard = ctx.wizard
  const def    = wizard ? WIZARD_CATALOG[wizard.defId] : null
  // The hearing's gates read the document slice projected on the document
  // edge (it lives outside the floor); the guided intake keeps its arrays.
  const docLike = def?.review === 'agreement'
    ? (ctx.criteriaDoc ?? { actors: [], requirements: [] })
    : { actors, variables, requirements }

  // A new step, or an entry just added, is read from its top: the scroll position
  // of the longer form before it would leave the question out of sight (#480).
  const topRef  = useRef(null)
  const place   = wizard ? `${wizard.status}:${wizard.index ?? ''}:${actors.length + variables.length + requirements.length}` : null
  const lastRef = useRef(place)
  useEffect(() => {
    if (lastRef.current === place) return
    lastRef.current = place
    topRef.current?.scrollIntoView({ block: 'start' })
  }, [place])

  return (
    <div ref={topRef} style={{ paddingBottom: '8px' }}>
      <IntakeSharedDefs />
      <style>{WIZARD_CSS}</style>
      {!wizard || !def ? (
        <StartScreen
          onStart={() => callbacks.onWizardStart?.()}
          onStartHearing={() => callbacks.onWizardStart?.(CRITERIA_HEARING_WIZARD.id)}
        />
      ) : (
        <>
          <Trail nodes={wizardTrail(def, wizard, docLike)} />
          {wizard.status === 'step' ? (
            <StepScreen
              def={def} wizard={wizard} docLike={docLike}
              actors={actors} variables={variables} requirements={requirements}
              seedIndex={seedIndex} callbacks={callbacks}
            />
          ) : def.review === 'agreement' ? (
            <HearingReviewScreen doc={docLike} callbacks={callbacks} />
          ) : (
            <ReviewScreen
              actors={actors} variables={variables} requirements={requirements}
              callbacks={callbacks}
            />
          )}
        </>
      )}
    </div>
  )
}
