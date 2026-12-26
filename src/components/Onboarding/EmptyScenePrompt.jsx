import { useEffect, useState } from 'react'
import { useUIStore } from '../../store/uiStore.js'
import { useReducedMotion } from '../Feedback/FeedbackPrimitives.jsx'
import { enterMotion } from '../../view/ChromeMath.js'
import { COLOR, Z } from '../../theme/tokens.js'
import { hasFinePointer } from '../../view/Viewport.js'
import { useBottomEdge } from '../Chrome/ChromePrimitives.jsx'
import { APP_PURPOSE } from '../../view/AppPurpose.js'
import { EMPTY_SCENE_SETTLE_MS, emptyScenePromptVisible, emptySceneMoves } from '../../view/EmptyScenePrompt.js'
import { noLayoutNote, noLayoutNoteVisible } from '../../view/LayoutPresence.js'

/**
 * EmptyScenePrompt — with nothing in the scene, the middle of the screen offers
 * the first moves: add a box, start from a layout template, take the quest tour
 * (Issue #482). Each button presses the same callback as its usual entry.
 *
 * Not a screen claim: it covers no other surface (only its own card takes
 * clicks — the 3D view around it still orbits), and it stands only when no
 * stage / requirements panel / Document intake / guided story is up (`emptyScenePromptVisible`).
 * It waits `EMPTY_SCENE_SETTLE_MS` before showing, so a template load — which
 * empties the scene for a moment — does not flash it.
 *
 * Motion tier: Affordance (PHILOSOPHY #30) — `enterMotion`, none under reduced motion.
 */
export function EmptyScenePrompt() {
  const itemCount     = useUIStore(s => s.outlinerItems.length)
  const stageClaimed  = useUIStore(s => s.stage != null)
  const contextActive = useUIStore(s => s.context.active)
  const demoActive    = useUIStore(s => s.demo.active)
  const tourActive    = useUIStore(s => s.tour?.status === 'active')
  const docIntakeOpen = useUIStore(s => s.docIntake !== null)
  const importing     = useUIStore(s => s.stepImport !== null)
  const callbacks     = useUIStore(s => s.callbacks)
  const reduced       = useReducedMotion()

  const wanted = emptyScenePromptVisible({ itemCount, stageClaimed, contextActive, demoActive, docIntakeOpen, importing })
  const [settled, setSettled] = useState(false)
  useEffect(() => {
    if (!wanted) { setSettled(false); return }
    const t = setTimeout(() => setSettled(true), EMPTY_SCENE_SETTLE_MS)
    return () => clearTimeout(t)
  }, [wanted])
  if (!wanted || !settled) return null

  const moves = emptySceneMoves({ tourActive })
  const fine = hasFinePointer()

  return (
    // A row across the screen that takes no clicks itself; only the card does.
    <div style={{
      position: 'fixed', left: 0, right: 0, top: '38%',
      display: 'flex', justifyContent: 'center',
      // Under the header, whose menus drop over the middle of a phone's screen.
      pointerEvents: 'none', zIndex: Z.edgePanel,
    }}>
      <section
        data-empty-scene-prompt
        aria-labelledby="empty-scene-title"
        style={{
          pointerEvents: 'auto',
          width: 'min(300px, calc(100vw - 32px))', boxSizing: 'border-box',
          background: COLOR.surface, border: `1px solid ${COLOR.border}`, borderRadius: 8,
          padding: '14px 16px', color: COLOR.textPrimary,
          fontFamily: 'system-ui, -apple-system, sans-serif', fontSize: 12,
          boxShadow: '0 6px 24px rgba(0,0,0,0.45)',
          ...enterMotion(reduced),
        }}
      >
        <h2 id="empty-scene-title" style={{ fontSize: 14, margin: 0 }}>The scene is empty</h2>
        <p style={{ margin: '6px 0 10px', lineHeight: 1.5, color: COLOR.textSecondary }}>
          {APP_PURPOSE} Start with one of these:
        </p>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {moves.map(m => (
            <button
              key={m.id}
              type="button"
              data-empty-scene-move={m.id}
              onClick={() => callbacks[m.callback]?.()}
              style={{
                textAlign: 'left', background: COLOR.surfaceRaised, color: COLOR.textPrimary,
                border: `1px solid ${COLOR.border}`, borderRadius: 6, padding: '8px 10px',
                fontSize: 13, cursor: 'pointer', fontFamily: 'inherit',
              }}
            >
              {m.label}
            </button>
          ))}
        </div>
        {fine && (
          <p style={{ margin: '8px 0 0', fontSize: 11, color: COLOR.textSecondary }}>
            Shift+A lists everything you can add.
          </p>
        )}
      </section>
    </div>
  )
}

/**
 * NoLayoutNote — the 3D view's sentence when the loaded requirements file has no
 * layout and the scene holds nothing (ADR-194 D3). A requirements-only file puts
 * nothing in 3D by design; with the requirements panel open the empty-scene
 * prompt stands down, so the view was blank with no word, and read as broken
 * (2026-12-20). Text only — it takes no clicks, so the view around it still orbits.
 * It is part of the 3D view, so every panel and drawer lies over it.
 */
export function NoLayoutNote() {
  const itemCount      = useUIStore(s => s.outlinerItems.length)
  const contextActive  = useUIStore(s => s.context.active)
  const docLayoutCount = useUIStore(s => s.context.docMeta?.layoutCount)
  const { toolbar, floor } = useBottomEdge()
  const docIntakeOpen  = useUIStore(s => s.docIntake !== null)
  if (!contextActive || !noLayoutNoteVisible({ docLayoutCount, itemCount, docIntakeOpen, floor })) return null
  // Where + Add is depends on how the toolbar stands — on a phone it yields to
  // the open panel (ADR-194 D1), so the note says how to get it back.
  const note = noLayoutNote(toolbar)
  return (
    <div style={{
      position: 'fixed', left: 0, right: 0, top: '22%',
      display: 'flex', justifyContent: 'center', pointerEvents: 'none', zIndex: Z.sceneLabel,
    }}>
      <section data-no-layout-note style={{
        width: 'min(320px, calc(100vw - 32px))', boxSizing: 'border-box',
        background: 'rgba(30, 30, 30, 0.82)', border: `1px solid ${COLOR.border}`, borderRadius: 8,
        padding: '10px 14px', color: COLOR.textPrimary,
        fontFamily: 'system-ui, -apple-system, sans-serif', fontSize: 12,
      }}>
        <strong style={{ fontSize: 13 }}>{note.headline}</strong>
        <p style={{ margin: '4px 0 0', lineHeight: 1.5, color: COLOR.textSecondary }}>{note.detail}</p>
      </section>
    </div>
  )
}
