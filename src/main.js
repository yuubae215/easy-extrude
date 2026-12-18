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
import { RenderUnavailableNotice } from './components/Boot/RenderUnavailableNotice.jsx'

/**
 * Boot gate — the ONE place that decides whether the editor can start
 * (Issue #482, PHILOSOPHY #1). Everything below (gizmo, controller, every
 * React panel's wiring) needs the 3D view, so the view is created first and
 * the shell is mounted only once it exists.
 *
 * If the browser refuses a 3D context, `new SceneView()` throws inside three's
 * WebGLRenderer. That used to stop the boot in silence: a black viewport and
 * menus that did nothing. Now it is shown (PHILOSOPHY #11). A throw while 3D
 * IS available is a bug, not the user's environment — re-thrown as before.
 *
 * @returns {SceneView | null} null iff 3D is unavailable in this browser.
 */
function createSceneViewOrNull() {
  try {
    return new SceneView()
  } catch (err) {
    if (canCreateWebGL2Context()) throw err
    console.error('[boot] 3D view unavailable — showing the notice instead of the editor.', err)
    return null
  }
}

const reactRoot = document.getElementById('react-ui-root')
const sceneView = createSceneViewOrNull()
if (sceneView) startEditor(sceneView)
else if (reactRoot) createRoot(reactRoot).render(createElement(RenderUnavailableNotice))

/** Normal start: the 3D view exists, so the shell and everything wired to it can mount. */
function startEditor(sceneView) {
  // Mount the React UI overlay.
  if (reactRoot) {
    createRoot(reactRoot).render(createElement(UIShell))
  }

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
