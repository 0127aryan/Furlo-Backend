import { describe, it, expect, vi } from 'vitest'

describe('rateLimitConfig', () => {
  it('returns expected window durations', async () => {
    const { publicIpWindowMs, userWindowMs, authBackoffMaxMs, rateLimitConfig } =
      await import('../../lib/rateLimitConfig.js')
    expect(publicIpWindowMs()).toBe(60000)
    expect(userWindowMs()).toBe(60000)
    expect(authBackoffMaxMs()).toBe(rateLimitConfig.authBackoffMaxSec * 1000)
  })

  it('has correct default configuration values', async () => {
    const { rateLimitConfig } = await import('../../lib/rateLimitConfig.js')
    expect(rateLimitConfig.authEmailCapacity).toBe(10)
    expect(rateLimitConfig.authEmailWindowMs).toBe(15 * 60 * 1000)
    expect(rateLimitConfig.authIpCapacity).toBe(50)
    expect(rateLimitConfig.publicIpPerMin).toBe(80)
    expect(rateLimitConfig.userFreePerMin).toBe(100)
    expect(rateLimitConfig.userPaidPerMin).toBe(1000)
    expect(rateLimitConfig.userAdminPerMin).toBe(500)
    expect(rateLimitConfig.postRateLimitPerHour).toBe(10)
  })

  it('supports environment variable overrides', async () => {
    vi.resetModules()
    const original = process.env.RATE_LIMIT_PUBLIC_IP_PER_MIN
    process.env.RATE_LIMIT_PUBLIC_IP_PER_MIN = '200'

    try {
      const dynamicModule = await import('../../lib/rateLimitConfig.js')
      expect(dynamicModule.rateLimitConfig.publicIpPerMin).toBe(200)
    } finally {
      if (original === undefined) {
        delete process.env.RATE_LIMIT_PUBLIC_IP_PER_MIN
      } else {
        process.env.RATE_LIMIT_PUBLIC_IP_PER_MIN = original
      }
      vi.resetModules()
    }
  })
})
