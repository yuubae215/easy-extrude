import { useEffect, useState } from 'react'
import { useUIStore } from '../../store/uiStore.js'
import { COLOR, rgba } from '../../theme/tokens.js'
import { BOTTOM_TIER, bottomEdgeOffset, floorHeight } from '../../view/EdgeOccupancy.js'
import { floorShowsContents } from '../../view/FloorSheet.js'
import { questionParts, valueNoun, yesWords } from '../../view/TrialBarWords.js'
import { useBottomEdge, useIsNarrowViewport } from '../Chrome/ChromePrimitives.jsx'
import { CHECK_WORD } from '../ContextDemo/NegotiationClusterView.jsx'
import { useActingActor } from './ActorPicker.jsx'

/**
 * TrialBar — try values of one undecided variable under the 3D view, and read every answer
 * there (ADR-209). It stands in the requirements panel's place with the 3D view above it.
 *
 * The way here used to go through Properties, Matrix and Floor, because trying was a part of
 * deciding. Trying writes nothing; `Ask for a decision` is where the record starts, and it hands
 * the value over.
 *
 * Presentation only: the answers, the range and the drawing are the controller's.
 */

/** The answer's mark, so that it is not told by colour alone. */
const MARK = Object.freeze({ pass: '✓', fail: '✕', blocked: '?' })
/** The slider's handle (px): the track is inset by half of it, so that a value stands under its own colour. */
const THUMB = 28

const SLIDER_CSS = `
.ee-trial-slider { -webkit-appearance: none; appearance: none; position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; background: transparent; cursor: pointer; touch-action: none; }
.ee-trial-slider::-webkit-slider-runnable-track { background: transparent; }
.ee-trial-slider::-moz-range-track { background: transparent; }
.ee-trial-slider::-webkit-slider-thumb { -webkit-appearance: none; width: ${THUMB}px; height: ${THUMB}px; border-radius: 50%; background: ${COLOR.surface}; border: 4px solid ${COLOR.measure}; box-sizing: border-box; }
.ee-trial-slider::-moz-range-thumb { width: ${THUMB}px; height: ${THUMB}px; border-radius: 50%; background: ${COLOR.surface}; border: 4px solid ${COLOR.measure}; box-sizing: border-box; }
`

export function TrialBar() {
  const bar = useUIStore(s => s.context.trialBar)
  return bar && <Bar key={bar.conflict.ref} bar={bar} />
}

function Bar({ bar }) {
  const trial     = useUIStore(s => s.context.trial)
  const callbacks = useUIStore(s => s.callbacks)
  const drawing   = useUIStore(s => s.context.lookDrawing)
  const edge      = useBottomEdge()
  const narrow    = useIsNarrowViewport()
  const { conflict, unit, scale, yes } = bar
  const tryIt = (value) => callbacks.onTryValue?.(conflict.ref, value)
  const words = yes && yesWords(yes, scale, unit)
  const noun  = valueNoun(unit)
  const open  = floorShowsContents(edge.floor)   // under a drawer only the title row stands

  return (
    <div
      data-trial-bar={conflict.variable}
      style={{
        position: 'fixed', left: 0, right: 0,
        bottom: `${bottomEdgeOffset({ ...edge, tier: BOTTOM_TIER.FLOOR })}px`, height: `${floorHeight(edge)}px`,
        background: rgba(COLOR.surface, 0.96), borderTop: `1px solid ${COLOR.border}`, boxSizing: 'border-box',
        zIndex: 85,   // the requirements panel's (ContextLayer): under the drawers
        color: COLOR.textPrimary, fontFamily: 'system-ui, -apple-system, sans-serif', fontSize: '13px', lineHeight: 1.4, pointerEvents: 'auto',
      }}
    >
      <style>{SLIDER_CSS}</style>
      <div style={{ display: 'flex', flexDirection: 'column', height: '100%', maxWidth: '560px', margin: '0 auto', padding: '0 14px', boxSizing: 'border-box' }}>
        <div style={{ display: 'flex', alignItems: 'center', minHeight: '44px', flexShrink: 0 }}
          onClick={() => { if (!open) callbacks.onShowRequirementsPanel?.() }}>
          <b>{drawing ? 'Drag across the place to look at' : `Try a ${noun}`}</b>
          {open && (
            <span style={{ display: 'flex', alignItems: 'center', gap: '6px', marginLeft: '10px' }}>
              <ValueField value={trial?.nominal ?? null} noun={noun} narrow={narrow} onValue={tryIt} />
              {unit}
              <span style={{ marginLeft: '4px', fontSize: '11px', color: COLOR.textSecondary }}>not saved</span>
            </span>
          )}
          <button type="button" aria-label="Close" title="Close" onClick={() => callbacks.onTrialBarClose?.()}
            style={{ marginLeft: 'auto', width: '44px', height: '44px', marginRight: '-12px', background: 'transparent', border: 'none', color: COLOR.textSecondary, fontSize: '16px', cursor: 'pointer' }}>✕</button>
        </div>
        {open && (
          <>
            {bar.looks.map(look => (
              <Look key={look.check} look={look} named={bar.looks.length > 1} drawing={drawing} onChoose={what => callbacks.onChooseLook?.(look.check, what)} />
            ))}
            <Answers checks={trial?.checks ?? []} narrow={narrow} onShow={ref => callbacks.onShowTried?.(ref)} />
            <div style={{ flexShrink: 0 }}>
              <div title={bar.description ?? undefined} style={{ fontSize: '11px', color: COLOR.textSecondary, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{bar.description ?? conflict.variable}</div>
              {scale && <Slider scale={scale} ranges={yes.ranges} value={trial?.nominal ?? null} noun={noun} onValue={tryIt} />}
              {words && <div data-trial-yes-range style={{ fontSize: '11px', color: COLOR.textSecondary }}>{words}</div>}
            </div>
            <Decide bar={bar} hasValue={!!trial} callbacks={callbacks} />
          </>
        )}
      </div>
    </div>
  )
}

/** Whether the camera has to see the whole part or one place on it (ADR-210). */
function Look({ look, named, drawing, onChoose }) {
  const atPlace = look.isPlace || drawing
  const choice = (what, on, words) => (
    <button type="button" data-look-choice={what} aria-pressed={on} onClick={() => onChoose(what)}
      style={{ ...press(true), minHeight: '36px', borderColor: on ? COLOR.textPrimary : COLOR.border, background: on ? COLOR.surfaceSunken : 'transparent', fontWeight: on ? 600 : 400 }}>{words}</button>
  )
  return (
    <div style={{ flexShrink: 0, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px', paddingBottom: '6px' }}>
      <span style={{ fontSize: '11px', color: COLOR.textSecondary }}>{named ? `“${look.camera}” looks at` : 'Look at'}</span>
      {choice('whole', !atPlace, 'Whole part')}
      {choice('place', atPlace, 'One place')}
      {look.isPlace && !drawing && (
        <button type="button" data-look-choice="redraw" onClick={() => onChoose('redraw')}
          style={{ ...press(true), minHeight: '36px', border: 'none', padding: '4px 6px', textDecoration: 'underline' }}>Draw again</button>
      )}
    </div>
  )
}

/** One line per check, its names showing the things in 3D when pressed, with what is behind a "no", an open answer, or a "yes" that did not look at everything. */
function Answers({ checks, narrow, onShow }) {
  return (
    <div data-trial-answers style={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
      {checks.length === 0 && <div style={{ color: COLOR.textSecondary }}>No check asks about what this value places.</div>}
      {checks.map(c => (
        <div key={c.ref} data-trial-check={c.status} style={{ marginBottom: '4px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span style={{ flex: 1, minWidth: 0, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0 5px' }}>
              {questionParts(c).map((p, i) => 'words' in p ? <span key={i}>{p.words}</span> : (
                <button key={i} type="button" data-show-tried={p.ref} title={`Show ${p.name} in 3D`} onClick={() => onShow(p.ref)}
                  style={{ ...press(true), minHeight: narrow ? '36px' : '26px', padding: '2px 7px' }}>{p.name}</button>
              ))}
            </span>
            <b style={{ whiteSpace: 'nowrap', color: CHECK_WORD[c.status].color }}>{MARK[c.status]} {CHECK_WORD[c.status].word}</b>
          </div>
          {c.why.length > 0 && <div style={{ fontSize: '11px', color: COLOR.textSecondary }}>{c.why.join(' · ')}</div>}
        </div>
      ))}
    </div>
  )
}

/** The value as a number, for the exact one a slider cannot be set to. An unfinished number tries nothing. */
function ValueField({ value, noun, narrow, onValue }) {
  const [text, setText] = useState('')
  const [typing, setTyping] = useState(false)
  useEffect(() => { if (!typing) setText(value === null ? '' : String(value)) }, [value, typing])
  return (
    <input
      aria-label={`The ${noun} to try`}
      inputMode="decimal"
      value={text}
      onFocus={() => setTyping(true)}
      onBlur={() => setTyping(false)}
      onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }}
      onChange={e => {
        setText(e.target.value)
        const typed = e.target.value.trim() === '' ? NaN : Number(e.target.value)
        if (Number.isFinite(typed)) onValue(typed)
      }}
      style={{
        width: '76px', padding: '4px 6px', textAlign: 'right', boxSizing: 'border-box', background: COLOR.surfaceSunken, color: COLOR.textPrimary,
        border: `1px solid ${COLOR.border}`, borderRadius: '4px', fontFamily: 'inherit',
        // 16px on a phone, or iOS zooms the page into the field.
        fontSize: narrow ? '16px' : '13px', minHeight: narrow ? '36px' : undefined,
      }}
    />
  )
}

/** The scale, green where every check says yes. */
function Slider({ scale, ranges, value, noun, onValue }) {
  const at = v => `${(v - scale.from) / (scale.to - scale.from) * 100}%`
  return (
    <div style={{ position: 'relative', height: '44px' }}>
      <div style={{ position: 'absolute', left: `${THUMB / 2}px`, right: `${THUMB / 2}px`, top: '18px', height: '8px', borderRadius: '4px', background: COLOR.border }}>
        {ranges.map(r => (
          <div key={r.from} data-trial-yes={`${r.from}-${r.to}`} style={{ position: 'absolute', top: 0, bottom: 0, minWidth: '2px', left: at(r.from), width: `calc(${at(r.to)} - ${at(r.from)})`, background: COLOR.factTone, borderRadius: '4px' }} />
        ))}
      </div>
      <input
        type="range" className="ee-trial-slider" aria-label={`Slide the ${noun}`}
        min={scale.from} max={scale.to} step={scale.step} value={value ?? scale.from}
        onChange={e => onValue(Number(e.target.value))}
      />
    </div>
  )
}

const press = (enabled) => ({
  minHeight: '44px', padding: '4px 12px', background: 'transparent', border: `1px solid ${COLOR.border}`, borderRadius: '6px',
  color: enabled ? COLOR.textPrimary : COLOR.textSecondary, fontFamily: 'inherit', fontSize: '13px', cursor: enabled ? 'pointer' : 'not-allowed',
})

/** The step from trying to deciding. The record names who asks, so it asks who when nobody is known (ADR-104 D4). */
function Decide({ bar, hasValue, callbacks }) {
  const actors  = useUIStore(s => s.context.actors) ?? []
  const keyring = useUIStore(s => s.context.keyring) ?? []
  const [known] = useActingActor(actors, keyring)
  const [asking, setAsking] = useState(false)
  const row = { flexShrink: 0, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px', padding: '6px 0 8px' }
  if (!bar.disputed) {
    return <div style={{ ...row, fontSize: '11px', color: COLOR.textSecondary }}>No requirements disagree about this value, so there is no conflict to decide.</div>
  }
  const guards = callbacks.onRaiseGuards?.(bar.conflict.ref)
  const nobody = !guards?.openItem && !known
  if (asking && nobody) {
    return (
      <div data-trial-who style={row}>
        <span>Who asks?</span>
        {actors.map(a => <button key={a.ref} type="button" onClick={() => callbacks.onAskForDecision?.(a.ref)} style={press(true)}>{a.ref}</button>)}
      </div>
    )
  }
  return (
    <div style={row}>
      <button type="button" data-ask-for-decision disabled={!hasValue}
        onClick={() => (nobody ? setAsking(true) : callbacks.onAskForDecision?.(known))}
        style={{ ...press(hasValue), width: '100%' }}>Ask for a decision</button>
    </div>
  )
}
