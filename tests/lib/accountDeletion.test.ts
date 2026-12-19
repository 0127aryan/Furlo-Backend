import { describe, it, expect } from 'vitest'
import { storageObjectPath, chunkList } from '../../routes/auth.js'

describe('storageObjectPath', () => {
  it('returns null for null, undefined, and empty string', () => {
    expect(storageObjectPath(null)).toBeNull()
    expect(storageObjectPath(undefined)).toBeNull()
    expect(storageObjectPath('')).toBeNull()
  })

  it('returns null for data URIs', () => {
    expect(storageObjectPath('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==')).toBeNull()
  })

  it('returns null when /pet-profiles/ is not in the URL', () => {
    expect(storageObjectPath('https://example.com/other-bucket/image.png')).toBeNull()
    expect(storageObjectPath('https://images.unsplash.com/photo-12345')).toBeNull()
  })

  it('extracts object path after /pet-profiles/', () => {
    const url = 'https://abc.supabase.co/storage/v1/object/public/pet-profiles/pet_user123_1700000000.jpg'
    expect(storageObjectPath(url)).toBe('pet_user123_1700000000.jpg')
  })

  it('decodes encoded URI components in path', () => {
    const url = 'https://abc.supabase.co/storage/v1/object/public/pet-profiles/my%20folder/pet%20photo.jpg'
    expect(storageObjectPath(url)).toBe('my folder/pet photo.jpg')
  })

  it('strips query parameters from path', () => {
    const url = 'https://abc.supabase.co/storage/v1/object/public/pet-profiles/post_456_media.jpg?v=123&width=800'
    expect(storageObjectPath(url)).toBe('post_456_media.jpg')
  })

  it('rejects path containing directory traversal ..', () => {
    const url = 'https://abc.supabase.co/storage/v1/object/public/pet-profiles/../secret.env'
    expect(storageObjectPath(url)).toBeNull()
  })
})

describe('chunkList', () => {
  it('chunks array into slices of specified size', () => {
    expect(chunkList([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]])
  })

  it('returns empty array when input is empty', () => {
    expect(chunkList([], 10)).toEqual([])
  })

  it('returns single chunk if size >= array length', () => {
    expect(chunkList(['a', 'b'], 5)).toEqual([['a', 'b']])
  })
})
