import { describe, it, expect } from 'vitest'
import { normalizeEmail, getEmailFromAuthBody } from '../../lib/authIdentity.js'

describe('normalizeEmail', () => {
  it('lowercases uppercase email', () => {
    expect(normalizeEmail('User@Example.COM')).toBe('user@example.com')
  })

  it('trims whitespace', () => {
    expect(normalizeEmail('  user@example.com  ')).toBe('user@example.com')
  })

  it('returns valid email unchanged', () => {
    expect(normalizeEmail('valid@email.com')).toBe('valid@email.com')
  })

  it('returns null for empty string', () => {
    expect(normalizeEmail('')).toBeNull()
  })

  it('returns null for whitespace-only string', () => {
    expect(normalizeEmail('  ')).toBeNull()
  })

  it('returns null for null', () => {
    expect(normalizeEmail(null)).toBeNull()
  })

  it('returns null for undefined', () => {
    expect(normalizeEmail(undefined)).toBeNull()
  })

  it('returns null for a number', () => {
    expect(normalizeEmail(123)).toBeNull()
  })

  it('returns null for an object', () => {
    expect(normalizeEmail({})).toBeNull()
  })

  it('returns null for an array', () => {
    expect(normalizeEmail([])).toBeNull()
  })
})

describe('getEmailFromAuthBody', () => {
  it('extracts and normalizes email from body', () => {
    const req = { body: { email: 'User@Test.COM' } } as any
    expect(getEmailFromAuthBody(req)).toBe('user@test.com')
  })

  it('returns null when body.email is null', () => {
    const req = { body: { email: null } } as any
    expect(getEmailFromAuthBody(req)).toBeNull()
  })

  it('returns null when body has no email field', () => {
    const req = { body: {} } as any
    expect(getEmailFromAuthBody(req)).toBeNull()
  })

  it('returns null when body is undefined', () => {
    const req = { body: undefined } as any
    expect(getEmailFromAuthBody(req)).toBeNull()
  })
})
