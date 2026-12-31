import { useUIStore } from '../../../store/uiStore.js'
import { COLOR } from '../../../theme/tokens.js'
import { DEFAULT_CAMERA_DECLARATION, CAMERA_STATE, withFieldOfView, withSensing } from '../../../domain/visionCamera.js'
import { CAMERA_DEVICE_PRESETS, matchingDevice, withDevice } from '../../../context/DevicePresets.js'
import { CommitField, PairField, DeviceChips, FaceChip } from '../../Grasp/GraspFields.jsx'
import { Section } from '../npanelShared.jsx'
import { EquipmentLine, useEquipmentOf } from '../../Equipment/EquipmentLine.jsx'
import { TERM } from '../../../view/Glossary.js'
import { TermHint } from '../../Chrome/TermHint.jsx'
import { Mark } from '../../Chrome/Mark.jsx'

const fmt = (v) => (Math.round(v * 1000) / 1000).toString()
const fullDeg = (half) => Math.round((2 * half * 180) / Math.PI)

/**
 * CameraDeclarations — "can it be seen" is asked from THIS frame (ADR-164 D3, the
 * VISION domain of D1). Before D3 the camera was a card of React state in the
 * grasp panel and belonged to no entity (DEF-033); now it is a frame carrying a
 * `camera` declaration, and this is its panel.
 *
 * What is declared here is only what the pose cannot say: the field of view, and
 * what the camera can sense — its pixels and its depth range (ADR-197).
 * Where it stands and which way it looks ARE the frame's pose (Location /
 * Rotation above — ROS optical frame: +Z is the line of sight, +Y image-down),
 * moved with G / R or by "copy the current view". The wire's viewAxis is read
 * back below, derived — so what is sent is checkable before Run (原則 #33 (4)).
 *
 * Shown on every non-robot frame: the checkbox is how an existing frame (a
 * wrist-camera frame under the tcp, say) becomes a camera, and how a camera
 * stops being one. `camera` is null when the frame is not a camera.
 */
export function CameraDeclarations({ camera, frameId }) {
  const callbacks = useUIStore(s => s.callbacks)
  if (!frameId) return null
  const set = (next) => callbacks.onSetCamera?.(frameId, next)
  const isCamera = camera != null
  return (
    <Section title="Declarations (vision camera)">
      <label style={{ display: 'flex', alignItems: 'center', gap: '5px', fontSize: '10px', color: COLOR.textSecondary, marginBottom: '6px' }}>
        <input
          type="checkbox"
          checked={isCamera}
          onChange={e => set(e.target.checked ? { ...DEFAULT_CAMERA_DECLARATION } : null)}
        />
        this frame is a vision camera
      </label>
      {isCamera && <CameraEditor camera={camera} frameId={frameId} onSet={set} callbacks={callbacks} />}
    </Section>
  )
}

function CameraEditor({ camera, frameId, onSet, callbacks }) {
  const inProject = useEquipmentOf(frameId) !== undefined
  const fov = camera.fov ?? null
  const malformed = camera.state === CAMERA_STATE.MALFORMED
  // One field edited at a time; the other keeps its value. With no field of view
  // yet, the first number entered declares the square (both ways) — said below.
  const commit = (axis) => (v) => {
    if (!(v > 0 && v < Math.PI / 2)) return
    const base = fov ?? { horizontal: v, vertical: v }
    onSet(withFieldOfView(camera.stored, { ...base, [axis]: v }))
  }
  return (
    <div data-declaration="camera" style={{ fontSize: '10px', color: COLOR.textSecondary }}>
      {malformed && (
        <div style={{ color: COLOR.cautionTone, marginBottom: '4px' }}>
          {(camera.errors ?? []).map((e, i) => <div key={i}>· {e}</div>)}
        </div>
      )}
      {(camera.sensing?.errors ?? []).map((e, i) => <div key={i} style={{ color: COLOR.cautionTone }}>· {e}</div>)}
      {/* In a project the device comes from the equipment list (ADR-258). */}
      <EquipmentLine id={frameId} />
      {!inProject && <DeviceChips
        presets={CAMERA_DEVICE_PRESETS}
        active={matchingDevice('camera', camera.stored, CAMERA_DEVICE_PRESETS)}
        onPick={(p) => onSet(withDevice('camera', camera.stored, p))}
      />}
      <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-end', flexWrap: 'wrap', marginBottom: '4px' }}>
        <CommitField
          label="half angle across (rad)"
          value={fov?.horizontal ?? null}
          step="0.05"
          onCommit={commit('horizontal')}
        />
        <CommitField
          label="half angle up-down (rad)"
          value={fov?.vertical ?? null}
          step="0.05"
          onCommit={commit('vertical')}
        />
        {fov != null && (
          <FaceChip label="no field of view" active={false} onClick={() => onSet(withFieldOfView(camera.stored, null))} />
        )}
      </div>
      <div style={{ marginBottom: '6px' }}>
        {fov != null
          ? <>≈ {fullDeg(fov.horizontal)}° across × {fullDeg(fov.vertical)}° up-down. The frustum<TermHint term={TERM.FRUSTUM} /> drawn is the rectangle that is judged.</>
          : !malformed && <>no field of view declared — only the line of sight is judged, and no frustum<TermHint term={TERM.FRUSTUM} /> is drawn. The first number entered declares both ways.</>}
      </div>
      <SensingFields camera={camera} onSet={onSet} />

      <button
        type="button"
        data-testid="camera-copy-view"
        disabled={camera.parented}
        title={camera.parented
          ? 'This camera hangs from another frame — its pose is local to that frame. Copy the view onto a world-placed camera, or unparent it first.'
          : 'Put this camera where the viewport is, looking where it looks (one undo)'}
        onClick={() => callbacks.onCopyViewToCamera?.(frameId)}
        style={{
          padding: '3px 8px', borderRadius: '4px', border: `1px solid ${COLOR.border}`,
          background: COLOR.surfaceRaised, color: camera.parented ? COLOR.textSecondary : COLOR.textPrimary,
          fontSize: '10px', cursor: camera.parented ? 'not-allowed' : 'pointer', marginBottom: '6px',
        }}
      ><Mark name="camera" /> copy the current view</button>

      {camera.wire && (
        <div style={{ marginBottom: '4px' }}>
          looks along ({camera.wire.viewAxis.map(fmt).join(', ')}) — its +Z, image-up is its −Y
        </div>
      )}
      <SearchLine camera={camera} frameId={frameId} callbacks={callbacks} />
    </div>
  )
}

/** Pixels and depth range (ADR-197 D1). Empty = not declared, and it stays that way. */
function SensingFields({ camera, onSet }) {
  const { resolution, depthRange, minVisible } = camera.sensing
  return (
    <div data-camera-sensing style={{ display: 'flex', flexDirection: 'column', gap: '4px', marginBottom: '6px' }}>
      <PairField
        labels={['image width (px)', 'image height (px)']}
        values={resolution && [resolution.width, resolution.height]}
        refuse={([w, h]) => (Number.isInteger(w) && Number.isInteger(h) && w > 0 && h > 0 ? null : 'pixels are whole numbers above 0')}
        onCommit={([width, height]) => onSet(withSensing(camera.stored, { resolution: { width, height } }))}
        onClear={() => onSet(withSensing(camera.stored, { resolution: null }))}
      />
      <PairField
        labels={['depth from (mm)', 'depth to (mm)']}
        values={depthRange && [depthRange.near, depthRange.far]}
        refuse={([n, f]) => (n >= 0 && f > n ? null : '“to” must be more than “from”')}
        onCommit={([near, far]) => onSet(withSensing(camera.stored, { depthRange: { near, far } }))}
        onClear={() => onSet(withSensing(camera.stored, { depthRange: null }))}
      />
      <div style={{ display: 'flex' }}>
        <CommitField label="share of a part it has to see (0–1) — optional" value={minVisible} step="0.05"
          refuse={v => (v > 0 && v <= 1 ? null : 'more than 0 and at most 1')}
          onCommit={v => onSet(withSensing(camera.stored, { minVisible: v }))}
          onClear={() => onSet(withSensing(camera.stored, { minVisible: null }))} />
      </div>
      <div>Used by the check “can this camera see it” — add it from the part’s Properties, under Checks.</div>
    </div>
  )
}

/** Whether the search asks from this camera — and the way to make it, with N cameras. */
function SearchLine({ camera, frameId, callbacks }) {
  if (camera.inSearch) {
    return <div style={{ color: COLOR.factTone }}>the grasp search asks "can it be seen" from this camera</div>
  }
  return (
    <div style={{ display: 'flex', gap: '4px', alignItems: 'baseline', flexWrap: 'wrap' }}>
      <span>{camera.cardinality === 'multi' ? 'not the camera the search asks from' : 'not asked from'}</span>
      <button
        type="button"
        data-testid="camera-use-in-search"
        onClick={() => callbacks.onSelectCamera?.(frameId)}
        style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: COLOR.infoTone, fontSize: '10px' }}
      >▸ ask from this camera</button>
    </div>
  )
}
