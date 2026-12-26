import { useUIStore } from '../../store/uiStore.js'
import { Section, NumRow, EditRow, NameInput, AXIS_COLORS } from './npanelShared.jsx'
import { WORLD_LENGTH_UNIT, ANGLE_UNIT } from '../../view/PanelNumbers.js'
import { ROBOT_ROLE } from '../../domain/robotFrames.js'
import { HandDeclarations } from './declarations/HandDeclarations.jsx'
import { ArmDeclarations } from './declarations/ArmDeclarations.jsx'
import { CameraDeclarations } from './declarations/CameraDeclarations.jsx'
import { LookPlaceDeclarations } from './declarations/LookPlaceDeclarations.jsx'
import { PutPlaceDeclarations } from './declarations/PutPlaceDeclarations.jsx'
import { ChoiceSelect } from './ChoiceSelect.jsx'
import { parentSelectOptions } from './parentSelectOptions.js'

const FRAME_PARTS = Object.freeze(['head', 'shape', 'relations', 'declarations'])

/**
 * A frame's body, in the parts the Properties groups place — the same four an
 * object has (`view/PropertiesGroups.js`): `head` (the name), `shape` (where it
 * is), `relations` (what it hangs from and carries) and `declarations` (what it
 * is said to be: a robot's arm or hand, a camera).
 *
 * @param {{ data: object, part: 'head'|'shape'|'relations'|'declarations' }} props
 */
export function NPanelFrame({ data, part }) {
  const {
    pos, eulerDeg, name, locked,
    parentOptions, currentParentId,
    unreferenced,
    childFrames, onAddChildFrame, onSelectChildFrame,
    robotRole, entityId, hand, camera, lookArea, putPlace,
  } = data

  const callbacks = useUIStore(s => s.callbacks)

  if (!FRAME_PARTS.includes(part)) throw new Error(`NPanelFrame: undeclared part "${part}"`)

  if (part === 'head') return (
    <div>
      {/* Name */}
      <div style={{ padding: '8px 10px 6px', borderBottom: '1px solid #3a3a3a' }}>
        <div style={{ color: '#aaa', fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '6px' }}>
          Name
        </div>
        <NameInput name={name} onCommit={v => callbacks.onNPanelNameChange?.(v)} />
      </div>
    </div>
  )

  if (part === 'shape') return (
    <div>
      {/* Location */}
      <Section title={locked ? 'Location (World)' : 'Location (Local)'} unit={WORLD_LENGTH_UNIT}>
        {locked ? (
          <>
            <NumRow axis="X" color={AXIS_COLORS.X} value={pos.x} />
            <NumRow axis="Y" color={AXIS_COLORS.Y} value={pos.y} />
            <NumRow axis="Z" color={AXIS_COLORS.Z} value={pos.z} />
          </>
        ) : (
          <>
            <EditRow axis="X" color={AXIS_COLORS.X} value={pos.x} onChange={v => callbacks.onNPanelFramePositionChange?.('x', v)} />
            <EditRow axis="Y" color={AXIS_COLORS.Y} value={pos.y} onChange={v => callbacks.onNPanelFramePositionChange?.('y', v)} />
            <EditRow axis="Z" color={AXIS_COLORS.Z} value={pos.z} onChange={v => callbacks.onNPanelFramePositionChange?.('z', v)} />
          </>
        )}
      </Section>

      {/* Rotation */}
      <Section title="Rotation (Local · RPY)" unit={ANGLE_UNIT}>
        {locked ? (
          <>
            <NumRow axis="X" color={AXIS_COLORS.X} value={eulerDeg.x} />
            <NumRow axis="Y" color={AXIS_COLORS.Y} value={eulerDeg.y} />
            <NumRow axis="Z" color={AXIS_COLORS.Z} value={eulerDeg.z} />
          </>
        ) : (
          <>
            <EditRow axis="X" color={AXIS_COLORS.X} value={eulerDeg.x} onChange={v => callbacks.onNPanelFrameRotationChange?.('x', v)} />
            <EditRow axis="Y" color={AXIS_COLORS.Y} value={eulerDeg.y} onChange={v => callbacks.onNPanelFrameRotationChange?.('y', v)} />
            <EditRow axis="Z" color={AXIS_COLORS.Z} value={eulerDeg.z} onChange={v => callbacks.onNPanelFrameRotationChange?.('z', v)} />
          </>
        )}
      </Section>
    </div>
  )

  if (part === 'relations') return (
    <div>
      {/* Parent dropdown */}
      {!locked && parentOptions?.length > 0 && (
        <ParentSection
          parentOptions={parentOptions}
          currentParentId={currentParentId}
          onParentChange={id => callbacks.onNPanelFrameParentChange?.(id)}
        />
      )}

      {/* Unreferenced notice */}
      {unreferenced && (
        <div style={{ padding: '8px 10px 6px', borderBottom: '1px solid #3a3a3a' }}>
          <div style={{ fontSize: '11px', color: '#666', fontStyle: 'italic', fontFamily: 'sans-serif' }}>
            Nothing is linked to this frame
          </div>
        </div>
      )}

      {/* Child frames */}
      {(childFrames !== null || onAddChildFrame !== null) && (
        <FramesSection
          frames={childFrames ?? []}
          onAddFrame={onAddChildFrame}
          onSelectFrame={onSelectChildFrame}
        />
      )}
    </div>
  )

  return (
    <div>
      {/* The declarations this frame OWNS (ADR-164 D1): a robot's tcp carries
          its hand, a robot's base carries what is declared about the arm. */}
      {robotRole === ROBOT_ROLE.TCP  && <HandDeclarations hand={hand ?? null} />}
      {robotRole === ROBOT_ROLE.BASE && <ArmDeclarations robotId={entityId ?? null} />}
      {/* …and any other movable frame may BE a vision camera (ADR-164 D3). */}
      {!robotRole && !locked && !lookArea && !putPlace && <CameraDeclarations camera={camera ?? null} frameId={entityId ?? null} />}
      {/* …or a place a camera has to see (ADR-208). A frame is one of them. */}
      {!robotRole && !locked && !camera && !putPlace && <LookPlaceDeclarations area={lookArea ?? null} frameId={entityId ?? null} />}
      {/* …or a place a part is put down at (ADR-214). */}
      {!robotRole && !locked && !camera && !lookArea && <PutPlaceDeclarations place={putPlace ?? null} frameId={entityId ?? null} />}
    </div>
  )
}

function ParentSection({ parentOptions, currentParentId, onParentChange }) {
  return (
    <Section title="Parent">
      <ChoiceSelect
        label="Parent"
        options={parentSelectOptions(parentOptions, currentParentId)}
        value={currentParentId ?? ''}
        onChange={id => onParentChange?.(id)}
      />
    </Section>
  )
}

function FramesSection({ frames, onAddFrame, onSelectFrame }) {
  return (
    <div style={{ padding: '8px 10px 6px', borderBottom: '1px solid #3a3a3a' }}>
      <div style={{ display: 'flex', alignItems: 'center', marginBottom: '6px' }}>
        <span style={{ flex: '1', color: '#aaa', fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
          Frames
        </span>
        {onAddFrame && (
          <SmallBtn onClick={onAddFrame} title="Add a child frame">+ Add Frame</SmallBtn>
        )}
      </div>
      {frames.length === 0 ? (
        <div style={{ fontSize: '11px', color: '#666', fontStyle: 'italic' }}>No frames</div>
      ) : frames.map(frame => (
        <FrameRow key={frame.id} frame={frame} onSelect={onSelectFrame} />
      ))}
    </div>
  )
}

function FrameRow({ frame, onSelect }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '3px 0', fontFamily: 'sans-serif' }}>
      <span style={{ color: '#6ab04c', fontSize: '13px', flexShrink: '0' }}>⊞</span>
      <span style={{ flex: '1', fontSize: '12px', color: '#e8e8e8', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        {frame.name}
      </span>
      {frame.unreferenced && (
        <span style={{ color: '#888', fontSize: '10px', flexShrink: '0' }}>not linked</span>
      )}
      {onSelect && (
        <SmallBtn onClick={() => onSelect(frame.id)} title={`Select frame "${frame.name}"`}>Select</SmallBtn>
      )}
    </div>
  )
}

function SmallBtn({ onClick, title, children }) {
  return (
    <button
      onClick={onClick}
      title={title}
      style={{
        flexShrink: '0',
        padding: '2px 7px',
        background: '#3c3c3c',
        border: '1px solid #555',
        borderRadius: '3px',
        color: '#ccc',
        fontSize: '10px',
        cursor: 'pointer',
        fontFamily: 'sans-serif',
      }}
      onMouseEnter={e => { e.currentTarget.style.background = '#4a4a4a' }}
      onMouseLeave={e => { e.currentTarget.style.background = '#3c3c3c' }}
    >
      {children}
    </button>
  )
}
