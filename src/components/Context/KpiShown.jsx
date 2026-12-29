import { useUIStore } from '../../store/uiStore.js'
import { COLOR } from '../../theme/tokens.js'
import { useIsNarrowViewport } from '../Chrome/ChromePrimitives.jsx'

/**
 * A KPI's name that shows what it counts in the 3D view, and the words that go with the picture
 * (ADR-226). Presentation only: what is shown is `KpiPictureController`'s.
 */

const underlined = { textDecoration: 'underline dotted', textUnderlineOffset: '3px' }

/** The name (or a sentence that begins with it) as a button of the requirements panel. */
export function KpiName({ requirementRef, children, style }) {
  const on = useUIStore(s => s.context.kpiShown?.ref === requirementRef)
  const show = useUIStore(s => s.callbacks.onShowKpi)
  const narrow = useIsNarrowViewport()
  return (
    <button type="button" data-kpi-name={requirementRef} aria-pressed={on} title={on ? 'Take the picture off the 3D view' : 'Show what this KPI counts in the 3D view'}
      onClick={() => show?.(requirementRef)}
      style={{ display: 'block', minHeight: narrow ? '44px' : '20px', padding: '0 4px', margin: '0 -4px', border: 'none', borderRadius: '3px', background: on ? COLOR.surfaceRaised : 'transparent', font: 'inherit', textAlign: 'left', cursor: 'pointer', ...underlined, ...style }}>{children}</button>
  )
}

/** What the picture of this requirement cannot say by itself, with the things it points at by name; pressed, a name shows which one it is. */
export function KpiShownWords({ requirementRef }) {
  const shown = useUIStore(s => s.context.kpiShown)
  const showThing = useUIStore(s => s.callbacks.onShowTried)
  if (shown?.ref !== requirementRef || shown.says === '') return null
  return (
    <span data-kpi-says={shown.kind}>
      {shown.says}
      {shown.things.map((t, i) => (
        <span key={t.ref}>{i > 0 && ', '}
          <button type="button" data-show-tried={t.ref} title={`Show ${t.name} in 3D`} onClick={() => showThing?.(t.ref)}
            style={{ padding: '3px 2px', margin: '-3px 0', border: 'none', background: 'transparent', color: COLOR.textPrimary, font: 'inherit', cursor: 'pointer', ...underlined }}>{t.name}</button>
        </span>
      ))}
      {shown.things.length > 0 && '.'}
    </span>
  )
}
