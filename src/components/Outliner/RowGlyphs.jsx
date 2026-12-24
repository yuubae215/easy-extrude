import { COLOR, rgba } from '../../theme/tokens.js'

/** The drawn marks and word badges a row of the left panel wears. The row's menu
 *  repeats them beside what they mean, so both draw them from here. */

/** What each kind looks like is declared in `OutlinerRowMath`; this only draws it.
 *  `currentColor`, so the row owns the tint. */
export function RowMark({ mark, size = 15 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor"
         strokeWidth={mark.strokeWidth ?? 1.4} strokeLinejoin="round" strokeLinecap="round"
         strokeDasharray={mark.dashed ? '2.4 2.2' : undefined}
         style={{ display: 'block' }} aria-hidden="true">
      {mark.paths.map(d => <path key={d} d={d} />)}
    </svg>
  )
}

/** A row's word badge (robot / camera / IFC class / place type). Never wider than the row. */
export function WordBadge({ color, dimStyle, children }) {
  return (
    <span style={{
      display: 'inline-block', fontSize: 9, fontWeight: 'bold',
      padding: '1px 4px', borderRadius: 2, flexShrink: 0,
      maxWidth: '100%', boxSizing: 'border-box',
      overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
      lineHeight: 1.4,
      background: rgba(color, 0.13), border: `1px solid ${color}`, color,
      ...dimStyle,
    }}>
      {children}
    </span>
  )
}

/** One line of a menu's head: a mark or a badge, then what it says. */
export function RowFact({ fact }) {
  return (
    <div data-menu-fact style={{ display: 'flex', alignItems: 'flex-start', gap: 6, padding: '2px 0', color: COLOR.textSecondary, fontSize: 11, lineHeight: '15px' }}>
      {fact.mark && <span style={{ color: fact.color ?? fact.mark.color, flexShrink: 0 }}><RowMark mark={fact.mark} /></span>}
      {fact.badge && <WordBadge color={fact.color}>{fact.badge}</WordBadge>}
      <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{fact.text}</span>
    </div>
  )
}
