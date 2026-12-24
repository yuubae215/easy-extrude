import { MeasureLine }     from '../domain/MeasureLine.js'
import { ImportedMesh }    from '../domain/ImportedMesh.js'
import { isOriginFrame }   from '../domain/originFrame.js'

/**
 * Why this frame's parent cannot be changed, or null. The one answer for a drag, the
 * dropdown and the menu. A frame fixed to another takes its position from there: a
 * new parent would not move it, and the left panel would then show the new parent
 * as moving with what the frame is fixed to (Issue #495).
 * @returns {string|null}
 */
export function reparentBlockedReason(scene, service, frame) {
  if (isOriginFrame(frame)) {
    const owner = scene.getObject(frame.parentId)?.name ?? 'its object'
    return `Moves with "${owner}". To move, rename or delete it, do that to "${owner}".`
  }
  const mounted = service.toolMountEditBlockedReason(frame)
  if (mounted) return mounted
  const fixed = service.getLinksOf(frame.id).find(l => l.jointType === 'fixed' && l.sourceId === frame.id)
  return fixed
    ? `Fixed to "${scene.getObject(fixed.targetId)?.name ?? '?'}". Unfasten it to change its parent.`
    : null
}

/**
 * What a frame can be put under (ADR-028), for the N panel's dropdown and the row
 * menu's "Change parent…". The same exclusions as `SceneService.reparentFrame`.
 * Every object has an `Origin`, so an `Origin` is named with its object.
 * @returns {{id: string, name: string}[]}
 */
export function frameParentOptions(scene, service, frame) {
  return [...scene.objects.values()]
    .filter(o => o.id !== frame.id && !(o instanceof MeasureLine) && !(o instanceof ImportedMesh)
      && !service._isDescendant(frame.id, o.id))
    .map(o => {
      const holder = isOriginFrame(o) ? scene.getObject(o.parentId) : null
      return { id: o.id, name: holder ? `${o.name} (${holder.name})` : o.name }
    })
}
