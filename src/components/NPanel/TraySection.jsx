import { useRef, useState } from 'react'
import { COLOR } from '../../theme/tokens.js'
import { WORLD_LENGTH_UNIT, panelNumber } from '../../view/PanelNumbers.js'
import { cutAlong, fromAbove, PICTURE, robotAt, sideWords, standsAlong } from '../../view/TrayPicture.js'
import { DIMENSION_WORDS } from '../../domain/hollowBody.js'
import { judgedSizes, notMeasured, PLACES, SHELLS } from '../../domain/trayRecord.js'
import { useIsNarrowViewport } from '../Chrome/ChromePrimitives.jsx'
import { LinkButton } from './ValueRows.jsx'
import { Section } from './npanelShared.jsx'

const note = { color: COLOR.textSecondary, fontSize: '10px', lineHeight: 1.45, margin: '4px 0' }
const SHELL_WORDS = Object.freeze({ outer: 'Outside', inner: 'Inside' })
/** An arrow the way a size goes, in a tray drawn small. */
const WAY = Object.freeze({
  x: 'M5,10H25M8,7L5,10L8,13M22,7L25,10L22,13', y: 'M15,4V16M12,7L15,4L18,7M12,13L15,16L18,13', z: 'M15,3V15M12,6L15,3L18,6M12,12L15,15L18,12',
})
/** Where a finger presses on each side of the tray, and where its stops are drawn. */
const SIDES = /** @type {const} */ ([['y', 'high'], ['x', 'low'], ['x', 'high'], ['y', 'low']])

/** The record with one place of it changed; `null` = taken out. */
function put(record, path, value) {
  const next = structuredClone(record)
  let at = next
  for (const key of path.slice(0, -1)) at = at[key] ??= {}
  if (value === null) delete at[path.at(-1)]; else at[path.at(-1)] = value
  return next
}

/** A number in a circle, as on the sides of a part between the jaws. */
function Numbered({ n, x, y, isAsked = false }) {
  return (
    <g transform={`translate(${x},${y})`}>
      <circle r="8" fill={isAsked ? COLOR.measure : COLOR.surface} stroke={COLOR.measure} strokeWidth="1.5" />
      <text y="4" textAnchor="middle" fontSize="11" fontFamily="monospace" fill={isAsked ? COLOR.surface : COLOR.textPrimary}>{n}</text>
    </g>
  )
}

/** The robot, at the edge of the picture it stands beyond. */
function Robot({ robot, height }) {
  const { x, y } = robotAt(robot, height)
  return (
    <g data-tray-robot="" transform={`translate(${x},${y})`}>
      <circle cy="-4" r="7" fill={COLOR.textSecondary} />
      <path d={`M0,-4L${-robot.x * 11},${-4 + robot.y * 11}`} stroke={COLOR.textPrimary} strokeWidth="4" strokeLinecap="round" />
      <text y="13" textAnchor="middle" fontSize="10" fill={COLOR.textPrimary}>robot</text>
    </g>
  )
}

/** A picture with places to press on it: each is a button over it, in the picture's own px. */
function Picture({ height, places, children }) {
  return (
    <div style={{ position: 'relative', width: '100%', maxWidth: '260px', margin: '4px auto' }}>
      <svg viewBox={`0 0 ${PICTURE.width} ${height}`} style={{ display: 'block', width: '100%' }} aria-hidden="true">{children}</svg>
      {places.map(({ key, x, y, w, h, ...button }) => (
        <button key={key} type="button" {...button} style={{ position: 'absolute', left: `${x / PICTURE.width * 100}%`, top: `${y / height * 100}%`, width: `${w / PICTURE.width * 100}%`, height: `${h / height * 100}%`, background: 'transparent', border: 'none', padding: 0, cursor: 'pointer' }} />
      ))}
    </div>
  )
}

/** The tray seen from above, its walls and its bend. */
const Above = ({ drawn }) => <path d={`${drawn.outlines.outer}${drawn.outlines.inner}`} fillRule="evenodd" fill={COLOR.surfaceRaised} stroke={COLOR.textSecondary} strokeWidth="1.5" />

/** The three places one size is measured at. Pressing one goes to its field. */
function SizePicture({ record, robot, look, onPlace }) {
  const { shell, axis, place: asked } = look, above = axis !== 'z', drawn = above ? fromAbove(record, robot && standsAlong(robot) === 'y' ? PICTURE.edge : 14) : cutAlong(record), lines = drawn.lines(shell, axis), { height } = drawn
  const across = axis === 'x'
  const places = lines.map(({ place }, i) => ({
    key: place, 'data-tray-place': place, 'aria-label': `Place ${i + 1}`, onClick: () => onPlace(place),
    // The lowest of the lines across stands at the bottom of the picture.
    ...(across ? { x: 0, y: (2 - i) * height / 3, w: PICTURE.width, h: height / 3 } : { x: i * PICTURE.width / 3, y: 0, w: PICTURE.width / 3, h: height }),
  }))
  return (
    <Picture height={height} places={places}>
      {above ? <><Above drawn={drawn} />{robot && <Robot robot={robot} height={height} />}</> : <>
        <path d={`M6,${drawn.ground}H${PICTURE.width - 6}`} stroke={COLOR.textSecondary} strokeWidth="1.5" />
        <path d={drawn.outline} fill={COLOR.surfaceRaised} stroke={COLOR.textSecondary} strokeWidth="1.5" />
      </>}
      {lines.map(({ place, from, to }, i) => {
        const long = Math.hypot(to.x - from.x, to.y - from.y) || 1, x = (to.y - from.y) / long * 5, y = (to.x - from.x) / long * 5
        return (
          <g key={place}>
            <path d={`M${from.x},${from.y}L${to.x},${to.y}M${from.x - x},${from.y - y}l${2 * x},${2 * y}M${to.x - x},${to.y - y}l${2 * x},${2 * y}`} stroke={COLOR.measure} strokeWidth={place === asked ? 3.5 : 2} fill="none" />
            <Numbered n={i + 1} x={(from.x + to.x) / 2} y={(from.y + to.y) / 2} isAsked={place === asked} />
          </g>
        )
      })}
    </Picture>
  )
}

/** The sides it is pushed against, pressed on the picture: two points at a long side, one at a short one, three under it. */
function StopsPicture({ record, robot, onChange }) {
  const drawn = fromAbove(record), { height, tray: t } = drawn, words = sideWords(robot), cx = t.x + t.width / 2, cy = t.y + t.height / 2, far = t.width * 0.34, { edge } = PICTURE
  const { x: sx, y: sy } = record.stops ?? {}, deep = (sy === 'high' ? -1 : 1) * t.height * 0.2
  /** @param {'x'|'y'} axis @param {'low'|'high'} side */
  const points = (axis, side) => (axis === 'y' ? [-far, far].map(dx => ({ x: cx + dx, y: side === 'high' ? t.y : t.y + t.height })) : [{ x: side === 'high' ? t.x + t.width : t.x, y: cy }])
  const places = SIDES.map(([axis, side]) => {
    const on = record.stops?.[axis] === side
    return {
      key: axis + side, 'data-stop': `${axis}:${side}`, 'aria-label': `Pushed against ${words[axis][side]}`, 'aria-pressed': on, onClick: () => onChange(put(record, ['stops', axis], on ? null : side)),
      ...(axis === 'y' ? { x: t.x, y: side === 'high' ? 0 : t.y + t.height - 4, w: t.width, h: edge + 4 } : { x: side === 'high' ? t.x + t.width - 4 : 0, y: t.y + 4, w: t.x + 4, h: t.height - 8 }),
    }
  })
  return (
    <Picture height={height} places={places}>
      <Above drawn={drawn} />
      {robot && <Robot robot={robot} height={height} />}
      {SIDES.flatMap(([axis, side]) => {
        const on = record.stops?.[axis] === side, out = side === 'high' ? 1 : -1, tone = on ? COLOR.measure : COLOR.textSecondary
        return points(axis, side).map(({ x, y }, i) => {
          const [dx, dy] = axis === 'x' ? [out, 0] : [0, -out]
          // A stop: a block that stands at the side, with the point it touches at.
          return (
            <g key={axis + side + i} transform={`translate(${x + dx * 6},${y + dy * 6})`}>
              <rect x={axis === 'x' ? -4 : -9} y={axis === 'x' ? -9 : -4} width={axis === 'x' ? 8 : 18} height={axis === 'x' ? 18 : 8} rx="2" fill={on ? tone : 'none'} stroke={tone} strokeWidth="1.5" strokeDasharray={on ? undefined : '3 2'} />
            </g>
          )
        })
      })}
      {(sx || sy) && [[-far * 0.8, deep], [far * 0.8, deep], [0, -deep]].map(([dx, dy]) => <circle key={`${dx},${dy}`} cx={cx + dx} cy={cy + dy} r="4" fill="none" stroke={COLOR.measure} strokeWidth="2" />)}
    </Picture>
  )
}

/** What holds the tray, in words. @param {{x?: 'low'|'high', y?: 'low'|'high'}|undefined} stops @param {ReturnType<typeof sideWords>} words */
function heldWords(stops, words) {
  const at = [stops?.y && `${words.y[stops.y]} (2 points)`, stops?.x && `${words.x[stops.x]} (1 point)`].filter(Boolean)
  return at.length ? `Held at ${at.join(' and ')}, and at 3 points under it (rings). When a size changes, these stay and its middle moves.`
    : 'Press the sides it is pushed against. While there are none, its middle stays when a size changes.'
}

/**
 * A tray as its drawing has it, as it was measured, and the sides it is pushed against (ADR-271): chosen
 * on a picture of it, with the robot where it stands, so that no name of an axis has to be known.
 * @param {{record: import('../../domain/trayRecord.js').TrayRecord, refusal: string|null, robot: {x: number, y: number}|null, isMeasured: boolean, onChange: (record: object) => void, onLook: (at: object|null) => void}} props
 */
export function TraySection({ record, refusal, robot, isMeasured, onChange, onLook }) {
  const [asked, setAsked] = useState(false), narrow = useIsNarrowViewport(), fields = useRef(/** @type {HTMLDivElement|null} */ (null))
  const [look, setLook] = useState(/** @type {{shell: 'outer'|'inner', axis: 'x'|'y'|'z', place?: 'low'|'middle'|'high'}} */ ({ shell: 'outer', axis: 'x' }))
  const lookAt = at => { setLook(at); onLook(at) }
  if (!asked && !isMeasured) return <Section title="Real tray">{refusal ? <div style={note}>{refusal}</div> : <LinkButton data-measure-tray="" onClick={() => { setAsked(true); onLook(look) }}>Enter measured sizes and stops</LinkButton>}</Section>
  const { shell, axis } = look, left = notMeasured(record), high = narrow ? '40px' : '26px'
  const measured = record.measured?.[shell]?.[axis] ?? {}, drawing = record.drawing[shell][axis], judged = judgedSizes(record)[shell][axis], anyMeasured = Object.keys(measured).length > 0
  const choice = on => ({ flex: 1, minWidth: 0, minHeight: high, background: on ? COLOR.surfaceRaised : 'transparent', border: `1px solid ${on ? COLOR.measure : COLOR.border}`, borderRadius: '4px', color: COLOR.textPrimary, fontSize: '11px', cursor: 'pointer', padding: '2px' })
  const row = (place, label, value, said) => {
    const path = place ? ['measured', shell, axis, place] : ['drawing', shell, axis]
    return (
      <label key={path.join()} style={{ display: 'grid', gridTemplateColumns: '46px minmax(0, 1fr) 46px', alignItems: 'center', gap: '6px', marginTop: '4px', fontSize: '10px', color: COLOR.textSecondary }}>
        {label}
        <input key={value ?? ''} data-tray={path.join('.')} aria-label={place ? `Measured at place ${PLACES.indexOf(place) + 1}` : 'In the drawing'} type="number" inputMode="decimal" min="0" step="any" defaultValue={value === null ? '' : panelNumber(value)} placeholder="—"
          onFocus={() => lookAt(place ? { shell, axis, place } : { shell, axis })}
          onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); e.stopPropagation() }}
          onBlur={e => {
            const text = e.target.value.trim(), typed = Number(text)
            if (text === '' && place) { if (value !== null) onChange(put(record, path, null)) }
            else if (text !== '' && Number.isFinite(typed) && typed !== Number(value === null ? NaN : panelNumber(value))) onChange(put(record, path, typed))
            e.target.value = value === null ? '' : panelNumber(value)
          }}
          style={{ width: '100%', boxSizing: 'border-box', minHeight: high, background: COLOR.surfaceRaised, border: `1px solid ${place && place === look.place ? COLOR.measure : COLOR.border}`, borderRadius: '3px', padding: '2px 4px', color: COLOR.textPrimary, fontSize: '12px', fontFamily: 'monospace' }} />
        <span data-tray-said={place ?? 'drawing'} style={{ lineHeight: 1.3 }}>{said}</span>
      </label>
    )
  }
  const used = <b style={{ color: COLOR.measure }}>used</b>
  return (
    <>
      <Section title="Measured sizes" unit={WORLD_LENGTH_UNIT}>
        <div role="group" aria-label="Outside or inside" style={{ display: 'flex', gap: '4px' }}>
          {SHELLS.map(s => <button key={s} type="button" data-tray-shell={s} aria-pressed={s === shell} onClick={() => lookAt({ shell: s, axis })} style={choice(s === shell)}>{SHELL_WORDS[s]}</button>)}
        </div>
        <div role="group" aria-label="Which size" style={{ display: 'flex', gap: '4px', marginTop: '4px' }}>
          {DIMENSION_WORDS.map(({ word, axis: a }) => {
            const on = a === axis
            return (
              <button key={a} type="button" data-tray-axis={a} aria-pressed={on} onClick={() => lookAt({ shell, axis: a })} style={choice(on)}>
                <svg viewBox="0 0 30 20" width="30" height="20" aria-hidden="true" style={{ display: 'block', margin: '0 auto' }}>
                  <path d={a === 'z' ? 'M1,2V18H29V2' : 'M1,1H29V19H1Z'} fill="none" stroke={COLOR.textSecondary} />
                  <path d={WAY[a]} fill="none" stroke={COLOR.measure} strokeWidth="1.5" />
                </svg>
                {word} <span aria-label={`${PLACES.filter(p => record.measured?.[shell]?.[a]?.[p]).length} of 3 measured`}>{PLACES.map(p => (record.measured?.[shell]?.[a]?.[p] ? '●' : '○')).join('')}</span>
              </button>
            )
          })}
        </div>
        <SizePicture record={record} robot={robot} look={look} onPlace={place => { lookAt({ shell, axis, place }); fields.current?.querySelector(`[data-tray$=".${place}"]`)?.focus() }} />
        <div ref={fields}>
          {row(null, 'Drawing', drawing, anyMeasured ? '' : used)}
          {PLACES.map((p, i) => {
            const value = measured[p] ?? null, off = value === null ? 0 : value - drawing
            return row(p, <svg viewBox="-10 -10 20 20" width="22" height="22" role="img" aria-label={`Place ${i + 1}`} style={{ justifySelf: 'center' }}><Numbered n={i + 1} x={0} y={0} isAsked={p === look.place} /></svg>, value,
              value === null ? '' : <>{off === 0 ? '±0' : `${off > 0 ? '+' : '−'}${panelNumber(Math.abs(off))}`}{value === judged && <><br />{used}</>}</>)
          })}
        </div>
        <div style={note}>{axis === 'z' ? 'Cut along its length' : 'Seen from above'}; walls and bend are drawn larger than they are. The checks use the {shell === 'outer' ? 'largest' : 'smallest'} of the three.{axis === 'z' && shell === 'inner' ? ' It is from the rim down to the bottom.' : ''}</div>
        {left.length > 0 && <div data-not-measured style={note}>Not measured: {left.join(', ')}.</div>}
      </Section>
      <Section title="Pushed against">
        <StopsPicture record={record} robot={robot} onChange={next => { onLook(null); onChange(next) }} />
        <div data-held style={note}>{heldWords(record.stops, sideWords(robot))}</div>
      </Section>
    </>
  )
}
