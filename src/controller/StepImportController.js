/**
 * StepImportController — takes one STEP file from the person's device into the scene (ADR-217).
 *
 * Reading → checking (the shape stands see-through in 3D, the person says which axis is up)
 * → in the scene. Nothing of it touches the scene before `accept`. This is the one writer
 * of `uiStore.stepImport`, which the bar under the 3D view draws.
 *
 * @module controller/StepImportController
 */
import { STEP_PHASE, STEP_FAILURE, FILE_UP, boundsOfPoints, boundsTurnedUp, nameFromFile, turnedUp } from '../domain/stepImport.js'
import { busyWords } from '../view/StepImportWords.js'

export class StepImportController {
  /**
   * @param {{
   *   pickFile: (onFile: (file: File) => void) => void,
   *   read: (buffer: ArrayBuffer) => {answer: Promise<object>, stop: () => void},
   *   publish: (state: object|null) => void,
   *   makeRoom: () => void,
   *   showBar: () => void,
   *   say: (words: string) => void,
   *   placeFor: (bounds: import('../domain/stepImport.js').Bounds) => {dx: number, name: string}|null,
   *   createPreview: () => {show: (mesh: object, dx: number) => void, dispose: () => void},
   *   frame: (bounds: import('../domain/stepImport.js').Bounds) => void,
   *   currentView: () => object,
   *   returnToView: (view: object) => void,
   *   add: (name: string, mesh: object, original: import('../domain/stepImport.js').StepOriginal|null, dx: number) => void,
   *   now?: () => number,
   * }} deps  `makeRoom` clears the bar's place, `showBar` only what lies over it
   */
  constructor(deps) {
    this._deps = deps
    /** The import in progress, or null. Its identity is what a late answer is checked against. */
    this._job = null
  }

  /** Import STEP was pressed. A file already being read or checked keeps its place. */
  start() {
    if (this._job && this._job.phase !== STEP_PHASE.FAILED) { this._deps.showBar(); this._deps.say(busyWords(this._job)); return }
    this._deps.pickFile(file => { this.open(file) })
  }

  /** @param {File} file */
  async open(file) {
    this.close()
    this._deps.makeRoom()
    const job = { phase: STEP_PHASE.READING, filename: file.name, startedAt: (this._deps.now ?? Date.now)(), stop: null }
    this._job = job
    this._publish()

    const buffer = await file.arrayBuffer().catch(() => null)
    if (this._job !== job) return
    if (!buffer) { this._fail(job, STEP_FAILURE.FILE); return }
    const reading = this._deps.read(buffer)
    job.stop = reading.stop
    const answer = await reading.answer
    if (this._job !== job) return   // cancelled, or another file since
    job.stop = null
    if (answer.failure) { this._fail(job, answer.failure); return }
    Object.assign(job, {
      phase: STEP_PHASE.CHECKING, up: FILE_UP.Z, mesh: answer.mesh, missing: answer.missing ?? null, file: answer.file, bounds: boundsOfPoints(answer.mesh.positions),
      viewBefore: this._deps.currentView(), preview: this._deps.createPreview(),
    })
    this._publish()
    this._showPreview()
  }

  _fail(job, failure) {
    Object.assign(job, { phase: STEP_PHASE.FAILED, failure })
    this._publish()
  }

  /** @param {string} up  a `FILE_UP` */
  chooseUp(up) {
    if (this._job?.phase !== STEP_PHASE.CHECKING || this._job.up === up) return
    this._job.up = up
    this._publish()
    this._showPreview()
  }

  /** Put the shape into the scene as it stands. */
  accept() {
    const job = this._job
    if (job?.phase !== STEP_PHASE.CHECKING) return
    const beside = this._beside(job)
    this._leave()
    this._deps.add(nameFromFile(job.filename), this._worldMesh(job), job.file ? { up: job.up, file: job.file } : null, beside?.dx ?? 0)
  }

  /** Cancel, or close the reason why it failed. The scene and the view are as before. */
  close() {
    const view = this._job?.viewBefore
    this._leave()
    if (view) this._deps.returnToView(view)
  }

  _leave() {
    if (!this._job) return
    this._job.stop?.()
    this._job.preview?.dispose()
    this._job = null
    this._publish()
  }

  _worldMesh({ mesh, up }) {
    return { positions: turnedUp(mesh.positions, up), normals: mesh.normals && turnedUp(mesh.normals, up), indices: mesh.indices }
  }

  /** What the shape would start inside of, and how far beside it it goes instead (#620). */
  _beside({ bounds, up }) { return this._deps.placeFor(boundsTurnedUp(bounds, up)) }

  _showPreview() {
    const { min, max } = boundsTurnedUp(this._job.bounds, this._job.up), dx = this._beside(this._job)?.dx ?? 0
    this._job.preview.show(this._worldMesh(this._job), dx)
    this._deps.frame({ min: [min[0] + dx, min[1], min[2]], max: [max[0] + dx, max[1], max[2]] })
  }

  _publish() {
    const job = this._job
    if (!job) { this._deps.publish(null); return }
    const { phase, filename } = job
    switch (phase) {
      case STEP_PHASE.READING:  this._deps.publish({ phase, filename, startedAt: job.startedAt }); return
      case STEP_PHASE.FAILED:   this._deps.publish({ phase, filename, failure: job.failure }); return
      case STEP_PHASE.CHECKING: {
        const { min, max } = boundsTurnedUp(job.bounds, job.up)
        this._deps.publish({ phase, filename, up: job.up, missing: job.missing, beside: this._beside(job)?.name ?? null, size: max.map((top, i) => top - min[i]) })
        return
      }
      default: throw new Error(`StepImportController: undeclared phase "${phase}"`)
    }
  }
}
