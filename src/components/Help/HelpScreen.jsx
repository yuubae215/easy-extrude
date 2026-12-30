import { useEffect, useRef, useState } from 'react'
import { useUIStore } from '../../store/uiStore.js'
import { COLOR, rgba } from '../../theme/tokens.js'
import { SCREEN_CLAIM, SCREEN_TIER, stageIs, tierZIndex } from '../../view/ScreenClaim.js'
import { HELP_GROUPS, HELP_LANG, firstHelpLang, helpFor, helpIn, stepPieces } from '../../view/HelpTopics.js'
import { JAPANESE } from '../../view/HelpTopicsJa.js'
import { hasFinePointer } from '../../view/Viewport.js'
import { useIsNarrowViewport } from '../Chrome/ChromePrimitives.jsx'
import { useReducedMotion } from '../Feedback/FeedbackPrimitives.jsx'
import { enterMotion } from '../../view/ChromeMath.js'
import { helpIcon } from '../../view/HelpIcons.js'
import { iconMarkup } from '../../view/IconMarkup.js'
import { HelpFigure } from './HelpFigure.jsx'

/**
 * HelpScreen — look up how to do something by what one wants to do (ADR-249).
 *
 * The rows are `view/HelpTopics`. One is open at a time; its steps are worded for the device
 * in hand, and its button closes the help and opens the place the row is about. What was typed
 * and which row was open are kept, so coming back in the middle of a job is one press.
 * It is read in Japanese or English (ADR-253); the choice stays on this device.
 */
const LANG_KEY = 'ee_help_lang'
const chosenLang = () => { try { return localStorage.getItem(LANG_KEY) } catch { return null } }

export function HelpScreen() {
  const open = useUIStore(s => stageIs(s.stage, SCREEN_CLAIM.HELP))
  const callbacks = useUIStore(s => s.callbacks)
  const narrow = useIsNarrowViewport(), touch = !hasFinePointer(), reduced = useReducedMotion()
  const [lang, setLang] = useState(() => firstHelpLang(chosenLang(), navigator.language))
  const [typed, setTyped] = useState(''), [topic, setTopic] = useState(null)
  const field = useRef(null)

  useEffect(() => {
    if (!open) return
    if (!touch) field.current?.focus()   // on a phone the keyboard would cover the list
    // The keys of the 3D view wait while the help is read.
    const onKey = (e) => {
      e.stopPropagation()
      if (e.key === 'Escape') callbacks.onCloseHelp?.()
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [open, touch, callbacks])

  if (!open) return null
  const facts = { touch, narrow }, rows = helpFor(typed, facts), size = touch ? 44 : 32, say = helpIn(lang)
  const speak = (to) => {
    setLang(to)
    try { localStorage.setItem(LANG_KEY, to) } catch { /* this visit only */ }
  }
  const go = (to) => {
    callbacks.onCloseHelp?.()
    if (to.place) callbacks.onHelpGoTo?.(to.place)
    else callbacks[to.callback]?.()
  }

  return (
    <div onPointerDown={e => { if (e.target === e.currentTarget) callbacks.onCloseHelp?.() }} style={{
      position: 'fixed', inset: 0, zIndex: tierZIndex(SCREEN_TIER.STAGE), background: rgba(COLOR.backdropEdge, 0.7),
      display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'auto', fontFamily: 'system-ui, -apple-system, sans-serif',
    }}>
      <div role="dialog" aria-label="Help" lang={lang} style={{
        width: narrow ? '100vw' : 'min(620px, 94vw)', height: narrow ? '100dvh' : 'min(760px, 90vh)', boxSizing: 'border-box',
        display: 'flex', flexDirection: 'column', background: COLOR.surface, color: COLOR.textPrimary,
        border: narrow ? 'none' : `1px solid ${COLOR.border}`, borderRadius: narrow ? 0 : 10, overflow: 'hidden', ...enterMotion(reduced),
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 6px 6px 16px', borderBottom: `1px solid ${COLOR.border}` }}>
          <b style={{ flex: 1, fontSize: 16 }}>{say.page.title}</b>
          <div role="group" aria-label="Language of the help" style={{ display: 'flex' }}>
            {[[HELP_LANG.JA, JAPANESE], [HELP_LANG.EN, narrow ? 'EN' : 'English']].map(([to, name], i) => (
              <button key={to} type="button" lang={to} aria-label={to === HELP_LANG.EN ? 'English' : name} aria-pressed={lang === to} onClick={() => speak(to)} style={{
                minWidth: 44, height: size, padding: '0 8px', fontSize: 12, fontFamily: 'inherit', cursor: 'pointer', border: `1px solid ${COLOR.border}`, marginLeft: i ? -1 : 0,
                borderRadius: i ? '0 6px 6px 0' : '6px 0 0 6px', background: lang === to ? COLOR.surfaceRaised : 'transparent', color: lang === to ? COLOR.textPrimary : COLOR.textSecondary, fontWeight: lang === to ? 600 : 400,
              }}>{name}</button>
            ))}
          </div>
          <button type="button" aria-label={say.page.close} onClick={() => callbacks.onCloseHelp?.()}
            style={{ width: 44, height: 44, background: 'transparent', border: 'none', color: COLOR.textSecondary, fontSize: 18, cursor: 'pointer' }}>✕</button>
        </div>
        <div style={{ padding: '10px 16px' }}>
          <input ref={field} type="search" aria-label={say.page.search} placeholder={say.page.hint} value={typed} onChange={e => { setTyped(e.target.value); setTopic(null) }}
            style={{ width: '100%', boxSizing: 'border-box', height: size, padding: '0 10px', fontSize: 16, fontFamily: 'inherit', color: COLOR.textPrimary, background: COLOR.surfaceSunken, border: `1px solid ${COLOR.border}`, borderRadius: 6 }} />
        </div>
        <div data-help-list style={{ flex: 1, minHeight: 0, overflowY: 'auto', overscrollBehavior: 'contain', padding: '0 16px 24px' }}>
          {rows.length === 0 && (
            <div style={{ fontSize: 13, lineHeight: '20px', color: COLOR.textSecondary }}>
              {say.page.none}
              <button type="button" onClick={() => setTyped('')} style={{ minHeight: size, padding: 0, border: 'none', background: 'transparent', color: COLOR.textPrimary, fontSize: 13, textDecoration: 'underline', cursor: 'pointer' }}>{say.page.all}</button>
            </div>
          )}
          {/* What was looked for stands best first; everything stands by group. */}
          {(typed.trim() ? [null] : HELP_GROUPS).map(group => {
            const inIt = group ? rows.filter(t => t.group === group) : rows
            return inIt.length > 0 && (
              <section key={group} aria-label={group ? say.group(group) : 'Found'}>
                {group && <h3 style={{ margin: '14px 0 4px', fontSize: 12, fontWeight: 600, color: COLOR.textSecondary }}>{say.group(group)}</h3>}
                {inIt.map(t => <Topic key={t.id} topic={t} say={say} facts={facts} size={size} open={topic === t.id || rows.length === 1} onPress={() => setTopic(o => (o === t.id ? null : t.id))} onGo={go} />)}
              </section>
            )
          })}
        </div>
      </div>
    </div>
  )
}

function Topic({ topic, say, facts, size, open, onPress, onGo }) {
  const { want, steps: stepsFor } = say.row(topic), steps = stepsFor(facts)
  return (
    <div data-help-topic={topic.id} style={{ borderBottom: `1px solid ${COLOR.border}` }}>
      <button type="button" aria-expanded={open} onClick={onPress} style={{
        display: 'flex', alignItems: 'center', gap: 8, width: '100%', minHeight: size, padding: '6px 0', textAlign: 'left',
        background: 'transparent', border: 'none', color: COLOR.textPrimary, fontSize: 14, lineHeight: '19px', fontFamily: 'inherit', fontWeight: open ? 600 : 400, cursor: 'pointer',
      }}>
        <span style={{ flex: 1 }}>{want}</span>
        <span aria-hidden="true" style={{ color: COLOR.textSecondary }}>{open ? '▴' : '▾'}</span>
      </button>
      {open && (
        <div style={{ padding: '0 0 14px' }}>
          <HelpFigure id={topic.id} touch={facts.touch} words={said => words(say.says(said))} />
          <ol style={{ margin: 0, padding: steps.length > 1 ? '0 0 0 20px' : 0, listStyle: steps.length > 1 ? 'decimal' : 'none', fontSize: 14, lineHeight: '24px' }}>
            {steps.map((s, i) => <li key={i}>{words(s)}</li>)}
          </ol>
          {topic.go && (
            <button type="button" onClick={() => onGo(topic.go)} style={{
              marginTop: 10, minHeight: size, padding: '0 14px', borderRadius: 6, border: `1px solid ${COLOR.infoTone}`, background: 'transparent',
              color: COLOR.textPrimary, fontSize: 13, fontFamily: 'inherit', cursor: 'pointer',
            }}>{say.go(topic.go.label)}</button>
          )}
        </div>
      )}
    </div>
  )
}

const words = said => stepPieces(said).map((p, k) => (p.kind === 'text' ? p.text : <Mark key={k} {...p} />))

/** A word that is on the screen, with the picture its button has there; or a key. */
function Mark({ kind, text }) {
  if (kind === 'key') return <kbd style={{ padding: '1px 5px', borderRadius: 4, border: `1px solid ${COLOR.border}`, background: COLOR.surfaceRaised, fontFamily: 'inherit', fontSize: 12 }}>{text}</kbd>
  const icon = helpIcon(text)
  return (
    <b style={{ padding: '1px 5px', borderRadius: 4, background: COLOR.surfaceRaised, fontWeight: 600, fontSize: 13, whiteSpace: icon || text.length < 20 ? 'nowrap' : undefined }}>
      {icon && <span aria-hidden="true" data-help-icon style={{ display: 'inline-flex', verticalAlign: '-3px', marginRight: 4 }} dangerouslySetInnerHTML={iconMarkup(icon)} />}{text}
    </b>
  )
}
