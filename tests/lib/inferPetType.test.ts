import { describe, it, expect } from 'vitest'
import { inferPetTypeFromBreed, attachPetType } from '../../lib/inferPetType.js'

describe('inferPetTypeFromBreed', () => {
  it('prefers explicit pet type when provided', () => {
    expect(inferPetTypeFromBreed(undefined, 'dogs')).toBe('dogs')
  })

  it('matches breed from BREEDS_BY_PET_TYPE (golden retriever)', () => {
    expect(inferPetTypeFromBreed('golden retriever', null)).toBe('dogs')
  })

  it('matches breed from BREEDS_BY_PET_TYPE (labrador retriever)', () => {
    expect(inferPetTypeFromBreed('labrador retriever')).toBe('dogs')
  })

  it('matches persian to cats', () => {
    expect(inferPetTypeFromBreed('persian')).toBe('cats')
  })

  it('matches maine coon to cats via keyword/breed match', () => {
    expect(inferPetTypeFromBreed('maine coon')).toBe('cats')
  })

  it('matches cockatiel to birds', () => {
    expect(inferPetTypeFromBreed('cockatiel')).toBe('birds')
  })

  it('matches budgerigar / budgie to birds', () => {
    expect(inferPetTypeFromBreed('budgerigar / budgie')).toBe('birds')
  })

  it('matches netherlands dwarf to rabbits (via keyword rabbit or match)', () => {
    expect(inferPetTypeFromBreed('netherlands dwarf')).toBe('rabbits')
  })

  it('matches syrian hamster to hamsters', () => {
    expect(inferPetTypeFromBreed('syrian hamster')).toBe('hamsters')
  })

  it('handles case-insensitivity (GOLDEN RETRIEVER -> dogs)', () => {
    expect(inferPetTypeFromBreed('GOLDEN RETRIEVER')).toBe('dogs')
  })

  it('returns undefined for unknown breed', () => {
    expect(inferPetTypeFromBreed('some unknown breed')).toBeUndefined()
  })

  it('returns undefined for null breed', () => {
    expect(inferPetTypeFromBreed(null)).toBeUndefined()
  })

  it('returns undefined for undefined breed', () => {
    expect(inferPetTypeFromBreed(undefined)).toBeUndefined()
  })
})

describe('attachPetType', () => {
  it('returns null when pet is null', () => {
    expect(attachPetType(null)).toBeNull()
  })

  it('returns undefined when pet is undefined', () => {
    expect(attachPetType(undefined)).toBeUndefined()
  })

  it('attaches pet_type for single pet object', () => {
    const pet = { breed: 'Persian', pet_type: undefined }
    expect(attachPetType(pet)).toEqual({ breed: 'Persian', pet_type: 'cats' })
  })

  it('keeps existing pet_type if already specified', () => {
    const pet = { breed: 'Golden Retriever', pet_type: 'cats' }
    expect(attachPetType(pet)).toEqual({ breed: 'Golden Retriever', pet_type: 'cats' })
  })

  it('attaches pet_type to array of pets', () => {
    const pets = [{ breed: 'Persian' }, { breed: 'Golden Retriever' }]
    expect(attachPetType(pets)).toEqual([
      { breed: 'Persian', pet_type: 'cats' },
      { breed: 'Golden Retriever', pet_type: 'dogs' },
    ])
  })

  it('leaves pet_type undefined for unknown breed', () => {
    const pet = { breed: 'unknown-breed' }
    expect(attachPetType(pet)).toEqual({ breed: 'unknown-breed', pet_type: undefined })
  })
})
