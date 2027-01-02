import { COLOR } from '../../theme/tokens.js'
import { useState, useRef } from 'react'
import { useUIStore } from '../../store/uiStore.js'
import { RouteDeclarations } from './declarations/RouteDeclarations.jsx'
import { WorkDeclarations, FlowNodeDeclarations } from './declarations/WorkDeclarations.jsx'
import { IFC_CLASSES, IFC_GROUPS, getIFCClassEntry, ifcQuickPicks } from '../../domain/IFCClassRegistry.js'
import { PLACE_TYPE_MAP, getPlaceTypesByGeometry } from '../../domain/PlaceTypeRegistry.js'
import { ChoiceSelect } from './ChoiceSelect.jsx'
import { PickerSurface, PickerRow, PickerSearch } from './PickerSurface.jsx'
import { Section, EditRow, NumRow, NameInput, AXIS_COLORS, LINK_COLORS } from './npanelShared.jsx'
import { PositionRows, SizeRows, TurnRows } from './ValueRows.jsx'
import { ANGLE_UNIT, TRAY_SIZE_NOTE, WORLD_LENGTH_UNIT, sizeChangeNote } from '../../view/PanelNumbers.js'
import { hasFinePointer } from '../../view/Viewport.js'
import { pickerPlacement } from '../../view/PickerPlacement.js'
import { useIsNarrowViewport } from '../Chrome/ChromePrimitives.jsx'
import { AXES } from '../../context/PositionValue.js'
import { saysMore } from '../../domain/trayRecord.js'
import { TraySection } from './TraySection.jsx'

const GENERIC_PARTS = Object.freeze(['head', 'shape', 'relations', 'declarations'])

/**
 * The object's body, in the parts the Properties groups place (#496 /
 * `view/PropertiesGroups.js`): `head` (the name, above every group), `shape`,
 * `relations` and `declarations`. One component, so the data is read once;
 * the panel decides where each part goes.
 *
 * @param {{ data: object, part: 'head'|'shape'|'relations'|'declarations' }} props
 */
export function NPanelGeneric({ data, part }) {
  const {
    centroid, dimensions, bodySize, sketchSize, standing, sizeEditable, turnedBy, innerSize, tray, name, description,
    locationEditable,
    showIfcClass, ifcClass,
    showPlaceType, placeType, placeTypeGeometry,
    spatialLinks, currentEntityId, onDeleteSpatialLink, getEntityName,
    frames, onAddFrame, onSelectFrame,
    work, flowNode, route, zone, placedOn, numberValues,
  } = data

  const callbacks = useUIStore(s => s.callbacks)
  // From then on its sizes come from what was measured (ADR-271), and are typed there.
  const isMeasured = Boolean(tray && saysMore(tray.record))

  if (!GENERIC_PARTS.includes(part)) throw new Error(`NPanelGeneric: undeclared part "${part}"`)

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
      <Section title="Location (World)" unit={WORLD_LENGTH_UNIT}>
        {/* Placed from a frame, its own numbers are the ones measured from there. */}
        <PositionRows position={centroid} values={placedOn?.position ? null : numberValues?.position ?? null} onChange={locationEditable ? (axis, v) => callbacks.onNPanelLocationChange?.(axis, v) : null} />
        {standing && (
          <label data-take-standing style={{ display: 'flex', alignItems: 'center', gap: '6px', minHeight: !hasFinePointer() ? '44px' : '22px', color: '#aaa', fontSize: '11px', cursor: 'pointer' }}>
            <input type="checkbox" checked={standing.on} onChange={e => callbacks.onTakeStandingChange?.(e.target.checked)} />
            A move takes along what stands on it ({standing.count})
          </label>
        )}
      </Section>

      {placedOn && <PlacedOnSection {...placedOn} values={numberValues?.position ?? null} onChange={id => callbacks.onNPanelPlacedOnChange?.(id)} />}

      {/* Dimensions — a Solid reads its BODY size as W/D/H (local +x/+y/+z,
          ADR-155 D4); a tray adds its cavity. Others keep the world box. */}
      {bodySize ? (
        <>
          <Section title={innerSize ? 'Outer size (W × D × H)' : 'Size (W × D × H)'} unit={WORLD_LENGTH_UNIT}>
            <SizeRows size={bodySize} values={numberValues?.size ?? null} onChange={sizeEditable && !isMeasured ? (axis, v) => callbacks.onNPanelSizeChange?.(axis, v) : null} />
            {sizeEditable && !isMeasured && <div data-size-note style={{ color: '#888', fontSize: '10px', marginTop: '4px', lineHeight: 1.4 }}>
              {innerSize ? TRAY_SIZE_NOTE : sizeChangeNote(hasFinePointer())}
            </div>}
          </Section>
          {innerSize && (
            <Section title="Inner size (W × D × H)" unit={WORLD_LENGTH_UNIT}>
              <SizeRows size={innerSize} values={null} onChange={isMeasured ? null : (axis, v) => callbacks.onNPanelSizeChange?.(axis, v, { inside: true })} />
            </Section>
          )}
          {tray && <TraySection key={tray.id} {...tray} isMeasured={isMeasured} onChange={record => callbacks.onTrayChange?.(tray.id, record)} onLook={at => callbacks.onTrayLook?.(tray.id, at)} />}
        </>
      ) : sketchSize ? (
        <Section title="Size (W × D)" unit={WORLD_LENGTH_UNIT}>
          <SizeRows size={sketchSize} values={null} onChange={(axis, v) => callbacks.onNPanelSizeChange?.(axis, v)} />
        </Section>
      ) : (
        <Section title="Dimensions" unit={WORLD_LENGTH_UNIT}>
          <NumRow axis="X" color={AXIS_COLORS.X} value={dimensions.x} />
          <NumRow axis="Y" color={AXIS_COLORS.Y} value={dimensions.y} />
          <NumRow axis="Z" color={AXIS_COLORS.Z} value={dimensions.z} />
        </Section>
      )}
      {(turnedBy || numberValues) && (
        <Section title="Rotation" unit={ANGLE_UNIT}>
          {turnedBy && AXES.map(axis => {
            const row = { axis: axis.toUpperCase(), color: AXIS_COLORS[axis.toUpperCase()], value: turnedBy[axis] }
            return numberValues?.turn?.read.length ? <NumRow key={axis} {...row} /> : <EditRow key={axis} {...row} onChange={v => callbacks.onNPanelBodyRotationChange?.(axis, v)} />
          })}
          {numberValues && <TurnRows values={numberValues.turn} />}
        </Section>
      )}
      {/* How wide a Route is and what passes: open from the start, a check waits for it. */}
      <RouteDeclarations route={route ?? null} />
    </div>
  )

  if (part === 'relations') return (
    <div>
      {/* Zone owner and overlaps (ADR-170 S3) — only a zone is a place. In the
          Relations group (#496): the owner is declared in the name of the
          speaker chosen in the same group, so the two never sit in groups that
          fold apart. */}
      {zone && <ZoneSection zone={zone} onDeclare={owner => callbacks.onDeclareZoneOwner?.(owner)} />}

      {/* Spatial Links */}
      {spatialLinks?.length > 0 && (
        <SpatialLinksSection
          links={spatialLinks}
          onDelete={onDeleteSpatialLink}
          getEntityName={getEntityName}
          currentEntityId={currentEntityId}
        />
      )}

      {/* Frames */}
      {(frames !== null || onAddFrame !== null) && (
        <FramesSection
          frames={frames ?? []}
          onAddFrame={onAddFrame}
          onSelectFrame={onSelectFrame}
        />
      )}
    </div>
  )

  return (
    <div>
      {/* IFC Class */}
      {showIfcClass && (
        <IfcClassSection
          ifcClass={ifcClass}
          objectName={name}
          onIfcClassChange={v => callbacks.onNPanelIfcClassChange?.(v)}
        />
      )}

      {/* Place Type */}
      {showPlaceType && (
        <PlaceTypeSection
          placeType={placeType}
          geometry={placeTypeGeometry}
          onPlaceTypeChange={v => callbacks.onNPanelPlaceTypeChange?.(v)}
        />
      )}


      {/* The object's own declarations — mass and centre of mass (ADR-164 D1).
          Absent when the object is not something a grasp can be for. */}
      <WorkDeclarations work={work ?? null} />

      {/* This Solid as a node of the material flow (ADR-181 S1). */}
      <FlowNodeDeclarations flowNode={flowNode ?? null} />

      {/* Description */}
      <DescriptionSection
        description={description}
        onCommit={v => callbacks.onNPanelDescriptionChange?.(v)}
      />
    </div>
  )
}

// ── Placed from ───────────────────────────────────────────────────────────

const FROM_WORLD = 'The world'

/** The frame a body is placed from, and where it is from there. What moves that frame moves the body. */
function PlacedOnSection({ frameId, position, options, values, onChange }) {
  return (
    <Section title="Placed from" unit={position ? WORLD_LENGTH_UNIT : undefined}>
      <ChoiceSelect
        label="Placed from"
        testId="placed-from"
        options={[{ value: '', label: FROM_WORLD }, ...options.map(o => ({ value: o.id, label: o.name }))]}
        value={frameId ?? ''}
        onChange={onChange}
      />
      {position && <PositionRows position={position} values={values} onChange={null} />}
    </Section>
  )
}

// ── IFC Class section ─────────────────────────────────────────────────────

function IfcClassSection({ ifcClass, objectName, onIfcClassChange }) {
  const [open, setOpen] = useState(false)
  const entry = getIFCClassEntry(ifcClass)
  const recent = useUIStore(s => s.ifcRecent)
  const noteUsed = useUIStore(s => s.actions.noteIfcClassUsed)
  const narrow = useIsNarrowViewport()
  // One tap instead of opening the picker (ADR-186): what the name suggests,
  // then the recently used, then the everyday classes.
  const picks = ifcQuickPicks({ current: ifcClass ?? null, name: objectName, recent })
  const choose = (cls) => { onIfcClassChange(cls); noteUsed(cls) }

  return (
    <div style={{ padding: '8px 10px 6px', borderBottom: '1px solid #3a3a3a', position: 'relative' }}>
      <div style={{ color: '#aaa', fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '6px' }}>
        IFC Class
      </div>
      <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
        <ClassBadge entry={entry} />
        <SmallBtn onClick={() => setOpen(o => !o)}>
          {entry ? 'Change' : 'Set'}
        </SmallBtn>
        {entry && (
          <SmallBtn title="Clear IFC class" onClick={() => { onIfcClassChange(null) }}>✕</SmallBtn>
        )}
      </div>
      {picks.length > 0 && (
        <div data-testid="ifc-quick-picks" style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', marginTop: '6px' }}>
          {picks.map(({ name, suggested }) => {
            const e = getIFCClassEntry(name)
            return (
              <button
                key={name}
                type="button"
                title={name}
                onClick={() => choose(name)}
                style={{
                  display: 'inline-flex', alignItems: 'center', gap: '4px',
                  minHeight: narrow ? '32px' : '22px', padding: '0 7px',
                  background: suggested ? e.color + '22' : 'transparent',
                  border: `1px ${suggested ? 'solid' : 'dashed'} ${e.color}`,
                  borderRadius: '11px', color: '#ddd', fontSize: '11px',
                  fontFamily: 'sans-serif', cursor: 'pointer',
                }}
              >
                <span style={{ width: '7px', height: '7px', borderRadius: '2px', background: e.color, display: 'inline-block' }} />
                {suggested ? `From name: ${e.label}` : e.label}
              </button>
            )
          })}
        </div>
      )}
      {open && (
        <IfcPicker
          onSelect={name => { choose(name); setOpen(false) }}
          onClose={() => setOpen(false)}
        />
      )}
    </div>
  )
}

function ClassBadge({ entry }) {
  if (entry) return (
    <span style={{
      flex: '1', minWidth: '0',
      display: 'inline-block',
      background: entry.color + '33',
      border: `1px solid ${entry.color}`,
      borderRadius: '3px',
      padding: '2px 6px',
      color: entry.color,
      fontSize: '11px',
      fontWeight: 'bold',
      fontFamily: 'sans-serif',
      overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
    }}>
      {entry.label}
    </span>
  )
  return (
    <span style={{
      flex: '1', minWidth: '0',
      display: 'inline-block',
      background: 'transparent',
      border: '1px solid #444',
      borderRadius: '3px',
      padding: '2px 6px',
      color: '#666',
      fontSize: '11px',
      fontFamily: 'sans-serif',
    }}>
      Not set
    </span>
  )
}

function IfcPicker({ onSelect, onClose }) {
  const [filter, setFilter] = useState('')
  const narrow = useIsNarrowViewport()
  const { row } = pickerPlacement({ narrow, width: 220, maxHeight: 420 })

  const [unfolded, setUnfolded] = useState(() => new Set())
  const lc = filter.toLowerCase()
  // Groups in IFC_GROUPS order (ADR-186). A folded group shows its rows only
  // when opened — or when the search finds something inside it.
  const groups = []
  for (const g of IFC_GROUPS) {
    const entries = IFC_CLASSES.filter(e => e.group === g.id &&
      (!lc || e.label.toLowerCase().includes(lc) || e.name.toLowerCase().includes(lc)))
    if (entries.length === 0) continue
    groups.push({ ...g, entries, shut: g.folded && !lc && !unfolded.has(g.id) })
  }
  const toggle = id => setUnfolded(u => { const n = new Set(u); n.has(id) ? n.delete(id) : n.add(id); return n })

  return (
    <PickerSurface width={220} maxHeight={420} label="IFC class" onClose={onClose}>
      <PickerSearch placeholder="Search IFC class…" value={filter} onChange={setFilter} onClose={onClose} />
      <div style={{ overflowY: 'auto', flex: '1', padding: '0 4px 6px' }}>
        {groups.length === 0 ? (
          <div style={{ padding: '8px', color: '#666', fontSize: `${row.fontSize}px`, textAlign: 'center' }}>No results</div>
        ) : groups.map(({ id, label, folded, entries, shut }) => (
          <div key={id}>
            {!lc && (folded ? (
              <button type="button" aria-expanded={!shut} onClick={() => toggle(id)} style={{
                display: 'flex', width: '100%', alignItems: 'center', gap: '6px',
                minHeight: narrow ? `${row.minHeight}px` : '22px', padding: '4px 8px', marginTop: '4px',
                background: 'transparent', border: 'none', color: '#888', cursor: 'pointer',
                fontSize: narrow ? '12px' : '10px', textTransform: 'uppercase', letterSpacing: '0.07em', fontFamily: 'sans-serif',
              }}>
                <span>{shut ? '▸' : '▾'}</span>{label}<span style={{ marginLeft: 'auto', textTransform: 'none' }}>{entries.length}</span>
              </button>
            ) : (
              <div style={{ padding: '6px 8px 2px', color: '#888', fontSize: narrow ? '12px' : '10px', textTransform: 'uppercase', letterSpacing: '0.07em', marginTop: '4px' }}>
                {label}
              </div>
            ))}
            {!shut && entries.map(entry => (
              <PickerRow key={entry.name} row={row} color={entry.color} onSelect={() => onSelect(entry.name)}
                title={entry.label}
                sub={<span style={{ fontFamily: 'monospace' }}>{entry.name}</span>} />
            ))}
          </div>
        ))}
      </div>
    </PickerSurface>
  )
}

// ── Place Type section ────────────────────────────────────────────────────

function PlaceTypeSection({ placeType, geometry, onPlaceTypeChange }) {
  const [open, setOpen] = useState(false)
  const entry = placeType ? PLACE_TYPE_MAP.get(placeType) : null

  return (
    <div style={{ padding: '8px 10px 6px', borderBottom: '1px solid #3a3a3a' }}>
      <div style={{ color: '#aaa', fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '6px' }}>
        Place Type
      </div>
      <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
        <PlaceTypeBadge entry={entry} />
        <SmallBtn onClick={() => setOpen(o => !o)}>
          {entry ? 'Change' : 'Set'}
        </SmallBtn>
        {entry && (
          <SmallBtn title="Clear place type" onClick={() => onPlaceTypeChange(null)}>✕</SmallBtn>
        )}
      </div>
      {open && (
        <PlaceTypePicker
          geometry={geometry}
          onSelect={name => { onPlaceTypeChange(name); setOpen(false) }}
          onClose={() => setOpen(false)}
        />
      )}
    </div>
  )
}

function PlaceTypeBadge({ entry }) {
  if (entry) return (
    <span style={{
      flex: '1', minWidth: '0',
      display: 'inline-block',
      background: entry.color + '33',
      border: `1px solid ${entry.color}`,
      borderRadius: '3px',
      padding: '2px 6px',
      color: entry.color,
      fontSize: '11px',
      fontWeight: 'bold',
      fontFamily: 'sans-serif',
      overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
    }}>
      {entry.label}
    </span>
  )
  return (
    <span style={{
      flex: '1', minWidth: '0',
      display: 'inline-block',
      background: 'transparent',
      border: '1px solid #444',
      borderRadius: '3px',
      padding: '2px 6px',
      color: '#666',
      fontSize: '11px',
      fontFamily: 'sans-serif',
    }}>
      Not set
    </span>
  )
}

function PlaceTypePicker({ geometry, onSelect, onClose }) {
  const entries = geometry ? getPlaceTypesByGeometry(geometry) : []
  const narrow = useIsNarrowViewport()
  const { row } = pickerPlacement({ narrow, width: 230, maxHeight: 320 })
  return (
    <PickerSurface width={230} maxHeight={320} label="Place type" onClose={onClose}>
      <div style={{ padding: '8px 10px 6px', color: '#ccc', fontSize: `${row.fontSize}px`, fontFamily: 'sans-serif', borderBottom: '1px solid #3a3a3a', flexShrink: '0' }}>
        Place Type
      </div>
      <div style={{ overflowY: 'auto', flex: '1', padding: '4px 6px 8px' }}>
        {entries.length === 0 ? (
          <div style={{ color: '#666', fontSize: `${row.nameFontSize}px`, padding: '8px 4px' }}>No types available for this geometry type.</div>
        ) : entries.map(entry => (
          <PickerRow key={entry.name} row={row} color={entry.color} titleColor={entry.color}
            onSelect={() => onSelect(entry.name)}
            title={<b>{entry.label}</b>} sub={entry.description} />
        ))}
      </div>
    </PickerSurface>
  )
}

// ── Spatial Links section ─────────────────────────────────────────────────

export function SpatialLinksSection({ links, onDelete, getEntityName, currentEntityId }) {
  const outgoing = currentEntityId ? links.filter(l => l.sourceId === currentEntityId) : []
  const incoming = currentEntityId ? links.filter(l => l.targetId === currentEntityId) : []
  const unknown  = currentEntityId ? [] : links

  return (
    <div style={{ padding: '8px 10px 6px', borderBottom: '1px solid #3a3a3a' }}>
      <div style={{ color: '#aaa', fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '6px' }}>
        Spatial Links
      </div>
      {currentEntityId ? (
        <>
          {outgoing.length > 0 && (
            <>
              <SubHeader label="Links to" color="#F59E0B" />
              {outgoing.map(link => (
                <SpatialLinkRow key={link.id} link={link} glyph="→" otherId={link.targetId} getEntityName={getEntityName} onDelete={onDelete} />
              ))}
            </>
          )}
          {incoming.length > 0 && (
            <>
              <SubHeader label="Linked from" color="#14B8A6" />
              {incoming.map(link => (
                <SpatialLinkRow key={link.id} link={link} glyph="←" otherId={link.sourceId} getEntityName={getEntityName} onDelete={onDelete} />
              ))}
            </>
          )}
        </>
      ) : unknown.map(link => (
        <UnknownLinkRow key={link.id} link={link} getEntityName={getEntityName} onDelete={onDelete} />
      ))}
    </div>
  )
}

function SubHeader({ label, color }) {
  return (
    <div style={{ fontSize: '10px', color, fontWeight: 'bold', marginTop: '4px', marginBottom: '2px', fontFamily: 'sans-serif' }}>
      {label}
    </div>
  )
}

function SpatialLinkRow({ link, glyph, otherId, getEntityName, onDelete }) {
  const color = LINK_COLORS[link.semanticType] ?? '#888'
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '5px', padding: '3px 0', fontFamily: 'sans-serif' }}>
      <span style={{ flexShrink: '0', fontSize: '11px', color: '#888' }}>{glyph}</span>
      <span style={{ flexShrink: '0', background: color + '22', border: `1px solid ${color}`, borderRadius: '3px', padding: '1px 5px', color, fontSize: '10px', fontWeight: 'bold' }}>
        {link.semanticType}
      </span>
      <span style={{ flex: '1', fontSize: '11px', color: '#ccc', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        {getEntityName(otherId)}
      </span>
      {link.semanticType === 'connects' && link.properties?.deadline !== undefined && (
        <TactTimeInfo link={link} />
      )}
      {onDelete && <DeleteBtn onClick={() => onDelete(link.id)} />}
    </div>
  )
}

function UnknownLinkRow({ link, getEntityName, onDelete }) {
  const color = LINK_COLORS[link.semanticType] ?? '#888'
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '3px 0', fontFamily: 'sans-serif' }}>
      <span style={{ flexShrink: '0', background: color + '22', border: `1px solid ${color}`, borderRadius: '3px', padding: '1px 5px', color, fontSize: '10px', fontWeight: 'bold' }}>
        {link.semanticType}
      </span>
      <span style={{ flex: '1', fontSize: '11px', color: '#ccc', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        {getEntityName(link.sourceId)} → {getEntityName(link.targetId)}
      </span>
      {onDelete && <DeleteBtn onClick={() => onDelete(link.id)} />}
    </div>
  )
}

function TactTimeInfo({ link }) {
  const transitTime = link.properties?.currentTransitTime
  const deadline    = link.properties.deadline
  const t           = transitTime !== undefined ? transitTime.toFixed(1) : '–'
  const exceeded    = transitTime !== undefined && transitTime > deadline
  return (
    <span style={{ flexShrink: '0', fontSize: '10px', fontFamily: 'monospace', color: exceeded ? '#EF4444' : '#4ADE80', margin: '0 2px' }}>
      {t}s/{deadline}s
    </span>
  )
}

function DeleteBtn({ onClick }) {
  return (
    <button
      onClick={onClick}
      title="Delete this link"
      style={{ flexShrink: '0', background: 'transparent', border: '1px solid #555', borderRadius: '3px', color: '#e74c3c', fontSize: '13px', cursor: 'pointer', padding: '0 5px', lineHeight: '16px' }}
    >
      ×
    </button>
  )
}

// ── Frames section ────────────────────────────────────────────────────────

function FramesSection({ frames, onAddFrame, onSelectFrame }) {
  return (
    <div style={{ padding: '8px 10px 6px', borderBottom: '1px solid #3a3a3a' }}>
      <div style={{ display: 'flex', alignItems: 'center', marginBottom: '6px' }}>
        <span style={{ flex: '1', color: '#aaa', fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
          Frames
        </span>
        {onAddFrame && (
          <SmallBtn onClick={onAddFrame} title="Add an interface frame to this entity">+ Add Frame</SmallBtn>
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

// ── Description section ───────────────────────────────────────────────────

function DescriptionSection({ description, onCommit }) {
  const textareaRef = useRef(null)

  return (
    <div style={{ padding: '8px 10px 6px' }}>
      <div style={{ color: '#aaa', fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '6px' }}>
        Description
      </div>
      <textarea
        ref={textareaRef}
        key={description}
        defaultValue={description}
        rows={4}
        placeholder="Add a description…"
        onFocus={e => { e.target.style.borderColor = COLOR.accent }}
        onBlur={e => {
          e.target.style.borderColor = '#444'
          if (e.target.value !== (description ?? '')) onCommit?.(e.target.value)
        }}
        onKeyDown={e => e.stopPropagation()}
        style={{
          width: '100%',
          boxSizing: 'border-box',
          background: '#383838',
          border: '1px solid #444',
          borderRadius: '3px',
          padding: '3px 6px',
          color: '#e8e8e8',
          fontSize: '12px',
          fontFamily: 'sans-serif',
          outline: 'none',
          resize: 'vertical',
          lineHeight: '1.5',
        }}
      />
    </div>
  )
}

// ── Shared small button ───────────────────────────────────────────────────

function SmallBtn({ onClick, title, children }) {
  return (
    <button
      onClick={onClick}
      title={title}
      style={{ flexShrink: '0', padding: '2px 7px', background: '#3c3c3c', border: '1px solid #555', borderRadius: '3px', color: '#e8e8e8', fontSize: '11px', cursor: 'pointer', fontFamily: 'sans-serif' }}
      onMouseEnter={e => { e.currentTarget.style.background = '#4a4a4a' }}
      onMouseLeave={e => { e.currentTarget.style.background = '#3c3c3c' }}
    >
      {children}
    </button>
  )
}

// ── Zone section (ADR-170 O2 / S3) ─────────────────────────────────────────────

/**
 * Who owns this zone and which zones it overlaps. The owner is declared — in the
 * speaker's name or as "nobody" — never filled in from who drew it (O2). When it
 * cannot be declared the note says why (原則 #11). Each overlap is said by its
 * owners; only a conflict takes the caution tone. Model: view/ZoneOwnershipMath.js.
 */
function ZoneSection({ zone, onDeclare }) {
  return (
    <Section title="Zone">
      <div data-testid="zone-owner" style={{ fontSize: '11px', color: COLOR.textPrimary }}>
        <span style={{ color: COLOR.textSecondary }}>Owner:</span> {zone.owner.text}
      </div>
      {zone.actions.length > 0 && (
        <div style={{ display: 'flex', gap: '6px', marginTop: '4px' }}>
          {zone.actions.map(a => (
            <button
              key={a.owner}
              data-testid="zone-owner-declare"
              onClick={() => onDeclare(a.owner)}
              style={{ fontSize: '10px', fontFamily: 'inherit', background: COLOR.surface, color: COLOR.textPrimary, border: `1px solid ${COLOR.border}`, cursor: 'pointer' }}
            >
              {a.label}
            </button>
          ))}
        </div>
      )}
      {zone.note && <div style={{ fontSize: '10px', color: COLOR.textSecondary, marginTop: '4px', lineHeight: '1.4' }}>{zone.note}</div>}
      <div data-testid="zone-overlaps" style={{ marginTop: '6px', fontSize: '10px', lineHeight: '1.4' }}>
        <div style={{ color: COLOR.textSecondary }}>
          Overlaps: {zone.overlaps.length === 0 ? 'none at this height' : `${zone.overlaps.length} (conflicts ${zone.conflicts}, owner not declared ${zone.undeclared})`}
        </div>
        {zone.overlaps.map(o => (
          <div key={o.otherId} data-testid="zone-overlap" data-kind={o.kind} style={{ color: COLOR[o.tone], marginTop: '2px' }}>{o.text}</div>
        ))}
      </div>
    </Section>
  )
}
