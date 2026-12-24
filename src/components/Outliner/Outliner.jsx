import { useState, useEffect, useRef } from 'react'
import { useUIStore } from '../../store/uiStore.js'
import { IFC_CLASS_MAP } from '../../domain/IFCClassRegistry.js'
import { PLACE_TYPE_MAP } from '../../domain/PlaceTypeRegistry.js'
import { tourAnchor, tourVisible } from '../../view/TourMath.js'
import { SCREEN_CLAIM, stageIs } from '../../view/ScreenClaim.js'
import { activeGlow, drawerMotion } from '../../view/ChromeMath.js'
import { visibilityAffordance, deleteAffordance, rowMark, rowMetrics, outlinerRows, foldRows, TOGGLE_PATH, LINK_MARK, ROBOT_MARK, VARIABLE_MARK, GRASP_MARK, BROKEN_MARK } from '../../view/OutlinerRowMath.js'
import { hasFinePointer } from '../../view/Viewport.js'
import { useReducedMotion } from '../Feedback/FeedbackPrimitives.jsx'
import { COLOR, DURATION, EASING, rgba } from '../../theme/tokens.js'
import { ROBOT_ROLE } from '../../domain/robotFrames.js'
import { BOTTOM_TIER, bottomEdgeOffset, LEFT_DOCK, LEFT_DRAWER_WIDTH } from '../../view/EdgeOccupancy.js'
import { useLeftDockWidth, useIsNarrowViewport, useToolbarPresence } from '../Chrome/ChromePrimitives.jsx'
import { floorIsOpen } from '../../view/FloorTabs.js'
import { documentAdopted } from '../../view/DocPresence.js'
import { SELECTION_KIND } from '../../domain/selection.js'
import {
  NAVIGATOR_SIDE, DECLARED_NAVIGATOR_SIDES, navigatorSideDeclaration,
  semanticSideSummary, semanticSideDeclaration, SEMANTIC_SIDE_KIND,
  relationSectionSummary, RELATION_SECTION_KIND, navigatorAdd,
} from '../../view/NavigatorSides.js'
import { relationWordsFor } from '../../domain/graspRelation.js'
import { STANDING, standingWords, variablesToDecideWords } from '../../view/VariableStanding.js'

// ── Robot placement frames (ADR-084 §2, TF tree ADR-085) ─────────────────────
// A robot's placement lives in a PAIR of CoordinateFrames (the single source
// grasp-search declares against): the base is world-parented, the tcp is its TF
// child (world → base → tcp), so moving the base carries the tcp. They look like
// any other frame in the tree, so the robot row above them + a tooltip tells the user what they are
// and how to move them — otherwise "how do I place the robot?" has no visible
// answer.
//
// Keyed by the frame's DECLARED role, not its name (ADR-090): with N robots the
// names are no longer unique (`robot_base_2`, a user rename), so a name-keyed
// badge silently stopped marking the second robot's rows.
const ROBOT_FRAME_HINT = {
  [ROBOT_ROLE.BASE]: 'Robot base — where the arm stands. Select and move with G / R or in Properties to place the robot.',
  [ROBOT_ROLE.TCP]:  'Robot TCP — how the gripper is aimed (drives the grasp wrist-cone). Select and rotate with R or in Properties.',
}

// ── Row mark ─────────────────────────────────────────────────────────────────
// What each kind looks like is declared in `OutlinerRowMath` (`rowMark`); this
// only draws it. `currentColor`, so the row owns the tint.
function RowMark({ mark }) {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor"
         strokeWidth="1.4" strokeLinejoin="round" strokeLinecap="round"
         strokeDasharray={mark.dashed ? '2.4 2.2' : undefined}
         style={{ display: 'block' }} aria-hidden="true">
      {mark.paths.map(d => <path key={d} d={d} />)}
    </svg>
  )
}

// ── Eye glyph ─────────────────────────────────────────────────────────────────
// Drawn rather than typed: there is no closed-eye counterpart to 👁 that renders
// consistently across platforms, and the emoji's own colour ignores the row's
// state tint. Two paths, `currentColor`, so the state derivation in
// `OutlinerRowMath` owns the colour (#4).
function EyeIcon({ open, size }) {
  const common = {
    width: size, height: size, viewBox: '0 0 16 16', fill: 'none',
    stroke: 'currentColor', strokeWidth: 1.4,
    strokeLinecap: 'round', strokeLinejoin: 'round',
    style: { display: 'block' }, 'aria-hidden': true,
  }
  return open ? (
    <svg {...common}>
      <path d="M1.5 8S4 3.9 8 3.9 14.5 8 14.5 8 12 12.1 8 12.1 1.5 8 1.5 8Z" />
      <circle cx="8" cy="8" r="1.9" />
    </svg>
  ) : (
    <svg {...common}>
      {/* The open eye struck through: the usual sign for "hidden". */}
      <path d="M1.5 8S4 3.9 8 3.9 14.5 8 14.5 8 12 12.1 8 12.1 1.5 8 1.5 8Z" />
      <circle cx="8" cy="8" r="1.9" />
      <path d="M2.5 13.5 13.5 2.5" />
    </svg>
  )
}

/** Height of a row's first line — the mark, the name and the controls share it. */
const ROW_LINE = '17px'

/** A row's word badge (robot / camera / IFC class / place type). Never wider than the row. */
function WordBadge({ color, dimStyle, children }) {
  return (
    <span style={{
      display: 'inline-block', fontSize: 9, fontWeight: 'bold',
      padding: '1px 4px', borderRadius: 2, flexShrink: 0,
      maxWidth: '100%', boxSizing: 'border-box',
      overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
      lineHeight: 1.4,
      background: rgba(color, 0.13), border: `1px solid ${color}`, color,
      ...dimStyle,
    }}>
      {children}
    </span>
  )
}

// ── Individual row ────────────────────────────────────────────────────────────
// `robot`: the derived row above a robot's frames (`outlinerRows`). It acts on the
// robot through the base frame's id; its name is the arm's model, so it is not renamed.
// `open`: null when the row holds nothing; the triangle calls `onToggle` (absent while
// a link target is picked — everything is shown then).
function OutlinerRow({ item, depth, robot, open, linkedInside, hiddenInside, onToggle, active, callbacks, draggingId, setDraggingId }) {
  const [hovered, setHovered] = useState(false)
  const [deleteFocused, setDeleteFocused] = useState(false)
  const [editing, setEditing] = useState(false)
  const [editValue, setEditValue] = useState('')
  const inputRef = useRef(null)
  const rowRef = useRef(null)
  const reduced = useReducedMotion()
  // ADR-068 polish: colour/opacity glide on hover & active, gated by reduced motion.
  const rowTransition = reduced ? undefined
    : `background ${DURATION.hover}ms ${EASING.fade}, opacity ${DURATION.hover}ms ${EASING.fade}`
  const iconTransition = reduced ? undefined : `opacity ${DURATION.hover}ms ${EASING.fade}`

  const { id, name, type, visible, locked, ifcClass, placeType, linked, robotRole, isCamera } = item

  useEffect(() => {
    if (editing && inputRef.current) {
      inputRef.current.focus()
      inputRef.current.select()
    }
  }, [editing])

  // Follow the selection: when a row becomes active (e.g. selected from the 3D
  // canvas, not just clicked here), scroll it into view (ADR-068 polish).
  useEffect(() => {
    if (active) rowRef.current?.scrollIntoView({ block: 'nearest', behavior: reduced ? 'auto' : 'smooth' })
  }, [active, reduced])

  // ── Robot placement frame hint (ADR-084 §2, role-keyed per ADR-090) ───────
  const robotHint = robotRole ? ROBOT_FRAME_HINT[robotRole] : undefined

  // ── IFC badge ──────────────────────────────────────────────────────────────
  const ifcEntry = ifcClass ? IFC_CLASS_MAP.get(ifcClass) : null

  // ── Place type badge + icon color override ────────────────────────────────
  const ptEntry = placeType ? PLACE_TYPE_MAP.get(placeType) : null
  const iconDef = robot ? ROBOT_MARK : rowMark(type, placeType)
  const iconColor = ptEntry ? ptEntry.color : iconDef.color

  // ── Visibility affordance (eye glyph + grey-out) ──────────────────────────
  // Single derivation point for "this row is hidden" (#4); a hidden row states
  // so without needing hover (#11) — see OutlinerRowMath.
  const canHover = hasFinePointer()
  const vis = visibilityAffordance({ visible, hovered, active, canHover })
  const del = deleteAffordance({ hovered, focused: deleteFocused, canHover })
  const dimStyle = { opacity: vis.contentOpacity, transition: iconTransition }
  const size = rowMetrics(canHover)
  const pinned = vis.hidden || !canHover
  const controlsShown = hovered || deleteFocused
  // One tooltip for the whole row: the full name, then what each badge means.
  const rowTitle = [
    name, robotHint,
    isCamera && 'Vision camera — the grasp search asks "can it be seen" from a camera',
    ifcEntry?.name, ptEntry?.label,
    !robot && linked.asSource && 'Links to another object',
    !robot && linked.asTarget && 'Another object links to this',
    linkedInside && 'Something inside is linked',
    hiddenInside && 'Something inside is hidden',
  ].filter(Boolean).join('\n')

  // ── Rename handlers ────────────────────────────────────────────────────────
  const startEdit = () => {
    setEditValue(name)
    setEditing(true)
  }
  const commitEdit = () => {
    const newName = editValue.trim() || name
    setEditing(false)
    callbacks.outlinerOnRename?.(id, newName)
  }
  const cancelEdit = () => setEditing(false)

  // ── Drag handlers ─────────────────────────────────────────────────────────
  const handleDragStart = (e) => {
    if (locked) { e.preventDefault(); return }
    setDraggingId(id)
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', id)
  }
  const handleDragEnd = () => setDraggingId(null)
  const handleDragOver = (e) => {
    if (!draggingId || draggingId === id) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
  }
  const handleDrop = (e) => {
    e.preventDefault()
    if (!draggingId || draggingId === id) return
    const dragged = draggingId
    setDraggingId(null)
    callbacks.outlinerOnReparent?.(dragged, id)
  }

  const isDragTarget = hovered && draggingId && draggingId !== id

  return (
    <div
      ref={rowRef}
      title={rowTitle}
      style={{
        position: 'relative',
        display: 'flex',
        alignItems: canHover ? 'flex-start' : 'center',
        minHeight: size.minHeight,
        lineHeight: ROW_LINE,
        padding: `${size.padY}px ${canHover ? 4 : 0}px ${size.padY}px ${(canHover ? 2 : 0) + depth * size.indent}px`,
        cursor: 'pointer',
        gap: 4,
        background: active
          ? rgba(COLOR.accent, 0.18)
          : hovered
            ? 'rgba(255,255,255,0.05)'
            : 'transparent',
        borderBottom: '1px solid transparent',
        outline: isDragTarget ? `2px solid ${COLOR.accent}` : 'none',
        outlineOffset: isDragTarget ? -2 : 0,
        opacity: draggingId === id ? 0.4 : 1,
        transition: rowTransition,
      }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onClick={() => callbacks.outlinerOnSelect?.(id)}
      draggable={type === 'frame' && !locked && !robot}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
    >
      {/* Opens and closes what the row holds. A row that holds nothing keeps the
          place, so marks line up; it carries no triangle (#495: one that does
          nothing when pressed is a lie). */}
      {open === null ? <span style={{ width: size.toggleWidth, flexShrink: 0 }} /> : (
        <button
          type="button"
          aria-label={open ? 'Collapse' : 'Expand'} aria-expanded={open}
          title={open ? 'Collapse' : 'Expand'}
          disabled={!onToggle}
          onClick={e => { e.stopPropagation(); onToggle?.() }}
          style={{
            width: size.toggleWidth, height: size.eyeHeight, flexShrink: 0, padding: 0,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            background: 'none', border: 'none', color: '#aaa', cursor: onToggle ? 'pointer' : 'default',
          }}
        >
          <svg width={canHover ? 11 : 16} height={canHover ? 11 : 16} viewBox="0 0 16 16" fill="none" stroke="currentColor"
               strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
            <path d={open ? TOGGLE_PATH.open : TOGGLE_PATH.closed} />
          </svg>
        </button>
      )}

      {/* Icon */}
      <span style={{ color: iconColor, fontSize: 12, flexShrink: 0, height: ROW_LINE, display: 'flex', alignItems: 'center', ...dimStyle }}
            title={iconDef.title} data-row-mark={robot ? 'robot' : type}>
        <RowMark mark={iconDef} />
      </span>

      {/* Name, then badges. The name is the row's first duty (#495): a badge that
          does not fit beside it goes to the next line instead of squeezing it —
          where a row is one line (`oneLine`) that line is not shown, and the
          tooltip says what the badge would. */}
      <div style={{ flex: 1, minWidth: 0, ...(size.oneLine ? { height: ROW_LINE, overflow: 'hidden' } : null), display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: 4, rowGap: 1 }}>
      {/* Name or inline rename input */}
      {editing ? (
        <input
          ref={inputRef}
          value={editValue}
          onChange={e => setEditValue(e.target.value)}
          onBlur={commitEdit}
          onKeyDown={e => {
            e.stopPropagation()
            if (e.key === 'Enter') { e.preventDefault(); inputRef.current?.blur() }
            if (e.key === 'Escape') { e.preventDefault(); inputRef.current?.removeEventListener('blur', commitEdit); cancelEdit() }
          }}
          style={{
            flex: 1, background: COLOR.backdropCenter, border: `1px solid ${COLOR.accent}`,
            borderRadius: 2, color: '#e8e8e8', fontSize: 12,
            fontFamily: 'sans-serif', padding: '0 3px', outline: 'none', minWidth: 0,
          }}
          onClick={e => e.stopPropagation()}
        />
      ) : (
        <span
          data-row-name
          style={{
            minWidth: 0, color: vis.nameColor, fontStyle: vis.nameStyle, fontSize: 12,
            overflow: 'hidden',
            ...(size.oneLine
              ? { maxWidth: '100%', whiteSpace: 'nowrap', textOverflow: 'ellipsis' }
              : { overflowWrap: 'anywhere', display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: 4 }),
            transition: rowTransition,
          }}
          onDoubleClick={e => { e.stopPropagation(); if (!robot) startEdit() }}
        >
          {name}
        </span>
      )}

      {/* What a badge means is in the row's tooltip (`rowTitle`). ROBOT is on the
          robot's own row — its frames sit under it; vision camera (ADR-164 D3). */}
      {robot && <WordBadge color="#5a9bf5" dimStyle={dimStyle}>ROBOT</WordBadge>}
      {isCamera && <WordBadge color={COLOR.revealTone} dimStyle={dimStyle}>CAMERA</WordBadge>}
      {ifcEntry && <WordBadge color={ifcEntry.color} dimStyle={dimStyle}>{ifcEntry.label}</WordBadge>}
      {ptEntry && <WordBadge color={ptEntry.color} dimStyle={dimStyle}>{ptEntry.name}</WordBadge>}
      </div>

      {/* Something hidden is inside this closed row (#11). Not the row's own eye. */}
      {hiddenInside && (
        <span data-row-hidden-inside style={{ color: COLOR.textSecondary, flexShrink: 0, height: ROW_LINE, display: 'flex', alignItems: 'center', ...dimStyle }}>
          <EyeIcon open={false} size={15} />
        </span>
      )}

      {/* Linked — one chain whichever way the links run (`LINK_MARK`). */}
      {(linkedInside || (!robot && (linked.asSource || linked.asTarget))) && (
        <span data-row-linked style={{ color: LINK_MARK.color, flexShrink: 0, height: ROW_LINE, display: 'flex', alignItems: 'center', ...dimStyle }}>
          <RowMark mark={LINK_MARK} />
        </span>
      )}

      {/* The row's controls. Revealed by hover they lie OVER the row's end, so at
          rest they take no width from the name; always shown (hidden row, touch)
          they have their own place. Neither moves anything on hover. */}
      <div data-row-controls style={{
        display: 'flex', alignItems: 'center', flexShrink: 0, height: size.eyeHeight,
        ...(canHover ? null : { borderLeft: `1px solid ${COLOR.border}` }),
        ...(pinned ? null : {
          position: 'absolute', right: 0, top: 0, padding: '3px 4px 3px 6px',
          background: COLOR.surfaceRaised, opacity: controlsShown ? 1 : 0,
          pointerEvents: controlsShown ? 'auto' : 'none', transition: iconTransition,
        }),
      }}>
      {/* Eye. On a VISIBLE row it stays a
          hover-revealed control; on a HIDDEN row it is pinned on as the status
          glyph, because nothing else on screen says the entity is not drawn
          (#11). Opacity/colour/glyph all come from the one derivation (#4). */}
      <span
        role="button"
        aria-label={vis.eyeTitle}
        aria-pressed={vis.hidden}
        title={vis.eyeTitle}
        onClick={e => { e.stopPropagation(); callbacks.outlinerOnVisible?.(id, !visible) }}
        style={{
          color: vis.eyeColor, flexShrink: 0,
          opacity: vis.eyeOpacity, transition: iconTransition,
          width: size.eyeWidth, height: size.eyeHeight, cursor: 'pointer',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
        }}
      >
        <EyeIcon open={vis.eyeOpen} size={size.eyeIcon} />
      </span>

      {/* Delete — reachable only while it can be seen (#495). Without hover it is
          not drawn at all: on touch the object toolbar's Delete does this. */}
      {del.present && <button
        title="Delete"
        aria-label="Delete"
        onFocus={() => setDeleteFocused(true)}
        onBlur={() => setDeleteFocused(false)}
        onClick={e => { e.stopPropagation(); callbacks.outlinerOnDelete?.(id) }}
        style={{
          color: '#888', fontSize: 10, flexShrink: 0,
          opacity: del.shown ? 1 : 0, pointerEvents: del.shown ? 'auto' : 'none', transition: iconTransition,
          lineHeight: 1, padding: '0 2px', cursor: 'pointer',
          background: 'none', border: 'none',
        }}
      >
        ✕
      </button>}
      </div>
    </div>
  )
}

// ── Panel ─────────────────────────────────────────────────────────────────────
// ── The semantic side (ADR-111) ──────────────────────────────────────────────
//
// The document's shared design variables. They are SELECTABLE (ADR-107) but have
// no body, so they cannot live in the geometry tree without turning that tree
// from "the structure of what exists" into "a list of what can be selected" —
// two meanings on one widget (§1.1). They get their own side instead.
//
// Rows are WINDOWS, not entrances (ADR-111 D2 / ADR-099 D1): clicking one calls
// the same `onSelectVariable` window the floor's matrix header already uses, and
// that goes through `SelectionManager.selectOnly` like everything else. The five
// verbs stay five — `SelectionOwnership.test.js` passes without being rebuilt,
// which is the check ADR-107 used for exactly this claim.
function SemanticSide({ summary, selectedRefs, callbacks }) {
  // Throws on an undeclared kind — the two zeros must SAY which zero they are
  // (原則 #31 / ADR-111 D4); one shared "empty" would misdirect one of them.
  const decl = semanticSideDeclaration(summary)
  const size = rowMetrics(hasFinePointer())

  if (summary.kind !== SEMANTIC_SIDE_KIND.VARIABLES) {
    return (
      <div style={{ padding: '10px 10px 8px', lineHeight: 1.5 }}>
        <div style={{ color: COLOR.textPrimary, fontSize: 11, marginBottom: 4 }}>{decl.headline}</div>
        <div style={{ color: COLOR.textSecondary, fontSize: 10 }}>{decl.detail}</div>
        {decl.exit && (
          <button
            onClick={() => callbacks[decl.exitCallback]?.()}
            style={{
              marginTop: 6, padding: 0, background: 'transparent', border: 'none',
              color: COLOR.infoTone, fontSize: 10, fontFamily: 'inherit',
              cursor: 'pointer', textDecoration: 'underline dotted', textAlign: 'left',
            }}
          >
            {decl.exit}
          </button>
        )}
      </div>
    )
  }

  return (
    <>
      <div data-variables-headline style={{ padding: '6px 10px 2px', color: COLOR.textSecondary, fontSize: 10 }}>
        {decl.headline}
        {/* The same count as the Matrix tab's badge — one function counts both
            (ADR-193 D2), so the two never disagree. */}
        {summary.open != null && (
          <span data-variables-open={summary.open} style={{ color: summary.open > 0 ? standingWords(STANDING.IN_CONFLICT).tone : COLOR.textSecondary }}>
            {' · '}{variablesToDecideWords(summary.open)}
          </span>
        )}
      </div>
      {summary.rows.map(row => {
        const active = selectedRefs.has(row.ref)
        const standing = row.standing ? standingWords(row.standing) : null
        return (
          <div
            key={row.ref}
            data-variable-row={row.ref}
            data-variable-standing={row.standing ?? undefined}
            onClick={() => callbacks.onSelectVariable?.(row.ref)}
            title={[row.description, `${row.ref}${row.unit ? ` [${row.unit}]` : ''}`].filter(Boolean).join('\n')}
            style={{
              display: 'flex', alignItems: 'flex-start', gap: 6,
              minHeight: size.minHeight, padding: '4px 6px 4px 10px', boxSizing: 'border-box',
              // Selection is painted with the ONE accent, exactly as the geometry
              // rows are (ADR-100 — colour says state, not kind). A variable row
              // and an entity row look selected the same way because they ARE the
              // same selection (ADR-107), just of a different member kind.
              background: active ? rgba(COLOR.accent, 0.18) : 'transparent',
              color: active ? COLOR.accent : COLOR.textPrimary,
              cursor: 'pointer',
            }}
          >
            {/* A shared variable is a number under negotiation, not a body — so
                it gets the constraint hue rather than an entity's. */}
            <span style={{ color: COLOR.snapTone, flexShrink: 0, height: ROW_LINE, display: 'flex', alignItems: 'center' }}>
              <RowMark mark={VARIABLE_MARK} />
            </span>
            {/* What the number is, in the document's own words, then the ref the
                other panels call it by (#495). */}
            <div style={{ flex: 1, minWidth: 0 }}>
              <div data-variable-name style={{
                fontSize: 12, lineHeight: ROW_LINE, overflow: 'hidden',
                fontFamily: row.description ? 'inherit' : 'monospace',
                ...(size.oneLine ? { whiteSpace: 'nowrap', textOverflow: 'ellipsis' } : { overflowWrap: 'anywhere' }),
              }}>
                {row.description ?? row.ref}
              </div>
              <div style={{ display: 'flex', flexWrap: size.oneLine ? 'nowrap' : 'wrap', alignItems: 'center', gap: '2px 4px', color: COLOR.textSecondary, fontSize: 10, lineHeight: '15px' }}>
                <span data-variable-ref style={{
                  minWidth: 0, fontFamily: row.description ? 'monospace' : 'inherit',
                  ...(size.oneLine ? { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } : { overflowWrap: 'anywhere' }),
                }}>
                  {row.description ? row.ref : 'no description'}
                </span>
                {/* Where it stands, in the words Properties and the Matrix use
                    (ADR-193 D1). While there is something to decide the word is the
                    way there: it opens the requirements panel on this variable. */}
                {standing && (standing.open ? (
                  <button
                    type="button"
                    data-open-in-requirements={row.ref}
                    title={`Open the requirements panel on ${row.ref}`}
                    onClick={e => { e.stopPropagation(); callbacks.onOpenVariableInRequirements?.(row.ref) }}
                    style={{
                      marginLeft: 'auto', flexShrink: 0, minHeight: size.minHeight, padding: size.oneLine ? '0 3px' : '0 10px',
                      background: 'transparent', border: `1px solid ${standing.tone}`, borderRadius: 3,
                      color: standing.tone, fontSize: 10, fontFamily: 'inherit', cursor: 'pointer', whiteSpace: 'nowrap',
                    }}
                  >
                    {standing.word} ▸
                  </button>
                ) : (
                  <span style={{ marginLeft: 'auto', flexShrink: 0, color: standing.tone, whiteSpace: 'nowrap' }}>{standing.word}</span>
                ))}
              </div>
            </div>
          </div>
        )
      })}
    </>
  )
}

// ── The semantic side's second section: grasp relations (ADR-164 D2) ─────────
//
// A grasp is a RELATION (object × tcp) derived from the document's declaration,
// not a body — so it lives on the semantic side, and a relation one of whose
// sides is gone stays as a ⚠ row instead of falling silently (DEF-035). Rows are
// windows: clicking one goes through `onSelectGraspRelation` → `selectOnly`.
function RelationSection({ summary, selectedRelations, callbacks }) {
  if (summary.kind === RELATION_SECTION_KIND.HIDDEN) return null
  const size = rowMetrics(hasFinePointer())
  return (
    <div data-testid="outliner-relations" style={{ borderTop: '1px solid #111', marginTop: 6 }}>
      <div style={{ padding: '6px 10px 2px', color: COLOR.textSecondary, fontSize: 10 }}>{summary.headline}</div>
      {summary.kind === RELATION_SECTION_KIND.NO_RELATIONS && (
        <div style={{ padding: '0 10px 6px', color: COLOR.textSecondary, fontSize: 10, lineHeight: 1.5 }}>{summary.detail}</div>
      )}
      {(summary.rows ?? []).map(row => {
        const words  = relationWordsFor(row.state)
        const active = selectedRelations.has(row.ref)
        return (
          <div
            key={row.ref}
            data-testid="outliner-relation-row"
            data-relation-state={row.state}
            onClick={() => callbacks.onSelectGraspRelation?.(row.ref)}
            title={words.detail ?? row.text}
            style={{
              display: 'flex', alignItems: 'center', gap: 6,
              minHeight: size.minHeight, padding: '3px 10px', boxSizing: 'border-box',
              // One accent for selection whatever the kind (ADR-100); a broken
              // row says so with the caution hue on its glyph and text.
              background: active ? rgba(COLOR.accent, 0.18) : 'transparent',
              color: active ? COLOR.accent : (words.broken ? COLOR.cautionTone : COLOR.textPrimary),
              cursor: 'pointer',
            }}
          >
            <span data-relation-mark={words.broken ? 'broken' : 'grasp'} style={{ color: words.broken ? COLOR.cautionTone : COLOR.infoTone, flexShrink: 0 }}>
              <RowMark mark={words.broken ? BROKEN_MARK : GRASP_MARK} />
            </span>
            <span style={{ fontSize: 11, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{row.text}</span>
          </div>
        )
      })}
    </div>
  )
}

/**
 * The panel's right edge: drag it (or ←/→ when focused) to change the width, double
 * click for the first width. It lies almost wholly outside the panel, so it takes no
 * press from the rows' own controls.
 */
function WidthHandle({ width, onWidth }) {
  const [drag, setDrag] = useState(null)   // { x, width } at the press
  const [lit, setLit] = useState(false)
  const end = () => setDrag(null)
  return (
    <div
      role="separator" aria-orientation="vertical" aria-label="Panel width" tabIndex={0}
      aria-valuenow={width} aria-valuemin={LEFT_DOCK.min} aria-valuemax={LEFT_DOCK.max}
      title="Drag to change the width · double-click to reset"
      onPointerDown={e => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); setDrag({ x: e.clientX, width }) }}
      onPointerMove={e => { if (drag) onWidth(drag.width + e.clientX - drag.x) }}
      onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}
      onDoubleClick={() => onWidth(LEFT_DOCK.initial)}
      onKeyDown={e => {
        const step = { ArrowLeft: -10, ArrowRight: 10 }[e.key]
        if (!step) return
        e.preventDefault(); e.stopPropagation()
        onWidth(width + step)
      }}
      onMouseEnter={() => setLit(true)} onMouseLeave={() => setLit(false)}
      onFocus={() => setLit(true)} onBlur={() => setLit(false)}
      style={{
        position: 'absolute', top: 0, bottom: 0, left: '100%', marginLeft: -2,
        width: hasFinePointer() ? 10 : 24, cursor: 'col-resize', touchAction: 'none', outline: 'none',
        borderLeft: `2px solid ${lit || drag ? COLOR.accent : 'transparent'}`,
      }}
    />
  )
}

export function Outliner() {
  const items      = useUIStore(s => s.outlinerItems)
  const activeId   = useUIStore(s => s.outlinerActiveId)
  const drawerOpen = useUIStore(s => s.outlinerDrawerOpen)
  const callbacks  = useUIStore(s => s.callbacks)
  // Onboarding tour anchor (ADR-065 Phase 6): while the open quest points at
  // "+ Add", the button breathes — Tier A affordance motion ("act here"),
  // derived from the SAME tour state + visibility predicate as the TourCard
  // so the card and the pulsed control cannot disagree (§1.1).
  const tour          = useUIStore(s => s.tour)
  const tourFacts     = useUIStore(s => s.tourFacts)
  const contextActive = useUIStore(s => s.context.active)
  const floorOpen     = useUIStore(floorIsOpen)
  const demoActive    = useUIStore(s => s.demo.active)
  const galleryOpen   = useUIStore(s => stageIs(s.stage, SCREEN_CLAIM.CONTEXT_TEMPLATE_GALLERY))
  const reduced       = useReducedMotion()

  // ── The navigator's two sides (ADR-111) ──────────────────────────────────
  const side      = useUIStore(s => s.outlinerSide)
  const setSide   = useUIStore(s => s.actions.outlinerSetSide)
  // "Is there a document?" has ONE authority (`ContextService.loaded`) and ONE
  // derivation (`documentAdopted`) — the same predicate the header's `requires`
  // gates read, so the two cannot disagree (原則 #25 / §1.1).
  const docPresent = useUIStore(documentAdopted)
  const variables  = useUIStore(s => s.context.variables)
  const standings  = useUIStore(s => s.context.variableStandings)
  // The DISPLAY COPY of the selection (ADR-107) — never the authority.
  const selection  = useUIStore(s => s.selection)
  const selectedRefs = selection.kind === SELECTION_KIND.VARIABLES
    ? new Set(selection.members)
    : new Set()
  const semantic = semanticSideSummary({ docPresent, variables: docPresent ? variables : null, standings })
  const graspRelations = useUIStore(s => s.context.graspRelations)
  const relationSection = relationSectionSummary({ docPresent, relations: graspRelations })
  const selectedRelations = selection.kind === SELECTION_KIND.RELATIONS
    ? new Set(selection.members)
    : new Set()
  const isMobile = useIsNarrowViewport()
  const toolbar  = useToolbarPresence()

  const add = navigatorAdd(side, semantic)
  const pulseAdd = side === NAVIGATOR_SIDE.GEOMETRY && tourVisible(tour, { contextActive, demoActive, galleryOpen, narrow: isMobile })
    && tourAnchor(tour, tourFacts) === 'outliner-add'
  const [draggingId, setDraggingId] = useState(null)

  const robots = useUIStore(s => s.context.robots.list)
  const picking = useUIStore(s => s.outlinerPicking)
  const dockWidth = useLeftDockWidth()
  const actions = useUIStore(s => s.actions)
  const rows = foldRows(outlinerRows(items, robots), useUIStore(s => s.outlinerOpenRows), picking)

  const translate = (!isMobile || drawerOpen) ? 'translateX(0)' : 'translateX(-100%)'

  return (
    <div style={{
      position: 'fixed',
      top: 40,
      left: 0,
      width: isMobile ? LEFT_DRAWER_WIDTH : dockWidth,
      // 下端は共有資源 (原則 #26 / ADR-106 D6)。場が下部に開いたら**退く** —
      // 覆われるのでも、消されるのでもない (右端で起きた 3 つの回避策の再演を避ける)。
      bottom: bottomEdgeOffset({ toolbar, tier: BOTTOM_TIER.DOCK, floorOpen }),
      background: '#1c1c1c',
      borderRight: '1px solid #111',
      color: '#e8e8e8',
      fontFamily: 'sans-serif',
      fontSize: 12,
      zIndex: 90,
      display: 'flex',
      flexDirection: 'column',
      userSelect: 'none',
      pointerEvents: 'auto',
      transform: translate,
      // The drawer arrives on `land` and leaves on `exit` (ADR-166 M4d4).
      transition: isMobile ? drawerMotion(drawerOpen, reduced) : undefined,
    }}>
      {/* Title bar — the side switch (ADR-111 D3).
          A DISPLAY switch, not an entity state: cardinality is always exactly 1
          (a navigator without a side does not exist), the transition has no
          guard, and nothing is derived from it, so it stays under 核 §1.4's
          threshold and gets a ledger row rather than a state machine.
          Both sides are always present — the semantic side is NOT removed when
          no document exists, because removing it would teach that the semantic
          layer does not exist until you adopt one (原則 #15 / D4). */}
      <div style={{
        display: 'flex',
        background: '#2b2b2b',
        borderBottom: '1px solid #111',
        flexShrink: 0,
      }}>
        {DECLARED_NAVIGATOR_SIDES.map(id => {
          const decl   = navigatorSideDeclaration(id)
          const active = side === id
          return (
            <button
              key={id}
              onClick={() => setSide(id)}
              title={decl.title}
              aria-pressed={active}
              style={{
                flex: 1, padding: '5px 6px',
                background: 'transparent', border: 'none',
                borderBottom: `2px solid ${active ? COLOR.infoTone : 'transparent'}`,
                color: active ? COLOR.textPrimary : COLOR.textSecondary,
                fontSize: 10, fontFamily: 'inherit',
                whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
                cursor: 'pointer',
              }}
            >
              {decl.label}
            </button>
          )
        })}
      </div>

      {/* Body — the residents of the current side */}
      <div style={{ flex: 1, overflowY: 'auto' }}>
        {side === NAVIGATOR_SIDE.GEOMETRY
          ? rows.map(({ key, item, depth, robot, open, linkedInside, hiddenInside }) => (
            <OutlinerRow
              key={key}
              item={item}
              robot={robot}
              open={open}
              linkedInside={linkedInside}
              hiddenInside={hiddenInside}
              onToggle={picking ? null : () => actions.outlinerToggleRow(key, !open)}
              depth={depth}
              active={item.id === activeId}
              callbacks={callbacks}
              draggingId={draggingId}
              setDraggingId={setDraggingId}
            />
          ))
          : (
            <>
              <SemanticSide summary={semantic} selectedRefs={selectedRefs} callbacks={callbacks} />
              <RelationSection summary={relationSection} selectedRelations={selectedRelations} callbacks={callbacks} />
            </>
          )}
      </div>

      {/* Footer — adds what THIS side lists; none while there is no file to add to. */}
      {add && <div style={{
        padding: '5px 6px',
        borderTop: '1px solid #111',
        display: 'flex',
        gap: 4,
        flexShrink: 0,
      }}>
        <button
          onClick={() => callbacks[add.callback]?.()}
          onMouseEnter={e => e.currentTarget.style.background = '#4a4a4a'}
          onMouseLeave={e => e.currentTarget.style.background = '#3c3c3c'}
          style={{
            flex: 1, padding: '4px 6px', minHeight: rowMetrics(hasFinePointer()).minHeight,
            background: '#3c3c3c', border: '1px solid #555',
            borderRadius: 3, color: '#e8e8e8', fontSize: 11,
            cursor: 'pointer', fontFamily: 'sans-serif',
            ...activeGlow(pulseAdd, reduced),
          }}
        >
          {add.label}
        </button>
      </div>}
      {!isMobile && <WidthHandle width={dockWidth} onWidth={actions.outlinerSetWidth} />}
    </div>
  )
}
