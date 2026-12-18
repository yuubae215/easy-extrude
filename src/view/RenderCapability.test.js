import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { canCreateWebGL2Context } from './RenderCapability.js'

const docWith = (getContext) => ({ createElement: () => ({ getContext }) })

describe('canCreateWebGL2Context', () => {
  it('is false when the browser returns no webgl2 context (WebGL disabled / blocklisted)', () => {
    assert.equal(canCreateWebGL2Context(docWith(() => null)), false)
  })

  it('is false when asking for the context throws', () => {
    assert.equal(canCreateWebGL2Context(docWith(() => { throw new Error('blocked') })), false)
  })

  it('is true when a context comes back, asks for the name three r172 uses, and releases it', () => {
    const asked = []
    let released = 0
    const getContext = (name) => {
      asked.push(name)
      return { getExtension: () => ({ loseContext: () => { released++ } }) }
    }
    assert.equal(canCreateWebGL2Context(docWith(getContext)), true)
    assert.deepEqual(asked, ['webgl2'])
    assert.equal(released, 1)
  })
})
