import { useState } from 'react'
import { COLOR } from '../../theme/tokens.js'
import { glossary } from '../../view/Glossary.js'
import { hasFinePointer } from '../../view/Viewport.js'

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
  const row = glossary(term)
  return <TapHint label={row.label} text={row.explain} noteStyle={noteStyle} data-term-hint={term} />
}

/**
 * A finger's target around the small glyph: the padding widens what can be
 * pressed, and the same negative margin gives the space back, so the line the ⓘ
 * sits in does not grow. Sideways it reaches less — its neighbours are pressable.
 */
const TOUCH_AREA = Object.freeze({ fontSize: '14px', padding: '15px 12px', margin: '-15px -6px', position: 'relative' })

/**
 * TapHint — the ⓘ itself, for a sentence that is not a glossary term (#490).
 * Use it when a text moves behind a tap: the ⓘ shows that there is something to read.
 *
 * @param {{ label: string, text: string, noteStyle?: object }} props  `label` — what is explained
 */
export function TapHint({ label, text, noteStyle, ...data }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type="button"
        onClick={e => { e.stopPropagation(); setOpen(o => !o) }}
        title={text}
        aria-label={`What is ${label}?`}
        aria-expanded={open}
        data-own-hold
        {...data}
        style={{
          background: 'none', border: 'none', padding: '0 2px', margin: 0,
          color: open ? COLOR.textPrimary : COLOR.textSecondary,
          cursor: 'pointer', fontSize: '10px', lineHeight: 1, verticalAlign: 'baseline',
          ...(hasFinePointer() ? null : TOUCH_AREA),
        }}
      >
        ⓘ
      </button>
      {open && (
        <span role="note" style={{ display: 'block', flexBasis: '100%', color: COLOR.textSecondary, fontSize: '10px', fontWeight: 'normal', lineHeight: 1.4, margin: '2px 0', ...noteStyle }}>
          {text}
        </span>
      )}
    </>
  )
}
