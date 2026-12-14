import { describe, expect, it } from 'vitest'
import { validTryOnType } from './modes'

describe('validTryOnType', () => {
  it('keeps the two API values', () => {
    expect(validTryOnType('flash')).toBe('flash')
    expect(validTryOnType('ultra_fidelity')).toBe('ultra_fidelity')
  })

  it('drops anything else, an absent value included', () => {
    for (const value of ['ultra', 'FLASH', 'Ultra Fidelity', '', 1, true, {}, null, undefined]) {
      expect(validTryOnType(value)).toBeNull()
    }
  })
})
