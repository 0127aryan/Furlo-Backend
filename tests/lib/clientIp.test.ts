import { describe, it, expect } from 'vitest'
import { getClientIp } from '../../lib/clientIp.js'

const req = (headers: any, ip = '') =>
  ({ headers, ip, socket: { remoteAddress: '127.0.0.1' } } as any)

describe('getClientIp', () => {
  it('returns x-furlo-client-ip when present and non-empty', () => {
    expect(getClientIp(req({ 'x-furlo-client-ip': '192.168.1.1' }))).toBe('192.168.1.1')
  })

  it('trims x-furlo-client-ip whitespace', () => {
    expect(getClientIp(req({ 'x-furlo-client-ip': '  192.168.1.1  ' }))).toBe('192.168.1.1')
  })

  it('falls through to x-forwarded-for when x-furlo-client-ip is empty string', () => {
    expect(
      getClientIp(req({ 'x-furlo-client-ip': '', 'x-forwarded-for': '1.2.3.4' }))
    ).toBe('1.2.3.4')
  })

  it('returns first hop from x-forwarded-for string', () => {
    expect(getClientIp(req({ 'x-forwarded-for': '1.2.3.4, 5.6.7.8' }))).toBe('1.2.3.4')
  })

  it('returns first hop from x-forwarded-for array', () => {
    expect(getClientIp(req({ 'x-forwarded-for': ['1.2.3.4, 5.6.7.8'] }))).toBe('1.2.3.4')
  })

  it('trims x-forwarded-for value', () => {
    expect(getClientIp(req({ 'x-forwarded-for': '  1.2.3.4  ' }))).toBe('1.2.3.4')
  })

  it('falls back to req.ip when no headers', () => {
    expect(getClientIp(req({}, '10.0.0.1'))).toBe('10.0.0.1')
  })

  it('falls back to socket.remoteAddress when req.ip is empty', () => {
    const r = { headers: {}, ip: '', socket: { remoteAddress: '127.0.0.1' } } as any
    expect(getClientIp(r)).toBe('127.0.0.1')
  })

  it('returns "unknown" when both req.ip and socket.remoteAddress are missing', () => {
    const r = { headers: {}, ip: '', socket: { remoteAddress: undefined } } as any
    expect(getClientIp(r)).toBe('unknown')
  })
})
