import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const mockJwtVerify = vi.fn()
vi.mock('jose', () => ({
  jwtVerify: (...args: any[]) => mockJwtVerify(...args),
}))

import {
  extractAccessTokenFromRequest,
  verifySupabaseAccessToken,
} from '../../lib/supabaseJwt.js'

describe('extractAccessTokenFromRequest', () => {
  it('extracts token from cookie header with furlo_session', () => {
    expect(extractAccessTokenFromRequest('furlo_session=TOKEN123', undefined)).toBe('TOKEN123')
  })

  it('extracts token from multiple cookies', () => {
    expect(
      extractAccessTokenFromRequest('other=val; furlo_session=SESS; more=x', undefined)
    ).toBe('SESS')
  })

  it('decodes URL-encoded cookie token', () => {
    expect(extractAccessTokenFromRequest('furlo_session=TOKEN%3D%3D', undefined)).toBe('TOKEN==')
  })

  it('extracts token from Authorization Bearer header', () => {
    expect(extractAccessTokenFromRequest(undefined, 'Bearer MY_TOKEN')).toBe('MY_TOKEN')
  })

  it('prioritizes cookie over Authorization header', () => {
    expect(
      extractAccessTokenFromRequest('furlo_session=COOKIE_TOKEN', 'Bearer AUTH_TOKEN')
    ).toBe('COOKIE_TOKEN')
  })

  it('returns null when neither cookie nor auth header is present', () => {
    expect(extractAccessTokenFromRequest(undefined, undefined)).toBeNull()
  })

  it('falls back to auth header when cookie does not contain furlo_session', () => {
    expect(
      extractAccessTokenFromRequest('other=val; test=123', 'Bearer MY_TOKEN')
    ).toBe('MY_TOKEN')
  })

  it('returns null when Authorization header lacks Bearer prefix', () => {
    expect(extractAccessTokenFromRequest(undefined, 'Basic MY_TOKEN')).toBeNull()
  })

  it('returns null when cookie is empty string and no auth header', () => {
    expect(extractAccessTokenFromRequest('', undefined)).toBeNull()
  })
})

describe('verifySupabaseAccessToken', () => {
  const originalSupabaseSecret = process.env.SUPABASE_JWT_SECRET
  const originalJwtSecret = process.env.JWT_SECRET

  beforeEach(() => {
    mockJwtVerify.mockReset()
  })

  afterEach(() => {
    if (originalSupabaseSecret !== undefined) {
      process.env.SUPABASE_JWT_SECRET = originalSupabaseSecret
    } else {
      delete process.env.SUPABASE_JWT_SECRET
    }

    if (originalJwtSecret !== undefined) {
      process.env.JWT_SECRET = originalJwtSecret
    } else {
      delete process.env.JWT_SECRET
    }
  })

  it('returns null for null token', async () => {
    expect(await verifySupabaseAccessToken(null)).toBeNull()
  })

  it('returns null for undefined token', async () => {
    expect(await verifySupabaseAccessToken(undefined)).toBeNull()
  })

  it('returns null for empty string token', async () => {
    expect(await verifySupabaseAccessToken('')).toBeNull()
  })

  it('returns null for whitespace only token', async () => {
    expect(await verifySupabaseAccessToken('   ')).toBeNull()
  })

  it('returns null when no JWT secret is set', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    delete process.env.SUPABASE_JWT_SECRET
    delete process.env.JWT_SECRET
    expect(await verifySupabaseAccessToken('any-token')).toBeNull()
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('SUPABASE_JWT_SECRET is not set'))
    warn.mockRestore()
  })

  it('returns null for invalid token format when secret is set', async () => {
    process.env.SUPABASE_JWT_SECRET = 'super-secret-test-key-at-least-32-chars-long'
    mockJwtVerify.mockRejectedValue(new Error('Invalid token format'))
    expect(await verifySupabaseAccessToken('invalid.jwt.token')).toBeNull()
  })

  it('returns payload.sub for valid JWT', async () => {
    process.env.SUPABASE_JWT_SECRET = 'super-secret-test-key-at-least-32-chars-long'
    mockJwtVerify.mockResolvedValue({
      payload: { sub: 'user-id-123' },
    })
    const result = await verifySupabaseAccessToken('valid.jwt.token')
    expect(result).toEqual({ sub: 'user-id-123' })
  })

  it('returns null when jwtVerify throws', async () => {
    process.env.SUPABASE_JWT_SECRET = 'super-secret-test-key-at-least-32-chars-long'
    mockJwtVerify.mockRejectedValue(new Error('verification failed'))
    const result = await verifySupabaseAccessToken('bad.jwt.token')
    expect(result).toBeNull()
  })

  it('returns null when payload has no sub field', async () => {
    process.env.SUPABASE_JWT_SECRET = 'super-secret-test-key-at-least-32-chars-long'
    mockJwtVerify.mockResolvedValue({
      payload: { email: 'user@test.com' },
    })
    const result = await verifySupabaseAccessToken('token.without.sub')
    expect(result).toBeNull()
  })

  it('returns null when payload has empty sub', async () => {
    process.env.SUPABASE_JWT_SECRET = 'super-secret-test-key-at-least-32-chars-long'
    mockJwtVerify.mockResolvedValue({
      payload: { sub: '' },
    })
    const result = await verifySupabaseAccessToken('token.with.empty.sub')
    expect(result).toBeNull()
  })
})
