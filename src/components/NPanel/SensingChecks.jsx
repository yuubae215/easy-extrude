import { useUIStore } from '../../store/uiStore.js'
import { COLOR } from '../../theme/tokens.js'
import { sensingCheckRows, armCheckLines, armCheckPose } from '../../context/SensingCheckOffers.js'
import { CommitField } from '../Grasp/GraspFields.jsx'

/**
 * SensingChecks — can this camera see it, can this robot reach it, get there without
 * touching anything, and grip it — asked of the selected part (ADR-197 S1b / S2b).
 * An arm's answer can be shown on the arm itself (D10).
 * One row per question and device in the scene: an
 * offer to add the check, or the check with its verdict.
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
      {rows.length === 0 && 'Add a camera or a robot to the scene to ask whether this part can be seen, reached or gripped.'}
      {rows.map(r => (
        <div key={r.check?.ref ?? `${r.kind}:${r.id}`} data-sensing-row={`${r.kind}:${r.label}`} style={{ marginBottom: '6px' }}>
          {r.check ? <AskedRow row={r} callbacks={callbacks} /> : (
            <button
              onClick={() => callbacks.onAddSensingCheck?.(r.kind, r.id, sensing.partId)}
              style={{
                width: '100%', padding: '4px 8px', textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit', fontSize: '11px',
                background: 'transparent', border: `1px solid ${COLOR.border}`, borderRadius: '3px', color: COLOR.textPrimary,
              }}
            >+ {r.question}</button>
          )}
        </div>
      ))}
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
      <ShownPose check={check} callbacks={callbacks} />
      {check.needs.map((n, i) => <div key={i} style={{ color: COLOR.cautionTone }}>needs: {n}</div>)}
      {check.takeIn && (
        <button style={linkButton} onClick={() => callbacks.onTakeInScreenBodies?.()}>Add what is on the screen to the requirements</button>
      )}
      {check.status === 'fail' && (
        <button style={linkButton} onClick={() => callbacks.onShowFailingChecks?.()}>Show what did not pass</button>
      )}
      {row.values.map(({ key, label, value }) => (
        <CommitField
          key={key}
          label={`${label} — optional`}
          value={value}
          refuse={(v) => (v > 0 ? null : 'must be more than 0')}
          onCommit={(v) => callbacks.onSetCheckValue?.(check.ref, key, v)}
          onClear={() => callbacks.onSetCheckValue?.(check.ref, key, null)}
        />
      ))}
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
