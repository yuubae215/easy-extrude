/**
 * SetRobotModelCommand — records a change of WHICH ARM a scene-only robot is
 * (ADR-179 D1) for undo/redo. Every write goes through the scene's single writer
 * (`SceneService.setRobotModel` — 原則 #1). A robot the DOCUMENT knows is
 * declared there instead (`ContextController.declareRobotModel` — one doc-edit),
 * the ADR-129 split by what the entity is, as for the hand.
 *
 * @param {string} baseFrameId
 * @param {string|null} before  model id, null = undeclared
 * @param {string|null} after
 * @param {import('../service/SceneService.js').SceneService} sceneService
 * @returns {{label: string, execute(): void, undo(): void}}
 */
export function createSetRobotModelCommand(baseFrameId, before, after, sceneService) {
  return {
    label: after == null ? 'Clear robot model' : 'Set robot model',
    execute() { sceneService.setRobotModel(baseFrameId, after) },
    undo()    { sceneService.setRobotModel(baseFrameId, before) },
  }
}
