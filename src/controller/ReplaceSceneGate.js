/**
 * ReplaceSceneGate — the one question asked before a document replaces the scene
 * (ADR-134).
 *
 * A document load (a template, a requirements file) clears the scene AND the undo
 * stack, so Undo cannot bring the work back. When the user edited or imported
 * something since the last project-open boundary they confirm first; an untouched
 * scene has nothing to lose and proceeds without friction.
 *
 * Every way of picking a template, and importing a requirements file, goes through here. The question used to be
 * written at each entrance, and two entrances (fork & edit, the layout cards)
 * never got it: they destroyed the user's own objects without a word (#499).
 *
 * @param {{_commandStack: {hasWorkAtStake: boolean}, _uiView: {showConfirmDialog: Function}}} ctrl
 * @param {string} name — the template's title as its card says it, or the file's name
 * @param {() => void} replace — performs the load; called at most once
 */
export function confirmReplaceScene(ctrl, name, replace) {
  if (!ctrl._commandStack.hasWorkAtStake) { replace(); return }
  ctrl._uiView.showConfirmDialog(
    `Replace the current scene with "${name}"? What you made will be lost, and Undo cannot bring it back.`,
    (confirmed) => { if (confirmed) replace() },
    { title: 'Replace Scene', confirmLabel: 'Replace', danger: true },
  )
}
