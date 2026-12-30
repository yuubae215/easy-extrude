/**
 * DocEditCommand — generic undoable document-snapshot command (ADR-058 Phase 2).
 *
 * The before/after snapshot pattern (PHILOSOPHY #6) shared by every doc mutation
 * that goes through `applyContextDoc({regenerate:true})`: add an entry, edit an
 * entry in place, remove an entry, answer a question. `createAddDocEntryCommand`
 * is a thin specialization of this (kept for its call sites); `ContextController`'s
 * in-place edit / remove paths use this directly.
 *
 *   execute(): applyContextDoc(afterDoc,  regenerate:true)
 *   undo():    applyContextDoc(beforeDoc, regenerate:true)
 *
 * `regenerate: true` unless the caller says otherwise — a per-field edit can shift derived
 * geometry (a criterion value promotes a `stated` admissible to `derived`,
 * moving a zone), and on a spec-less doc regeneration is a safe no-op
 * (PHILOSOPHY #11: never silently skip a step that might matter).
 *
 * @param {import('../service/ContextService.js').ContextService} ctxService
 * @param {ContextDoc} beforeDoc — full doc snapshot BEFORE the mutation
 * @param {ContextDoc} afterDoc  — full doc snapshot AFTER the mutation
 * @param {string} label     — human-readable label for undo history
 * @param {object} viewContext — { camera, renderer, container }
 * @param {{regenerate?: boolean}} [options]  false: the edit is of something no geometry reads (a kept set of values, ADR-218)
 * @returns {{ label: string, execute(): Promise, undo(): Promise }}
 */
export function createDocEditCommand(ctxService, beforeDoc, afterDoc, label, viewContext, { regenerate = true } = {}) {
  return {
    label,
    execute() {
      return Promise.resolve(ctxService.applyContextDoc(afterDoc, viewContext, { regenerate }))
    },
    undo() {
      return Promise.resolve(ctxService.applyContextDoc(beforeDoc, viewContext, { regenerate }))
    },
  }
}

/** @typedef {import('../types/context-file').ContextDoc} ContextDoc */
