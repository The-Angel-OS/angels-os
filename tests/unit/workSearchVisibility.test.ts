import { describe, it, expect } from 'vitest'
import type { WorkRecord } from '../../src/works/availability'
import { canIndexWork, workSearchMetadata } from '../../src/utilities/worksCanonical'

const home = 'https://publisher.example'
const work = {
  published: true, publicAccess: true, canonical: { origin: home + '/' },
  searchVisibility: 'full',
} as WorkRecord

describe('Work search visibility', () => {
  it('allows full indexing at the publisher only', () => {
    expect(canIndexWork(work, home)).toBe(true)
    expect(canIndexWork(work, home, true)).toBe(true)
    expect(canIndexWork(work, 'https://subscriber.example')).toBe(false)
    expect(canIndexWork({ ...work, canonical: undefined }, home)).toBe(false)
  })

  it('preserves inherited portal restrictions and hides landing-only chapters', () => {
    const landing = { ...work, searchVisibility: 'landing' as const }
    expect(workSearchMetadata(landing, home)).toEqual({})
    expect(workSearchMetadata(landing, home, true)).toEqual({ robots: { index: false } })
    expect(workSearchMetadata(landing, 'https://mirror.example')).toEqual({ robots: { index: false } })
  })

  it('never submits gated, unpublished or disabled Works', () => {
    for (const entry of [
      { ...work, publicAccess: false },
      { ...work, published: false },
      { ...work, searchVisibility: 'off' as const },
    ]) {
      expect(canIndexWork(entry, home)).toBe(false)
      expect(canIndexWork(entry, home, true)).toBe(false)
    }
  })
})
