import { Badge, Ref } from './ContextInspector.jsx'
import { DeltaChip, LandingFlash, usePrevOnChange } from '../Feedback/FeedbackPrimitives.jsx'
import { listDelta, settledRefs } from '../../view/FeedbackMath.js'
import { COLOR, rgba } from '../../theme/tokens.js'
import { isSettled } from '../../context/PersonaProjection.js'
import { gapWords, unitOfVariable } from '../../view/RangeWords.js'
import { useUIStore } from '../../store/uiStore.js'
import { useEffect, useRef } from 'react'
import { STANDING, standingWords, variableStanding } from '../../view/VariableStanding.js'

/**
 * ConflictMatrix — actor × variable grid (ADR-049 Phase 4, §5.3).
 *
 * Read-only persona projection: each row is a shared design variable, each
 * column an actor. A cell shows whether that actor staked a claim on that
 * variable and whether those claims collide (R6). Clicking a column header
 * toggles the persona filter (dims the other actors) — this IS the persona
 * projection. Rendered as a tab inside ContextInspector (no new edge panel,
 * PHILOSOPHY #26).
 *
 * Prop-driven (ADR-050 §4.4): slice-independent so the same presentational
 * component serves both the demo (`demo` slice) and the production ContextLayer
 * (`context` slice). Callers supply the projected matrix, the current persona
 * filter, and the filter toggle.
 *
 * ## The variable header is a WINDOW onto the selection (ADR-107 D2)
 *
 * Clicking a variable's header selects that variable — through the same five
 * verbs (`SelectionManager`) every other window uses, never through a second
 * selection field of its own. That is the whole point of ADR-107: the element
 * kind widened, the entrance count did not. The row is highlighted from the
 * store's *copy* of the selection, so this component still reads no authority.
 *
 * (The wireframe drew variables as columns; the implementation has them as rows
 * with actors as columns. "Column header" in ADR-107 means the variable's header
 * cell — the orientation is a layout choice, the window is the same.)
 *
 * @param {object}   props
 * @param {object|null} props.matrix    — projectConflictMatrix() result
 * @param {string|null} props.filter    — selected actor ref (persona filter)
 * @param {(actor:string|null)=>void} props.onSetFilter — toggle handler
 * @param {string[]} [props.selectedVariables] — refs the selection currently holds
 * @param {(ref:string)=>void} [props.onSelectVariable] — the window's verb
 * @param {(conflictRef:string)=>React.ReactNode} [props.renderConflictAction] — what a
 *   conflict's card offers to do about it; absent = a read-only matrix
 */

const CELL = {
  none:      { bg: 'transparent', fg: '#555',    border: '#2a2a2a', mark: '' },
  satisfied: { bg: '#16341f',     fg: '#22C55E', border: '#225c34', mark: '●' },
  resolved:  { bg: '#16341f',     fg: '#22C55E', border: '#225c34', mark: '✓' }, // approved = settled
  proposed:  { bg: '#2e2a14',     fg: '#f0b030', border: '#7a6020', mark: '◐' }, // Decision on the table, not yet approved
  conflict:  { bg: '#3a1414',     fg: '#ff6b6b', border: '#cc3333', mark: '✕' },
}

const shortActor = (ref) => ref.split('_')[0]

export function ConflictMatrix({ matrix, filter, onSetFilter, selectedVariables = [], onSelectVariable = null, renderConflictAction = null, onAwaiting = null }) {
  const docVariables = useUIStore(s => s.context.variables)
  // "Take me to this variable" (ADR-193 D3): bring its row into view, so the
  // person who pressed Resolve does not have to scroll to find where they are.
  const focus   = useUIStore(s => s.context.variableFocus)
  const bodyRef = useRef(null)
  useEffect(() => {
    if (!focus?.ref || !bodyRef.current) return
    const row = [...bodyRef.current.querySelectorAll('[data-variable-header]')].find(el => el.dataset.variableHeader === focus.ref)
    row?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }, [focus?.tick])   // only a new request scrolls — a re-projection after an approval does not
  const unitOf = (ref) => unitOfVariable(docVariables, ref)
  // What the variable is, in the file's own words: a ref alone (`v_working_distance`)
  // left the person deciding it to ask what it meant (#483).
  const describe = (ref) => docVariables?.find(x => x.ref === ref)?.description
  // Proof-feedback wiring (ADR-062 Phase 3): an approval / region edit already
  // re-validates and re-projects this matrix; the delta chip and the green
  // flash on a freshly-settled variable card only make that fact FELT. The
  // sole fact source is the projected matrix (validator-owned `resolvedBy` /
  // `approved`); the previous snapshot is component-local presentation state.
  // Hooks run before the null-guard (React rule); a null matrix records no history.
  const openVars = matrix
    ? matrix.variables.filter(v => matrix.variableSummary[v].inConflict && !isSettled(matrix.variableSummary[v]))
    : null
  const { prev: prevOpenVars, tick } = usePrevOnChange(openVars)
  const openDelta   = listDelta(prevOpenVars, openVars)
  const settledVars = settledRefs(prevOpenVars, openVars) ?? []

  if (!matrix) {
    return <div style={{ color: '#999', fontSize: '11px' }}>No matrix data</div>
  }
  const { actors, variables, cells, variableSummary } = matrix
  const toggle = (a) => onSetFilter(filter === a ? null : a)

  return (
    <>
      <table style={{ borderCollapse: 'collapse', width: '100%', fontSize: '10px' }}>
        <thead>
          <tr>
            <th style={{ borderBottom: '1px solid #3a3a3a' }} />
            {actors.map(a => {
              const sel = filter === a
              const dim = filter && filter !== a
              return (
                <th
                  key={a}
                  onClick={() => toggle(a)}
                  title={`${a} — click to see only this role's side`}
                  style={{
                    cursor: 'pointer', padding: '3px 2px', textAlign: 'center',
                    color: sel ? '#5a9bf5' : (dim ? '#555' : '#c8c8c8'),
                    borderBottom: sel ? '2px solid #3a7bd5' : '1px solid #3a3a3a',
                    opacity: dim ? 0.45 : 1,
                  }}
                >
                  {shortActor(a)}
                </th>
              )
            })}
          </tr>
        </thead>
        <tbody ref={bodyRef}>
          {variables.map(v => {
            const varSelected = selectedVariables.includes(v)
            return (
            <tr key={v}>
              <td
                title={onSelectVariable ? `${v} — click to select this variable` : v}
                data-variable-header={v}
                onClick={() => onSelectVariable?.(v)}
                style={{
                  padding: '3px 4px', fontFamily: 'monospace',
                  // "This is what you are operating on" — the one meaning the
                  // accent token owns (ADR-100 G2). A variable is a selectable
                  // kind now (ADR-107), so it is painted with the SAME token as
                  // every other selection rather than a second blue by hand.
                  color: varSelected ? COLOR.accent : '#aaa',
                  background: varSelected ? rgba(COLOR.accent, 0.14) : 'transparent',
                  cursor: onSelectVariable ? 'pointer' : 'default',
                  // The whole ref, as the Document tab and Properties write it
                  // (#514): a dropped `v_` or a cut name read as another thing.
                  whiteSpace: 'nowrap', borderRight: '1px solid #3a3a3a',
                }}
              >
                {v}
              </td>
              {actors.map(a => {
                const cell = cells[`${a}|${v}`]
                const c = CELL[cell.state]
                const dim = filter && filter !== a
                const title = cell.requirements.length
                  ? `${cell.requirements.join(', ')}${cell.coupled ? ' (coupled)' : ''}`
                  : ''
                return (
                  <td
                    key={a}
                    title={title}
                    style={{
                      padding: '4px 2px', textAlign: 'center',
                      background: c.bg, color: c.fg, border: `1px solid ${c.border}`,
                      opacity: dim ? 0.3 : 1, fontWeight: cell.state === 'conflict' ? 'bold' : 'normal',
                    }}
                  >
                    {c.mark}{cell.coupled && cell.state !== 'none' ? '⇄' : ''}
                  </td>
                )
              })}
            </tr>
            )
          })}
        </tbody>
      </table>

      {/* Per-variable conflict summaries (R6 gap / between / resolution). */}
      <div style={{ marginTop: '10px' }}>
        {variables.filter(v => variableSummary[v].inConflict).map(v => {
          const s = variableSummary[v]
          const standing = standingWords(variableStanding(s))
          return (
            // The cell "goes out" visibly: a variable that just left the
            // unsettled set replays the green landing flash (ADR-062 Phase 3).
            <LandingFlash key={v} tick={tick} active={settledVars.includes(v)}
              style={{
                padding: '6px 7px', marginBottom: '4px', borderRadius: '4px',
                background: '#262626', border: '1px solid #333', lineHeight: '1.5',
              }}>
              <div>
                {/* The Document tab's and Properties' word for it (ADR-193 D1). */}
                {onAwaiting && variableStanding(s) === STANDING.AWAITING_APPROVAL ? (
                  <button type="button" data-go-approve={v} title="Go to where it is approved" onClick={onAwaiting}
                    style={{ padding: 0, background: 'none', border: 'none', color: standing.tone, font: 'inherit', cursor: 'pointer', textDecoration: 'underline dotted' }}>{standing.mark} {standing.word} ▸</button>
                ) : <Badge color={standing.tone} pulse={standing.open ? v : undefined}>{standing.mark} {standing.word}</Badge>}
                <span style={{ marginLeft: '5px' }}>{v}</span>
              </div>
              {/* What to do comes before the details: at the foot of the card it was
                  below the fold of a phone's panel (#483). */}
              {renderConflictAction?.(s.conflictRef)}
              {describe(v) && <div data-variable-description={v} style={{ fontSize: '10px', color: '#aaa' }}>{describe(v)}</div>}
              {s.gap && (
                <div style={{ fontFamily: 'monospace', fontSize: '11px', color: '#cc6666' }}>
                  {gapWords(s.gap, unitOf(v))}
                </div>
              )}
              <div style={{ fontSize: '10px', color: '#888' }}>{s.between.join('  ×  ')}</div>
              <Ref>{s.actors.join(', ')}{s.resolvedBy ? ` · by ${s.resolvedBy}` : ''}</Ref>
            </LandingFlash>
          )
        })}
      </div>
      {/* How to read the table, after what there is to do: above it, the legend pushed
          the first conflict's button below the fold of a phone's panel (#483). */}
      <div style={{ color: '#999', marginTop: '8px', fontSize: '11px' }}>
        Shared design variables (rows) × actors (columns).{' '}
        {/* The standing words are the Document tab's and Properties' (ADR-193 D1). */}
        {[STANDING.IN_CONFLICT, STANDING.AWAITING_APPROVAL, STANDING.RESOLVED].map(k => (
          <span key={k} style={{ color: standingWords(k).tone }}>{standingWords(k).mark} {standingWords(k).word} / </span>
        ))}
        <span style={{ color: '#22C55E' }}> ● claimed</span> / ⇄ = multi-variable coupling.
        Click a column header to see one role's side only.
        <DeltaChip value={openDelta} goodWhenPositive={false} label="open" />
      </div>
    </>
  )
}
