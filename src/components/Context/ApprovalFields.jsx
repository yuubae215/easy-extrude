import { COLOR } from '../../theme/tokens.js'
import { useIsNarrowViewport } from '../Chrome/ChromePrimitives.jsx'

/**
 * What an approval is given with, beside the button that gives it (ADR-256). The time is not
 * asked: it is the moment the button is pressed.
 */

/** On what condition. Empty is an answer: none. */
export function ConditionField({ value, onChange, placeholder = 'On what condition? (optional)' }) {
  const narrow = useIsNarrowViewport()
  return (
    <input data-approval-condition aria-label="On what condition? (optional)" placeholder={placeholder}
      value={value} onChange={e => onChange(e.target.value)}
      onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }}
      // 16px on a phone, or iOS zooms the page into the field.
      style={{ width: '100%', boxSizing: 'border-box', padding: '2px 4px', background: 'transparent', color: COLOR.textPrimary, border: 'none', borderBottom: `1px solid ${COLOR.border}`, fontFamily: 'inherit', fontSize: narrow ? '16px' : '12px' }} />
  )
}
