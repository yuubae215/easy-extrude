import { useState } from 'react'
import { COLOR } from '../../theme/tokens.js'
import { WORLD_LENGTH_UNIT, panelNumber } from '../../view/PanelNumbers.js'
import { DIMENSION_WORDS } from '../../domain/hollowBody.js'
import { PLACES, SHELLS, notMeasured } from '../../domain/trayRecord.js'
import { useIsNarrowViewport } from '../Chrome/ChromePrimitives.jsx'
import { LinkButton } from './ValueRows.jsx'
import { Section } from './npanelShared.jsx'

const note = { color: COLOR.textSecondary, fontSize: '10px', lineHeight: 1.45, margin: '4px 0' }
const PLACE_WORDS = Object.freeze({
  x: Object.freeze({ low: '−Y end', middle: 'middle', high: '+Y end' }),
  y: Object.freeze({ low: '−X end', middle: 'middle', high: '+X end' }),
  z: Object.freeze({ low: '−X end', middle: 'middle', high: '+X end' }),
})
const SIDES = Object.freeze([
  Object.freeze({ axis: 'y', label: 'Long side, 2 points', low: '−Y', high: '+Y' }),
  Object.freeze({ axis: 'x', label: 'Short side, 1 point', low: '−X', high: '+X' }),
])

/** The record with one place of it changed; `null` = taken out. */
function put(record, path, value) {
  const next = structuredClone(record)
  let at = next
  for (const key of path.slice(0, -1)) at = at[key] ??= {}
  if (value === null) delete at[path.at(-1)]; else at[path.at(-1)] = value
  return next
}

/**
 * A tray as its drawing has it, as it was measured, and the sides it is pushed against (ADR-271).
 * @param {{record: import('../../domain/trayRecord.js').TrayRecord, refusal: string|null, stopsAt: {x?: number, y?: number}|null, isMeasured: boolean, onChange: (record: object) => void}} props
 */
export function TraySection({ record, refusal, stopsAt, isMeasured, onChange }) {
  const [asked, setAsked] = useState(false), narrow = useIsNarrowViewport()
  if (!asked && !isMeasured) return <Section title="Real tray">{refusal ? <div style={note}>{refusal}</div> : <LinkButton data-measure-tray="" onClick={() => setAsked(true)}>Enter measured sizes and stops</LinkButton>}</Section>
  const left = notMeasured(record)
  const field = (path, label, { mayBeEmpty }) => {
    const value = path.reduce((at, key) => at?.[key], record) ?? null
    return (
      <label key={path.join()} style={{ ...note, flex: 1, minWidth: 0, margin: 0 }}>{label}
        <input key={value ?? ''} data-tray={path.join('.')} type="number" inputMode="decimal" min="0" step="any" defaultValue={value === null ? '' : panelNumber(value)} placeholder="—"
          onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); e.stopPropagation() }}
          onBlur={e => {
            const text = e.target.value.trim(), typed = Number(text)
            if (text === '' && mayBeEmpty) { if (value !== null) onChange(put(record, path, null)) }
            else if (text !== '' && Number.isFinite(typed) && typed !== Number(value === null ? NaN : panelNumber(value))) onChange(put(record, path, typed))
            e.target.value = value === null ? '' : panelNumber(value)
          }}
          style={{ width: '100%', boxSizing: 'border-box', minHeight: narrow ? '40px' : '24px', background: COLOR.surfaceRaised, border: `1px solid ${COLOR.border}`, borderRadius: '3px', padding: '2px 4px', color: COLOR.textPrimary, fontSize: '12px', fontFamily: 'monospace' }} />
      </label>
    )
  }
  return (
    <>
      <Section title="Drawing and measured" unit={WORLD_LENGTH_UNIT}>
        <div style={{ ...note, marginTop: 0 }}>The checks use the widest outside and the narrowest inside that was measured. Inner H is from the rim down to the bottom inside.</div>
        {SHELLS.flatMap(shell => DIMENSION_WORDS.map(({ word, axis }) => (
          <div key={shell + axis} style={{ borderTop: `1px solid ${COLOR.border}`, padding: '4px 0' }}>
            <div style={{ display: 'flex', alignItems: 'flex-end', gap: '6px' }}>
              <b style={{ flex: 1, fontSize: '11px', color: COLOR.textPrimary, paddingBottom: '6px' }}>{shell === 'outer' ? 'Outer' : 'Inner'} {word}</b>
              {field(['drawing', shell, axis], 'drawing', { mayBeEmpty: false })}
            </div>
            <div style={{ display: 'flex', gap: '4px' }}>{PLACES.map(p => field(['measured', shell, axis, p], PLACE_WORDS[axis][p], { mayBeEmpty: true }))}</div>
          </div>
        )))}
        {left.length > 0 && <div data-not-measured style={note}>Not measured: {left.join(', ')}.{left.some(w => !w.includes(' in ') && !w.includes(' at ')) ? ' Where nothing of a size is measured, the drawing is used.' : ''}</div>}
      </Section>
      <Section title="Pushed against">
        {SIDES.map(({ axis, label, low, high }) => (
          <div key={axis} style={{ marginBottom: '4px' }}>
            <div style={note}>{label}</div>
            <div role="group" aria-label={label} style={{ display: 'flex', gap: '4px' }}>
              {[['low', low], [null, 'nothing'], ['high', high]].map(([side, word]) => {
                const on = (record.stops?.[axis] ?? null) === side
                return <button key={word} type="button" data-stop={`${axis}:${side ?? 'none'}`} aria-pressed={on} onClick={() => !on && onChange(put(record, ['stops', axis], side))}
                  style={{ flex: 1, minHeight: narrow ? '40px' : '28px', background: on ? COLOR.surfaceRaised : 'transparent', border: `1px solid ${on ? COLOR.textPrimary : COLOR.border}`, borderRadius: '4px', color: COLOR.textPrimary, fontSize: '11px', cursor: 'pointer' }}>{word}</button>
              })}
            </div>
          </div>
        ))}
        <div data-stops-at style={note}>{stopsAt && Object.keys(stopsAt).length
          ? `The stops are at ${SIDES.filter(({ axis }) => stopsAt[axis] !== undefined).map(({ axis }) => `${axis.toUpperCase()} ${panelNumber(stopsAt[axis])}`).join(', ')}, measured as its position is. They stay when a size changes; its middle moves.`
          : 'Pushed against nothing, its middle stays when a size changes. Its bottom always stays, on 3 points.'}</div>
      </Section>
    </>
  )
}
