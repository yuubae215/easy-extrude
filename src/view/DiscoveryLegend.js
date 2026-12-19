/**
 * DiscoveryLegend — what the header's discovery counters (`≈ ⚑ ◇`, and `◌`
 * before any requirements exist) stand for (#481).
 *
 * The header prints the counters as glyphs only (compact), so the glyphs need a
 * legend wherever they can be read. There are two readers:
 *
 *   - `DiscoveryCounters` — the button's tooltip (a mouse can hover it)
 *   - `CounterLegend` — a printed row in the requirements panel, which is what
 *     tapping the counters opens. Touch has no hover (PHILOSOPHY #13), so this
 *     row is where a phone user can read the glyphs.
 *
 * Both read this table, so the two legends cannot drift apart (§1.1). The words
 * come from the glossary; this table only pairs each glyph with its term.
 *
 * `◌` (nothing checked yet) is the fourth glyph. Its words are the UNEXAMINED
 * declaration in `context/DiscoverySummary.js` — the same headline and detail
 * the counters' own tooltip and label print — so the template gallery's line
 * reads them from here too (PR #509 review).
 *
 * The panel legend is static: it does not read the counts. Counting stays
 * outside the panel (ADR-105 — `DiscoveryOutsideTheFloor.test.js`).
 */
import { glossary, TERM } from './Glossary.js'
import { discoveryDeclaration, DISCOVERY_KIND } from '../context/DiscoverySummary.js'

/** The three counters, in header order. `key` is the field of `context.discovery`. */
export const DISCOVERY_LEGEND = Object.freeze([
  { key: 'conflicts', glyph: '≈', term: TERM.CONFLICT },
  { key: 'agenda',    glyph: '⚑', term: TERM.AWAITING_DECISION },
  { key: 'unowned',   glyph: '◇', term: TERM.NO_OWNER },
].map(row => Object.freeze({ ...row, label: glossary(row.term).label, explain: glossary(row.term).explain })))

/** The glyph shown instead of the counters while no requirements file is open. */
export const UNEXAMINED_GLYPH = '◌'

/** What `◌` means — the UNEXAMINED declaration's own words, not a second copy. */
export const UNEXAMINED_LEGEND = (() => {
  const decl = discoveryDeclaration({ kind: DISCOVERY_KIND.UNEXAMINED })
  return Object.freeze({ glyph: UNEXAMINED_GLYPH, headline: decl.headline, detail: decl.detail })
})()

/** The tooltip legend: one line per glyph, `≈ conflicts — …`. */
export function legendLines() {
  return DISCOVERY_LEGEND.map(r => `${r.glyph} ${r.label} — ${r.explain}`).join('\n')
}
