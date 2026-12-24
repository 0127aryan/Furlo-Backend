import { describe, it, expect, vi, beforeEach } from 'vitest'

import { rateLimitMiddleware } from '../../lib/rateLimitMiddleware.js'
import * as rateLimitStore from '../../lib/rateLimitStore.js'
import * as supabaseJwt from '../../lib/supabaseJwt.js'
import * as clientIp from '../../lib/clientIp.js'
import * as authIdentity from '../../lib/authIdentity.js'

function createMockReq(overrides: Record<string, any> = {}) {
  return {
    method: 'GET',
    path: '/',
    baseUrl: '',
    originalUrl: '/',
    headers: {},
    body: {},
    ip: '127.0.0.1',
    socket: { remoteAddress: '127.0.0.1' },
    ...overrides,
  } as any
}

function createMockRes() {
  const res: any = {
    statusCode: 200,
    headers: {} as Record<string, string>,
  }
  res.setHeader = vi.fn((key: string, val: string) => {
    res.headers[key.toLowerCase()] = val
    return res
  })
  res.status = vi.fn((code: number) => {
    res.statusCode = code
    return res
  })
  res.json = vi.fn((data: any) => {
    res.data = data
    return res
  })
  return res
}

describe('rateLimitMiddleware', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    vi.spyOn(clientIp, 'getClientIp').mockReturnValue('127.0.0.1')
    vi.spyOn(authIdentity, 'getEmailFromAuthBody').mockReturnValue(null)
    vi.spyOn(supabaseJwt, 'extractAccessTokenFromRequest').mockReturnValue(null)
    vi.spyOn(supabaseJwt, 'verifySupabaseAccessToken').mockResolvedValue(null)
    vi.spyOn(rateLimitStore, 'consumePublicIpLimit').mockResolvedValue({
      allowed: true,
      tokensRemaining: 10,
      retryAfterMs: 0,
      isAdmin: null,
      rateLimitTier: null,
    })
    vi.spyOn(rateLimitStore, 'consumeUserLimit').mockResolvedValue({
      allowed: true,
      tokensRemaining: 10,
      retryAfterMs: 0,
      isAdmin: null,
      rateLimitTier: null,
    })
    vi.spyOn(rateLimitStore, 'consumeAuthEmailLimit').mockResolvedValue({
      allowed: true,
      tokensRemaining: 10,
      retryAfterMs: 0,
      isAdmin: null,
      rateLimitTier: null,
    })
    vi.spyOn(rateLimitStore, 'consumeAuthIpLimit').mockResolvedValue({
      allowed: true,
      tokensRemaining: 10,
      retryAfterMs: 0,
      isAdmin: null,
      rateLimitTier: null,
    })
  })

  it('calls next() immediately for OPTIONS request', () => {
    const req = createMockReq({ method: 'OPTIONS' })
    const res = createMockRes()
    const next = vi.fn()

    rateLimitMiddleware(req, res, next)

    expect(next).toHaveBeenCalledTimes(1)
    expect(res.status).not.toHaveBeenCalled()
  })

  it('calls next() immediately for GET /health', () => {
    const req = createMockReq({ method: 'GET', path: '/health', originalUrl: '/health' })
    const res = createMockRes()
    const next = vi.fn()

    rateLimitMiddleware(req, res, next)

    expect(next).toHaveBeenCalledTimes(1)
    expect(res.status).not.toHaveBeenCalled()
  })

  it('runs normal rate limit flow for GET /HEALTH (different casing/path)', async () => {
    const req = createMockReq({ method: 'GET', path: '/HEALTH', originalUrl: '/HEALTH' })
    const res = createMockRes()
    const next = vi.fn()

    rateLimitMiddleware(req, res, next)

    await vi.waitFor(() => {
      expect(rateLimitStore.consumePublicIpLimit).toHaveBeenCalledWith('127.0.0.1')
      expect(next).toHaveBeenCalledTimes(1)
    })
  })

  describe('Auth-sensitive POST requests', () => {
    it('checks email and IP limits for POST /auth/signup', async () => {
      const req = createMockReq({
        method: 'POST',
        baseUrl: '/auth',
        path: '/signup',
        body: { email: 'user@example.com' },
      })
      const res = createMockRes()
      const next = vi.fn()

      vi.spyOn(authIdentity, 'getEmailFromAuthBody').mockReturnValue('user@example.com')
      vi.spyOn(rateLimitStore, 'consumeAuthEmailLimit').mockResolvedValue({
        allowed: true,
        tokensRemaining: 9,
        retryAfterMs: 0,
        isAdmin: null,
        rateLimitTier: null,
      })
      vi.spyOn(rateLimitStore, 'consumeAuthIpLimit').mockResolvedValue({
        allowed: true,
        tokensRemaining: 49,
        retryAfterMs: 0,
        isAdmin: null,
        rateLimitTier: null,
      })

      rateLimitMiddleware(req, res, next)

      await vi.waitFor(() => {
        expect(rateLimitStore.consumeAuthEmailLimit).toHaveBeenCalledWith('user@example.com')
        expect(rateLimitStore.consumeAuthIpLimit).toHaveBeenCalledWith('127.0.0.1')
        expect(next).toHaveBeenCalledTimes(1)
      })
    })

    it('returns 429 with Retry-After header when email rate limit is blocked', async () => {
      const req = createMockReq({
        method: 'POST',
        baseUrl: '/auth',
        path: '/signup',
        body: { email: 'user@example.com' },
      })
      const res = createMockRes()
      const next = vi.fn()

      vi.spyOn(authIdentity, 'getEmailFromAuthBody').mockReturnValue('user@example.com')
      vi.spyOn(rateLimitStore, 'consumeAuthEmailLimit').mockResolvedValue({
        allowed: false,
        tokensRemaining: 0,
        retryAfterMs: 30000,
        isAdmin: null,
        rateLimitTier: null,
      })
      vi.spyOn(rateLimitStore, 'consumeAuthIpLimit').mockResolvedValue({
        allowed: true,
        tokensRemaining: 45,
        retryAfterMs: 0,
        isAdmin: null,
        rateLimitTier: null,
      })

      rateLimitMiddleware(req, res, next)

      await vi.waitFor(() => {
        expect(res.status).toHaveBeenCalledWith(429)
        expect(res.setHeader).toHaveBeenCalledWith('Retry-After', '30')
        expect(res.json).toHaveBeenCalledWith(
          expect.objectContaining({
            retryAfterSeconds: 30,
          })
        )
        expect(next).not.toHaveBeenCalled()
      })
    })

    it('returns 429 when IP rate limit is blocked', async () => {
      const req = createMockReq({
        method: 'POST',
        baseUrl: '/auth',
        path: '/login',
      })
      const res = createMockRes()
      const next = vi.fn()

      vi.spyOn(rateLimitStore, 'consumeAuthIpLimit').mockResolvedValue({
        allowed: false,
        tokensRemaining: 0,
        retryAfterMs: 15000,
        isAdmin: null,
        rateLimitTier: null,
      })

      rateLimitMiddleware(req, res, next)

      await vi.waitFor(() => {
        expect(res.status).toHaveBeenCalledWith(429)
        expect(res.setHeader).toHaveBeenCalledWith('Retry-After', '15')
        expect(next).not.toHaveBeenCalled()
      })
    })

    it('returns 503 when auth rate limit RPC fails (returns null)', async () => {
      const req = createMockReq({
        method: 'POST',
        baseUrl: '/auth',
        path: '/signup',
      })
      const res = createMockRes()
      const next = vi.fn()
      const error = vi.spyOn(console, 'error').mockImplementation(() => {})

      vi.spyOn(rateLimitStore, 'consumeAuthIpLimit').mockResolvedValue(null)

      rateLimitMiddleware(req, res, next)

      await vi.waitFor(() => {
        expect(res.status).toHaveBeenCalledWith(503)
        expect(res.json).toHaveBeenCalledWith({
          error: 'Something went wrong. Please try again.',
        })
        expect(next).not.toHaveBeenCalled()
        expect(error).toHaveBeenCalledWith('[rate-limit] auth limit RPC unavailable')
      })
      error.mockRestore()
    })

    it('checks email and IP limits for POST /auth/forgot-password', async () => {
      const req = createMockReq({
        method: 'POST',
        baseUrl: '/auth',
        path: '/forgot-password',
        body: { email: 'user@example.com' },
      })
      const res = createMockRes()
      const next = vi.fn()

      vi.spyOn(authIdentity, 'getEmailFromAuthBody').mockReturnValue('user@example.com')

      rateLimitMiddleware(req, res, next)

      await vi.waitFor(() => {
        expect(rateLimitStore.consumeAuthEmailLimit).toHaveBeenCalledWith('user@example.com')
        expect(rateLimitStore.consumeAuthIpLimit).toHaveBeenCalledWith('127.0.0.1')
        expect(next).toHaveBeenCalledTimes(1)
      })
    })

    it('checks IP limits for POST /auth/reset-password', async () => {
      const req = createMockReq({
        method: 'POST',
        baseUrl: '/auth',
        path: '/reset-password',
        body: { password: 'new-password' },
      })
      const res = createMockRes()
      const next = vi.fn()

      rateLimitMiddleware(req, res, next)

      await vi.waitFor(() => {
        expect(rateLimitStore.consumeAuthEmailLimit).not.toHaveBeenCalled()
        expect(rateLimitStore.consumeAuthIpLimit).toHaveBeenCalledWith('127.0.0.1')
        expect(next).toHaveBeenCalledTimes(1)
      })
    })

    it('does not treat non-sensitive path like /auth/me as auth-sensitive', async () => {
      const req = createMockReq({
        method: 'POST',
        baseUrl: '/auth',
        path: '/me',
      })
      const res = createMockRes()
      const next = vi.fn()

      rateLimitMiddleware(req, res, next)

      await vi.waitFor(() => {
        expect(rateLimitStore.consumeAuthIpLimit).not.toHaveBeenCalled()
        expect(rateLimitStore.consumePublicIpLimit).toHaveBeenCalledWith('127.0.0.1')
        expect(next).toHaveBeenCalledTimes(1)
      })
    })

    it('checks auth limits when middleware is mounted at app level', async () => {
      const req = createMockReq({
        method: 'POST',
        baseUrl: '',
        path: '/auth/login',
        originalUrl: '/auth/login',
        body: { email: 'user@example.com' },
      })
      const res = createMockRes()
      const next = vi.fn()

      vi.spyOn(authIdentity, 'getEmailFromAuthBody').mockReturnValue('user@example.com')

      rateLimitMiddleware(req, res, next)

      await vi.waitFor(() => {
        expect(rateLimitStore.consumeAuthEmailLimit).toHaveBeenCalledWith('user@example.com')
        expect(rateLimitStore.consumeAuthIpLimit).toHaveBeenCalledWith('127.0.0.1')
        expect(next).toHaveBeenCalledTimes(1)
      })
    })

    it('does not treat non-auth base URL as auth-sensitive', async () => {
      const req = createMockReq({
        method: 'POST',
        baseUrl: '/api',
        path: '/signup',
        originalUrl: '/api/signup',
      })
      const res = createMockRes()
      const next = vi.fn()

      rateLimitMiddleware(req, res, next)

      await vi.waitFor(() => {
        expect(rateLimitStore.consumeAuthIpLimit).not.toHaveBeenCalled()
        expect(rateLimitStore.consumePublicIpLimit).toHaveBeenCalledWith('127.0.0.1')
        expect(next).toHaveBeenCalledTimes(1)
      })
    })
  })

  describe('Authenticated requests', () => {
    it('checks user rate limit when valid JWT is provided', async () => {
      const req = createMockReq({
        headers: { authorization: 'Bearer valid.jwt.token' },
      })
      const res = createMockRes()
      const next = vi.fn()

      vi.spyOn(supabaseJwt, 'extractAccessTokenFromRequest').mockReturnValue('valid.jwt.token')
      vi.spyOn(supabaseJwt, 'verifySupabaseAccessToken').mockResolvedValue({ sub: 'user-456' })
      vi.spyOn(rateLimitStore, 'consumeUserLimit').mockResolvedValue({
        allowed: true,
        tokensRemaining: 99,
        retryAfterMs: 0,
        isAdmin: false,
        rateLimitTier: 'free',
      })

      rateLimitMiddleware(req, res, next)

      await vi.waitFor(() => {
        expect(rateLimitStore.consumeUserLimit).toHaveBeenCalledWith('user-456')
        expect(next).toHaveBeenCalledTimes(1)
      })
    })

    it('returns 429 when authenticated user rate limit is exceeded', async () => {
      const req = createMockReq({
        headers: { authorization: 'Bearer valid.jwt.token' },
      })
      const res = createMockRes()
      const next = vi.fn()

      vi.spyOn(supabaseJwt, 'extractAccessTokenFromRequest').mockReturnValue('valid.jwt.token')
      vi.spyOn(supabaseJwt, 'verifySupabaseAccessToken').mockResolvedValue({ sub: 'user-456' })
      vi.spyOn(rateLimitStore, 'consumeUserLimit').mockResolvedValue({
        allowed: false,
        tokensRemaining: 0,
        retryAfterMs: 20000,
        isAdmin: false,
        rateLimitTier: 'free',
      })

      rateLimitMiddleware(req, res, next)

      await vi.waitFor(() => {
        expect(res.status).toHaveBeenCalledWith(429)
        expect(res.setHeader).toHaveBeenCalledWith('Retry-After', '20')
        expect(next).not.toHaveBeenCalled()
      })
    })

    it('returns 503 when user rate limit RPC fails', async () => {
      const req = createMockReq({
        headers: { authorization: 'Bearer valid.jwt.token' },
      })
      const res = createMockRes()
      const next = vi.fn()

      vi.spyOn(supabaseJwt, 'extractAccessTokenFromRequest').mockReturnValue('valid.jwt.token')
      vi.spyOn(supabaseJwt, 'verifySupabaseAccessToken').mockResolvedValue({ sub: 'user-456' })
      vi.spyOn(rateLimitStore, 'consumeUserLimit').mockResolvedValue(null)

      rateLimitMiddleware(req, res, next)

      await vi.waitFor(() => {
        expect(res.status).toHaveBeenCalledWith(503)
        expect(res.json).toHaveBeenCalledWith({
          error: 'Something went wrong. Please try again.',
        })
        expect(next).not.toHaveBeenCalled()
      })
    })
  })

  describe('Unauthenticated requests', () => {
    it('checks public IP rate limit when unauthenticated', async () => {
      const req = createMockReq()
      const res = createMockRes()
      const next = vi.fn()

      rateLimitMiddleware(req, res, next)

      await vi.waitFor(() => {
        expect(rateLimitStore.consumePublicIpLimit).toHaveBeenCalledWith('127.0.0.1')
        expect(next).toHaveBeenCalledTimes(1)
      })
    })

    it('returns 429 when public IP rate limit is exceeded', async () => {
      const req = createMockReq()
      const res = createMockRes()
      const next = vi.fn()

      vi.spyOn(rateLimitStore, 'consumePublicIpLimit').mockResolvedValue({
        allowed: false,
        tokensRemaining: 0,
        retryAfterMs: 45000,
        isAdmin: null,
        rateLimitTier: null,
      })

      rateLimitMiddleware(req, res, next)

      await vi.waitFor(() => {
        expect(res.status).toHaveBeenCalledWith(429)
        expect(res.setHeader).toHaveBeenCalledWith('Retry-After', '45')
        expect(next).not.toHaveBeenCalled()
      })
    })

    it('returns 503 when public IP rate limit RPC fails', async () => {
      const req = createMockReq()
      const res = createMockRes()
      const next = vi.fn()

      vi.spyOn(rateLimitStore, 'consumePublicIpLimit').mockResolvedValue(null)

      rateLimitMiddleware(req, res, next)

      await vi.waitFor(() => {
        expect(res.status).toHaveBeenCalledWith(503)
        expect(res.json).toHaveBeenCalledWith({
          error: 'Something went wrong. Please try again.',
        })
        expect(next).not.toHaveBeenCalled()
      })
    })
  })
})
