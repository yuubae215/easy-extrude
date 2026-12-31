import { useEffect, useState } from 'react'
import { useUIStore } from '../../store/uiStore.js'
import { COLOR, rgba } from '../../theme/tokens.js'
import { STEP_PHASE, FILE_UP } from '../../domain/stepImport.js'
import { failureWords, missingWords, sizeWords } from '../../view/StepImportWords.js'
import { floorShowsContents } from '../../view/FloorSheet.js'
import { useBottomEdge } from '../Chrome/ChromePrimitives.jsx'
import { press, ValueBarShell } from '../Context/ValueBarShell.jsx'

/**
 * StepImportBar — one STEP file on its way into the scene, under the 3D view (ADR-217):
 * being read, being checked (which axis is up), or why it could not be read.
 *
 * Presentation only: `StepImportController` holds the file and draws the shape.
 */
export function StepImportBar() {
  const bar = useUIStore(s => s.stepImport)
  return bar && <Bar bar={bar} />
}

const CONTENT = Object.freeze({
  [STEP_PHASE.READING]:  Reading,
  [STEP_PHASE.CHECKING]: Checking,
  [STEP_PHASE.FAILED]:   Failed,
})

function Bar({ bar }) {
  const callbacks = useUIStore(s => s.callbacks)
  const edge = useBottomEdge()
  const Content = CONTENT[bar.phase]
  return (
    <ValueBarShell mark={{ 'data-step-import': bar.phase }} open={floorShowsContents(edge.floor)} edge={edge}
      onClose={() => callbacks.onStepImportClose?.()}
      title={<b title={bar.filename} style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>Import {bar.filename}</b>}>
      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '8px', paddingBottom: '10px' }}>
        <Content bar={bar} callbacks={callbacks} />
      </div>
    </ValueBarShell>
  )
}

function Reading({ bar, callbacks }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])
  const seconds = Math.max(0, Math.floor((now - bar.startedAt) / 1000))
  return (
    <>
      <div>Reading… {seconds} s</div>
      <div style={{ color: COLOR.textSecondary }}>The reader cannot say how long it will be; a large file takes minutes. While the seconds go on, it is being read. You can keep looking around, or stop it with Cancel.</div>
      <Row><Choice onClick={() => callbacks.onStepImportClose?.()}>Cancel</Choice></Row>
      <Licence />
    </>
  )
}

function Checking({ bar, callbacks }) {
  const upChoice = (up, words) => (
    <Choice pressed={bar.up === up} onClick={() => callbacks.onStepImportUp?.(up)}>{words}</Choice>
  )
  return (
    <>
      <div data-step-size style={{ color: COLOR.textSecondary }}>{sizeWords(bar.size)}</div>
      {bar.missing && <div data-step-missing role="alert" style={{ color: COLOR.cautionTone }}>{missingWords(bar.missing)}</div>}
      {bar.beside && <div data-step-beside style={{ color: COLOR.textSecondary }}>The file puts it inside “{bar.beside}”, so it goes in beside it.</div>}
      <div id="step-up-question">Which way is up in this file?</div>
      <Row role="group" aria-labelledby="step-up-question">{upChoice(FILE_UP.Z, 'Z is up')}{upChoice(FILE_UP.Y, 'Y is up')}</Row>
      <Row>
        <Choice onClick={() => callbacks.onStepImportClose?.()}>Cancel</Choice>
        <Choice primary onClick={() => callbacks.onStepImportAccept?.()}>{bar.missing ? 'Import without them' : 'Import'}</Choice>
      </Row>
      <Licence />
    </>
  )
}

function Failed({ bar, callbacks }) {
  return (
    <>
      <div role="alert">{failureWords(bar.failure)} Nothing was added.</div>
      <Row>
        <Choice onClick={() => callbacks.onStepImportClose?.()}>Close</Choice>
        <Choice onClick={() => callbacks.onStepImportStart?.()}>Choose another file</Choice>
      </Row>
    </>
  )
}

const Row = (props) => <div {...props} style={{ display: 'flex', gap: '8px', flexShrink: 0 }} />

function Choice({ pressed, primary = false, onClick, children }) {
  const look = primary ? { background: rgba(COLOR.factTone, 0.14), borderColor: rgba(COLOR.factTone, 0.5), fontWeight: 600, flex: 2 }
    : pressed ? { background: COLOR.surfaceSunken, borderColor: COLOR.textPrimary, fontWeight: 600 } : {}
  return (
    <button type="button" aria-pressed={pressed} onClick={onClick} style={{ ...press(true), flex: 1, ...look }}>
      {pressed ? '✓ ' : ''}{children}
    </button>
  )
}

/** The reader's licence asks that the people who use it can find it. */
function Licence() {
  return (
    <a href={`${import.meta.env.BASE_URL}licenses/step-reader.txt`} target="_blank" rel="noreferrer"
      style={{ fontSize: '11px', color: COLOR.textSecondary }}>STEP reader: Open CASCADE (LGPL-2.1 licence)</a>
  )
}
