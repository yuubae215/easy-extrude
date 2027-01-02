import { useEffect, useState } from 'react'
import { useUIStore } from '../../store/uiStore.js'
import { COLOR, rgba } from '../../theme/tokens.js'
import { SCREEN_CLAIM, SCREEN_TIER, stageIs, tierZIndex } from '../../view/ScreenClaim.js'
import { BASIS_WORDS, HOLDS_HEADS, KIND_WORD, alsoWords, holdsWords, readForm, rowWords, shortWords, standingWords, statedWords, textsOf, thingWords, valueWords, wordShown } from '../../view/EquipmentWords.js'
import { EQUIPMENT_BASIS, EQUIPMENT_KIND, differsFrom, isBuiltIn, modelsOf, nextRow, wordsOf } from '../../context/Equipment.js'
import { hasFinePointer } from '../../view/Viewport.js'
import { useIsNarrowViewport } from '../Chrome/ChromePrimitives.jsx'
import { useReducedMotion } from '../Feedback/FeedbackPrimitives.jsx'
import { enterMotion } from '../../view/ChromeMath.js'
import { Mark } from '../Chrome/Mark.jsx'

/**
 * EquipmentScreen: the list of arms, hands and cameras, and what the open project takes from it (ADR-258).
 *
 * One screen with three faces, `uiStore.equipment.open.face`: the list, the lines of a row beside the
 * project's own numbers, and the form for the next row. It reads and fires callbacks; `EquipmentController` writes.
 */
const quiet = { fontSize: 12, lineHeight: '18px', color: COLOR.textSecondary }
const buttonStyle = (size, main = false) => ({
  minHeight: size, padding: '0 14px', borderRadius: 6, fontSize: 13, fontFamily: 'inherit', cursor: 'pointer',
  border: `1px solid ${main ? COLOR.accent : COLOR.border}`, background: COLOR.surfaceRaised, color: COLOR.textPrimary,
})
const fieldStyle = size => ({
  width: '100%', boxSizing: 'border-box', minHeight: size, padding: '0 10px', fontSize: 16, fontFamily: 'inherit',
  color: COLOR.textPrimary, background: COLOR.surfaceSunken, border: `1px solid ${COLOR.border}`, borderRadius: 6,
})
const scrolls = { flex: 1, minHeight: 0, overflowY: 'auto', overscrollBehavior: 'contain', padding: '12px 16px 24px' }
const heading = { margin: '18px 0 4px', fontSize: 12, fontWeight: 600, color: COLOR.textSecondary }
const row = { display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 10 }

const TITLE = { list: 'Equipment', take: 'Compare with the list', edit: 'Add to the list' }

export function EquipmentScreen() {
  const claimed = useUIStore(s => stageIs(s.stage, SCREEN_CLAIM.EQUIPMENT)), { rows, project, open } = useUIStore(s => s.equipment), callbacks = useUIStore(s => s.callbacks)
  const narrow = useIsNarrowViewport(), reduced = useReducedMotion(), size = hasFinePointer() ? 32 : 44
  const shown = claimed && open !== null, inner = shown && open.face !== 'list'
  const backTo = open?.picking ? open.ref : null, back = () => callbacks.onChooseEquipment?.(backTo)   // to the hands one was being chosen from

  useEffect(() => {
    if (!shown) return
    // The keys of the 3D view wait while this is up.
    const onKey = (e) => {
      e.stopPropagation()
      if (e.key !== 'Escape') return
      if (e.target.matches?.('input, textarea, select')) e.target.blur()
      else if (inner) callbacks.onChooseEquipment?.(backTo)
      else callbacks.onCloseEquipment?.()
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [shown, inner, backTo, callbacks])

  if (!shown) return null
  const title = open.face === 'take' && open.row.kind === EQUIPMENT_KIND.HAND ? 'Change the hand' : TITLE[open.face]
  return (
    <div style={{
      position: 'fixed', inset: 0, zIndex: tierZIndex(SCREEN_TIER.STAGE), background: rgba(COLOR.backdropEdge, 0.7),
      display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'auto', fontFamily: 'system-ui, -apple-system, sans-serif',
    }}>
      <div role="dialog" aria-label={title} style={{
        width: narrow ? '100vw' : 'min(620px, 94vw)', height: narrow ? '100dvh' : 'min(760px, 90vh)', boxSizing: 'border-box',
        display: 'flex', flexDirection: 'column', background: COLOR.surface, color: COLOR.textPrimary,
        border: narrow ? 'none' : `1px solid ${COLOR.border}`, borderRadius: narrow ? 0 : 10, overflow: 'hidden', ...enterMotion(reduced),
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 6px 6px 16px', borderBottom: `1px solid ${COLOR.border}` }}>
          <b style={{ flex: 1, fontSize: 16 }}>{title}</b>
          {inner && <button type="button" onClick={back} style={{ ...buttonStyle(size), background: 'transparent' }}>Back to the list</button>}
          <button type="button" aria-label={`Close ${title}`} onClick={() => callbacks.onCloseEquipment?.()}
            style={{ width: 44, height: 44, background: 'transparent', border: 'none', color: COLOR.textSecondary, fontSize: 18, cursor: 'pointer' }}>✕</button>
        </div>
        {open.face === 'take' ? <Take open={open} size={size} callbacks={callbacks} />
          : open.face === 'edit' ? <Edit key={open.key} open={open} rows={rows} size={size} callbacks={callbacks} />
            : <List rows={rows} project={project} open={open} size={size} callbacks={callbacks} />}
      </div>
    </div>
  )
}

function List({ rows, project, open, size, callbacks }) {
  const { pickFor, told } = open, [opened, setOpened] = useState(null), [adding, setAdding] = useState(false)
  const models = modelsOf(rows), own = rows.some(r => !isBuiltIn(r))
  return (
    <div style={scrolls}>
      {told && <div role="status" style={{ ...quiet, color: COLOR.textPrimary, border: `1px solid ${COLOR.border}`, borderRadius: 8, padding: '10px 12px', marginBottom: 12 }}>{told}</div>}
      {pickFor
        ? <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <span style={{ ...quiet, flex: 1, color: COLOR.textPrimary }}>{pickFor.kind === EQUIPMENT_KIND.HAND ? 'Press a hand' : `Which one is “${pickFor.name}”? Press one`} to see what changes with it.</span>
            <button type="button" onClick={() => callbacks.onChooseEquipment?.(null)} style={buttonStyle(size)}>Cancel</button>
          </div>
        : <div style={quiet}>The numbers of each arm, hand and camera, kept once for every project. A project keeps its own copy, so a change here never changes one.</div>}
      {!pickFor && project.length > 0 && <>
        <h3 style={heading}>In this project</h3>
        {project.map(item => <InProject key={item.ref} item={item} size={size} callbacks={callbacks} />)}
      </>}
      {pickFor && <Offers open={open} onPick={r => callbacks.onCompareEquipment?.(pickFor.ref, r.model, r.rev)} />}
      {!pickFor && <h3 style={heading}>The list</h3>}
      {!pickFor && models.map(m => {
        const key = `${m.kind} ${m.model}`
        return <Model key={key} of={m} open={opened === key} size={size} callbacks={callbacks} onPress={() => setOpened(k => (k === key ? null : key))} />
      })}
      {!pickFor && (
        <div style={{ ...row, borderTop: `1px solid ${COLOR.border}`, paddingTop: 12 }}>
          {adding
            ? Object.values(EQUIPMENT_KIND).map(kind => <button key={kind} type="button" onClick={() => callbacks.onDraftEquipment?.({ kind })} style={buttonStyle(size, true)}>{KIND_WORD[kind]}</button>)
            : <button type="button" onClick={() => setAdding(true)} style={buttonStyle(size, true)}>New equipment…</button>}
          <button type="button" onClick={() => callbacks.onOpenEquipmentList?.()} style={buttonStyle(size)}>Open a list…</button>
          <button type="button" disabled={!own} onClick={() => callbacks.onSaveEquipmentList?.()} style={{ ...buttonStyle(size), ...(own ? {} : { color: COLOR.textSecondary, cursor: 'default' }) }}>Save the list</button>
          <div style={{ ...quiet, flexBasis: '100%' }}>The list is kept in this browser. Save it as a file to share it or to be safe; opening one adds what is new in it.</div>
        </div>
      )}
    </div>
  )
}

function InProject({ item, size, callbacks }) {
  const { ref, name, kind, is, row: known, newer, differs, hasValues } = item, { text, caution } = standingWords(item), { title, beside } = thingWords(name, kind)
  const compare = r => callbacks.onCompareEquipment?.(ref, r.model, r.rev)
  return (
    <div data-equipment-in-project={ref} style={{ borderTop: `1px solid ${COLOR.border}`, padding: '10px 0 12px' }}>
      <div style={{ fontSize: 14, overflowWrap: 'anywhere' }}><b>{title}</b> <span style={quiet}>{beside}</span></div>
      {is && <div style={{ fontSize: 13, lineHeight: '20px', overflowWrap: 'anywhere' }}>{rowWords(is)}</div>}
      <div style={{ ...quiet, color: caution ? COLOR.cautionTone : COLOR.textSecondary }}>{text}</div>
      <div style={row}>
        {newer && <button type="button" onClick={() => compare(newer)} style={buttonStyle(size, true)}>See what differs</button>}
        {!newer && differs.length > 0 && <button type="button" onClick={() => compare(known)} style={buttonStyle(size, true)}>See what differs</button>}
        <button type="button" onClick={() => callbacks.onChooseEquipment?.(ref)} style={buttonStyle(size, !is)}>{is ? 'Choose another…' : 'Choose from the list…'}</button>
        {hasValues && (!known || differs.length > 0) && <button type="button" onClick={() => callbacks.onDraftEquipment?.({ ref })} style={buttonStyle(size)}>Put its numbers in the list…</button>}
      </div>
    </div>
  )
}

/** The newest version of each model, to be pressed. Hands stand by whether they hold the part, where the project asks that. */
function Offers({ open: { pickFor, offers }, onPick }) {
  const asked = offers.some(o => o.holds), groups = asked ? Object.keys(HOLDS_HEADS).map(status => [HOLDS_HEADS[status], offers.filter(o => o.holds?.status === status)]) : [[KIND_WORD[pickFor.kind], offers]]
  return groups.filter(([, of]) => of.length > 0).map(([head, of]) => (
    <section key={head} aria-label={head}>
      <h3 style={heading}>{head}</h3>
      {of.map(({ row: r }) => (
        <button key={r.model} type="button" data-equipment-offer={r.model} onClick={() => onPick(r)}
          style={{ display: 'flex', alignItems: 'center', gap: 8, width: '100%', minHeight: 44, padding: '8px 0', textAlign: 'left', background: 'transparent', border: 'none', borderTop: `1px solid ${COLOR.border}`, color: COLOR.textPrimary, fontFamily: 'inherit', cursor: 'pointer' }}>
          <span style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
            <b style={{ fontSize: 14 }}>{r.model}</b>
            <span style={{ ...quiet, display: 'block' }}>{shortWords(r)}</span>
          </span>
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke={COLOR.textSecondary} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 3.5 10.5 8 6 12.5" /></svg>
        </button>
      ))}
    </section>
  ))
}

function Model({ of, open, size, callbacks, onPress }) {
  const { kind, model, rows } = of, [latest] = rows, [asking, setAsking] = useState(false), own = rows.some(r => !isBuiltIn(r))
  return (
    <div data-equipment={model} style={{ borderTop: `1px solid ${COLOR.border}` }}>
      <button type="button" aria-expanded={open} onClick={onPress} style={{ display: 'block', width: '100%', padding: '12px 0', textAlign: 'left', background: 'transparent', border: 'none', color: COLOR.textPrimary, fontFamily: 'inherit', cursor: 'pointer' }}>
        <span style={{ display: 'flex', gap: 8, alignItems: 'baseline' }}>
          <b style={{ flex: 1, minWidth: 0, fontSize: 14, overflowWrap: 'anywhere' }}>{model}</b>
          <span aria-hidden="true" style={quiet}>{open ? '▴' : '▾'}</span>
        </span>
        <span style={{ ...quiet, display: 'block' }}>{KIND_WORD[kind]} · version {latest.rev} · {latest.on} · {BASIS_WORDS[latest.basis]}</span>
      </button>
      {open && (
        <div style={{ paddingBottom: 14 }}>
          {rows.map(r => <Version key={r.rev} row={r} />)}
            <div style={row}>
              <button type="button" onClick={() => callbacks.onDraftEquipment?.({ kind, model })} style={buttonStyle(size)}>New version…</button>
              {own && (asking ? <>
                <span style={{ ...quiet, flexBasis: '100%' }}>Take {isBuiltIn(rows.at(-1)) ? 'the versions you added' : model} out of the list? Projects keep their numbers.</span>
                <button type="button" onClick={() => callbacks.onRemoveEquipment?.(kind, model)} style={buttonStyle(size, true)}>Remove</button>
                <button type="button" onClick={() => setAsking(false)} style={buttonStyle(size)}>Keep</button>
              </> : <button type="button" onClick={() => setAsking(true)} style={buttonStyle(size)}><Mark name="trash" /> Remove…</button>)}
            </div>
        </div>
      )}
    </div>
  )
}

/** Where the numbers of a row are from, and what they leave out. */
const Source = ({ row: r }) => (
  <>
    <div>{BASIS_WORDS[r.basis]}: {r.url ? <a href={r.url} target="_blank" rel="noreferrer" style={{ color: COLOR.infoTone }}>{r.from}</a> : r.from}</div>
    {r.note && <div>{r.note}</div>}
  </>
)

function Version({ row: r }) {
  return (
    <div data-equipment-version={r.rev} style={{ ...quiet, marginBottom: 12 }}>
      <div style={{ color: COLOR.textPrimary }}>Version {r.rev} · {r.on}{r.why ? ` · ${r.why}` : ''}</div>
      {statedWords(r).map(([label, words]) => <div key={label}>{label}: <span style={{ color: COLOR.textPrimary }}>{words}</span></div>)}
      <Source row={r} />
    </div>
  )
}

const cell = { padding: '6px 0 6px 8px', borderTop: `1px solid ${COLOR.border}`, verticalAlign: 'top' }
const WHAT = { decided: 'decided in this project, stays', value: 'a value of this project, goes with the hand', basis: 'the same, now with a source', gone: 'not stated for this one, taken off' }

/** The numbers here beside those of the row, and the one button that takes them. */
function Take({ open, size, callbacks }) {
  const { ref, name, is, row: r, lines, refusal, holds, others, formulaOfBefore } = open, hand = r.kind === EQUIPMENT_KIND.HAND, held = holdsWords(holds), { title, beside } = thingWords(name, r.kind)
  const moves = lines.filter(l => l.what !== 'same' && !(l.what === 'decided' && l.now === l.then)).sort((a, b) => Number(b.what === 'value') - Number(a.what === 'value')), same = lines.length - moves.length, changes = differsFrom(lines)
  const isThis = is?.model === r.model && is?.rev === r.rev
  return (
    <>
      <div style={scrolls}>
        <div style={{ fontSize: 14, overflowWrap: 'anywhere' }}><b>{title}</b> <span style={quiet}>{beside}</span></div>
        <div style={quiet}>{is ? `Now ${rowWords(is)}` : 'Not named yet'}. In the list: <span style={{ color: COLOR.textPrimary }}>{rowWords(r)}</span>, {r.on}.</div>
        {r.why && <div style={{ ...quiet, color: COLOR.textPrimary }}>{r.why}</div>}
        {held && <div data-holds={holds.status} style={{ fontSize: 13, lineHeight: '18px', overflowWrap: 'anywhere', color: COLOR.cautionTone, border: `1px solid ${COLOR.cautionTone}`, borderRadius: 8, padding: '8px 10px', marginTop: 10 }}>{held}</div>}
        {moves.length > 0 && (
          <table data-equipment-lines style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13, lineHeight: '18px', marginTop: 12 }}>
            <thead><tr style={{ ...quiet, textAlign: 'right' }}><th style={{ textAlign: 'left', fontWeight: 400 }}>Number</th><th style={{ fontWeight: 400 }}>Here</th><th style={{ fontWeight: 400 }}>In the list</th></tr></thead>
            <tbody>
              {moves.map(l => (
                <tr key={l.path} data-equipment-line={l.path} style={{ textAlign: 'right' }}>
                  <td style={{ ...cell, paddingLeft: 0, textAlign: 'left' }}>{l.label}{WHAT[l.what] && <div style={{ ...quiet, fontSize: 11 }}>{WHAT[l.what]}</div>}{l.what === 'change' && l.measured && <div style={{ ...quiet, fontSize: 11, color: COLOR.cautionTone }}>was measured in this project</div>}</td>
                  <td style={{ ...cell, color: COLOR.textSecondary }}>{valueWords(l.now === '' ? undefined : l.now, l)}</td>
                  <td style={{ ...cell, color: l.what === 'decided' ? COLOR.textSecondary : COLOR.textPrimary }}>{valueWords(l.then, l)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <div style={{ ...quiet, marginTop: 10 }}>{moves.length === 0 ? 'Every number is the same already.' : same > 0 ? `${same} more ${same === 1 ? 'is' : 'are'} the same.` : ''} What the list does not state stays as it is.</div>
        {formulaOfBefore.length > 0 && <div data-formula-of-before style={{ ...quiet, marginTop: 6, color: COLOR.textPrimary }}>“{formulaOfBefore.join('”, “')}” is worked out with a formula for the hand before, so read its answer with care. Its note says so.</div>}
        <div data-equipment-source style={{ ...quiet, marginTop: 10, overflowWrap: 'anywhere' }}><Source row={r} /></div>
        {others.length > 0 && <div style={row}>{others.map(rev => <button key={rev} type="button" onClick={() => callbacks.onCompareEquipment?.(ref, r.model, rev)} style={buttonStyle(size)}>Version {rev}</button>)}</div>}
      </div>
      <div style={{ padding: '10px 16px', borderTop: `1px solid ${COLOR.border}`, display: 'flex', alignItems: 'center', gap: 12 }}>
        <span role="status" style={{ ...quiet, flex: 1, color: refusal ? COLOR.cautionTone : COLOR.textSecondary }}>{refusal ?? (changes ? `${alsoWords(open)} The checks are asked again with the new numbers. Undo brings the old ones back.` : '')}</span>
        <button type="button" disabled={refusal !== null} onClick={() => callbacks.onTakeEquipment?.()} style={{ ...buttonStyle(size, refusal === null), flexShrink: 0, ...(refusal ? { color: COLOR.textSecondary, cursor: 'default' } : {}) }}>
          {changes ? (hand ? 'Use this hand' : 'Take these numbers') : isThis ? 'Take it again' : 'Name it so'}
        </button>
      </div>
    </>
  )
}

/** The next row: a new model, the next version of one, or what a thing in the project is. */
function Edit({ open, rows, size, callbacks }) {
  const { kind, model: known, ref, name, values: base, after } = open
  const [model, setModel] = useState(known ?? ''), [texts, setTexts] = useState(() => textsOf(kind, base))
  const [basis, setBasis] = useState(open.basis), [from, setFrom] = useState(open.from), [why, setWhy] = useState('')
  const { values, asked, wrong } = readForm(kind, texts, base), rev = Math.max(0, after, ...rows.filter(r => r.kind === kind && r.model === known).map(r => r.rev)) + 1
  const said = { kind, model, values, basis, from, why, on: '2000-01-01' }
  const refusal = wrong ? `“${texts[wrong.path]}” is not a number (${wrong.label}).` : nextRow(rows, said, { isNew: known === null, after }).refusal
  return (
    <>
      <div style={scrolls}>
        {known === null
          ? <label style={quiet}>Model name
              <input value={model} onChange={e => setModel(e.target.value)} style={{ ...fieldStyle(size), marginTop: 2 }} />
            </label>
          : <div style={{ fontSize: 14, overflowWrap: 'anywhere' }}><b>{known}</b>, version {rev}</div>}
        <div style={{ ...quiet, marginTop: 6 }}>{ref ? `The numbers “${name}” has in this project are filled in. ` : ''}Enter what you know. Blanks stay blank.</div>
        {asked.map(f => {
          const words = wordsOf(f, values), set = text => setTexts(t => ({ ...t, [f.path]: text }))
          return (
            <label key={f.path} style={{ ...quiet, display: 'flex', alignItems: 'center', gap: 10, marginTop: 8 }}>
              <span style={{ flex: 1 }}>{f.label}{f.unit ? `, ${f.unit}` : ''}</span>
              <span style={{ width: 150, flexShrink: 0 }}>
                {words
                  ? <select value={words.includes(texts[f.path]) ? texts[f.path] : ''} onChange={e => set(e.target.value)} style={fieldStyle(size)}><option value="">not said</option>{words.map(w => <option key={w} value={w}>{wordShown(w)}</option>)}</select>
                  : <input inputMode="decimal" value={texts[f.path] ?? ''} onChange={e => set(e.target.value)} style={{ ...fieldStyle(size), textAlign: 'right', ...(wrong === f ? { borderColor: COLOR.cautionTone } : {}) }} />}
              </span>
            </label>
          )
        })}
        <div role="group" aria-label="How are the numbers known?" style={{ marginTop: 16 }}>
          <div style={quiet}>How are the numbers known?</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
            {EQUIPMENT_BASIS.map(b => <button key={b} type="button" aria-pressed={basis === b} onClick={() => setBasis(b)} style={{ ...buttonStyle(size, basis === b), background: basis === b ? COLOR.accentSoft : 'transparent' }}>{BASIS_WORDS[b]}</button>)}
          </div>
        </div>
        <label style={{ ...quiet, display: 'block', marginTop: 12 }}>Where from (data sheet, or who measured)
          <input value={from} onChange={e => setFrom(e.target.value)} style={{ ...fieldStyle(size), marginTop: 2 }} />
        </label>
        <label style={{ ...quiet, display: 'block', marginTop: 12 }}>What this version changes{known === null ? ' (optional)' : ''}
          <textarea value={why} onChange={e => setWhy(e.target.value)} rows={2} style={{ ...fieldStyle(size), marginTop: 2, padding: '8px 10px', resize: 'vertical' }} />
        </label>
      </div>
      <div style={{ padding: '10px 16px', borderTop: `1px solid ${COLOR.border}`, display: 'flex', alignItems: 'center', gap: 12 }}>
        <span role="status" style={{ ...quiet, flex: 1, color: wrong ? COLOR.cautionTone : COLOR.textSecondary }}>{refusal}</span>
        <button type="button" disabled={refusal !== null} onClick={() => callbacks.onSaveEquipment?.({ model, values, basis, from, why })}
          style={{ ...buttonStyle(size, refusal === null), flexShrink: 0, ...(refusal === null ? {} : { color: COLOR.textSecondary, cursor: 'default' }) }}>Save version {rev}</button>
      </div>
    </>
  )
}
