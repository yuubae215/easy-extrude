import { useEffect } from 'react'
import { useUIStore } from '../../store/uiStore.js'
import { kpiAt } from '../../context/AdmissiblePromotion.js'
import { rangePictures } from '../../view/RangePictureMath.js'
import { kpiWords, rangeWords, valueWords } from '../../view/RangeWords.js'
import { WORLD_LENGTH_UNIT } from '../../view/PanelNumbers.js'
import { KpiName, KpiShownWords } from './KpiShown.jsx'
import { COLOR } from '../../theme/tokens.js'

/**
 * RangePicture — the ranges in a conflict on one scale, with the value being
 * decided marked across them (#483). It answers, while the value is typed,
 * whom the value leaves outside (ADR-199 D3) and what it does to their KPI.
 *
 * Every row also says in words what its colour says: a colour alone is lost to
 * some readers. Presentation only — positions and verdicts come from
 * `rangePictures`, the KPI from `kpiAt`.
 */

const text = { fontSize: '10px', lineHeight: 1.4 }
const pct = (t) => `${t * 100}%`

/** `inside` → the bar's colour and the word beside the range. */
const verdictOf = (inside) =>
  inside === null ? { tone: COLOR.entityDefault, word: '' }
  : inside        ? { tone: COLOR.factTone,      word: '✓ inside' }
  :                 { tone: COLOR.cautionTone,   word: '✕ outside' }

/** Where a value past the ends of the scale stands: at the edge, pointing on. */
const BEYOND = { low: '◂ ', high: ' ▸' }

function Picture({ picture, conflict, requirements, given, unit }) {
  const { axis, ends, mark, bars } = picture
  // A region's axes are world axes, so they read in mm unless a unit is declared.
  const shownUnit = unit ?? (axis === null ? undefined : WORLD_LENGTH_UNIT)
  return (
    <div data-range-picture={axis ?? ''} style={{ marginTop: '6px' }}>
      <div style={{ ...text, position: 'relative', height: '1.5em', color: COLOR.measure }}>
        {axis && <span style={{ color: COLOR.textSecondary }}>{axis}</span>}
        {mark && (
          <span data-range-mark style={{
            position: 'absolute', left: pct(mark.at), whiteSpace: 'nowrap',
            // The label leans inward near an edge so it is never cut off.
            transform: `translateX(-${mark.at * 100}%)`,
          }}>
            {mark.beyond === 'low' && BEYOND.low}{valueWords(mark.value, shownUnit)}{mark.beyond === 'high' && BEYOND.high}
          </span>
        )}
      </div>
      {bars.map(bar => {
        const requirement = requirements.find(r => r.ref === bar.requirement)
        const set = conflict.admissibleSets[bar.requirement]
        const { tone, word } = verdictOf(bar.inside)
        const kpi = axis === null && mark ? kpiAt(requirement, mark.value, given) : null
        return (
          <div key={bar.requirement} data-range-of={bar.requirement} data-inside={bar.inside ?? undefined} style={{ marginBottom: '6px' }}>
            <div style={{ ...text, color: COLOR.textPrimary }}>
              {requirement?.by ?? '—'}{' '}
              <span style={{ color: COLOR.textSecondary }}>{rangeWords(axis === null ? set : set[axis], shownUnit)}</span>
              {word && <span style={{ color: tone }}> {word}</span>}
            </div>
            <div style={{ position: 'relative', height: '8px', marginTop: '2px', background: COLOR.surfaceSunken, borderRadius: '4px' }}>
              <div style={{ position: 'absolute', top: 0, bottom: 0, left: pct(bar.from), width: pct(bar.to - bar.from), background: tone, opacity: 0.75, borderRadius: '4px' }} />
              {mark && <div style={{ position: 'absolute', top: '-3px', bottom: '-3px', left: `calc(${pct(mark.at)} - 1px)`, width: '2px', background: COLOR.measure }} />}
            </div>
            {/* Before a number the name keeps the place the sentence takes. A region has one row per axis, its KPI one name. */}
            {requirement?.kpi && picture.first && (
              <KpiName requirementRef={requirement.ref} style={{ ...text, color: kpi === null ? COLOR.textPrimary : tone }}>
                {kpi === null ? requirement.kpi.name : <span data-kpi-at-value>{kpiWords(requirement, kpi)}</span>}
              </KpiName>
            )}
            {picture.first && <div style={{ ...text, color: COLOR.textSecondary }}><KpiShownWords requirementRef={bar.requirement} /></div>}
          </div>
        )
      })}
      <div style={{ ...text, position: 'relative', height: '1.4em', color: COLOR.textSecondary }}>
        {ends.map(end => (
          <span key={end.value} style={{ position: 'absolute', left: pct(end.at), transform: 'translateX(-50%)' }}>{valueWords(end.value)}</span>
        ))}
      </div>
    </div>
  )
}

/**
 * @param {{conflict: object, value: any, requirements: object[], given: object[], unit?: string}} props
 *   `value` — the proposed or typed value; null / NaN while there is none.
 */
export function RangePicture({ conflict, value, requirements, given, unit }) {
  // The picture leaves the 3D view with the names that show it (ADR-226).
  const showKpi = useUIStore(s => s.callbacks.onShowKpi)
  useEffect(() => () => showKpi?.(null), [showKpi])
  return (
    <div data-range-pictures>
      {rangePictures(conflict.admissibleSets, value).map((p, i) => (
        <Picture key={p.axis ?? ''} picture={{ ...p, first: i === 0 }} conflict={conflict} requirements={requirements} given={given} unit={unit} />
      ))}
    </div>
  )
}
