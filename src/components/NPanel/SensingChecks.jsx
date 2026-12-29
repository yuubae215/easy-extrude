import { useUIStore } from '../../store/uiStore.js'
import { COLOR } from '../../theme/tokens.js'
import { sensingCheckRows, armCheckLines, armCheckPose, cameraCheckLines, gripCheckLines } from '../../context/SensingCheckOffers.js'
import { TryValueButton } from '../Context/TryValueButton.jsx'
import { CommitField } from '../Grasp/GraspFields.jsx'
import { DecideCheckNumber, LinkButton } from './ValueRows.jsx'
import { TryTogetherButton } from '../Context/ManyBar.jsx'

/**
 * SensingChecks — can this camera see it, can this robot reach it, get there without
 * touching anything, and grip it — asked of the selected part (ADR-197 S1b / S2b).
 * Whether it takes hold of the part, and puts it down at a place without changing its hold, is
 * asked of one pose (ADR-214). An arm's answer can be shown on the arm itself (D10).
 * One row per question and device in the scene: an
 * offer to add the check, or the check with its verdict. A part also lists its places to
 * look at (ADR-208), each with its answers, and starts a new one; a place is asked of the
 * cameras on its own panel.
 */

const VERDICT = Object.freeze({
  pass:    Object.freeze({ word: 'yes', color: COLOR.factTone }),
  fail:    Object.freeze({ word: 'no', color: COLOR.cautionTone }),
  blocked: Object.freeze({ word: 'cannot tell yet', color: COLOR.cautionTone }),
})

const linkButton = {
  padding: 0, background: 'transparent', border: 'none', color: COLOR.textSecondary,
  fontSize: '10px', fontFamily: 'inherit', cursor: 'pointer', textDecoration: 'underline dotted',
}

export function SensingChecks({ sensing }) {
  const checks = useUIStore(s => s.context.checks)
  const callbacks = useUIStore(s => s.callbacks)
  if (!sensing) return null
  const rows = sensingCheckRows(sensing, checks)
  return (
    <div data-sensing-checks style={{ marginTop: '8px', fontSize: '10px', color: COLOR.textSecondary, lineHeight: '1.45' }}>
      {rows.length === 0 && (sensing.isPlace ? 'Add a camera to the scene to ask whether it sees this place.'
        : 'Add a camera or a robot to the scene to ask whether this part can be seen, reached or gripped.')}
      {rows.map(r => (
        <div key={r.check?.ref ?? `${r.kind}:${r.id ?? r.ref}:${r.place?.ref ?? ''}`} data-sensing-row={`${r.kind}:${r.label}`} style={{ marginBottom: '6px' }}>
          {r.check ? <AskedRow row={r} callbacks={callbacks} /> : (
            <button
              onClick={() => callbacks.onAddSensingCheck?.(r, sensing.partId)}
              style={{
                width: '100%', padding: '4px 8px', textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit', fontSize: '11px',
                background: 'transparent', border: `1px solid ${COLOR.border}`, borderRadius: '3px', color: COLOR.textPrimary,
              }}
            >+ {r.question}</button>
          )}
        </div>
      ))}
      {!sensing.isPlace && rows.some(r => r.kind === 'camera_sees') && <LookPlaces sensing={sensing} checks={checks} callbacks={callbacks} />}
    </div>
  )
}

/** The part's places to look at, for a camera that does not have to see the whole part. */
function LookPlaces({ sensing, checks, callbacks }) {
  const answers = ref => (checks ?? []).filter(c => c.predicate?.target === ref)
  return (
    <div data-look-places style={{ marginBottom: '6px' }}>
      <div>{sensing.places.length === 0 ? 'Only a mark, a hole or a corner has to be seen?' : 'Places to look at:'}</div>
      {sensing.places.map(p => (
        <div key={p.id}>
          <button data-look-place={p.name} style={{ ...linkButton, color: COLOR.textPrimary, padding: '4px 0' }} onClick={() => callbacks.onSelectLookPlace?.(p.id)}>{p.name} ▸</button>{' '}
          {answers(p.ref).length === 0 ? 'not asked' : answers(p.ref).map(c => <b key={c.ref} style={{ color: VERDICT[c.status].color }}>{VERDICT[c.status].word} </b>)}
        </div>
      ))}
      <button data-add-look-place style={{ ...linkButton, padding: '4px 0' }} onClick={() => callbacks.onAddLookPlace?.(sensing.partId)}>+ Add a place to look at</button>
    </div>
  )
}

function AskedRow({ row, callbacks }) {
  const { check } = row
  const verdict = VERDICT[check.status]
  return (
    <>
      <div>
        <span style={{ color: COLOR.textPrimary, fontSize: '11px' }}>{row.question}</span>{' '}
        <b data-sensing-verdict={check.status} style={{ color: verdict.color }}>{verdict.word}</b>{' '}
        <button style={linkButton} onClick={() => callbacks.onRemoveCheck?.(check.ref)}>remove this check</button>
      </div>
      {armCheckLines(check).map((l, i) => <div key={i} data-arm-check-line>{l}</div>)}
      {cameraCheckLines(check).map((l, i) => <div key={i} data-camera-check-line>{l}</div>)}
      {gripCheckLines(check).map((l, i) => <div key={i} data-grip-check-line>{l}</div>)}
      <ShownPose check={check} callbacks={callbacks} />
      {check.needs.map((n, i) => <div key={i} style={{ color: COLOR.cautionTone }}>needs: {n}</div>)}
      {check.waitsFor && <TryValueButton waitsFor={check.waitsFor} />}
      {check.takeIn && (
        <button style={linkButton} onClick={() => callbacks.onTakeInScreenBodies?.()}>Add what is on the screen to the requirements</button>
      )}
      {check.status === 'fail' && (
        <button style={linkButton} onClick={() => callbacks.onShowFailingChecks?.()}>Show what did not pass</button>
      )}
      {row.values.map(({ key, label, value, needed }) => (check.tied[key] ? (
        <div key={key} data-decided={key} style={{ margin: '4px 0', overflowWrap: 'anywhere' }}>
          {label}: <b style={{ color: COLOR.textPrimary }}>{typeof value === 'number' ? value : 'not decided'}</b>, decided by {check.tied[key]}{' '}
          <LinkButton onClick={() => callbacks.onLetGoCheckNumber?.(check.ref, key)}>Let go</LinkButton>
        </div>
      ) : (
        <div key={key}>
          <CommitField
            label={needed ? label : `${label} — optional`}
            value={value}
            refuse={(v) => (v > 0 ? null : 'must be more than 0')}
            onCommit={(v) => callbacks.onSetCheckValue?.(check.ref, key, v)}
            onClear={() => callbacks.onSetCheckValue?.(check.ref, key, null)}
          />
          {typeof value === 'number' && <DecideCheckNumber checkRef={check.ref} field={key} label={label} />}
        </div>
      )))}
      {Object.keys(check.tied).length > 0 && <TryTogetherButton />}
    </>
  )
}

/** The press that puts the arm into the pose behind the answer, and what is then on screen. */
function ShownPose({ check, callbacks }) {
  const armCheck = useUIStore(s => s.context.armCheck)
  const pose = armCheckPose(check)
  if (!pose) return null
  const shown = armCheck?.ref === check.ref
  return (
    <div data-shown-pose={shown}>
      {shown && armCheck.hiddenRobotId === null && <span style={{ color: COLOR.textPrimary }}>The arm shows {pose.words}. </span>}
      {shown && armCheck.hiddenRobotId !== null && (
        <span style={{ color: COLOR.cautionTone }}>The robot is hidden.{' '}
          <button style={linkButton} onClick={() => callbacks.onShowHiddenRobot?.(armCheck.hiddenRobotId)}>Show the robot</button>{' · '}
        </span>
      )}
      <button style={linkButton} aria-pressed={shown} onClick={() => callbacks.onShowArmCheck?.(shown ? null : check.ref)}>
        {shown ? 'Put the arm back' : 'Show this pose'}
      </button>
    </div>
  )
}
