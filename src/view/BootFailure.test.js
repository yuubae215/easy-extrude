import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { BOOT_OUTCOME, bootFailureCopy } from './BootFailure.js'

const FAILURES = [BOOT_OUTCOME.NO_3D, BOOT_OUTCOME.EDITOR_ERROR]

describe('bootFailureCopy', () => {
  it('every failing outcome, on either device, has a title, a body and at least one action', () => {
    for (const o of FAILURES) for (const touch of [false, true]) {
      const c = bootFailureCopy(o, { touch })
      assert.ok(c.title && c.body, `${o}/${touch}`)
      assert.ok(c.actions.length >= 1, `${o}/${touch}`)
    }
  })

  it('the outcomes are exactly the declared three (adding one must add its copy)', () => {
    assert.deepEqual(Object.values(BOOT_OUTCOME).sort(), ['editor-error', 'no-3d', 'started'])
  })

  it('throws for STARTED and for an undeclared outcome', () => {
    assert.throws(() => bootFailureCopy(BOOT_OUTCOME.STARTED, { touch: false }))
    assert.throws(() => bootFailureCopy('no-scene', { touch: false }))
  })

  it('no-3D on a touch device does not send the user to a desktop-only setting', () => {
    const touch = bootFailureCopy(BOOT_OUTCOME.NO_3D, { touch: true }).actions.join(' ')
    assert.doesNotMatch(touch, /graphics acceleration|Settings › System/)
    const desk = bootFailureCopy(BOOT_OUTCOME.NO_3D, { touch: false }).actions.join(' ')
    assert.match(desk, /hardware acceleration/)
  })

  it('an app error never blames the browser, and offers a way to report it', () => {
    const c = bootFailureCopy(BOOT_OUTCOME.EDITOR_ERROR, { touch: false })
    assert.match(c.body, /not in your browser/)
    assert.ok(c.reportUrl)
  })
})
