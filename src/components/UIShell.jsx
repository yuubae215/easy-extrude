import { useEffect, useRef, useState } from 'react'
import { useUIStore } from '../store/uiStore.js'
import { Header } from './Header/Header.jsx'
import { MobileToolbar } from './Toolbar/MobileToolbar.jsx'
import { OperationNumber } from './Toolbar/OperationNumber.jsx'
import { NPanel } from './NPanel/NPanel.jsx'
import { ExtrusionLabel } from './ExtrusionLabel/ExtrusionLabel.jsx'
import { InfoBar } from './InfoBar/InfoBar.jsx'
import { ModalLayer } from './Modal/ModalLayer.jsx'
import { ProjectionToggle } from './ProjectionToggle/ProjectionToggle.jsx'
import { RobotMeshLoadingNotice } from './RobotMeshLoadingNotice/RobotMeshLoadingNotice.jsx'
import { ContextMenu } from './ContextMenu/ContextMenu.jsx'
import { AddMenu } from './AddMenu/AddMenu.jsx'
import { LinkTypePicker } from './LinkTypePicker/LinkTypePicker.jsx'
import { SemanticSuggestion } from './SemanticSuggestion/SemanticSuggestion.jsx'
import { DragSuggestionTooltip } from './SemanticSuggestion/DragSuggestionTooltip.jsx'
import { ImportProgress } from './ImportUI/ImportProgress.jsx'
import { StepImportBar } from './ImportUI/StepImportBar.jsx'
import { Outliner } from './Outliner/Outliner.jsx'
import { Onboarding } from './Onboarding/Onboarding.jsx'
import { TermCoach } from './Onboarding/TermCoach.jsx'
import { TourCard } from './Onboarding/TourCard.jsx'
import { TouchTip } from './Chrome/TouchTip.jsx'
import { EmptyScenePrompt, NoLayoutNote } from './Onboarding/EmptyScenePrompt.jsx'
import { ContextDemoLayer } from './ContextDemo/ContextDemoLayer.jsx'
import { ContextLayer } from './Context/ContextLayer.jsx'
import { TrialBar } from './Context/TrialBar.jsx'
import { ApprovalBar } from './Context/ApprovalBar.jsx'
import { ManyBar } from './Context/ManyBar.jsx'
import { TemplateGallery } from './Context/TemplateGallery.jsx'
import { DocIntakeLayer } from './Doc/DocIntakeLayer.jsx'
import { HomeScreen } from './Home/HomeScreen.jsx'
import { HelpScreen } from './Help/HelpScreen.jsx'
import { OutcomeScreen } from './Outcomes/OutcomeScreen.jsx'
import { EquipmentScreen } from './Equipment/EquipmentScreen.jsx'
import { ChromeDefs, FieldAboveKeyboard, useBottomEdge } from './Chrome/ChromePrimitives.jsx'
import { SceneChecksHud } from './Chrome/SceneChecksHud.jsx'
import { useReducedMotion } from './Feedback/FeedbackPrimitives.jsx'
import { enterMotion, exitMotion } from '../view/ChromeMath.js'
import { BOTTOM_TIER, bottomEdgeOffset } from '../view/EdgeOccupancy.js'
import { COLOR, DURATION } from '../theme/tokens.js'
import { isNarrowViewport, hasFinePointer } from '../view/Viewport.js'

/**
 * React UI root — Phase 2d–2g + Phase 3 + Phase 4.
 *
 * Manages:
 * 1. Cursor sync: store → document.body
 * 2. Header: React replacement for UIView's 40px top bar
 * 3. MobileToolbar: React replacement for UIView's native mobile toolbar
 * 4. NPanel: React replacement for UIView's 200px right properties panel
 * 5. ToastStack: React-rendered toasts
 * 6. ExtrusionLabel: floating 3D extrusion amount label
 * 7. InfoBar: bottom keyboard-hints bar (desktop) / status bar (mobile)
 * 8. ModalLayer: RenameDialog, ConfirmDialog, ImportModal
 * 9. ProjectionToggle: ortho/perspective switch under the world gizmo (ADR-103)
 * 9a. RobotMeshLoadingNotice: why a new arm is not drawn yet, under ProjectionToggle, only while
 *     its realistic look is being built (ADR-150 D2; the ADR-149 toggle it replaced was removed by ADR-164 D5)
 * 9b. SceneChecksHud: scene-scope acceptance verdicts, outside the floor (ADR-105)
 * 10. ContextMenu: long-press / right-click context menu
 * 12. AddMenu: Shift+A add object menu
 * 13. LinkTypePicker: L-key SpatialLink type picker
 * 14. SemanticSuggestion: post-drag ADR-041 suggestion banner
 * 15. DragSuggestionTooltip: during-drag non-interactive tooltip
 * 16. ImportProgress: file import progress bar
 * 17. Outliner: scene collection left sidebar
 * 18. Onboarding: mobile first-visit gesture hint overlay
 *     TermCoach: a new word explained once, its real thing lit up (COACH tier, after the hint — ADR-188)
 *     EmptyScenePrompt: the first moves, in the middle, when the scene holds nothing (Issue #482)
 *     NoLayoutNote: why the 3D view is blank when the loaded requirements file has no layout (ADR-194 D3)
 * 19. TourCard: desktop onboarding tour quest card (ADR-065 Phase 6)
 * 20. DocIntakeLayer: document intake (Wizard / Intake) — the provisional address
 *     of the two input panels that left the floor (ADR-106 D3)
 */
export function UIShell() {
  const cursor = useUIStore(s => s.cursor)
  const toasts = useUIStore(s => s.toasts)

  useEffect(() => {
    document.body.style.cursor = cursor
  }, [cursor])

  return (
    <>
      <ChromeDefs />
      <FieldAboveKeyboard />
      <Header />
      <MobileToolbar />
      <OperationNumber />
      <NPanel />
      <ExtrusionLabel />
      <InfoBar />
      <ModalLayer />
      <ProjectionToggle />
      <RobotMeshLoadingNotice />
      <SceneChecksHud />
      <ContextMenu />
      <AddMenu />
      <LinkTypePicker />
      <SemanticSuggestion />
      <DragSuggestionTooltip />
      <ImportProgress />
      <Outliner />
      <Onboarding />
      <TermCoach />
      <TourCard />
      <EmptyScenePrompt />
      <NoLayoutNote />
      <ContextDemoLayer />
      <ContextLayer />
      <TrialBar />
      <ApprovalBar />
      <ManyBar />
      <StepImportBar />
      <TemplateGallery />
      <DocIntakeLayer />
      <HomeScreen />
      <HelpScreen />
      <OutcomeScreen />
      <EquipmentScreen />
      <ToastStack toasts={toasts} />
      <TouchTip />
    </>
  )
}

function ToastStack({ toasts }) {
  const dismissToast = useUIStore(s => s.actions.dismissToast)
  const reduced = useReducedMotion()
  // Both containers that can own the bottom edge (production floor + tutorial
  // Inspector) share one address (ADR-106 D2), so ONE predicate covers both —
  // and it lives in one place, or the fact acquires a copy per reader (§1.1).
  const isMobile  = isNarrowViewport()
  const edge   = useBottomEdge()

  // Keep a toast mounted through its exit fade after it leaves the live list
  // (manual dismiss OR auto-expire), so it fades out instead of popping (ADR-068
  // polish). Under reduced motion there is no exit phase — it just unmounts.
  const [exiting, setExiting] = useState([])
  const prevRef = useRef([])
  useEffect(() => {
    const live = new Set(toasts.map(t => t.id))
    const gone = prevRef.current.filter(t => !live.has(t.id))
    prevRef.current = toasts
    if (reduced || gone.length === 0) return
    setExiting(prev => [...prev, ...gone.filter(g => !prev.some(p => p.id === g.id))])
    const goneIds = new Set(gone.map(g => g.id))
    // Not cleared on the next change: another toast arriving during the fade would
    // cancel it, and the faded toast would keep its place for good.
    setTimeout(
      () => setExiting(prev => prev.filter(p => !goneIds.has(p.id))),
      DURATION.toastOut,
    )
  }, [toasts, reduced])

  const items = [...toasts, ...exiting.filter(e => !toasts.some(t => t.id === e.id))]
  if (items.length === 0) return null

  return (
    <div style={{
      position: 'fixed',
      // `96px` was a literal here — and it was the same literal on mobile, where
      // the toolbar alone eats 86px. That is the "patch at the call site" 原則 #26
      // forbids, and ADR-106's GSN predicted finding exactly one of them at the
      // bottom edge. The owner computes it now (Toast rides above the StoryBar /
      // floor header, hence its own tier).
      bottom: `${bottomEdgeOffset({ ...edge, tier: BOTTOM_TIER.TOAST })}px`,
      // Spans the screen minus a 16px gutter each side and centres its toasts
      // inside, rather than centring a box as wide as its text (ADR-157 D8): with
      // `left:50%` + `translateX(-50%)` a long reason ("The object "…": lift.along
      // must be one of …") ran off both edges of a phone and was cut in half.
      left: '16px',
      right: '16px',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      gap: '6px',
      pointerEvents: 'none',
      zIndex: 200,
    }}>
      {items.map(toast => {
        const isExiting = !toasts.some(t => t.id === toast.id)
        return (
        <div
          key={toast.id}
          onClick={() => !isExiting && dismissToast(toast.id)}
          style={{
            background: toast.type === 'error' ? '#7a1f1f'
                      : toast.type === 'warn'  ? '#5a4a1a'
                      : '#1e1e1e',
            color: COLOR.textPrimary,
            fontFamily: 'sans-serif',
            padding: '6px 14px',
            borderRadius: '4px',
            fontSize: '13px',
            // A reason is only a reason if all of it can be read (原則 #11):
            // wrap, and break a long ref or path rather than overflow the screen.
            maxWidth: '100%',
            whiteSpace: 'pre-line',   // a list keeps its lines
            overflowWrap: 'anywhere',
            textAlign: toast.msg.includes('\n') ? 'left' : 'center',
            pointerEvents: isExiting ? 'none' : 'auto',
            cursor: 'pointer',
            boxShadow: '0 2px 8px rgba(0,0,0,0.5)',
            // Entry slide-fade says "a new notification arrived", exit fade says
            // "it's done" (Tier A, ADR-065 Phase 3 / ADR-068); reduced motion
            // shows/removes it in place.
            ...(isExiting ? exitMotion(reduced, DURATION.toastOut)
                          : enterMotion(reduced, DURATION.toastIn)),
          }}
        >
          {toast.msg}
          {toast.action && (
            <button
              onClick={(e) => { e.stopPropagation(); if (!isExiting) toast.action.run() }}
              style={{
                marginLeft: 12, padding: '3px 10px',
                minHeight: hasFinePointer() ? undefined : 44,
                minWidth:  hasFinePointer() ? undefined : 44,
                background: 'transparent', color: COLOR.infoTone,
                border: `1px solid ${COLOR.infoTone}`, borderRadius: 3,
                fontSize: 'inherit', fontFamily: 'inherit', fontWeight: 'bold',
                cursor: 'pointer',
              }}
            >
              {toast.action.label}
            </button>
          )}
        </div>
        )
      })}
    </div>
  )
}
