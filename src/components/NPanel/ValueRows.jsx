import { useState } from 'react'
import { useUIStore } from '../../store/uiStore.js'
import { COLOR } from '../../theme/tokens.js'
import { AXES } from '../../context/PositionValue.js'
import { NUMBER_UNIT, zeroFor } from '../../context/NumberValue.js'
import { STAYS } from '../../context/SizeValue.js'
import { DIMENSION_WORDS } from '../../domain/hollowBody.js'
import { useIsNarrowViewport } from '../Chrome/ChromePrimitives.jsx'
import { TryTogetherButton } from '../Context/ManyBar.jsx'
import { ChoiceSelect } from './ChoiceSelect.jsx'
import { NumRow, EditRow, AXIS_COLORS } from './npanelShared.jsx'

const NEW = ''
const field = { width: '100%', boxSizing: 'border-box', background: COLOR.surfaceRaised, border: `1px solid ${COLOR.border}`, borderRadius: '3px', padding: '4px 6px', color: COLOR.textPrimary, fontSize: '12px', fontFamily: 'monospace', outline: 'none' }
const note = { color: COLOR.textSecondary, fontSize: '10px', lineHeight: 1.45, margin: '4px 0' }
const shown = (/** @type {number} */ x) => Math.round(x * 1000) / 1000
const UNIT_WORD = Object.freeze({ [NUMBER_UNIT.LENGTH]: ' mm', [NUMBER_UNIT.ANGLE]: '°', [NUMBER_UNIT.PIXELS]: ' px', [NUMBER_UNIT.TIMES]: ' times' })

const upper = (/** @type {string} */ axis) => axis.toUpperCase()
const sizeWord = (/** @type {string} */ axis) => DIMENSION_WORDS.find(d => d.axis === axis).word

/**
 * The three numbers of a position. One that a value decides says which, and is moved by it only
 * (ADR-238); the others are typed, or shown where nobody can type them.
 * @param {{position: {x: number, y: number, z: number}, values: object|null, onChange: ((axis: string, v: number) => void)|null}} props
 */
export function PositionRows({ position, values, onChange }) {
  return (
    <>
      {AXES.map(axis => {
        const read = values?.read.find(r => r.axis === axis), row = { axis: upper(axis), color: AXIS_COLORS[upper(axis)], value: position[axis] }
        if (!read) return onChange ? <EditRow key={axis} {...row} onChange={v => onChange(axis, v)} /> : <NumRow key={axis} {...row} />
        return (
          <Decided key={axis} what="position" which={axis} values={values} row={row} fixed={read.bySize}>
            {read.bySize ? `follows its size, ${read.says}` : `decided by ${read.says}`}
          </Decided>
        )
      })}
      {values && !values.mounted && (
        <DecideOneOf key={values.id} what="position" values={values} open="Make one of these a value to decide" question="Which number is to be decided?" word={upper} unit={NUMBER_UNIT.LENGTH}
          zero={{ label: axis => `The value is 0 where ${upper(axis)} is (mm)`, start: zeroFor, zeroAt: typed => typed }} />
      )}
      {values?.box && <BoxAsk box={values.box} id={values.id} />}
      {values?.read.length > 0 && <TryTogetherButton />}
    </>
  )
}

/** Draw where the thing may stand (ADR-270), or why that cannot be. @param {{box: {on: string, drawn: boolean, refusal: string|null}, id: string}} props */
function BoxAsk({ box, id }) {
  const callbacks = useUIStore(s => s.callbacks)
  return box.refusal ? <div data-box-refusal style={note}>No range can be drawn: {box.refusal}</div>
    : <div><LinkButton data-draw-box onClick={() => callbacks.onDrawBox?.(id)}>{box.drawn ? `Draw again where it may stand on ${box.on}` : `Draw where it may stand on ${box.on}`}</LinkButton></div>
}

/** The size of a body, by the words for it (ADR-155 D4), and which of the three a value decides (ADR-240). A sketch has two. Others are typed where `onChange` is there. @param {{size: object, values: object|null, onChange: ((axis: string, v: number) => void)|null}} props */
export function SizeRows({ size, values, onChange }) {
  return (
    <>
      {DIMENSION_WORDS.filter(({ axis }) => axis in size).map(({ word, axis }) => {
        const read = values?.read.find(r => r.axis === axis), row = { axis: word, color: AXIS_COLORS[upper(axis)], value: size[axis] }
        return read ? <Decided key={axis} what="size" which={axis} values={values} row={row}>decided by {read.says}</Decided>
          : onChange ? <EditRow key={axis} {...row} onChange={v => onChange(axis, v)} /> : <NumRow key={axis} {...row} />
      })}
      {values && (
        <DecideOneOf key={values.id} what="size" values={values} open="Make one of these a value to decide" question="Which size is to be decided?" word={sizeWord} unit={NUMBER_UNIT.LENGTH} stays={!values.atJoint} />
      )}
      {values?.read.length > 0 && <TryTogetherButton />}
    </>
  )
}

/** How far a value turns a thing about its own axes (ADR-241), and the way to have one do so. @param {{values: object|null}} props */
export function TurnRows({ values }) {
  if (!values) return null
  return (
    <>
      {values.read.map(({ index, axis, says, degrees }) => (
        <Decided key={index} what="turn" which={index} values={values}>
          turned about its own {upper(axis)} by {says}{degrees === null ? '' : `, ${shown(degrees)}° now`}
        </Decided>
      ))}
      {!values.mounted && (
        <DecideOneOf key={values.id} what="turn" values={values} again open="Make the way it faces a value to decide" question="Turned about which of its own axes?" word={upper} unit={NUMBER_UNIT.ANGLE}
          zero={{ label: () => 'As it stands now, the value is (°)', start: (_now, decided) => decided ?? 0, zeroAt: typed => 0 - typed }} />
      )}
      {values.read.length > 0 && <TryTogetherButton />}
    </>
  )
}

/** A number a value decides: what it reads, and the way out. */
function Decided({ what, which, values, row = null, fixed = false, children }) {
  const callbacks = useUIStore(s => s.callbacks)
  return (
    <div data-decided={`${what}:${which}`}>
      {row && <NumRow {...row} />}
      <div style={{ ...note, margin: row ? '0 0 4px 22px' : note.margin, overflowWrap: 'anywhere' }}>
        {children}{' '}
        {!values.mounted && !fixed && <LinkButton onClick={() => callbacks.onLetGoNumber?.(values.id, what, which)}>Let go</LinkButton>}
      </div>
    </div>
  )
}

export function LinkButton({ onClick, children, ...more }) {
  const narrow = useIsNarrowViewport()
  return <button type="button" onClick={onClick} {...more} style={{ background: 'none', border: 'none', padding: narrow ? '8px 0' : 0, color: COLOR.textPrimary, fontSize: '11px', textDecoration: 'underline dotted', cursor: 'pointer', textAlign: 'left' }}>{children}</button>
}

const choice = (/** @type {boolean} */ on) => ({ flex: 1, minHeight: '32px', background: on ? COLOR.surfaceRaised : 'transparent', border: `1px solid ${on ? COLOR.textPrimary : COLOR.border}`, borderRadius: '4px', color: COLOR.textPrimary, cursor: 'pointer' })
const STAY_WORDS = Object.freeze({
  x: Object.freeze({ [STAYS.LOW]: '−X side', [STAYS.MIDDLE]: 'middle', [STAYS.HIGH]: '+X side' }),
  y: Object.freeze({ [STAYS.LOW]: '−Y side', [STAYS.MIDDLE]: 'middle', [STAYS.HIGH]: '+Y side' }),
  z: Object.freeze({ [STAYS.LOW]: 'bottom', [STAYS.MIDDLE]: 'middle', [STAYS.HIGH]: 'top' }),
})

/** Which of three numbers, and the value it is to read. `again` — one that reads a value can read another too. */
function DecideOneOf({ what, values, open, question, word, unit, zero = null, stays = false, again = false }) {
  const callbacks = useUIStore(s => s.callbacks)
  const free = again ? AXES : AXES.filter(a => !values.read.some(r => r.axis === a && !r.bySize))
  const [axis, setAxis] = useState(null), [side, setSide] = useState(null), [asked, setAsked] = useState(false)
  if (free.length === 0) return null
  if (!asked) return <LinkButton data-decide={what} onClick={() => { setAsked(true); setAxis(null) }}>{open}</LinkButton>
  // A thing stands on something: its bottom stays. To the sides nothing says which.
  const staying = side ?? (axis === 'z' ? STAYS.LOW : STAYS.MIDDLE), more = stays ? { stays: staying } : what === 'size' ? { stays: STAYS.MIDDLE } : {}
  return (
    <div data-decide-form="" style={{ borderTop: `1px solid ${COLOR.border}`, marginTop: '6px', paddingTop: '4px' }}>
      <div style={note}>{question}</div>
      <div style={{ display: 'flex', gap: '6px' }}>
        {free.map(a => (
          <button key={a} type="button" aria-pressed={axis === a} onClick={() => { setAxis(a); setSide(null) }}
            style={{ ...choice(axis === a), color: AXIS_COLORS[upper(a)], fontWeight: 'bold' }}>{word(a)}</button>
        ))}
      </div>
      {axis && stays && (
        <>
          <div style={note}>What stays where it is?</div>
          <div style={{ display: 'flex', gap: '6px' }}>
            {Object.entries(STAY_WORDS[axis]).map(([key, label]) => <button key={key} type="button" data-stays={key} aria-pressed={staying === key} onClick={() => setSide(key)} style={{ ...choice(staying === key), fontSize: '11px' }}>{label}</button>)}
          </div>
        </>
      )}
      {axis && what === 'size' && !stays && <div style={note}>It stays where it is fastened.</div>}
      <ValueForm key={axis} ready={axis !== null} now={axis ? values.now[axis] : null} unit={unit} name={axis ? values.names[axis] : ''} values={values.values} zero={zero && axis ? { ...zero, label: zero.label(axis) } : null}
        refusal={link => values.refusal(axis, { ...link, ...more })}
        onDecide={link => { setAsked(false); callbacks.onDecideNumber?.(values.id, what, axis, { ...link, ...more }) }} onCancel={() => setAsked(false)}>
        {values.along.length > 0 && <div style={note}>{values.along.join(', ')} {values.along.length === 1 ? 'is' : 'are'} fastened to it and {values.along.length === 1 ? 'goes' : 'go'} along.</div>}
      </ValueForm>
    </div>
  )
}

/** A number a check asks with, tied to a value (ADR-240). @param {{checkRef: string, field: string, label: string}} props */
export function DecideCheckNumber({ checkRef, field: key, label }) {
  const callbacks = useUIStore(s => s.callbacks)
  const [asked, setAsked] = useState(null)
  if (!asked) return <LinkButton data-decide={key} onClick={() => setAsked(callbacks.onAskCheckNumber?.(checkRef, key))}>Make it a value to decide</LinkButton>
  return (
    <div data-decide-form="" style={{ margin: '4px 0' }}>
      <ValueForm ready now={asked.now} unit={asked.unit} name={asked.name} values={asked.values} refusal={asked.refusal} onCancel={() => setAsked(null)}
        onDecide={link => { setAsked(null); callbacks.onDecideCheckNumber?.(checkRef, key, { ...link, ...(link.isNew ? { description: asked.description(label) } : {}) }) }}>
        {asked.same > 0 && <div style={note}>{asked.same === 1 ? '1 more check' : `${asked.same} more checks`} of this part {asked.same === 1 ? 'asks' : 'ask'} with the same number, and will read the value too.</div>}
      </ValueForm>
    </div>
  )
}

const numberIn = (/** @type {string} */ text) => (text.trim() === '' ? NaN : Number(text))

/**
 * The value a number is to read: a new one with its range, or one the document has. Nothing is
 * filled in but the name. `zero` asks where the value is counted from, where that is a question.
 */
function ValueForm({ ready, now, unit, name: offered, values, zero = null, refusal: refuse, onDecide, onCancel, children }) {
  const [form, setForm] = useState({ variable: NEW, name: null, from: '', to: '', zero: null }), set = (/** @type {object} */ more) => setForm({ ...form, ...more })
  const known = values.find(v => v.ref === form.variable) ?? null
  const decided = known?.decided ?? null, zeroText = form.zero ?? (zero ? String(zero.start(now, decided)) : '')
  const link = {
    variable: known?.ref ?? (form.name ?? offered).trim(), isNew: !known, zeroAt: zero ? zero.zeroAt(numberIn(zeroText)) : zeroFor(now ?? 0, decided),
    ...(known ? {} : { domain: [numberIn(form.from), numberIn(form.to)] }),
  }
  const refusal = ready ? refuse(link) : null, started = known || (form.from !== '' && form.to !== ''), word = UNIT_WORD[unit]
  const text = (label, value, key, more = {}) => (
    <label style={{ ...note, display: 'block', flex: 1, minWidth: 0 }}>{label}
      <input value={value} onChange={e => set({ [key]: e.target.value })} onKeyDown={e => e.stopPropagation()} style={field} {...more} />
    </label>
  )
  const number = { type: 'number', inputMode: /** @type {const} */ ('text') }, able = ready && started && refusal === null
  return (
    <>
      {ready && (
        <>
          {values.length > 0 && (
            <div style={note}>Value
              <ChoiceSelect label="Value" testId="decide-value" value={form.variable} onChange={variable => set({ variable, zero: null })}
                options={[{ value: NEW, label: 'A new one' }, ...values.map(v => ({ value: v.ref, label: v.ref }))]} />
            </div>
          )}
          {!known && text('Name', form.name ?? offered, 'name')}
          {known ? <div style={note}>{known.description ? `${known.description}. ` : ''}{known.domain[0]} to {known.domain[1]}{word}{decided === null ? '.' : `, ${decided} now.`}</div> : (
            <div style={{ display: 'flex', gap: '6px' }}>
              {text(`From (${word.trim()})`, form.from, 'from', number)}
              {text(`To (${word.trim()})`, form.to, 'to', number)}
            </div>
          )}
          {zero && text(zero.label, zeroText, 'zero', { ...number, readOnly: decided !== null })}
          <div style={note} role="status">
            {started && refusal ? refusal : Number.isFinite(link.zeroAt) ? `Nothing changes yet: the value is ${shown(now - link.zeroAt)}${word} until you move it.` : null}
          </div>
          {children}
        </>
      )}
      <div style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
        <button type="button" data-decide-add="" disabled={!able} onClick={() => onDecide(link)}
          style={{ minHeight: '32px', padding: '0 10px', background: 'transparent', border: `1px solid ${COLOR.factTone}`, borderRadius: '4px', color: COLOR.textPrimary, cursor: 'pointer', opacity: able ? 1 : 0.45 }}>Make it a value</button>
        <LinkButton onClick={onCancel}>Cancel</LinkButton>
      </div>
    </>
  )
}
