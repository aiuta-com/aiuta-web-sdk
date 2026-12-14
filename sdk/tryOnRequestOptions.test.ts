import { describe, expect, it } from 'vitest'
import { tryOnRequestOptions } from './tryOnRequestOptions'

const sizeFit = { sizeChart: 'chart-1', apiKey: 'naiz-key', partition: 'p1' }

describe('tryOnRequestOptions', () => {
  it('is undefined when nothing is set, as before', () => {
    expect(tryOnRequestOptions({})).toBeUndefined()
  })

  it('carries a try-on type that comes alone (an outfit start)', () => {
    expect(tryOnRequestOptions({ tryOnType: 'ultra_fidelity' })).toEqual({
      tryOnType: 'ultra_fidelity',
    })
  })

  it('carries the type beside gender and Size & Fit', () => {
    expect(tryOnRequestOptions({ gender: 'female', sizeFit, tryOnType: 'flash' })).toEqual({
      gender: 'female',
      sizeFit,
      tryOnType: 'flash',
    })
  })

  it('keeps the old shape, with no tryOnType key, when no type is set', () => {
    const options = tryOnRequestOptions({ gender: 'male', sizeFit })
    expect(options).toEqual({ gender: 'male', sizeFit })
    expect(options && 'tryOnType' in options).toBe(false)
  })
})
