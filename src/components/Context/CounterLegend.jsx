import { Fragment } from 'react'
import { DISCOVERY_LEGEND } from '../../view/DiscoveryLegend.js'
import { TermHint } from '../Chrome/TermHint.jsx'
import { COLOR } from '../../theme/tokens.js'

/**
 * CounterLegend — the printed legend for the header's counters (`≈ ⚑ ◇`), at
 * the top of the requirements panel (#481).
 *
 * The header shows the counters as glyphs only, and on a mouse their meaning is
 * in the button's tooltip. Touch has no hover (PHILOSOPHY #13), but tapping the
 * counters opens this panel — so the legend is printed here, one name per glyph,
 * each with an ⓘ that opens the explanation on tap.
 *
 * Static on purpose: it names the glyphs and never reads the counts, so the
 * panel still does not count (ADR-105 — `DiscoveryOutsideTheFloor.test.js`).
 */
export function CounterLegend() {
  return (
    <div
      data-counter-legend
      aria-label="What the header counters mean"
      style={{
        display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '2px 10px',
        padding: '0 10px 6px', fontSize: '10px', color: COLOR.textSecondary,
      }}
    >
      <span>Header counters:</span>
      {/* The ⓘ is a direct child of this wrapping row, so the explanation it
          opens (`flexBasis: 100%`) takes a line of its own under the names. */}
      {DISCOVERY_LEGEND.map(row => (
        <Fragment key={row.key}>
          <span>
            <span aria-hidden="true" style={{ color: COLOR.textPrimary, marginRight: '3px' }}>{row.glyph}</span>
            <span>{row.label}</span>
          </span>
          <TermHint term={row.term} />
        </Fragment>
      ))}
    </div>
  )
}
