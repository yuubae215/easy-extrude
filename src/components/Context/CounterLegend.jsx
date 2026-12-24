import { Fragment } from 'react'
import { DISCOVERY_LEGEND } from '../../view/DiscoveryLegend.js'
import { TermHint } from '../Chrome/TermHint.jsx'
import { COLOR } from '../../theme/tokens.js'
import { hasFinePointer } from '../../view/Viewport.js'

/**
 * CounterLegend — the printed legend for the header's counters (`≈ ⚑ ◇`), at
 * the end of the requirements panel's contents (#481, #492).
 *
 * The header shows the counters as glyphs only, and on a mouse their meaning is
 * in the button's tooltip. Touch has no hover (PHILOSOPHY #13), but tapping the
 * counters opens this panel — so the legend is printed here, one name per glyph,
 * each with an ⓘ that opens the explanation on tap.
 *
 * Static on purpose: it names the glyphs and never reads the counts, so the
 * panel still does not count (ADR-105 — `DiscoveryOutsideTheFloor.test.js`).
 *
 * Only where there is no fine pointer (PR #509 review). A mouse already reads the
 * same legend in the counters' tooltip, so printing it there too would make every
 * desktop user pay a row of panel height for a reader they do not need — and the
 * panel's height is tightest on small screens (#492). The question asked is the
 * input's, not the width's (`hasFinePointer`, not `isNarrowViewport`): a wide
 * tablet has no hover either.
 */
/** @param {{children?: React.ReactNode}} props  more hints to print on the same lines — drawn with or without the legend */
export function CounterLegend({ children = null }) {
  if (hasFinePointer()) return children
  return (
    <div
      data-counter-legend
      aria-label="What the header counters mean"
      style={{
        display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '2px 10px',
        padding: '10px 10px 6px', fontSize: '10px', color: COLOR.textSecondary,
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
      {children}
    </div>
  )
}
