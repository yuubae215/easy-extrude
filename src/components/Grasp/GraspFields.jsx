import { useEffect, useState } from 'react'
import { COLOR } from '../../theme/tokens.js'

/**
 * GraspFields — the small inputs every declaration editor shares (ADR-164 D1).
 *
 * They used to be private to `GraspSearchPanel.jsx` because every declaration
 * lived there. ADR-164 moved each declaration to the panel of the entity that
 * owns it (the object, the tcp, the robot), so the inputs moved out to one module
 * rather than being copied into each owner's panel (§1.1).
 */

/**
 * A number field that commits on blur / Enter (one undoable edit per change,
 * not per keystroke). A blank or unreadable entry is not written — it reverts
 * (Number('') === 0 is not a value the user typed) — unless the value is optional
 * (`onClear`), where blank means "not declared". `refuse(n)` returns the reason a
 * number cannot stand; it is printed and nothing is written.
 */
export function CommitField({ label, value, onCommit, step = '1', allowNegative = false, onClear = null, refuse = null }) {
  const [refused, setRefused] = useState(null)
  const [text, setText] = useState(value == null ? '' : String(value))
  useEffect(() => { setText(value == null ? '' : String(value)) }, [value])
  const commit = () => {
    const n = Number(text)
    setRefused(null)
    if (onClear && text.trim() === '') { if (value != null) onClear(); return }
    if (n !== value && text.trim() !== '' && Number.isFinite(n)) {
      const why = refuse?.(n)
      if (why) { setRefused(`${n}: ${why}`); setText(value == null ? '' : String(value)); return }
    }
    if (text.trim() === '' || !Number.isFinite(n) || (!allowNegative && n < 0)) { setText(value == null ? '' : String(value)); return }
    if (n !== value) onCommit(n)
  }
  return (
    <label style={{ fontSize: '10px', color: COLOR.textSecondary, display: 'flex', flexDirection: 'column', gap: '3px' }}>
      {label}
      <input
        type="number" value={text} step={step} min="0"
        onChange={e => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={e => { if (e.key === 'Enter') commit() }}
        style={{
          width: '64px', padding: '4px 6px', borderRadius: '4px',
          border: `1px solid ${COLOR.border}`, background: COLOR.surfaceSunken, color: COLOR.textPrimary, fontSize: '12px',
        }}
      />
      {refused && <span role="alert" style={{ color: COLOR.cautionTone }}>{refused}</span>}
    </label>
  )
}

/**
 * Two numbers that are one fact (width × height, near–far): written together or
 * not at all. Leaving the pair with one of them typed writes nothing and says so;
 * leaving both empty takes the fact off.
 */
export function PairField({ labels, values, onCommit, onClear, refuse, step = '1' }) {
  const [a, b] = values ?? [null, null]
  const asText = () => [a, b].map(v => (v == null ? '' : String(v)))
  const [text, setText] = useState(asText)
  const [said, setSaid] = useState(null)
  useEffect(() => { setText([a, b].map(v => (v == null ? '' : String(v)))); setSaid(null) }, [a, b])
  const commit = () => {
    const blank = text.map(t => t.trim() === '')
    if (blank[0] && blank[1]) { setSaid(null); if (values) onClear(); return }
    if (blank[0] || blank[1]) { setSaid('Type both — one alone is not written.'); return }
    const next = text.map(Number)
    const why = next.every(Number.isFinite) ? refuse(next) : 'must be numbers'
    setSaid(why ? `Not written: ${why}` : null)
    if (!why && (next[0] !== a || next[1] !== b)) onCommit(next)
  }
  return (
    <div
      onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) commit() }}
      onKeyDown={e => { if (e.key === 'Enter') commit() }}
      style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'flex-end' }}
    >
      {labels.map((label, i) => (
        <NumField key={label} label={label} value={text[i]} step={step} min="0"
          onChange={v => setText(t => t.map((w, j) => (j === i ? v : w)))} />
      ))}
      {said && <span role="alert" style={{ width: '100%', color: COLOR.cautionTone }}>{said}</span>}
    </div>
  )
}

/**
 * Real devices (ADR-197 S1b): picking one writes the values its maker states. The
 * active one is derived from the values; its source and what it leaves empty are
 * printed below, so the number and where it came from are read together.
 */
export function DeviceChips({ presets, active, onPick }) {
  return (
    <div data-device-presets style={{ marginBottom: '6px' }}>
      <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap', alignItems: 'center' }}>
        <span style={{ fontSize: '10px', color: COLOR.textSecondary }}>device:</span>
        {presets.map(p => (
          <SortChip key={p.id} label={p.label} active={p.id === active?.id} onClick={() => onPick(p)} />
        ))}
      </div>
      {active && (
        <div style={{ fontSize: '10px', color: COLOR.textSecondary, marginTop: '3px', lineHeight: '1.45' }}>
          {active.note} {active.missing}{' '}
          <a href={active.source.url} target="_blank" rel="noreferrer" style={{ color: COLOR.infoTone }}>{active.source.title}</a>
          {' '}(read {active.source.read})
        </div>
      )}
    </div>
  )
}

export function NumField({ label, value, onChange, step, min, disabled = false, title }) {
  return (
    <label title={title} style={{ fontSize: '10px', color: disabled ? '#666' : '#aaa', display: 'flex', flexDirection: 'column', gap: '3px' }}>
      {label}
      <input
        type="number" value={value} step={step} min={min} disabled={disabled}
        onChange={e => onChange(e.target.value)}
        style={{
          width: '64px', padding: '4px 6px', borderRadius: '4px',
          border: '1px solid #444', background: '#1a1a1a', color: '#e0e0e0', fontSize: '12px',
        }}
      />
    </label>
  )
}

export function SortChip({ label, active, onClick }) {
  return (
    <button
      onClick={onClick}
      style={{
        fontSize: '10px', padding: '2px 7px', borderRadius: '10px', cursor: 'pointer',
        border: `1px solid ${active ? '#3a7bd5' : '#444'}`,
        background: active ? '#1d3a5f' : 'transparent',
        color: active ? '#9cf' : '#aaa', fontFamily: 'inherit',
      }}
    >{label}</button>
  )
}

/**
 * Preset chip row (fork & tweak — ADR-063/058): picking a chip seeds the
 * card's fields; the active chip is DERIVED by value equality
 * (`matchingPresetId`), so any edit forks to "custom" with no stored flag.
 */
export function PresetChips({ presets, activeId, onPick }) {
  return (
    <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap', marginBottom: '6px', alignItems: 'center' }}>
      <span style={{ fontSize: '10px', color: '#888' }}>preset:</span>
      {presets.map(p => (
        <SortChip key={p.id} label={p.label} active={p.id === activeId} onClick={() => onPick(p)} />
      ))}
      {activeId == null && <span style={{ fontSize: '9px', color: '#997' }}>custom (forked)</span>}
    </div>
  )
}

/** A small toggle chip — the face vocabulary and the two declaration verbs. */
export function FaceChip({ label, active, onClick, disabled, grow, title }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title}
      style={{
        flex: grow ? 1 : undefined,
        fontSize: '10px', padding: '3px 6px', borderRadius: '4px',
        cursor: disabled ? 'default' : 'pointer',
        background: active ? COLOR.accentSoft : COLOR.surfaceSunken,
        color: disabled ? '#666' : active ? COLOR.accent : '#bbb',
        border: `1px solid ${active ? COLOR.accent : '#444'}`,
      }}
    >
      {label}
    </button>
  )
}

/**
 * The shared shape of both premise pickers (ADR-117).
 *
 * The robot picker and the object picker ask the same question about the two
 * halves of the same premise — "which one, of 0 / 1 / N?" — and the answer is
 * rendered identically down to the placeholder wording. Writing the second one
 * as a copy would have duplicated six colour literals along with the markup,
 * which is what the ADR-100 ratchet objected to; sharing the row removes the
 * duplication instead of declaring a budget for it.
 *
 * Shared from here (ADR-164 D2) because the grasp-spec editor moved to the grasp
 * relation's own panel and still draws its inputs in the same vessel.
 */
export const PICKER = Object.freeze({
  row:    { display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '6px' },
  label:  { fontSize: '10px', color: '#889', minWidth: '38px' },
  muted:  { fontSize: '10px', color: '#caa' },
  chosen: { fontSize: '11px', color: '#cde' },
  hint:   { color: '#9ad' },
  select: {
    background: '#1f2530', color: '#dceaff', border: '1px solid #3a4a60',
    borderRadius: '4px', fontSize: '11px', padding: '2px 4px', flex: 1,
  },
})
