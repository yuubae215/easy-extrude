import { useState } from 'react'
import { COLOR } from '../../theme/tokens.js'
import { needsSearch, matchingChoices } from '../../view/ChoiceList.js'
import { pickerPlacement } from '../../view/PickerPlacement.js'
import { useIsNarrowViewport } from '../Chrome/ChromePrimitives.jsx'
import { PickerSurface, PickerRow, PickerSearch } from './PickerSurface.jsx'

const WIDTH = 240, MAX_HEIGHT = 420

const fieldStyle = {
  width: '100%', minWidth: 0, boxSizing: 'border-box',
  background: '#383838', border: '1px solid #444', borderRadius: '3px',
  padding: '3px 6px', color: '#e8e8e8', fontSize: '12px', fontFamily: 'sans-serif',
  outline: 'none', cursor: 'pointer',
}

/**
 * One choice from a list of named things, never wider than its panel (#498).
 * Short lists are the browser's dropdown; long ones open the searchable picker
 * (`view/ChoiceList.js` draws the line).
 *
 * @param {{
 *   label: string,
 *   options: readonly {value: string, label: string, disabled?: boolean}[],
 *   value: string,
 *   onChange: (value: string) => void,
 *   placeholder?: string,   shown while `value` is none of the options
 *   testId?: string,
 * }} props
 */
export function ChoiceSelect({ label, options, value, onChange, placeholder = 'choose…', testId }) {
  const [open, setOpen] = useState(false)
  const current = options.find(o => o.value === value) ?? null

  if (!needsSearch(options)) {
    return (
      <select
        aria-label={label}
        data-testid={testId}
        value={current ? value : ''}
        onChange={e => onChange(e.target.value)}
        onFocus={e => { e.target.style.borderColor = COLOR.accent }}
        onBlur={e => { e.target.style.borderColor = '#444' }}
        onKeyDown={e => e.stopPropagation()}
        style={fieldStyle}
      >
        {!current && <option value="">{placeholder}</option>}
        {options.map(o => <option key={o.value} value={o.value} disabled={o.disabled}>{o.label}</option>)}
      </select>
    )
  }

  return (
    <>
      <button
        type="button"
        aria-label={`${label}: ${current?.label ?? 'not chosen'}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        data-testid={testId}
        onClick={() => setOpen(true)}
        style={{ ...fieldStyle, display: 'flex', alignItems: 'center', gap: '6px', textAlign: 'left' }}
      >
        <span style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere', color: current ? 'inherit' : COLOR.textSecondary }}>
          {current?.label ?? placeholder}
        </span>
        <span aria-hidden="true" style={{ color: COLOR.textSecondary }}>▾</span>
      </button>
      {open && (
        <ChoicePicker
          label={label}
          options={options.filter(o => !o.disabled)}
          value={value}
          onSelect={v => { setOpen(false); if (v !== value) onChange(v) }}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  )
}

function ChoicePicker({ label, options, value, onSelect, onClose }) {
  const [query, setQuery] = useState('')
  const narrow = useIsNarrowViewport()
  const { row } = pickerPlacement({ narrow, width: WIDTH, maxHeight: MAX_HEIGHT })
  const shown = matchingChoices(options, query)
  return (
    <PickerSurface width={WIDTH} maxHeight={MAX_HEIGHT} label={label} onClose={onClose}>
      <PickerSearch placeholder={`Search ${options.length} things…`} value={query} onChange={setQuery} onClose={onClose} />
      <div role="listbox" aria-label={label} style={{ overflowY: 'auto', flex: '1', padding: '0 4px 6px' }}>
        {shown.length === 0 && (
          <div style={{ padding: '8px', color: COLOR.textSecondary, fontSize: `${row.fontSize}px`, textAlign: 'center' }}>No results</div>
        )}
        {shown.map(o => (
          <PickerRow key={o.value} row={row} title={o.label} selected={o.value === value}
            titleColor={o.value === value ? COLOR.accent : undefined} onSelect={() => onSelect(o.value)} />
        ))}
      </div>
    </PickerSurface>
  )
}
