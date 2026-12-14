import { describe, expect, it, vi } from 'vitest'
import { validTryOnType } from '../../../../../lib/config/modes'

// The slice imports isNewImage at runtime through the @/ alias, which vitest
// does not resolve here; the image helpers play no part in these tests
vi.mock('@/models', () => ({ isNewImage: () => false }))

const { tryOnSlice } = await import('./tryOnSlice')
const { reducer, actions } = tryOnSlice

// What the tryOn RPC handler dispatches for the options of one call
const tryOnCall = (options?: { tryOnType?: unknown }) =>
  actions.setTryOnType(validTryOnType(options?.tryOnType))

describe('tryOnSlice try-on type', () => {
  it('starts empty', () => {
    expect(reducer(undefined, { type: 'init' }).tryOnType).toBeNull()
  })

  it('a later call without the type resets it', () => {
    let state = reducer(undefined, tryOnCall({ tryOnType: 'ultra_fidelity' }))
    expect(state.tryOnType).toBe('ultra_fidelity')

    state = reducer(state, tryOnCall({}))
    expect(state.tryOnType).toBeNull()

    state = reducer(state, tryOnCall({ tryOnType: 'flash' }))
    state = reducer(state, tryOnCall())
    expect(state.tryOnType).toBeNull()
  })

  it('an unknown type is stored as none', () => {
    expect(reducer(undefined, tryOnCall({ tryOnType: 'ultra' })).tryOnType).toBeNull()
  })

  it('resetTryOnState clears it', () => {
    const state = reducer(undefined, tryOnCall({ tryOnType: 'flash' }))
    expect(reducer(state, actions.resetTryOnState()).tryOnType).toBeNull()
  })
})
