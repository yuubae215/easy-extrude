/**
 * SetRobotTransfersCommand — records a change of WHAT a scene-only robot moves,
 * from where to where (ADR-178 S2), for undo/redo. Every write goes through the
 * scene's single writer (`SceneService.setRobotTransfers` — 原則 #1). A robot the
 * DOCUMENT knows is declared there instead (`ContextController.declareRobotTransfers`
 * — one doc-edit), the ADR-129 split, as for the model.
 *
 * @param {string} baseFrameId
 * @param {Array<{from: string, to: string, task?: string}>|null} before  ends are scene ids
 * @param {Array<{from: string, to: string, task?: string}>|null} after
 * @param {import('../service/SceneService.js').SceneService} sceneService
 * @returns {{label: string, execute(): void, undo(): void}}
 */
export function createSetRobotTransfersCommand(baseFrameId, before, after, sceneService) {
  return {
    label: 'Set transfers',
    execute() { sceneService.setRobotTransfers(baseFrameId, after) },
    undo()    { sceneService.setRobotTransfers(baseFrameId, before) },
  }
}
