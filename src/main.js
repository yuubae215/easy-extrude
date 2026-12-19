/**
 * Entry point - assembles MVC components and starts the app
 */
import { createRoot }      from 'react-dom/client'
import { createElement }   from 'react'
import { UIShell }         from './components/UIShell.jsx'
import { SceneView }       from './view/SceneView.js'
import { UIView }          from './view/UIView.js'
import { UIViewBridge }    from './view/UIViewBridge.js'
import { GizmoView }       from './view/GizmoView.js'
import { OutlinerBridge }  from './view/OutlinerBridge.js'
import { AppController }   from './controller/AppController.js'
import { geometryEngine }   from './service/GeometryEngine.js'
import { constraintSolver } from './service/ConstraintSolver.js'
import { canCreateWebGL2Context } from './view/RenderCapability.js'
import { BOOT_OUTCOME } from './view/BootFailure.js'
import { hasFinePointer } from './view/Viewport.js'
import { BootFailureNotice } from './components/Boot/BootFailureNotice.jsx'

/**
 * Boot gate — the ONE place that decides how the boot ended (Issue #482,
 * PHILOSOPHY #1; STATE_TRANSITIONS §起動の結末). The 3D view is created first
 * and the shell is mounted only once it exists, because everything else
 * (gizmo, controller, every React panel's wiring) needs it.
 *
 * A throw anywhere in the synchronous boot lands here and is SHOWN, never left
 * as a blank page (PHILOSOPHY #11). Which notice is decided by asking the
 * browser, not by reading the error text:
 *   - no WebGL 2 context → NO_3D: the environment; say what to change.
 *   - 3D works           → EDITOR_ERROR: our bug; say so, and re-throw so the
 *                          error reaches the console and error tooling as before.
 * Both notices replace the shell on the same React root (render before commit
 * swaps the tree; no second root).
 */
const reactRoot = document.getElementById('react-ui-root')
const root = reactRoot ? createRoot(reactRoot) : null
try {
  startEditor(new SceneView())
} catch (err) {
  const outcome = canCreateWebGL2Context() ? BOOT_OUTCOME.EDITOR_ERROR : BOOT_OUTCOME.NO_3D
  root?.render(createElement(BootFailureNotice, { outcome, touch: !hasFinePointer() }))
  if (outcome === BOOT_OUTCOME.EDITOR_ERROR) throw err
  console.error('[boot] 3D view unavailable — showing the notice instead of the editor.', err)
}

/** Normal start: the 3D view exists, so the shell and everything wired to it can mount. */
function startEditor(sceneView) {
  // Mount the React UI overlay.
  root?.render(createElement(UIShell))

  // Start the Wasm geometry worker in the background (ADR-027).
  // The rest of the app boots synchronously and uses the JS fallback until
  // the worker signals ready (~20–100 ms).  Once ready, new geometry calls
  // are automatically dispatched to Wasm.
  geometryEngine.init().then(() => {
    console.info(`[GeometryEngine] ready — Wasm: ${geometryEngine.isWasmActive}`)
  })

  // Load the Wasm constraint solver on the main thread for synchronous per-frame math.
  // Uses the same .wasm binary as GeometryEngine but a separate instance with independent memory.
  constraintSolver.init().then(() => {
    console.info(`[ConstraintSolver] ready — Wasm: ${constraintSolver.isWasmActive}`)
  })

  const uiView       = new UIViewBridge(new UIView())
  const gizmoView    = new GizmoView(sceneView.camera, sceneView.controls)
  const outlinerView = new OutlinerBridge()
  outlinerView.enableReact()
  const controller   = new AppController(sceneView, uiView, gizmoView, outlinerView)

  // Hand UI sections to React — hides the corresponding UIView native elements.
  uiView.enableReactHeader()
  uiView.enableReactMobileToolbar()
  uiView.enableReactNPanel()
  uiView.enableReactExtrusionLabel()
  uiView.enableReactInfoBar()
  uiView.enableReactModals()
  uiView.enableReactContextMenu()
  uiView.enableReactAddMenu()
  uiView.enableReactLinkTypePicker()
  uiView.enableReactSemanticSuggestion()
  uiView.enableReactImportUI()
  uiView.enableReactOnboarding()

  controller.start()
}
