import { Section } from './npanelShared.jsx'
import { COLOR } from '../../theme/tokens.js'
import { isSettled } from '../../context/PersonaProjection.js'
import { rangeWords, gapWords, negotiabilityWord } from '../../view/RangeWords.js'
import { useUIStore } from '../../store/uiStore.js'
import { glossary, explainTerm, TERM } from '../../view/Glossary.js'
import { TermHint } from '../Chrome/TermHint.jsx'

/**
 * NPanelVariable — the N panel body for a `variables` selection (ADR-107 D6).
 *
 * The panel's content follows the SELECTION KIND, which is why this component
 * exists at all: the same one selection model now holds two kinds of element,
 * and the right-hand zone speaks about whichever is selected (v8 注釈⑤). The
 * branch that routes here is a declaration table (`NPANEL_BY_SELECTION_KIND`),
 * not an `if` chain — an undeclared kind throws before it can reach a panel.
 *
 * The `shape` line is load-bearing rather than decorative: it states what the
 * selection ANSWERED with in 3-D. A variable with a footprint gets an undecided
 * band; a scalar one whose requirements point at entities gets those entities
 * dimmed; one with neither is a legal case that must be SAID rather than left
 * silent (原則 #11) — three declared outcomes, no falsy default (原則 #31).
 *
 * Presentation only: every fact comes from the projections the controller
 * passed in (`projectMatrix` / the doc / `entitiesConstrainedBy`).
 */

const SHAPE_NOTE = {
  band:     { color: COLOR.factTone, text: '3D: showing the undecided band' },
  entities: { color: COLOR.cautionTone, text: '3D: a quantity with no region — dimming the entities it constrains' },
  none:     { color: COLOR.textSecondary, text: '3D: this variable has no presence in space yet (no region, no constrained entities)' },
}


export function NPanelVariable({ data }) {
  const callbacks = useUIStore(s => s.callbacks)
  const variables = data?.variables ?? []
  if (variables.length === 0) return null

  return (
    <>
      {variables.map(v => (
        <div key={v.ref}>
          <Section title="Shared variable">
            <div style={{ fontFamily: 'monospace', color: COLOR.textPrimary, fontSize: '12px' }}>
              {v.ref}{v.unit ? <span style={{ color: '#888' }}> [{v.unit}]</span> : null}
            </div>
            {v.description && (
              <div style={{ color: '#aaa', fontSize: '11px', marginTop: '4px', lineHeight: 1.5 }}>
                {v.description}
              </div>
            )}
            <div style={{ color: SHAPE_NOTE[v.shape].color, fontSize: '10px', marginTop: '6px' }}>
              {SHAPE_NOTE[v.shape].text}
            </div>
          </Section>

          <Section title={`Claims (${v.claims.length})`}>
            {v.claims.length === 0
              ? <div style={{ color: '#888', fontSize: '11px' }}>No one has placed a claim on this variable yet.</div>
              : v.claims.map(c => (
                <div key={c.requirement} style={{ fontSize: '11px', padding: '2px 0', lineHeight: 1.5 }}>
                  <span style={{ color: '#aaa' }}>{c.actor ?? '—'}</span>
                  <span data-claim-range style={{ color: COLOR.textPrimary, marginLeft: '4px' }}>
                    {c.admissible ? rangeWords(c.admissible, v.unit ?? undefined) : 'no range stated'}
                  </span>
                  {c.negotiability && (
                    <span data-claim-firmness style={{ color: '#888', marginLeft: '4px' }}>· {negotiabilityWord(c.negotiability)}</span>
                  )}
                </div>
              ))}
          </Section>

          {v.summary?.inConflict && (
            <Section title="Conflict">
              <div style={{ color: COLOR.dangerTone, fontSize: '11px', lineHeight: 1.5 }}>
                No overlap: {gapWords(v.summary.gap, v.unit ?? undefined)}
              </div>
              <div style={{ color: '#888', fontSize: '10px', marginTop: '3px' }}>
                between: {(v.summary.between ?? []).join(', ') || '—'}
              </div>
              {v.summary.resolvedBy && (
                <div style={{ color: isSettled(v.summary) ? COLOR.factTone : COLOR.cautionTone, fontSize: '10px', marginTop: '3px' }}>
                  {isSettled(v.summary) ? '✓ resolved by ' : '◐ awaiting approval — '}{v.summary.resolvedBy}
                </div>
              )}
              {/* The way out of "in conflict" (#496): the requirements panel is
                  where a conflict is decided. The variable stays selected, so the
                  panel opens on its row. */}
              {!isSettled(v.summary) && (
                <button
                  type="button"
                  data-resolve-conflict={v.ref}
                  title={explainTerm(TERM.RESOLVE_CONFLICTS)}
                  onClick={() => callbacks.onContextNegotiate?.()}
                  style={{
                    marginTop: '6px', padding: '3px 8px', fontSize: '11px', cursor: 'pointer',
                    background: 'transparent', color: COLOR.textPrimary,
                    border: `1px solid ${COLOR.dangerTone}`, borderRadius: '3px',
                  }}
                >
                  {glossary(TERM.RESOLVE_CONFLICTS).label} ▸
                </button>
              )}
              {!isSettled(v.summary) && <TermHint term={TERM.RESOLVE_CONFLICTS} />}
            </Section>
          )}

          <Section title={`Constrains (${v.entities.length})`} noBorder>
            {v.entities.length === 0
              ? <div style={{ color: '#888', fontSize: '11px' }}>This variable does not constrain any entity yet.</div>
              : v.entities.map(e => (
                // Back to the entity in one click: the selection kind switches,
                // it does not mix (ADR-107 D1) — and it goes through the same
                // verb every other window uses.
                <div
                  key={e.id}
                  onClick={() => v.onSelectEntity?.(e.id)}
                  // Clickability is carried by the underline + cursor, not by a
                  // colour: the accent means "what you are operating on" and this
                  // entity is precisely what you are NOT operating on right now
                  // (ADR-100 G2 — one meaning, one colour).
                  style={{
                    fontSize: '11px', padding: '2px 0', cursor: 'pointer',
                    color: COLOR.textPrimary, textDecoration: 'underline dotted',
                  }}
                >
                  {e.name}
                </div>
              ))}
          </Section>
        </div>
      ))}
    </>
  )
}
