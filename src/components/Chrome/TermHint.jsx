import { useState } from 'react'
import { COLOR } from '../../theme/tokens.js'
import { glossary } from '../../view/Glossary.js'

/**
 * TermHint — a small ⓘ that explains one glossary term (#481 / #508 review).
 *
 * A `title` tooltip is unreadable on touch (PHILOSOPHY #13 — touch has no hover),
 * so an explanation that lives only in `title` does not reach a phone user. The ⓘ
 * keeps the hover tooltip for a mouse and, when tapped or clicked, opens the same
 * sentence inline under it. The words come from `src/view/Glossary.js` only.
 *
 * It is a sibling of the thing it explains, never nested inside a button.
 *
 * @param {{ term: string, noteStyle?: object }} props  `term` — a `TERM` value;
 *   `noteStyle` — extra style for the opened line (e.g. `order` in a wrapping row
 *   whose other items must stay on the first line)
 */
export function TermHint({ term, noteStyle }) {
  const [open, setOpen] = useState(false)
  const row = glossary(term)
  return (
    <>
      <button
        type="button"
        onClick={e => { e.stopPropagation(); setOpen(o => !o) }}
        title={row.explain}
        aria-label={`What is ${row.label}?`}
        aria-expanded={open}
        data-term-hint={term}
        style={{
          background: 'none', border: 'none', padding: '0 2px', margin: 0,
          color: open ? COLOR.textPrimary : COLOR.textSecondary,
          cursor: 'pointer', fontSize: '10px', lineHeight: 1, verticalAlign: 'baseline',
        }}
      >
        ⓘ
      </button>
      {open && (
        <span role="note" style={{ display: 'block', flexBasis: '100%', color: COLOR.textSecondary, fontSize: '10px', fontWeight: 'normal', lineHeight: 1.4, margin: '2px 0', ...noteStyle }}>
          {row.explain}
        </span>
      )}
    </>
  )
}
