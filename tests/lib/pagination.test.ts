import { describe, it, expect } from 'vitest'
import { parsePagination, paginationMeta, paginationFromRows } from '../../lib/pagination.js'

describe('parsePagination', () => {
  it('defaults to page=1, limit=10, offset=0', () => {
    expect(parsePagination({})).toEqual({ page: 1, limit: 10, offset: 0 })
  })

  it('parses page and limit from query', () => {
    expect(parsePagination({ page: '2', limit: '5' })).toEqual({ page: 2, limit: 5, offset: 5 })
  })

  it('defaults page to 1 when page=0', () => {
    expect(parsePagination({ page: '0' })).toEqual({ page: 1, limit: 10, offset: 0 })
  })

  it('defaults page to 1 when page=-1', () => {
    expect(parsePagination({ page: '-1' })).toEqual({ page: 1, limit: 10, offset: 0 })
  })

  it('defaults page to 1 when page is non-numeric', () => {
    expect(parsePagination({ page: 'abc' })).toEqual({ page: 1, limit: 10, offset: 0 })
  })

  it('clamps limit to 1 when limit=0', () => {
    expect(parsePagination({ limit: '0' })).toEqual({ page: 1, limit: 1, offset: 0 })
  })

  it('clamps limit to 1 when limit=-10', () => {
    expect(parsePagination({ limit: '-10' })).toEqual({ page: 1, limit: 1, offset: 0 })
  })

  it('clamps limit to 50 when limit=100', () => {
    expect(parsePagination({ limit: '100' })).toEqual({ page: 1, limit: 50, offset: 0 })
  })

  it('allows limit=50 (exactly at max)', () => {
    expect(parsePagination({ limit: '50' })).toEqual({ page: 1, limit: 50, offset: 0 })
  })

  it('clamps limit to 50 when limit=51', () => {
    expect(parsePagination({ limit: '51' })).toEqual({ page: 1, limit: 50, offset: 0 })
  })

  it('computes offset as (page-1)*limit', () => {
    expect(parsePagination({ page: '3', limit: '10' })).toEqual({ page: 3, limit: 10, offset: 20 })
  })

  it('uses provided defaults when query is empty', () => {
    expect(parsePagination({}, { page: 2, limit: 20 })).toEqual({ page: 2, limit: 20, offset: 20 })
  })

  it('uses provided default page when query page is invalid', () => {
    expect(parsePagination({ page: 'abc' }, { page: 3 })).toEqual({ page: 3, limit: 10, offset: 20 })
  })
})

describe('paginationMeta', () => {
  it('returns hasMore=true when page*limit < totalCount', () => {
    expect(paginationMeta(1, 10, 100)).toEqual({ page: 1, limit: 10, totalCount: 100, hasMore: true })
  })

  it('returns hasMore=false when page*limit == totalCount', () => {
    expect(paginationMeta(10, 10, 100)).toEqual({ page: 10, limit: 10, totalCount: 100, hasMore: false })
  })

  it('returns hasMore=false when totalCount=0', () => {
    expect(paginationMeta(1, 10, 0)).toEqual({ page: 1, limit: 10, totalCount: 0, hasMore: false })
  })

  it('clamps negative totalCount to 0', () => {
    const result = paginationMeta(1, 10, -5)
    expect(result.totalCount).toBe(0)
    expect(result.hasMore).toBe(false)
  })

  it('handles null totalCount as 0', () => {
    const result = paginationMeta(1, 10, null as any)
    expect(result.totalCount).toBe(0)
    expect(result.hasMore).toBe(false)
  })

  it('returns hasMore=true when page*limit < totalCount (page 2)', () => {
    expect(paginationMeta(2, 5, 12)).toEqual({ page: 2, limit: 5, totalCount: 12, hasMore: true })
  })

  it('returns hasMore=false when page*limit >= totalCount (page 3)', () => {
    expect(paginationMeta(3, 5, 12)).toEqual({ page: 3, limit: 5, totalCount: 12, hasMore: false })
  })
})

describe('paginationFromRows', () => {
  it('slices the extra row and reports hasMore', () => {
    const rows = Array.from({ length: 11 }, (_, i) => i)
    expect(paginationFromRows(rows, 1, 10)).toEqual({
      items: rows.slice(0, 10),
      page: 1,
      limit: 10,
      totalCount: 11,
      hasMore: true,
    })
  })

  it('reports the end of the list when fewer than limit+1 rows return', () => {
    expect(paginationFromRows(['a', 'b'], 2, 10)).toEqual({
      items: ['a', 'b'],
      page: 2,
      limit: 10,
      totalCount: 12,
      hasMore: false,
    })
  })
})
