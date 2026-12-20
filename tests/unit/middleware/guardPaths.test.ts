import { describe, it, expect } from 'vitest'
import { readdirSync } from 'node:fs'
import { normalizedPath, reservedPath, makeProbeCounter } from '@/middleware/guardPaths'
import { isBlockedScannerPath } from '@/middleware/botFilter'

const main = 'spacesangels.com'
const denied = (path: string, host = main) => {
  const clean = normalizedPath(path)
  return reservedPath(clean, host) || isBlockedScannerPath(clean)
}

describe('Portal request protection', () => {
  it.each(['/_darcs/prefs/binaries','/CVS/Root','/parseable-env-secret','/aws_credentials','/aws-credentials',
    '/configprops','/secrets','/configs','/backups','/_profiler','/config','/backup','/core','/server-status',
    '/credentials','/error_log','/unknown.testfile','/env.js'])('rejects %s before page rendering', path => {
    expect(denied(path)).toBe(true)
    expect(denied(path.toUpperCase() + '/', 'www.spacesangels.com')).toBe(true)
  })
  it.each(['/','/posts/backup','/posts/core','/posts/a.b','/api/health','/api/auth/complete','/admin','/llms.txt',
    '/robots.txt','/sitemap.xml','/embed.js','/.well-known/angel-os.json','/.well-known/security.txt',
    '/api/media/file/rover.jpg','/dashboard/spaces/129/970'])('preserves %s', path => {
    expect(denied(path)).toBe(false)
  })
  it('preserves the portal namespace and root assets', () => {
    expect(denied('/core','hauntedmoon.spacesangels.com')).toBe(false)
    for (const file of readdirSync('public',{withFileTypes:true}).filter(entry=>entry.isFile()))
      expect(denied('/'+file.name),file.name).toBe(false)
  })
  it('separates sites, bounds output, and resets windows', () => {
    const record=makeProbeCounter()
    const events=Array.from({length:100},()=>record(main,0)).filter(Boolean)
    expect(events.map(e=>e?.count)).toEqual([1,8,16,32,64])
    expect(record('hauntedmoon.spacesangels.com',1)?.count).toBe(1)
    expect(record(main,60000)?.count).toBe(1)
    expect(record('untrusted.example',1)?.site).toBe('other')
  })
})
