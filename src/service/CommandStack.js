/**
 * CommandStack — Undo / Redo history manager (ADR-022)
 *
 * Usage pattern:
 *   After an operation is already applied, call push(cmd) to record it.
 *   Ctrl+Z → undo(), Ctrl+Y / Ctrl+Shift+Z → redo().
 */
export class CommandStack {
  /** Maximum number of undo entries before oldest is evicted. */
  static MAX = 50

  constructor() {
    /** @type {Array<{label: string, execute(): void, undo(): void}>} */
    this._undo = []
    /** @type {Array<{label: string, execute(): void, undo(): void}>} */
    this._redo = []
    /** Work entered the scene without a step of its own (an import) — see `hasWorkAtStake`. */
    this._unrecordedWork = false
    /** The newest step when the project was last saved or opened; null = no step yet. */
    this._savedAt = null
    /** @type {((landing: {phase: 'push'|'undo'|'redo', label: string, command: object}) => void)|null} */
    this._onLanding = null
  }

  /**
   * Register the single landing listener (ADR-065 Phase 2). Fired AFTER every
   * push/undo/redo with `{phase, label}` — the stack is the one authoritative
   * point where a core-modeling operation becomes a committed fact
   * (PHILOSOPHY #1), so presentation (landing effects) subscribes here instead
   * of patching every push call site. Presentation-only: a listener error is
   * contained (warn, never break the domain operation).
   * The landing also carries the command itself, so a listener can ask what the
   * operation DID by type (e.g. `command.addedEntity instanceof Solid`) instead
   * of parsing the display label (PHILOSOPHY #2 — PR #507 review).
   * @param {(landing: {phase: 'push'|'undo'|'redo', label: string, command: object}) => void} fn
   */
  setLandingListener(fn) {
    this._onLanding = fn
  }

  /** @param {'push'|'undo'|'redo'} phase @param {{label: string}} command */
  _notifyLanding(phase, command) {
    if (!this._onLanding) return
    try {
      this._onLanding({ phase, label: command.label, command })
    } catch (err) {
      console.warn('[CommandStack] landing listener failed:', err)
    }
  }

  /**
   * Record an already-executed command onto the undo stack.
   * Does NOT call command.execute() — the caller has already applied it.
   * Clears the redo stack.
   * @param {{label: string, execute(): void, undo(): void}} command
   */
  push(command) {
    this._undo.push(command)
    if (this._undo.length > CommandStack.MAX) this._undo.shift()
    this._redo = []
    this._notifyLanding('push', command)
  }

  /**
   * Whether `command` is the entry the next undo would take back.
   * @param {object} command
   */
  isTop(command) {
    return this._undo.length > 0 && this._undo[this._undo.length - 1] === command
  }

  /**
   * Record an already-executed command IN PLACE OF the one on top, so the two
   * steps come back with one undo (a move and the claim made on it — Issue #477
   * 決定 Q6). The replacement must undo to where `expected` started; that is
   * the caller's to build. Refuses (returns false, changes nothing) when
   * `expected` is no longer on top — another step landed in between, and
   * folding across it would take that step back too.
   * @param {object} expected     the entry being folded into
   * @param {{label: string, execute(): void, undo(): void}} replacement
   * @returns {boolean}
   */
  supersedeTop(expected, replacement) {
    if (!this.isTop(expected)) return false
    this._undo[this._undo.length - 1] = replacement
    this._redo = []
    this._notifyLanding('push', replacement)
    return true
  }

  /**
   * Take back the newest step when it is the one that added `entity`, and leave nothing to redo:
   * what it added was never made into anything.
   * @param {object} entity
   * @returns {boolean}  was it?
   */
  takeBackAdded(entity) {
    const cmd = this._undo.at(-1)
    if (!cmd || cmd.addedEntity !== entity) return false
    this._undo.pop()
    cmd.undo()
    this._notifyLanding('undo', cmd)
    return true
  }

  /**
   * Undo the most recent command.
   * @returns {{label: string} | null} The undone command, or null if stack is empty.
   */
  undo() {
    const cmd = this._undo.pop()
    if (cmd) {
      cmd.undo()
      this._redo.push(cmd)
      this._notifyLanding('undo', cmd)
    }
    return cmd ?? null
  }

  /**
   * Redo the most recently undone command.
   * @returns {{label: string} | null} The redone command, or null if stack is empty.
   */
  redo() {
    const cmd = this._redo.pop()
    if (cmd) {
      cmd.execute()
      this._undo.push(cmd)
      this._notifyLanding('redo', cmd)
    }
    return cmd ?? null
  }

  /**
   * Discard all history. Call on scene load / clear.
   */
  clear() {
    this._undo = []
    this._redo = []
    this._unrecordedWork = false
    this._savedAt = null
  }

  /**
   * Say that the user brought something into the scene that no step records (a
   * scene JSON import). Undo cannot take it back, and it is still theirs to lose.
   * Holds until the next project-open boundary (`clear()`).
   */
  noteUnrecordedWork() {
    this._unrecordedWork = true
  }

  /**
   * Say that the project was saved as it stands now. The steps stay undoable; what they
   * made is in the file (Issue 610).
   */
  noteSaved() {
    this._savedAt = this._undo.at(-1) ?? null
    this._unrecordedWork = false
  }

  /**
   * Whether leaving this scene would lose something the user did since it was last saved or
   * opened — the one answer `confirmReplaceScene` (ADR-134) and the page's own leaving read.
   * Not `canUndo`: an imported scene has no undo step (#499), and a saved one still has them.
   * Undoing past the save is a change again: the file no longer says what is on the screen.
   */
  get hasWorkAtStake() { return (this._undo.at(-1) ?? null) !== this._savedAt || this._unrecordedWork }

  get canUndo() { return this._undo.length > 0 }
  get canRedo() { return this._redo.length > 0 }

  /**
   * Current undo-stack depth — an observable session fact (ADR-065 Phase 4:
   * the milestone celebration input; Widening 2 allows session facts, never
   * cross-session persistence).
   */
  get depth() { return this._undo.length }
}
