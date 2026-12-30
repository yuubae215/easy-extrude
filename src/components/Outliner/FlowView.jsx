import { useEffect, useMemo, useState } from 'react'
import { COLOR, rgba } from '../../theme/tokens.js'
import { hasFinePointer } from '../../view/Viewport.js'
import { flowPicture } from '../../view/FlowPicture.js'
import { placeWords } from '../../service/FlowExporter.js'
import { CARRIER } from '../../domain/flowGraph.js'
import { TRANSFER_STEP, transferKey } from '../../domain/transfer.js'
import { ChoiceSelect } from '../NPanel/ChoiceSelect.jsx'

/**
 * FlowView — the left panel's Flow: who moves what from where to where, a lane for each
 * robot and person, passing from top to bottom (ADR-248).
 *
 * What is pressed is worked on in the strip below, as in the Graph (ADR-207). A place asks who
 * takes from it next; once that is said, the place it went to is the selected one, so a chain
 * is said link by link. What stands where is `view/FlowPicture`; what is written is the whole
 * list of one carrier, through the one writer Properties uses (`onSetRobotTransfers`).
 *
 * Holds which move is pressed and what is being filled in; the rest is its props.
 */
const NEW_PERSON = '+ a new person', NEW_HUB = '+ a new hub'
const moveKey = (m) => `${m.lane} ${m.key}`
const STEP_WORD = Object.freeze({ [TRANSFER_STEP.INSPECT]: 'inspect', [TRANSFER_STEP.PROCESS]: 'process' })
const stepsWords = (steps) => (steps === null ? 'not declared' : steps.length ? steps.map(s => STEP_WORD[s]).join(' → ') : 'carry')

export function FlowView({ flow, width, selectedIds, callbacks }) {
  const touch = !hasFinePointer()
  const [pressed, setPressed] = useState(null)   // a move's key
  const [awaited, setAwaited] = useState(null), [newHub, setNewHub] = useState(null)
  const picture = useMemo(() => flowPicture(flow, { width: width - 1, touch }), [flow, width, touch])
  const move = flow.moves.find(m => moveKey(m) === pressed) ?? null
  const place = move ? null : flow.places.find(p => selectedIds.includes(p.id)) ?? null
  const lane = move || place ? null : flow.lanes.find(l => selectedIds.includes(l.id)) ?? null
  const select = (id) => { setPressed(null); setAwaited(null); callbacks.outlinerOnSelect?.(id) }

  /** What one carrier declared, as `transfers` holds it. */
  const declaredOf = (carrierId) => {
    const at = flow.lanes.findIndex(l => l.id === carrierId)
    return flow.moves.filter(m => m.lane === at).sort((a, b) => a.order - b.order)
      .map(({ from, to, steps }) => ({ from, to, ...(steps ? { steps: steps.map(kind => ({ kind })) } : {}) }))
  }
  const write = (carrierId, list) => callbacks.onSetRobotTransfers?.(carrierId, list)
  const add = (who, from, to) => {
    const carrier = who === NEW_PERSON ? callbacks.onAddPersonToFlow?.() : who
    if (!carrier) return
    const at = (end) => (end === NEW_HUB ? callbacks.onAddHubToFlow?.(carrier) : end), said = who === NEW_PERSON ? [] : declaredOf(who)
    if (write(carrier, [...said, { from: at(from), to: at(to) }])) setAwaited({ carrier, count: said.length + 1, hub: from === NEW_HUB || to === NEW_HUB })
  }
  // The chain goes on from where it was put. A thing that entered the requirements with the
  // move has a new id (ADR-250 D3), so what to select is read back from the flow.
  useEffect(() => {
    if (!awaited) return
    const lane = flow.lanes.findIndex(l => l.id === awaited.carrier), said = flow.moves.filter(m => m.lane === lane)
    if (said.length !== awaited.count) return
    setAwaited(null)
    const { to } = said.find(m => m.order === awaited.count - 1)
    setNewHub(awaited.hub ? to : null)
    select(to)
  }, [flow, awaited])

  const size = touch ? 44 : 24
  const look = { display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', position: 'absolute', boxSizing: 'border-box',
    padding: '0 3px', fontFamily: 'inherit', fontSize: 11, lineHeight: '13px', color: COLOR.textPrimary, cursor: 'pointer', overflow: 'hidden', textAlign: 'center' }
  const oneLine = { maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }
  const small = { ...oneLine, fontSize: 9, lineHeight: '11px', color: COLOR.textSecondary }
  const lit = (on) => ({ background: on ? rgba(COLOR.accent, 0.28) : COLOR.surfaceRaised, borderColor: on ? COLOR.accent : COLOR.border })

  return (
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
      <div data-flow-picture style={{ flex: 1, minHeight: 0, overflow: 'auto', scrollbarWidth: 'thin', overscrollBehavior: 'contain' }}>
        {flow.lanes.length > 0 && (
          <div style={{ position: 'relative', width: picture.width, height: Math.max(picture.height, picture.head), minHeight: '100%' }}>
            {flow.lanes.map((l, i) => (
              <div key={l.id} style={{ position: 'absolute', left: i * picture.column, top: 0, bottom: 0, width: picture.column, boxSizing: 'border-box',
                borderRight: `1px solid ${COLOR.border}`, background: i % 2 ? 'transparent' : rgba(COLOR.textPrimary, 0.03) }} />
            ))}
            <svg width={picture.width} height={picture.height} style={{ position: 'absolute', left: 0, top: 0, pointerEvents: 'none' }} aria-hidden="true">
              <defs><marker id="flow-arrow" viewBox="0 0 6 6" refX="5.5" refY="3" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0L6 3L0 6z" fill={COLOR.textSecondary} /></marker></defs>
              {picture.lines.map(l => <path key={l.key} data-flow-line={l.key} d={l.path} fill="none" stroke={COLOR.textSecondary} strokeWidth="1.3" strokeDasharray={l.back ? '4 3' : undefined} markerEnd="url(#flow-arrow)" />)}
            </svg>
            {flow.moves.map(m => {
              const b = picture.moves.get(moveKey(m))
              return (
                <button key={moveKey(m)} type="button" data-flow-move={m.key} aria-pressed={pressed === moveKey(m)} title={`Between: ${stepsWords(m.steps)}`}
                  onClick={() => setPressed(moveKey(m))}
                  style={{ ...look, left: b.x, top: b.y, width: b.w, height: b.h, borderRadius: 4, border: `1px ${m.steps === null ? 'dashed' : 'solid'}`, ...lit(pressed === moveKey(m)) }}>
                  <span style={{ maxHeight: 26, overflow: 'hidden', color: m.steps === null ? COLOR.textSecondary : undefined }}>{stepsWords(m.steps)}</span>
                </button>
              )
            })}
            {flow.places.map(p => {
              const b = picture.places.get(p.id)
              return (
                <button key={p.id} type="button" data-flow-place={p.name} aria-pressed={place?.id === p.id} title={`${p.name} (${placeWords(p)})`} onClick={() => select(p.id)} disabled={p.missing}
                  style={{ ...look, left: b.x, top: b.y, width: b.w, height: b.h, borderRadius: b.h / 2, border: '1px solid', ...lit(place?.id === p.id), ...(p.missing ? { color: COLOR.cautionTone, borderColor: COLOR.cautionTone } : {}) }}>
                  <span style={oneLine}>{p.missing ? '?' : p.name}</span>
                  <span style={small}>{placeWords(p)}</span>
                </button>
              )
            })}
            <div style={{ position: 'sticky', top: 0, height: picture.head, zIndex: 1 }}>
              {flow.lanes.map((l, i) => (
                <button key={l.id} type="button" data-flow-lane={l.name} aria-pressed={lane?.id === l.id} title={l.model ?? l.kind} onClick={() => select(l.id)}
                  style={{ ...look, left: i * picture.column, top: 0, width: picture.column, height: picture.head, border: '1px solid', borderWidth: '0 1px 1px 0', fontWeight: 'bold', ...lit(lane?.id === l.id),
                    ...(lane?.id === l.id ? { background: COLOR.surfaceRaised, color: COLOR.accent } : {}) }}>
                  <span style={oneLine}>{l.name}</span>
                  <span style={{ ...small, fontWeight: 'normal' }}>{l.kind === CARRIER.PERSON ? 'person' : l.model ?? 'robot'}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
      <div data-flow-strip style={{ flexShrink: 0, maxHeight: '60%', overflowY: 'auto', borderTop: `1px solid ${COLOR.border}`, padding: '6px 8px', fontSize: 11, lineHeight: '15px', color: COLOR.textPrimary }}>
        {move
          ? <MoveStrip key={pressed} move={move} who={flow.lanes[move.lane].name} nameOf={id => flow.places.find(p => p.id === id)?.name} size={size}
              onSteps={steps => write(flow.lanes[move.lane].id, declaredOf(flow.lanes[move.lane].id).map((t, i) => (i !== move.order ? t : { from: t.from, to: t.to, ...(steps ? { steps: steps.map(kind => ({ kind })) } : {}) })))}
              onRemove={() => { setPressed(null); write(flow.lanes[move.lane].id, declaredOf(flow.lanes[move.lane].id).filter((_, i) => i !== move.order)) }} />
          : <JoinStrip key={place?.id ?? lane?.id ?? 'none'} flow={flow} place={place} lane={lane} size={size} onAdd={add} moveIt={!!place && place.id === newHub} />}
      </div>
    </div>
  )
}

const buttonStyle = (size, on = true) => ({ minHeight: size, padding: '0 8px', borderRadius: 3, border: `1px ${on ? 'solid' : 'dashed'} ${COLOR.border}`, background: COLOR.surfaceRaised,
  color: on ? COLOR.textPrimary : COLOR.textSecondary, fontSize: 11, fontFamily: 'inherit', cursor: on ? 'pointer' : 'default' })

/** One move: what happens on the way, and taking it away. */
function MoveStrip({ move, who, nameOf, size, onSteps, onRemove }) {
  const { steps } = move, button = buttonStyle(size), row = { display: 'flex', flexWrap: 'wrap', gap: 4, alignItems: 'center', marginTop: 4 }
  return (
    <>
      <div style={{ overflowWrap: 'anywhere' }}><b>{who}</b>: {nameOf(move.from)} → {nameOf(move.to)}</div>
      <div style={row}>
        <span style={{ color: COLOR.textSecondary }}>On the way:</span>
        {steps === null ? <span>not declared</span> : steps.length === 0 ? <span>nothing, it is only carried</span> : steps.map((kind, i) => (
          <button key={i} type="button" style={button} title={`Remove this ${STEP_WORD[kind]}`} onClick={() => onSteps(steps.filter((_, k) => k !== i))}>{STEP_WORD[kind]} ✕</button>
        ))}
      </div>
      <div style={row}>
        {Object.values(TRANSFER_STEP).map(kind => <button key={kind} type="button" style={button} onClick={() => onSteps([...(steps ?? []), kind])}>+ {STEP_WORD[kind]}</button>)}
        {steps?.length !== 0 && <button type="button" style={button} onClick={() => onSteps([])}>nothing between</button>}
        <button type="button" style={{ ...button, marginLeft: 'auto' }} onClick={onRemove}>Remove</button>
      </div>
    </>
  )
}

/** Say one more move. What is selected fills in its end of it. */
function JoinStrip({ flow, place, lane, size, onAdd, moveIt }) {
  const [who, setWho] = useState(lane?.id ?? ''), [from, setFrom] = useState(place?.id ?? ''), [to, setTo] = useState('')
  const taken = who && flow.moves.some(m => flow.lanes[m.lane].id === who && m.key === transferKey({ from, to }))
  const ready = who && from && to && from !== to && !taken
  const row = { display: 'flex', alignItems: 'center', gap: 6, marginTop: 4, minHeight: size }
  const label = { width: 34, flexShrink: 0, color: COLOR.textSecondary }
  const ends = (other) => [...flow.endpoints.map(e => ({ value: e.id, label: e.label, disabled: e.id === other })), { value: NEW_HUB, label: NEW_HUB, disabled: other === NEW_HUB }]
  return (
    <>
      <div style={{ overflowWrap: 'anywhere' }}>
        {place ? <>Who takes from <b>{place.name}</b> next?</> : lane ? <>What does <b>{lane.name}</b> move?</>
          : flow.moves.length ? 'Tap a place to say who takes from it next, or a box to say what happens on the way.' : 'Say who moves something, and from where to where.'}
      </div>
      {moveIt && <div style={{ color: COLOR.textSecondary }}>The new hub stands beside who carries. Move it in the 3D view to where it is.</div>}
      {!lane && <div style={row}><span style={label}>who</span><ChoiceSelect label="who" testId="flow-who" value={who} onChange={setWho}
        options={[...flow.lanes.map(l => ({ value: l.id, label: l.name })), { value: NEW_PERSON, label: NEW_PERSON }]} /></div>}
      {!place && <div style={row}><span style={label}>from</span><ChoiceSelect label="from" testId="flow-from" value={from} onChange={setFrom} options={ends(to)} /></div>}
      <div style={row}><span style={label}>to</span><ChoiceSelect label="to" testId="flow-to" value={to} onChange={setTo} options={ends(from)} /></div>
      <button type="button" data-testid="flow-add" disabled={!ready} style={{ ...buttonStyle(size, !!ready), width: '100%', marginTop: 6 }} onClick={() => onAdd(who, from, to)}>
        {taken ? 'Already said' : ready ? 'Add this move' : 'Choose who, from and to'}
      </button>
      {!place && <div style={{ marginTop: 4, color: COLOR.textSecondary }}>A place is where things change hands, or where they start or end. Nothing stands there yet? Choose {NEW_HUB}.</div>}
    </>
  )
}
