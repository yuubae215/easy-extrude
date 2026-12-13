/**
 * SetFlowNodeCommand — records a change of what a scene-only Solid is as a node
 * of the material flow (ADR-181 S1), for undo/redo. Every write goes through the
 * scene's single writer (`SceneService.setFlowNode` — 原則 #1). A Solid the
 * DOCUMENT knows is declared there instead (`ContextController.declareFlowNode`
 * — one doc-edit), the ADR-129 split, as for transfers.
 *
 * @param {string} solidId
 * @param {object|null} before
 * @param {object|null} after
 * @param {import('../service/SceneService.js').SceneService} sceneService
 * @returns {{label: string, execute(): void, undo(): void}}
 */
export function createSetFlowNodeCommand(solidId, before, after, sceneService) {
  return {
    label: 'Set node',
    execute() { sceneService.setFlowNode(solidId, after) },
    undo()    { sceneService.setFlowNode(solidId, before) },
  }
}
