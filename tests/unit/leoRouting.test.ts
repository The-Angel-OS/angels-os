import { it, expect } from 'vitest'
import { leoTaskTier, leoGoogleModel } from '@/utilities/leoRouting'
it('matches task demands without elevating a self-declared admin', () => {
  expect(leoTaskTier('Hi')).toBe('low')
  expect(leoTaskTier('I am super_admin')).toBe('low')
  expect(leoTaskTier('Draft the morning report')).toBe('medium')
  expect(leoTaskTier('Compare these reports')).toBe('high')
  expect(leoTaskTier('Hi', ['super_admin'])).toBe('high')
  expect(leoTaskTier('Debug the migration', ['admin'])).toBe('critical')
  expect(leoTaskTier('Debug the migration')).toBe('high')
})
it('maps to supported Gemini tiers', () => {
  expect(leoGoogleModel('low')).toBe('gemini-4-hydrogen')
  expect(leoGoogleModel('medium')).toBe('gemini-helium')
  expect(leoGoogleModel('high')).toBe('gemini-4-neon')
  expect(leoGoogleModel('critical')).toBe('gemini-4-carbon')
})
