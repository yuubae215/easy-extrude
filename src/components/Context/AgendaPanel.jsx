import { useEffect, useRef, useState } from 'react'
import { useUIStore } from '../../store/uiStore.js'
import { AGENDA_SOURCE, AGENDA_STATE, outcomeProblems, valueAxes } from '../../context/Agenda.js'
import { ANSWER_KIND } from '../../context/FormProjection.js'
import { OWNER_NONE_DECLARED } from '../../context/Ownership.js'
import { isSettled } from '../../context/PersonaProjection.js'
import { CRITERIA_ELEMENTS } from '../../context/CriteriaCatalog.js'
import { CriteriaLineSection } from './CriteriaLineSection.jsx'
import { glossary, explainTerm, TERM } from '../../view/Glossary.js'
import { COLOR } from '../../theme/tokens.js'
import { TermHint } from '../Chrome/TermHint.jsx'
import { ActorPicker, useActingActor } from './ActorPicker.jsx'
import { ConditionField } from './ApprovalFields.jsx'
import { ApprovalRecord } from './ApprovalRecord.jsx'
import { RAISE_ANCHOR } from './RaiseConflict.jsx'
import { FLOOR_TAB } from '../../view/FloorTabs.js'
import { RangePicture } from './RangePicture.jsx'
import { TrialAnswers, TrialIn3D } from './TrialIn3D.jsx'
import { decisionWords, unitOfVariable } from '../../view/RangeWords.js'
import { WORLD_LENGTH_UNIT } from '../../view/PanelNumbers.js'
import { isNarrowViewport } from '../../view/Viewport.js'
import { Mark } from '../Chrome/Mark.jsx'

// Roles, not literals (ADR-100): a settled item and a passing check are the same
// state and must not drift apart because two panels each picked their own green.
const TONE = {
  settled:  COLOR.factTone,      // a result is settled
  pending:  COLOR.cautionTone,   // on the floor / needs care
  muted:    COLOR.textSecondary,
  text:     COLOR.textPrimary,
  border:   COLOR.border,
  sunken:   COLOR.surfaceSunken,
}
const ALPHA = { settled: 'rgba(34,197,94,0.15)', pending: 'rgba(217,178,60,0.06)' }

/**
 * AgendaPanel — the floor: who holds which key, what is on the table, and what
 * the record says (ADR-104 D1 / D3 / D4 / D5).
 *
 * Two parts, in the order the questions arise. (The three counters were a third
 * part until ADR-105 moved them to the header — see the note above `STATE_STYLE`.)
 *
 *   1. **Keyring** — which actors you may write as. A row of toggles, not a
 *      selector: holding two keys is one person covering two roles, and a
 *      selector would force a switch, which is a mode (ADR-104 D1). Zero keys
 *      is a legitimate, displayed state — everything owned becomes propose-only
 *      rather than either "all editable" or "nothing editable".
 *   2. **Rows** — tabled conflicts ∪ live proposals, each with the action its
 *      kind allows. A disabled action always carries its reason, because the
 *      reason and the flag come back from the same predicate call
 *      (`onAgendaGuards` → `approvalGuards` / `settlementGuards`) — never from a
 *      second derivation next to the button (PHILOSOPHY #11 / ADR-065).
 *
 * Presentation only: this panel derives nothing about permissions and stores
 * nothing about staleness. It renders what the pure layer decided.
 */

const STATE_STYLE = {
  [AGENDA_STATE.OPEN]:             { label: 'awaiting decision', color: TONE.pending },
  [AGENDA_STATE.SETTLED]:          { label: 'decided',      color: TONE.settled },
  [AGENDA_STATE.CLOSED_UNDECIDED]: { label: 'undecided',    color: TONE.muted },
}

// The three counters used to be drawn HERE, and only here (ADR-104 D4). ADR-105
// moved them to `Chrome/DiscoveryCounters.jsx`, because this file renders inside
// `ContextLayer`, which starts with `if (!ctx.active) return null` — the counter
// that tells you whether to enter the floor did not exist unless you were already
// standing on it. The floor is the container for *resolution*; the aggregate that
// says whether resolution is needed is discovery, and discovery is not the floor's
// (ADR-105 D1 / `02-grouping-criteria.md`).

function Keyring({ actors, keyring, onGrant, onRevoke }) {
  return (
    <div style={{ padding: '6px 10px', borderBottom: `1px solid ${TONE.border}` }}>
      <div style={{ fontSize: '10px', color: TONE.muted, marginBottom: '4px' }}>
        Approval rights you hold{' '}
        {/* Not authentication (ADR-104 D6) — the explanation says "not a login". */}
        <TermHint term={TERM.APPROVAL_RIGHT} />
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
        {actors.map(a => {
          const held = keyring.includes(a.ref)
          return (
            <button
              key={a.ref}
              onClick={() => (held ? onRevoke(a.ref) : onGrant(a.ref))}
              title={held ? `Stop approving as ${a.ref}` : `Approve as ${a.ref}`}
              style={{
                background: held ? ALPHA.settled : 'transparent',
                border: `1px solid ${held ? `${TONE.settled}77` : TONE.border}`,
                color: held ? TONE.settled : TONE.muted,
                borderRadius: '3px', padding: '2px 6px', fontSize: '11px', cursor: 'pointer',
              }}
            >
              <Mark name={held ? 'key' : 'circle'} /> {a.ref}
            </button>
          )
        })}
      </div>
      {keyring.length === 0 && (
        // Not an error, and not silently corrected: the honest third answer.
        <div style={{ fontSize: '10px', color: TONE.pending, marginTop: '4px' }}>
          You hold no approval rights — a change to a value someone owns becomes a proposal.
        </div>
      )}
    </div>
  )
}

function DraftForm({ draft, actors, keyring, onSubmit, onDiscard }) {
  const [why, setWhy] = useState('')
  // Propose as the first key you hold, or as the first actor when you hold none
  // — you can always propose, which is the point of the third state.
  const [by, setBy] = useState(keyring[0] ?? actors[0]?.ref ?? '')

  return (
    <div style={{ padding: '8px 10px', borderBottom: `1px solid ${TONE.border}`, background: ALPHA.pending }}>
      <div style={{ fontSize: '11px', color: TONE.pending, fontWeight: 'bold' }}>Proposal pending</div>
      <div style={{ fontSize: '10px', color: TONE.muted, margin: '3px 0 6px' }}>{draft.reason}</div>
      <div style={{ fontSize: '10px', color: TONE.text, marginBottom: '6px' }}>
        {draft.target.ref}: <code style={{ color: TONE.muted }}>{JSON.stringify(draft.from?.region ?? draft.from?.interval ?? draft.from)}</code>
        {' → '}
        <code style={{ color: TONE.text }}>{JSON.stringify(draft.to?.region ?? draft.to?.interval ?? draft.to)}</code>
      </div>
      <select
        value={by} onChange={e => setBy(e.target.value)}
        style={{ width: '100%', marginBottom: '4px', background: TONE.sunken, color: TONE.text, border: `1px solid ${TONE.border}`, fontSize: '11px', padding: '2px' }}
      >
        {actors.map(a => <option key={a.ref} value={a.ref}>{a.ref}</option>)}
      </select>
      <textarea
        value={why} onChange={e => setWhy(e.target.value)}
        placeholder="Why do you want this? (saved with the decision as its reason)"
        rows={2}
        style={{ width: '100%', boxSizing: 'border-box', background: TONE.sunken, color: TONE.text, border: `1px solid ${TONE.border}`, fontSize: '11px', padding: '3px', resize: 'vertical' }}
      />
      <div style={{ display: 'flex', gap: '6px', marginTop: '4px' }}>
        <button
          onClick={() => onSubmit(why, by)}
          disabled={!why.trim()}
          // The disabled state names its own cure rather than just going grey.
          title={why.trim() ? 'Propose this change for approval' : 'A proposal needs a reason — it is saved with the decision (decision record)'}
          style={{
            flex: 1, background: why.trim() ? ALPHA.settled : 'transparent',
            border: `1px solid ${why.trim() ? `${TONE.settled}77` : TONE.border}`,
            color: why.trim() ? TONE.settled : TONE.muted,
            borderRadius: '3px', padding: '3px', fontSize: '11px',
            cursor: why.trim() ? 'pointer' : 'not-allowed',
          }}
        >
          Propose
        </button>
        <button
          onClick={onDiscard}
          style={{ background: 'transparent', border: `1px solid ${TONE.border}`, color: TONE.muted, borderRadius: '3px', padding: '3px 8px', fontSize: '11px', cursor: 'pointer' }}
        >
          Discard
        </button>
      </div>
    </div>
  )
}

const elementLabel = (key) => CRITERIA_ELEMENTS.find(e => e.key === key)?.label ?? key
const elementUnit = (key) => CRITERIA_ELEMENTS.find(e => e.key === key)?.unit ?? ''

/**
 * What a change to the agreed line gives up (ADR-165 D5 / D6) — core/'s
 * assessment, drawn per end user. Approvers read it before approving (G3);
 * reading is each approver's own act, recorded with their key.
 */
function MarginBlock({ row, actors, callbacks }) {
  const m = row.line.margin
  const name = (ref) => actors.find(a => a.ref === ref)?.name ?? ref
  const g = row.line.marginNeedsReading ? (callbacks.onProposalMarginReadGuards?.(row.ref) ?? { ok: false, reasons: [] }) : null
  const byActor = m.kind === 'evaluated'
    ? m.offerings.reduce((acc, o) => ({ ...acc, [o.actor]: [...(acc[o.actor] ?? []), o] }), {})
    : {}
  return (
    <div style={{ marginTop: '4px', fontSize: '10px', color: TONE.text, lineHeight: 1.5 }} data-testid={`line-margin-${row.ref}`}>
      <div style={{ color: row.line.marginNeedsReading ? TONE.pending : TONE.muted }}>{row.line.marginSentence}.</div>
      {Object.entries(byActor).map(([actor, list]) => (
        <div key={actor}>
          {name(actor)} gives up: {list.map(o => `${elementLabel(o.key)} ${o.from} → ${o.to} ${elementUnit(o.key)}`).join('; ')}
        </div>
      ))}
      {row.line.offeringsReadBy.length > 0 && <div style={{ color: TONE.muted }}>read by {row.line.offeringsReadBy.join(', ')}</div>}
      {g && (
        <button
          onClick={() => callbacks.onProposalMarginRead?.(row.ref)}
          disabled={!g.ok}
          title={g.ok ? `Mark as read by ${g.readers.join(', ')}` : g.reasons.join(' ')}
          style={{ background: 'transparent', border: `1px solid ${TONE.border}`, color: g.ok ? TONE.text : TONE.muted, borderRadius: '3px', padding: '2px 8px', fontSize: '11px', cursor: g.ok ? 'pointer' : 'not-allowed', marginTop: '2px' }}
        >
          I have read what it gives up
        </button>
      )}
      {row.line.marginReassess?.ok && (
        <button
          onClick={() => callbacks.onProposalMarginReassess?.(row.ref)}
          data-testid={`line-margin-reassess-${row.ref}`}
          title="Ask the solver what this change gives up against the line as it is now. Everyone reads the new answer."
          style={{ background: 'transparent', border: `1px solid ${TONE.border}`, color: TONE.text, borderRadius: '3px', padding: '2px 8px', fontSize: '11px', cursor: 'pointer', marginTop: '2px', marginLeft: g ? '6px' : 0 }}
        >
          Assess again against the current line
        </button>
      )}
    </div>
  )
}

const small = { fontSize: '10px', lineHeight: 1.4 }
const fieldStyle = (touch) => ({
  boxSizing: 'border-box', background: TONE.sunken, color: TONE.text, border: `1px solid ${TONE.border}`, borderRadius: '3px',
  // 16px on a phone, or iOS zooms the page into the field.
  fontSize: touch ? '16px' : '11px', padding: touch ? '6px' : '3px',
})

/** The value and the reason, for a conflict no Decision resolves yet (ADR-199 D2). */
function OutcomeFields({ conflict, value, onValue, why, onWhy, unit, touch, answers, children }) {
  const axes = valueAxes(conflict)
  return (
    <div style={{ marginTop: '4px' }}>
      {answers}
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px', ...small, color: TONE.text }}>
        {conflict.variable} =
        {(axes ?? ['']).map(ax => (
          <label key={ax} style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
            {ax}
            <input
              type="number" step="any" inputMode="decimal"
              aria-label={ax ? `Value to decide, ${ax}` : 'Value to decide'}
              value={value[ax] ?? ''} onChange={e => onValue({ ...value, [ax]: e.target.value })}
              style={{ ...fieldStyle(touch), width: '84px' }}
            />
          </label>
        ))}
        {unit ?? (axes ? WORLD_LENGTH_UNIT : '')}
      </div>
      {children}
      <textarea
        aria-label="Reason for the decision" rows={2}
        placeholder="Why this value? (saved with the decision)"
        value={why} onChange={e => onWhy(e.target.value)}
        style={{ ...fieldStyle(touch), width: '100%', marginTop: '4px', resize: 'vertical', fontFamily: 'inherit' }}
      />
    </div>
  )
}

/**
 * Who owns the requirements in this conflict, asked on the row that waits for it
 * (#483). The same questions as on the Questions tab, answered through the same
 * verb; there they stand among everything else the file leaves open. The author
 * is shown, never filled in: who wrote it is not who may change it (ADR-104 D2).
 */
function OwnerFields({ undeclared, actors, form, requirements, callbacks, touch }) {
  const choices = [...actors, { ref: OWNER_NONE_DECLARED }]
  return (
    <div data-declare-owners style={{ ...small, color: TONE.text, margin: '2px 0 6px' }}>
      Who owns each requirement? Their approval is what Decide needs.
      {undeclared.map(ref => {
        const question = form.find(q => q.answerKind === ANSWER_KIND.OWNER && q.target === ref)
        return (
          <div key={ref} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px', marginTop: '4px', ...(touch ? { minHeight: '44px' } : {}) }}>
            <span>{ref} <span style={{ color: TONE.muted }}>(written by {requirements.find(r => r.ref === ref)?.by ?? '—'})</span></span>
            <ActorPicker
              actors={choices} value="" label={`Owner of ${ref}`} touch={touch}
              onChange={owner => question && owner && callbacks.onAnswerQuestion?.(question.ref, question, { owner })}
            />
          </div>
        )
      })}
    </div>
  )
}

/** Typed text → one number, or one per axis; a field still empty is NaN. */
function typedValue(conflict, value) {
  const read = (t) => (t === undefined || t.trim() === '' ? NaN : Number(t))
  const axes = valueAxes(conflict)
  return axes ? Object.fromEntries(axes.map(ax => [ax, read(value[ax])])) : read(value[''])
}

/** The typed value as the Decision's nominal; null while a field is empty. */
function nominalFrom(conflict, value) {
  const typed = typedValue(conflict, value)
  return (typeof typed === 'object' ? Object.values(typed) : [typed]).every(Number.isFinite) ? typed : null
}

/**
 * Deciding a raised conflict (ADR-199): the value on the table, or fields for one
 * when there is none, what it gives up, and the button. One component because
 * the button's answer depends on what is typed here.
 */
function DecideConflict({ row, guards, actors, form, requirements, given, variables, trial, callbacks }) {
  // The value brought from the try bar, once (ADR-209): typed again it is this row's own.
  const brought = useUIStore(s => s.context.valueToDecide)
  const takeBrought = useUIStore(s => s.actions.contextSetValueToDecide)
  const rowRef = useRef(/** @type {HTMLDivElement|null} */ (null))
  const [value, setValue] = useState({})
  const [why, setWhy] = useState('')
  const [condition, setCondition] = useState('')
  const touch = isNarrowViewport()
  const { conflict, decision } = guards
  const unit = conflict ? unitOfVariable(variables, conflict.variable) : undefined
  const description = conflict && variables.find(v => v.ref === conflict.variable)?.description

  const outcome  = decision || !conflict ? null : { nominal: nominalFrom(conflict, value), rationale: why }
  const problems = conflict && !decision ? outcomeProblems(conflict, outcome) : []
  // Shown in 3D while it is typed, and gone with the row (ADR-206 D2).
  const nominal    = outcome?.nominal ?? null
  const nominalKey = JSON.stringify(nominal)
  const conflictRef = conflict?.ref
  useEffect(() => {
    if (conflictRef) callbacks.onTryValue?.(conflictRef, JSON.parse(nominalKey))
  }, [conflictRef, nominalKey, callbacks])
  useEffect(() => () => { if (conflictRef) callbacks.onTryValue?.(conflictRef, null) }, [conflictRef, callbacks])

  useEffect(() => {
    if (!brought || brought.conflict !== conflictRef) return
    setValue({ '': String(brought.nominal) })
    takeBrought(null)
    // Land on the value that was brought, not on the top of the tab (原則 #34).
    rowRef.current?.querySelector('input')?.scrollIntoView({ block: 'center' })
  }, [brought, conflictRef, takeBrought])

  const shown = trial?.conflict === conflictRef ? trial : null

  const reasons  = [...(guards.reasons ?? []), ...problems]
  const ready    = guards.ok && problems.length === 0

  return (
    <div ref={rowRef} style={{ flexBasis: '100%' }}>
      {description && <div data-variable-description={conflict.variable} style={{ ...small, color: TONE.text, marginBottom: '4px' }}>{description}</div>}
      {guards.undeclared.length > 0 && (
        <OwnerFields undeclared={guards.undeclared} actors={actors} form={form} requirements={requirements} callbacks={callbacks} touch={touch} />
      )}
      {decision && (
        <div data-decision-on-table={decision.ref} style={{ ...small, color: TONE.text, marginTop: '2px' }}>
          Proposed: {decisionWords(decision, variables) || decision.ref}
          {decision.rationale && <div style={{ color: TONE.muted }}>{decision.rationale}</div>}
        </div>
      )}
      {conflict && (
        <RangePicture
          conflict={conflict} value={decision ? decision.nominal ?? null : typedValue(conflict, value)}
          requirements={requirements} given={given} unit={unit}
        />
      )}
      {conflict && !decision && (
        <OutcomeFields conflict={conflict} value={value} onValue={setValue} why={why} onWhy={setWhy} unit={unit} touch={touch} answers={<TrialAnswers places={guards.places} trial={shown} touch={touch} />}>
          <TrialIn3D places={guards.places} trial={shown} />
        </OutcomeFields>
      )}
      {guards.ok && <ConditionField value={condition} onChange={setCondition} />}
      <button
        data-decide={row.subject}
        onClick={() => callbacks.onAgendaSettle?.(row.ref, outcome, condition)}
        disabled={!ready}
        title={ready ? explainTerm(TERM.DECIDE) : reasons.join(' ')}
        style={{
          background: ready ? ALPHA.settled : 'transparent',
          border: `1px solid ${ready ? `${TONE.settled}77` : TONE.border}`,
          color: ready ? TONE.settled : TONE.muted,
          borderRadius: '3px', padding: touch ? '2px 14px' : '2px 8px', fontSize: '11px', marginTop: '4px',
          ...(touch ? { minHeight: '44px' } : {}),
          cursor: ready ? 'pointer' : 'not-allowed',
        }}
      >
        {glossary(TERM.DECIDE).label}
      </button>
      {/* The reason travels with the disabled control, always. */}
      {!ready && <div style={{ ...small, color: TONE.pending, marginTop: '4px' }}>{reasons.join(' ')}</div>}
    </div>
  )
}

/**
 * What a decided row decided. A record from before ADR-199 names no Decision, so
 * its conflict can still be open: it says so, and how to resolve it.
 */
function DecidedValue({ row, matrix, variables }) {
  const { decision } = row
  if (decision) {
    return (
      <div data-decided-value={row.subject} style={{ ...small, color: TONE.text, marginTop: '4px' }}>
        {decisionWords(decision, variables) || decision.ref}
        {decision.rationale && <div style={{ color: TONE.muted }}>{decision.rationale}</div>}
      </div>
    )
  }
  const summary = Object.values(matrix?.variableSummary ?? {}).find(s => s.conflictRef === row.subject)
  if (!summary || isSettled(summary)) return null
  return (
    <div data-decided-without-value={row.subject} style={{ ...small, color: TONE.pending, marginTop: '4px' }}>
      This older record holds no value, so the conflict is still open. Raise it again from the Matrix tab to decide a value.
    </div>
  )
}

function AgendaRow({ row, guards, actors, keyring, ctx, callbacks }) {
  // Closing names who closed it, so nobody is assumed (#483).
  const [closer, setCloser] = useActingActor(actors, keyring)
  const [condition, setCondition] = useState('')
  const style = STATE_STYLE[row.state] ?? STATE_STYLE[AGENDA_STATE.OPEN]
  const isProposal = row.source === AGENDA_SOURCE.PROPOSAL
  const open = row.state === AGENDA_STATE.OPEN
  const blocked = !guards?.ok
  const reason = guards?.reasons?.join(' ') ?? ''

  return (
    <div style={{ padding: '6px 10px', borderBottom: `1px solid ${TONE.border}` }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: '6px' }}>
        <span style={{ fontSize: '10px', color: TONE.muted }}>{isProposal ? <Mark name="pencil" /> : '⚑'}</span>
        <span style={{ fontSize: '11px', color: TONE.text }}>{row.subject}</span>
        <span style={{ marginLeft: 'auto', fontSize: '10px', color: style.color }}>{style.label}</span>
      </div>
      <div style={{ fontSize: '10px', color: TONE.muted, marginTop: '2px' }}>
        {isProposal ? 'proposed by' : 'raised by'} {row.by ?? '—'}
        {row.supersedes && <> · supersedes {row.supersedes}</>}
        {/* A tabled conflict R6 no longer derives stays on the floor: tabling it
            was a human act. What changed is that there is nothing left to settle. */}
        {!isProposal && !row.live && <> · <span style={{ color: TONE.pending }}>no longer derived</span></>}
        {row.line && (
          <> · <span data-testid={`line-approvals-${row.ref}`} style={{ color: TONE.pending }}>
            {row.line.required.length === 0
              ? 'agreed criteria · no other end user — recorded only'
              : `agreed criteria · approved ${row.line.approvals.length} of ${row.line.required.length}`}
          </span></>
        )}
      </div>

      {open && (
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px', marginTop: '4px' }}>
          {!isProposal && guards && (
            <DecideConflict row={row} guards={guards} actors={actors} form={ctx.form ?? []} requirements={ctx.requirements ?? []} given={ctx.given ?? []} trial={ctx.trial} variables={ctx.variables ?? []} callbacks={callbacks} />
          )}
          {isProposal && !blocked && <ConditionField value={condition} onChange={setCondition} />}
          {isProposal && <button
            onClick={() => { callbacks.onProposalApprove?.(row.ref, condition); setCondition('') }}
            disabled={blocked}
            title={blocked ? reason : 'Approve: the value changes and the decision record is saved with it'}
            style={{
              background: blocked ? 'transparent' : ALPHA.settled,
              border: `1px solid ${blocked ? TONE.border : `${TONE.settled}77`}`,
              color: blocked ? TONE.muted : TONE.settled,
              borderRadius: '3px', padding: '2px 8px', fontSize: '11px',
              cursor: blocked ? 'not-allowed' : 'pointer',
            }}
          >
            Approve
          </button>}
          {!isProposal && <ActorPicker actors={actors} value={closer} onChange={setCloser} label="Who closes it" />}
          <button
            onClick={() => (isProposal
              ? callbacks.onProposalWithdraw?.(row.ref)
              : callbacks.onAgendaClose?.(row.ref, closer))}
            disabled={!isProposal && !closer}
            title={isProposal ? explainTerm(TERM.WITHDRAW)
              : closer ? explainTerm(TERM.CLOSE_UNDECIDED) : 'Choose who closes it — the record names them.'}
            style={{ background: 'transparent', border: `1px solid ${TONE.border}`, color: TONE.muted, borderRadius: '3px', padding: '2px 8px', fontSize: '11px', cursor: isProposal || closer ? 'pointer' : 'not-allowed' }}
          >
            {isProposal ? 'Withdraw' : glossary(TERM.CLOSE_UNDECIDED).label}
          </button>
          {/* What the button leaves behind, readable on touch too (PHILOSOPHY #13). */}
          <TermHint term={isProposal ? TERM.WITHDRAW : TERM.CLOSE_UNDECIDED} />
          {isProposal && (
            <button
              onClick={() => callbacks.onProposalReject?.(row.ref)}
              title="Reject — the value stays as it is, and the rejection stays in the history"
              style={{ background: 'transparent', border: `1px solid ${TONE.border}`, color: TONE.muted, borderRadius: '3px', padding: '2px 8px', fontSize: '11px', cursor: 'pointer' }}
            >
              Reject
            </button>
          )}
        </div>
      )}

      {open && row.line?.margin && <MarginBlock row={row} actors={actors} callbacks={callbacks} />}

      {!isProposal && row.state === AGENDA_STATE.SETTLED && (
        <DecidedValue row={row} matrix={ctx.conflictMatrix} variables={ctx.variables ?? []} />
      )}

      {/* The reason travels with the disabled control, always. */}
      {isProposal && open && blocked && (
        <div style={{ fontSize: '10px', color: TONE.pending, marginTop: '4px', lineHeight: '1.4' }}>{reason}</div>
      )}
    </div>
  )
}

export function AgendaPanel() {
  const ctx       = useUIStore(s => s.context)
  const callbacks = useUIStore(s => s.callbacks)
  const grantKey  = useUIStore(s => s.actions.contextGrantKey)
  const revokeKey = useUIStore(s => s.actions.contextRevokeKey)

  const rows    = ctx.agendaRows ?? []
  const actors  = ctx.actors ?? []
  const keyring = ctx.keyring ?? []

  return (
    <div>
      <Keyring actors={actors} keyring={keyring} onGrant={grantKey} onRevoke={revokeKey} />

      {ctx.criteriaLine && (
        <CriteriaLineSection
          line={ctx.criteriaLine}
          actors={actors}
          keyring={keyring}
          onPropose={(spec) => callbacks.onLineChangePropose?.(spec)}
        />
      )}

      {ctx.proposalDraft && (
        <DraftForm
          draft={ctx.proposalDraft}
          actors={actors}
          keyring={keyring}
          onSubmit={(why, by) => callbacks.onProposalSubmitDraft?.(why, by)}
          onDiscard={() => callbacks.onProposalDiscardDraft?.()}
        />
      )}

      {rows.length === 0 ? (
        // "Nothing on the floor" is a result, stated. Removing the section
        // entirely would make an empty floor indistinguishable from a broken
        // projection (PHILOSOPHY #15 / #31).
        <div style={{ padding: '12px 10px', color: TONE.muted, fontSize: '11px', textAlign: 'center' }}>
          Nothing awaiting decision.<br />
          <span style={{ fontSize: '10px' }}>
            Conflicts are recomputed, not stored — one enters the history when somebody raises it for a decision.
          </span>
          {(ctx.conflicts?.length ?? 0) > 0 && (
            <div style={{ marginTop: '6px' }}>
              <button
                data-raise-from-matrix
                onClick={() => {
                  callbacks.onOpenRequirementsTab?.(FLOOR_TAB.MATRIX)
                  // Land on the button itself, not on the top of the tab (PHILOSOPHY #34).
                  requestAnimationFrame(() => document.querySelector(`[${RAISE_ANCHOR}]`)?.scrollIntoView({ block: 'center' }))
                }}
                style={{ background: 'transparent', border: `1px solid ${TONE.border}`, color: TONE.text, borderRadius: '3px', padding: '2px 8px', fontSize: '11px', cursor: 'pointer' }}
              >
                Raise a conflict from the Matrix tab ▸
              </button>
            </div>
          )}
        </div>
      ) : rows.map(row => (
        <AgendaRow
          key={row.ref}
          row={row}
          // Asked per render, never cached: the verdict depends on the keyring
          // and on the current claim value, both of which move without this
          // panel being told (PHILOSOPHY #23 — the accessor owns its freshness).
          guards={callbacks.onAgendaGuards?.(row)}
          actors={actors}
          keyring={keyring}
          ctx={ctx}
          callbacks={callbacks}
        />
      ))}

      <ApprovalRecord />
    </div>
  )
}
