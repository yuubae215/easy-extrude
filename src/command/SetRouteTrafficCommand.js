/**
 * SetRouteTrafficCommand — records a change of what passes along a Route that is only
 * on the screen (ADR-197 D11). One the DOCUMENT knows is declared there instead
 * (`ContextController.setRouteTraffic` — the ADR-129 split, as for flow nodes).
 *
 * @param {string} lineId
 * @param {object|null} before
 * @param {object|null} after
 * @param {import('../service/SceneService.js').SceneService} sceneService
 * @returns {{label: string, execute(): void, undo(): void}}
 */
export function createSetRouteTrafficCommand(lineId, before, after, sceneService) {
  return {
    label: 'Set what passes',
    execute() { sceneService.setRouteTraffic(lineId, after) },
    undo()    { sceneService.setRouteTraffic(lineId, before) },
  }
}
