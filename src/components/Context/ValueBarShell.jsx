import { useUIStore } from '../../store/uiStore.js'
import { COLOR, rgba } from '../../theme/tokens.js'
import { BOTTOM_TIER, bottomEdgeOffset, floorHeight } from '../../view/EdgeOccupancy.js'
import { questionParts } from '../../view/TrialBarWords.js'
import { CHECK_WORD } from '../ContextDemo/NegotiationClusterView.jsx'

/**
 * ValueBarShell — the bar about one value under the 3D view: its place, title row and
 * `Close`, and the answers of the checks in it. `TrialBar` (ADR-209) tries a value in it,
 * `ApprovalBar` (ADR-211) approves one; `context.valueBar` says which, so never both.
 * `StepImportBar` (ADR-217) borrows the place and the look; the other two wait behind it.
 */

/** The answer's mark, so that it is not told by colour alone. */
export const MARK = Object.freeze({ pass: '✓', fail: '✕', blocked: '?' })

export const press = (enabled) => ({
  minHeight: '44px', padding: '4px 12px', background: 'transparent', border: `1px solid ${COLOR.border}`, borderRadius: '6px',
  color: enabled ? COLOR.textPrimary : COLOR.textSecondary, fontFamily: 'inherit', fontSize: '13px', cursor: enabled ? 'pointer' : 'not-allowed',
})

/**
 * How wide the contents of a bar get. A slider and its answers fill a wide screen in columns; a
 * question with two buttons under it would only be pulled apart, so it stays a narrow column.
 */
export const BAR_WIDTH = Object.freeze({ QUESTION: '560px', ONE_VALUE: '960px', MANY_VALUES: '1480px' })
/** Rows side by side where there is room, one under the other on a phone. The number of columns follows the width only, so an answer moves nothing. @param {number} least  px a column needs */
export const inColumns = (least) => ({ display: 'grid', gridTemplateColumns: `repeat(auto-fill, minmax(min(100%, ${least}px), 1fr))`, columnGap: '32px', alignItems: 'start' })

/** @param {{width?: string, mark: object, title: any, open: boolean, edge: object, onClose?: () => void, children: any}} props  `mark` — the data attribute the bar is found by; `open` false = the title row only; `onClose` — default: closes the bar about a value */
export function ValueBarShell({ mark, title, open, edge, onClose, width = BAR_WIDTH.QUESTION, children }) {
  const callbacks = useUIStore(s => s.callbacks)
  return (
    <div
      {...mark}
      style={{
        position: 'fixed', left: 0, right: 0,
        bottom: `${bottomEdgeOffset({ ...edge, tier: BOTTOM_TIER.FLOOR })}px`, height: `${floorHeight(edge)}px`,
        background: rgba(COLOR.surface, 0.96), borderTop: `1px solid ${COLOR.border}`, boxSizing: 'border-box',
        zIndex: 85,   // the requirements panel's (ContextLayer): under the drawers
        color: COLOR.textPrimary, fontFamily: 'system-ui, -apple-system, sans-serif', fontSize: '13px', lineHeight: 1.4, pointerEvents: 'auto',
      }}
    >
      <div style={{ display: 'flex', flexDirection: 'column', height: '100%', maxWidth: width, margin: '0 auto', padding: '0 14px', boxSizing: 'border-box' }}>
        <div style={{ display: 'flex', alignItems: 'center', minHeight: '44px', flexShrink: 0 }}
          onClick={() => { if (!open) callbacks.onShowRequirementsPanel?.() }}>
          {title}
          <button type="button" aria-label="Close" title="Close" onClick={onClose ?? (() => callbacks.onValueBarClose?.())}
            style={{ marginLeft: 'auto', width: '44px', height: '44px', marginRight: '-12px', background: 'transparent', border: 'none', color: COLOR.textSecondary, fontSize: '16px', cursor: 'pointer' }}>✕</button>
        </div>
        {open && children}
      </div>
    </div>
  )
}

/** One line per check, its names showing the things in 3D when pressed, with what is behind a "no", an open answer, or a "yes" that did not look at everything. */
export function Answers({ checks, narrow, onShow }) {
  return (
    <div data-trial-answers style={inColumns(400)}>
      {checks.length === 0 && <div style={{ color: COLOR.textSecondary }}>No check asks about what this value places.</div>}
      {checks.map(c => (
        <div key={c.ref} data-trial-check={c.status} style={{ marginBottom: '4px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span style={{ flex: 1, minWidth: 0, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0 5px' }}>
              {questionParts(c).map((p, i) => 'words' in p ? <span key={i}>{p.words}</span>
                : <NameButton key={i} thing={p} narrow={narrow} onShow={onShow} />)}
            </span>
            <b style={{ whiteSpace: 'nowrap', color: CHECK_WORD[c.status].color }}>{MARK[c.status]} {CHECK_WORD[c.status].word}</b>
          </div>
          {c.why.length > 0 && <div style={{ fontSize: '11px', color: COLOR.textSecondary }}>{c.why.join(' · ')}</div>}
        </div>
      ))}
    </div>
  )
}

/** A thing's name; pressed, the 3D view shows which one it is, clear of the panels. */
export function NameButton({ thing, narrow, onShow }) {
  return (
    <button type="button" data-show-tried={thing.ref} title={`Show ${thing.name} in 3D`} onClick={() => onShow(thing.ref)}
      style={{ ...press(true), minHeight: narrow ? '36px' : '26px', padding: '2px 7px' }}>{thing.name}</button>
  )
}
