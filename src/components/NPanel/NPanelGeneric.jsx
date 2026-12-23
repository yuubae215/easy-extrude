import { COLOR } from '../../theme/tokens.js'
import { useState, useRef, useEffect } from 'react'
import { createPortal } from 'react-dom'
import { useUIStore } from '../../store/uiStore.js'
import { RouteDeclarations } from './declarations/RouteDeclarations.jsx'
import { WorkDeclarations, FlowNodeDeclarations } from './declarations/WorkDeclarations.jsx'
import { IFC_CLASSES, IFC_GROUPS, getIFCClassEntry, ifcQuickPicks } from '../../domain/IFCClassRegistry.js'
import { PLACE_TYPE_MAP, getPlaceTypesByGeometry } from '../../domain/PlaceTypeRegistry.js'
import { Section, NumRow, EditRow, NameInput, AXIS_COLORS, LINK_COLORS } from './npanelShared.jsx'
import { WORLD_LENGTH_UNIT, sizeChangeNote } from '../../view/PanelNumbers.js'
import { hasFinePointer } from '../../view/Viewport.js'
import { pickerPlacement } from '../../view/PickerPlacement.js'
import { useIsNarrowViewport } from '../Chrome/ChromePrimitives.jsx'
import { DIMENSION_WORDS } from '../../domain/hollowBody.js'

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
    centroid, dimensions, bodySize, innerSize, name, description,
    locationEditable,
    showIfcClass, ifcClass,
    showPlaceType, placeType, placeTypeGeometry,
    spatialLinks, currentEntityId, onDeleteSpatialLink, getEntityName,
    frames, onAddFrame, onSelectFrame,
    work, flowNode, route, zone,
  } = data

  const callbacks = useUIStore(s => s.callbacks)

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
        {locationEditable ? (
          <>
            <EditRow axis="X" color={AXIS_COLORS.X} value={centroid.x} onChange={v => callbacks.onNPanelLocationChange?.('x', v)} />
            <EditRow axis="Y" color={AXIS_COLORS.Y} value={centroid.y} onChange={v => callbacks.onNPanelLocationChange?.('y', v)} />
            <EditRow axis="Z" color={AXIS_COLORS.Z} value={centroid.z} onChange={v => callbacks.onNPanelLocationChange?.('z', v)} />
          </>
        ) : (
          <>
            <NumRow axis="X" color={AXIS_COLORS.X} value={centroid.x} />
            <NumRow axis="Y" color={AXIS_COLORS.Y} value={centroid.y} />
            <NumRow axis="Z" color={AXIS_COLORS.Z} value={centroid.z} />
          </>
        )}
      </Section>

      {/* Dimensions — a Solid reads its BODY size as W/D/H (local +x/+y/+z,
          ADR-155 D4); a tray adds its cavity. Others keep the world box. */}
      {bodySize ? (
        <>
          <Section title={innerSize ? 'Outer size (W × D × H)' : 'Size (W × D × H)'} unit={WORLD_LENGTH_UNIT}>
            {DIMENSION_WORDS.map(({ word, axis }) => (
              <NumRow key={word} axis={word} color={AXIS_COLORS[axis.toUpperCase()]} value={bodySize[axis]} />
            ))}
            {/* Size is read-only here; say how to change it instead of a grey box
                that just refuses (#496). */}
            <div data-size-readonly-note style={{ color: '#888', fontSize: '10px', marginTop: '4px', lineHeight: 1.4 }}>
              {sizeChangeNote(hasFinePointer())}
            </div>
          </Section>
          {innerSize && (
            <Section title="Inner size (W × D × H)" unit={WORLD_LENGTH_UNIT}>
              {DIMENSION_WORDS.map(({ word, axis }) => (
                <NumRow key={word} axis={word} color={AXIS_COLORS[axis.toUpperCase()]} value={innerSize[axis]} />
              ))}
            </Section>
          )}
        </>
      ) : (
        <Section title="Dimensions" unit={WORLD_LENGTH_UNIT}>
          <NumRow axis="X" color={AXIS_COLORS.X} value={dimensions.x} />
          <NumRow axis="Y" color={AXIS_COLORS.Y} value={dimensions.y} />
          <NumRow axis="Z" color={AXIS_COLORS.Z} value={dimensions.z} />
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
  const inputRef = useRef(null)
  const narrow = useIsNarrowViewport()
  const { row } = pickerPlacement({ narrow, width: 220, maxHeight: 420 })

  // On a phone the on-screen keyboard would cover half the sheet: the list is
  // what a finger reaches for, so the search field waits for a tap.
  useEffect(() => { if (!narrow) inputRef.current?.focus() }, [narrow])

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
      <input
        ref={inputRef}
        type="text"
        placeholder="Search IFC class…"
        value={filter}
        onChange={e => setFilter(e.target.value)}
        onKeyDown={e => { e.stopPropagation(); if (e.key === 'Escape') onClose() }}
        style={{
          margin: '8px', padding: narrow ? '8px 10px' : '4px 8px', flexShrink: '0',
          background: '#383838', border: '1px solid #555', borderRadius: '3px',
          color: '#e8e8e8', fontSize: narrow ? '16px' : '12px', fontFamily: 'sans-serif', outline: 'none',
        }}
        onFocus={e => { e.target.style.borderColor = COLOR.accent }}
        onBlur={e => { e.target.style.borderColor = '#555' }}
      />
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

/**
 * The surface every N-panel picker opens on (Issue #498). Portalled to <body>:
 * the panel is a transformed, scrolling drawer, and a fixed child of it is
 * placed against — and clipped by — the drawer. Where it sits is
 * `pickerPlacement` alone: a floating window when wide, a bottom sheet when narrow.
 */
function PickerSurface({ width, maxHeight, label, onClose, children }) {
  const narrow = useIsNarrowViewport()
  const { box } = pickerPlacement({ narrow, width, maxHeight })

  useEffect(() => {
    const handler = (e) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', handler)
    return () => document.removeEventListener('keydown', handler)
  }, [onClose])

  return createPortal(
    <>
      {/* Backdrop to close picker */}
      <div
        onClick={onClose}
        style={{ position: 'fixed', inset: '0', zIndex: '199', pointerEvents: 'auto', background: narrow ? 'rgba(0,0,0,0.4)' : 'transparent' }}
      />
      <div role="dialog" aria-label={label} data-testid="npanel-picker" style={{
        ...box,
        background: '#252525',
        border: '1px solid #555',
        zIndex: '200',
        display: 'flex',
        flexDirection: 'column',
        boxShadow: '0 4px 16px rgba(0,0,0,0.6)',
        overflow: 'hidden',
        pointerEvents: 'auto',
        paddingBottom: narrow ? 'env(safe-area-inset-bottom)' : undefined,
        // Portalled out of the panel, so its font is not inherited.
        fontFamily: 'sans-serif',
        color: '#e8e8e8',
      }}>
        {children}
      </div>
    </>,
    document.body,
  )
}

/** One choice: a swatch, the label, and its second line in full (never ellipsised). */
function PickerRow({ row, color, title, titleColor = '#e0e0e0', sub, onSelect }) {
  return (
    <div
      role="option"
      aria-selected="false"
      onClick={onSelect}
      style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '4px 8px', minHeight: `${row.minHeight}px`, borderRadius: '3px', cursor: 'pointer' }}
      onMouseEnter={e => { e.currentTarget.style.background = 'rgba(255,255,255,0.07)' }}
      onMouseLeave={e => { e.currentTarget.style.background = 'transparent' }}
    >
      <span style={{ width: '10px', height: '10px', borderRadius: '2px', background: color, flexShrink: '0', border: '1px solid rgba(255,255,255,0.15)', display: 'inline-block' }} />
      <div style={{ flex: '1', minWidth: '0' }}>
        <div style={{ color: titleColor, fontSize: `${row.fontSize}px`, fontFamily: 'sans-serif' }}>{title}</div>
        <div style={{ color: '#888', fontSize: `${row.nameFontSize}px`, fontFamily: 'sans-serif', overflowWrap: 'anywhere' }}>{sub}</div>
      </div>
    </div>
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

function SpatialLinksSection({ links, onDelete, getEntityName, currentEntityId }) {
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
              <SubHeader label="⟡→ Links to (source role)" color="#F59E0B" />
              {outgoing.map(link => (
                <SpatialLinkRow key={link.id} link={link} glyph="→" otherId={link.targetId} getEntityName={getEntityName} onDelete={onDelete} />
              ))}
            </>
          )}
          {incoming.length > 0 && (
            <>
              <SubHeader label="←⟡ Linked by (target role)" color="#14B8A6" />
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
        <span title="No SpatialLink references this frame" style={{ color: '#888', fontSize: '11px', flexShrink: '0' }}>⊡</span>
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
          onCommit?.(e.target.value)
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
