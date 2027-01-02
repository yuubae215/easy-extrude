import { useCallback, useState } from 'react'
import { useUIStore } from '../../store/uiStore.js'
import { COLOR } from '../../theme/tokens.js'
import { DISCOVERY_KIND, discoveryDeclaration } from '../../context/DiscoverySummary.js'
import { useReducedMotion } from '../Feedback/FeedbackPrimitives.jsx'
import { tierAMotion } from '../../view/ChromeMath.js'
import { useHoverPress } from './ChromePrimitives.jsx'
import { OPEN_ITEMS_LABEL, UNEXAMINED_GLYPH, openItems, shownCount } from '../../view/OpenItems.js'
import { MenuRow, MenuSurface, useDropdown } from '../Header/HeaderMenus.jsx'

/**
 * DiscoveryCounters — the discovery aggregate, **outside the floor** (ADR-105 D1).
 *
 * ## Why this component exists at all
 *
 * `agendaCounters()` has been correct since ADR-104 D4. Its only renderer used to
 * be `AgendaPanel`, which lives inside `ContextLayer`, which begins with
 * `if (!ctx.active) return null`. The counter that tells you whether you need to
 * enter the floor did not exist unless you had already entered it — the circular
 * dependency `02-grouping-criteria.md` named, in code.
 *
 * So the aggregate moved out here, and this renderer **must not read `ctx.active`**
 * (the census `DiscoveryOutsideTheFloor.test.js` fails if it ever does). The axis
 * it reads is whether a document was adopted, which arrives already decided in the
 * union's `kind` — this component does not re-derive it.
 *
 * ## The three zeroes (ADR-105 D2)
 *
 * `unexamined` is a first-class branch, not `0 0 0`. Showing three zeroes before a
 * document exists would promote a lie to a permanent screen position. Unexamined is
 * **not a failure** — it is the normal state at boot (ADR-089's home screen is
 * document-less by design) — so it is drawn in the quiet role, never in caution.
 *
 * Both branches name their exit (PHILOSOPHY #11): unexamined opens the template
 * gallery (adopt a document), counted opens the list of what is open, and each line of it opens
 * the requirements panel where that is resolved (ADR-272).
 */

export function DiscoveryCounters() {
  // The guided story shows its own document's counts; “Not checked yet” beside them is false (#611).
  const story = useUIStore(s => s.demo.active)
  const discovery = useUIStore(s => s.context.discovery)
  const callbacks = useUIStore(s => s.callbacks)
  const reduced   = useReducedMotion()
  const { hovered, pressed, handlers } = useHoverPress()
  const [open, setOpen] = useState(false)
  const close = useCallback(() => setOpen(false), [])
  const { btnRef, surfaceRef, pos, toggle } = useDropdown({
    open, onToggle: () => setOpen(o => !o), onOutsideClick: close,
  })

  // Throws on an undeclared kind — a new branch cannot reach the screen without a
  // declaration next to the others (PHILOSOPHY #31 / the EXPLICIT_DEFAULTS rule).
  const decl = discoveryDeclaration(discovery)
  const found = discovery.kind === DISCOVERY_KIND.UNEXAMINED ? null : openItems(discovery)

  if (story) return null

  return (
    <>
      <button
        ref={btnRef}
        onClick={found ? toggle : () => callbacks.onOpenTemplateGallery?.()}
        title={`${found ? '' : `${decl.headline} — `}${decl.detail}\n\n→ ${decl.exit}`}
        aria-label={found ? `${OPEN_ITEMS_LABEL} ${found.total} — show what they are` : `${decl.headline} — new project from a requirements template`}
        aria-expanded={found ? open : undefined}
        {...handlers}
        style={{
          display:       'flex',
          alignItems:    'center',
          gap:           '4px',
          padding:       '3px 4px',
          background:    hovered ? 'rgba(255,255,255,0.07)' : 'transparent',
          border:        `1px solid ${open ? COLOR.infoTone : hovered ? COLOR.surfaceRaised : COLOR.border}`,
          borderRadius:  '5px',
          cursor:        'pointer',
          fontSize:      '10px',
          fontFamily:    'system-ui, -apple-system, sans-serif',
          lineHeight:    '1',
          // The count never shrinks; the sentence of the unexamined branch may.
          flexShrink:    found ? '0' : '1',
          minWidth:      0,
          whiteSpace:    'nowrap',
          color:         COLOR.textSecondary,
          pointerEvents: 'auto',
          ...tierAMotion({ hovered, pressed, reduced }),
        }}
      >
        {found ? (
          <>
            {`${OPEN_ITEMS_LABEL} `}
            {/* 0 is printed. A counter that disappears at zero cannot be told
                apart from a counter nobody wired up (PHILOSOPHY #31). */}
            <strong style={{ color: found.total > 0 ? COLOR.textPrimary : COLOR.textSecondary }}>{shownCount(found.total)}</strong>
          </>
        ) : (
          // The honest word, not a number. "Not measured yet" and "measured, found
          // nothing" have different next moves, so they must not look alike.
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
            <span style={{ marginRight: '3px' }}>{UNEXAMINED_GLYPH}</span>
            {decl.headline}
          </span>
        )}
      </button>
      {open && found && (
        <MenuSurface pos={pos} surfaceRef={surfaceRef}>
          <div data-open-items>
            {found.rows.map((r, i) => (
              <MenuRow key={r.key} index={i} label={r.label} hint={r.hint} enabled={r.count > 0} trailing={r.count > 0 ? '▸' : null}
                       onSelect={() => { close(); callbacks.onOpenRequirementsTab?.(r.tab) }} />
            ))}
          </div>
        </MenuSurface>
      )}
    </>
  )
}
