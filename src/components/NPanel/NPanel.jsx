import { useRef } from 'react'
import { useUIStore } from '../../store/uiStore.js'
import { NPanelGeneric, SpatialLinksSection } from './NPanelGeneric.jsx'
import { NPanelFrame }   from './NPanelFrame.jsx'
import { NPanelLink }    from './NPanelLink.jsx'
import { NPanelVariable } from './NPanelVariable.jsx'
import { RelationDeclarations } from './declarations/GraspDeclarations.jsx'
import { EntityChecks }  from './EntityChecks.jsx'
import { EntityRelations } from './EntityRelations.jsx'
import { GraspSearchPanel } from '../Grasp/GraspSearchPanel.jsx'
import { ParametricAssetPanel } from '../Context/ParametricAssetPanel.jsx'
import { BOTTOM_TIER, bottomEdgeOffset, rightCornerTop, rightCornerHeight } from '../../view/EdgeOccupancy.js'
import { useIsNarrowViewport, useBottomEdge } from '../Chrome/ChromePrimitives.jsx'
import { useReducedMotion } from '../Feedback/FeedbackPrimitives.jsx'
import { drawerMotion } from '../../view/ChromeMath.js'
import { glossary, TERM } from '../../view/Glossary.js'
import { TermHint } from '../Chrome/TermHint.jsx'
import { propertiesTabSubject } from '../../view/PropertiesTab.js'
import { hasFinePointer } from '../../view/Viewport.js'
import { COLOR, Z } from '../../theme/tokens.js'
import { PROPERTIES_GROUP, groupRowsFor, declarationsAttention } from '../../view/PropertiesGroups.js'
import { PropertiesGroup, usePropertiesGroups } from './PropertiesGroup.jsx'


/**
 * NPanel — the right dock: what you selected, and what you can do to it.
 *
 * Positioning: `fixed, top:40px, right:0, width:200px`; the bottom is owned by
 * `EdgeOccupancy` (原則 #26) because the floor shares that edge (ADR-106 D6).
 *
 * ## The only permanent resident of the right edge (ADR-106 D2)
 *
 * There used to be three claimants on `right: 0` — this panel (200px), the
 * production floor (280px) and the tutorial Inspector (280px) — and one collision
 * being worked around three separate ways. This file held the first workaround:
 * `right: inspectorOpen ? '280px' : '0'`, a shift that only ever fired during the
 * tutorial. Both 280px residents moved to the bottom, so the shift has nothing
 * left to dodge and the panel no longer disappears when the floor opens.
 *
 * ## What it hosts (ADR-105 D5 / ADR-106 D3)
 *
 * Entity-scope discovery (`EntityChecks`) and, when they are live, the two panels
 * that used to be floor tabs but are about the selected thing rather than about
 * an agreement: grasp-search results and the parametric-asset viewer.
 *
 * Desktop: display block/none driven by nPanelVisible
 * Mobile:  always in DOM, translateX(100%) when hidden (`drawerMotion` — arrives
 *          on `land`, leaves on `exit`, ADR-166 M4d4)
 *
 * Backdrop: rendered when backdropCallback !== null (mobile drawer mode)
 */
export function NPanel() {
  const nPanelVisible  = useUIStore(s => s.nPanelVisible)
  const nPanelData     = useUIStore(s => s.nPanelData)
  const mode           = useUIStore(s => s.mode)
  const backdropCb     = useUIStore(s => s.backdropCallback)
  const grasp          = useUIStore(s => s.context.grasp)
  const assetViewer    = useUIStore(s => s.context.assetViewer)
  const isMobile       = useIsNarrowViewport()
  const reduced        = useReducedMotion()
  const callbacks      = useUIStore(s => s.callbacks)
  const selection      = useUIStore(s => s.selection)
  const outlinerItems  = useUIStore(s => s.outlinerItems)
  const relations      = useUIStore(s => s.context.graspRelations?.list)
  const robots         = useUIStore(s => s.context.robots?.list)
  const fallbacks      = useUIStore(s => s.robotMeshFallbacks)
  const attention      = declarationsAttention(nPanelData, { robots: robots ?? [], fallbacks })
  const term           = glossary(TERM.PROPERTIES_PANEL)
  const panelRef = useRef(null)
  const [groupsOpen, toggleGroup] = usePropertiesGroups(panelRef)

  const edge = useBottomEdge()
  const bottom = bottomEdgeOffset({ ...edge, tier: BOTTOM_TIER.DOCK })

  const panelStyle = {
    position:    'fixed',
    top:         '40px',
    right:       '0',
    width:       '200px',
    background:  '#2b2b2b',
    borderLeft:  '1px solid #1a1a1a',
    color:       '#e8e8e8',
    fontFamily:  'sans-serif',
    fontSize:    '12px',
    zIndex:      '90',
    bottom:      `${bottom}px`,
    overflowY:   'auto',
    scrollPaddingTop: '40px',   // the sticky heading covers the first ~30px
    pointerEvents: 'auto',
    ...(isMobile ? {
      display:    'block',
      transition: drawerMotion(nPanelVisible, reduced),
      transform:  nPanelVisible ? 'translateX(0)' : 'translateX(100%)',
    } : {
      display:    nPanelVisible ? 'block' : 'none',
      transition: undefined,
      transform:  'none',
    }),
  }

  return (
    <>
      {/* Backdrop (mobile drawer) */}
      {backdropCb && (
        <div
          onClick={backdropCb}
          style={{
            position: 'fixed',
            top: '40px', bottom: `${bottom}px`, left: '0', right: '0',
            background: 'rgba(0,0,0,0.5)',
            zIndex: '80',
            pointerEvents: 'auto',
          }}
        />
      )}

      {/* Closed, the panel keeps a tab on the right edge (#496): the panel is
          discoverable without the N key, and the tab names what it would show,
          so a selection visibly waits there — without the panel covering the
          right 200px of the 3D view on every click. Desktop only: the narrow
          layout has the header's Properties button, and a tab would take width
          the small screen does not have (#492). Rendered HERE, as the panel's
          own closed state, so the right edge keeps one resident (ADR-106 D2). */}
      {!isMobile && !nPanelVisible && (
        <PropertiesTab
          label={term.label}
          explain={term.explain}
          subject={propertiesTabSubject({ selection, outlinerItems, relations: relations ?? [] })}
          onOpen={() => callbacks.onNPanelToggle?.()}
        />
      )}

      <div ref={panelRef} style={panelStyle}>
        {/* The panel's one name (#496 — it was "Item" here, "N-panel" in
            tooltips and "the right panel" in the Outliner's prose). The close
            button is the way out that is not a key (原則 #14 — every input gets
            an exit); N still toggles. */}
        {/* Sticky (#514): the panel scrolls, and after a press far down — the
            Resolve button on a phone — the close button must still be on screen. */}
        <div style={{
          position: 'sticky',
          top: 0,
          zIndex: 1,
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          padding: '4px 4px 4px 10px',
          background: '#3a3a3a',
          borderBottom: '1px solid #1a1a1a',
          fontSize: '12px',
          fontWeight: 'bold',
          color: '#e8e8e8',
          letterSpacing: '0.05em',
        }}>
          <span data-properties-heading style={{ flex: 1 }}>{term.label}<TermHint term={TERM.PROPERTIES_PANEL} /></span>
          <button
            type="button"
            data-properties-close
            aria-label={`Close ${term.label}`}
            title={`Close ${term.label}${hasFinePointer() ? ' (N)' : ''}`}
            onClick={() => callbacks.onNPanelToggle?.()}
            style={{
              background: 'none', border: 'none', color: COLOR.textSecondary,
              cursor: 'pointer', fontSize: '14px', lineHeight: 1, padding: '2px 6px',
            }}
          >
            ▸
          </button>
        </div>

        {/* Content — swapped based on entity type. An object's and a frame's body
            is split across the four groups (#496, ADR-203 / view/PropertiesGroups.js);
            every other body sits above the two permanent groups, Checks and Relations. */}
        {nPanelData?.type === 'generic'  && <NPanelGeneric  data={nPanelData} part="head" />}
        {nPanelData?.type === 'frame'    && <NPanelFrame    data={nPanelData} part="head" />}
        {nPanelData?.type === 'link'     && <NPanelLink     data={nPanelData} />}
        {/* A shared design variable is the second selectable kind (ADR-107):
            the panel talks about whatever is selected, and the kind decides the
            body. Which body belongs to which kind is declared in
            `view/SelectionKinds.js`, not inferred here. */}
        {nPanelData?.type === 'variable' && <NPanelVariable data={nPanelData} />}
        {/* A grasp relation is the third selectable kind (ADR-164 D2) — its body
            is its own declarations (how to grasp, how to lift, which hand). */}
        {nPanelData?.type === 'relation' && <RelationDeclarations objectRef={nPanelData.objectRef} />}

        {!nPanelData && (
          <div data-properties-empty style={{ padding: '10px', color: COLOR.textSecondary, lineHeight: 1.5 }}>
            {mode === 'edit'
              ? 'The place and size show here once something is drawn.'
              : 'Nothing is selected. Select an object to see its place and size.'}
          </div>
        )}

        {groupRowsFor(nPanelData).map(({ id, contents }) => (
          <PropertiesGroup key={id} id={id} contents={contents} attention={id === PROPERTIES_GROUP.DECLARATIONS ? attention : null} open={groupsOpen[id]} onToggle={toggleGroup}>
            {id === PROPERTIES_GROUP.SHAPE && (
              <>
                {nPanelData?.type === 'frame'
                  ? <NPanelFrame data={nPanelData} part="shape" />
                  : <NPanelGeneric data={nPanelData} part="shape" />}
                {/* Parametric asset viewer (ADR-063 Phase 4) — the sliders shape
                    the object, so they sit with its size. */}
                {assetViewer && <ParametricAssetPanel />}
              </>
            )}
            {id === PROPERTIES_GROUP.CHECKS && (
              <>
                {/* Entity-scope validation, beside the thing it is about (ADR-105 D5).
                    PERMANENT slot, selection or not (ADR-110 D2 / 原則 #15) — the
                    path from "nothing selected" into grasp search stays visible,
                    disabled with its reason. */}
                <EntityChecks />
                {/* Grasp-search results, beside the robot they are about (ADR-105 D5 /
                    ADR-106 D3). `context.grasp` is non-null only once the FSM has
                    been seeded, so the section is its own availability. */}
                {grasp && <GraspSearchPanel />}
              </>
            )}
            {id === PROPERTIES_GROUP.RELATIONS && (
              <>
                {nPanelData?.type === 'generic' && <NPanelGeneric data={nPanelData} part="relations" />}
                {nPanelData?.type === 'frame' && <NPanelFrame data={nPanelData} part="relations" />}
                {nPanelData?.type === 'frame' && nPanelData.spatialLinks && (
                  <SpatialLinksSection
                    links={nPanelData.spatialLinks}
                    currentEntityId={nPanelData.currentEntityId}
                    getEntityName={nPanelData.getEntityName}
                    onDelete={nPanelData.onDeleteSpatialLink}
                  />
                )}
                {/* The declared relations (ADR-168 S1b) — also a permanent slot. */}
                <EntityRelations />
              </>
            )}
            {id === PROPERTIES_GROUP.DECLARATIONS && (nPanelData?.type === 'frame'
              ? <NPanelFrame data={nPanelData} part="declarations" />
              : <NPanelGeneric data={nPanelData} part="declarations" />)}
          </PropertiesGroup>
        ))}

        {/* Outside an object, the asset sliders keep their own place below. */}
        {assetViewer && nPanelData?.type !== 'generic' && <ParametricAssetPanel />}
      </div>
    </>
  )
}

/**
 * The closed panel's tab. A button, so it is reachable by Tab and announced as
 * collapsed (`aria-expanded`).
 */
function PropertiesTab({ label, explain, subject, onOpen }) {
  return (
    <button
      type="button"
      data-properties-tab
      aria-expanded="false"
      title={`${explain}${hasFinePointer() ? ' (N)' : ''}`}
      onClick={onOpen}
      style={{
        position:     'fixed',
        // Under the gizmo and the PERSP toggle — the stack is EdgeOccupancy's.
        top:          `${rightCornerTop('properties-tab')}px`,
        minHeight:    `${rightCornerHeight('properties-tab')}px`,
        boxSizing:    'border-box',
        right:        '0',
        zIndex:       Z.edgePanel,
        maxWidth:     '180px',
        display:      'flex',
        flexDirection: 'column',
        alignItems:   'flex-start',
        gap:          '1px',
        padding:      '5px 8px 5px 10px',
        background:   COLOR.surfaceRaised,
        border:       `1px solid ${COLOR.border}`,
        borderRight:  'none',
        borderRadius: '6px 0 0 6px',
        color:        COLOR.textPrimary,
        fontFamily:   'sans-serif',
        fontSize:     '12px',
        cursor:       'pointer',
        textAlign:    'left',
        pointerEvents: 'auto',
      }}
    >
      <span style={{ fontWeight: 'bold' }}>◂ {label}</span>
      {subject && (
        <span
          data-properties-tab-subject
          style={{ color: COLOR.textSecondary, fontSize: '11px', maxWidth: '160px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
        >
          {subject}
        </span>
      )}
    </button>
  )
}

// `useIsMobile()` はここに在った (Header / MobileToolbar にも同じ実装のコピーが
// 在った)。判定は `view/Viewport.js`、購読は `useIsNarrowViewport()` ただ 1 つ
// (ADR-114 / §1.1)。
