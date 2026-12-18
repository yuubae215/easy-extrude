/**
 * RenderCapability — can this browser give the 3D view a drawing context?
 *
 * The question is asked ONLY after `new SceneView()` has thrown (the boot gate in
 * `src/main.js`), so a normal start never creates a second, throw-away context.
 * It separates two failures that look identical from the outside:
 *
 *   - the environment refused 3D (WebGL disabled, blocklisted GPU, a VM or a
 *     policy-locked PC) → tell the user what happened and what they can do;
 *   - the environment *can* draw and the constructor failed for another reason
 *     → a bug: re-throw, do not dress it up as "your browser" (#11 — say the
 *     true thing, not a convenient one).
 *
 * three r172's `WebGLRenderer` asks for `webgl2` only (WebGL 1 support was
 * removed upstream), so the probe asks for the same context name.
 */

/**
 * @param {{ createElement(tag: 'canvas'): { getContext(name: string): any } }} [doc]
 * @returns {boolean} true iff a WebGL 2 context can be created right now.
 */
export function canCreateWebGL2Context(doc = globalThis.document) {
  let gl = null
  try {
    gl = doc.createElement('canvas').getContext('webgl2')
  } catch {
    return false
  }
  if (!gl) return false
  // Hand the probe's context back at once: browsers cap live contexts (~16), and
  // this one is never drawn into.
  gl.getExtension?.('WEBGL_lose_context')?.loseContext()
  return true
}
