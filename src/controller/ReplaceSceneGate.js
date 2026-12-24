/**
 * ReplaceSceneGate — the one question asked before a template replaces the scene
 * (ADR-134).
 *
 * A template load clears the scene AND the undo stack, so Undo cannot bring the
 * work back. When there is an undoable edit since the last project-open boundary
 * the user confirms first; an unedited scene has nothing to lose and proceeds
 * without friction.
 *
 * Every way of picking a template goes through here. The question used to be
 * written at each entrance, and two entrances (fork & edit, the layout cards)
 * never got it: they destroyed the user's own objects without a word (#499).
 *
 * @param {{_commandStack: {canUndo: boolean}, _uiView: {showConfirmDialog: Function}}} ctrl
 * @param {string} name — the template's title, as its card says it
 * @param {() => void} replace — performs the load; called at most once
 */
export function confirmReplaceScene(ctrl, name, replace) {
  if (!ctrl._commandStack.canUndo) { replace(); return }
  ctrl._uiView.showConfirmDialog(
    `Replace the current scene with "${name}"? What you made will be lost, and Undo cannot bring it back.`,
    (confirmed) => { if (confirmed) replace() },
    { title: 'Replace Scene', confirmLabel: 'Replace', danger: true },
  )
}
