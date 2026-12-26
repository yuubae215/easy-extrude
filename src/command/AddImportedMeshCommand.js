/**
 * AddImportedMeshCommand — records a shape taken in from a file for undo/redo (ADR-217).
 *
 * It carries no frames of its own (nothing can be mounted on an ImportedMesh), so the
 * entity is all there is to detach and put back. Pushed after the fact, like the other adds.
 *
 * @param {import('../domain/ImportedMesh.js').ImportedMesh} mesh
 * @param {import('../service/SceneService.js').SceneService} sceneService
 * @param {() => void}           onAfterUndo
 * @param {(id: string) => void} onAfterRedo  Called with the entity's id
 * @returns {{label: string, addedEntity: object, execute(): void, undo(): void}}
 */
export function createAddImportedMeshCommand(mesh, sceneService, onAfterUndo, onAfterRedo) {
  return {
    label: `Import "${mesh.name}"`,
    addedEntity: mesh,

    execute() {
      sceneService.reattachObject(mesh)
      mesh.meshView.setVisible(true)
      onAfterRedo(mesh.id)
    },

    undo() {
      sceneService.detachObject(mesh.id)
      mesh.meshView.setVisible(false)
      onAfterUndo()
    },
  }
}
