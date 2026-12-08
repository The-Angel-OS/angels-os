#!/usr/bin/env node
/**
 * Stage Sprint G — 498 Clerk Next.js Video LMS Alumni Drip
 *
 * Reads the exported CSV (`Name,Email,Invited`) and posts it in clean chunks
 * to `POST /api/provision-ops/stage-sprint-g` on https://www.spacesangels.com.
 *
 * The sequence is created PAUSED (`isActive: false`) by default and paced at
 * 40 emails/day by `sequence-tick.ts` once activated.
 *
 * Usage:
 *   node scripts/stage-sprint-g-drip.mjs --csv "<path>"
 *   node scripts/stage-sprint-g-drip.mjs --csv "<path>" --play-url "https://play.google.com/apps/testing/com.angels.nimue"
 *   node scripts/stage-sprint-g-drip.mjs --activate --play-url "https://play.google.com/apps/testing/com.angels.nimue"
 */
import fs from 'node:fs'
import { spawnSync } from 'node:child_process'

const BASE_URL = (process.env.AUDIT_BASE || 'https://www.spacesangels.com').replace(/\/$/, '')

function getArg(flag) {
  const idx = process.argv.indexOf(flag)
  return idx >= 0 && idx + 1 < process.argv.length ? process.argv[idx + 1] : ''
}

function getCronSecret() {
  if (process.env.CRON_SECRET) return process.env.CRON_SECRET
  const res = spawnSync(
    process.platform === 'win32' ? 'cmd.exe' : 'railway',
    process.platform === 'win32'
      ? ['/c', 'railway', 'variable', 'list', '--service', 'Core', '--json']
      : ['variable', 'list', '--service', 'Core', '--json'],
    { encoding: 'utf-8' },
  )
  if (res.status === 0 && res.stdout) {
    try {
      return JSON.parse(res.stdout).CRON_SECRET || ''
    } catch {
      return ''
    }
  }
  return ''
}

function parseCsv(filePath) {
  const raw = fs.readFileSync(filePath, 'utf-8')
  const lines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0)
  const contacts = []
  for (let i = 1; i < lines.length; i++) {
    const parts = lines[i].split(',')
    const name = (parts[0] || '').replace(/^"|"$/g, '').trim()
    const email = (parts[1] || '').replace(/^"|"$/g, '').trim().toLowerCase()
    if (email && email.includes('@')) contacts.push({ name, email })
  }
  return contacts
}

async function main() {
  const secret = getCronSecret()
  if (!secret) {
    console.error('CRON_SECRET not found (set env or link Railway Core).')
    process.exit(1)
  }

  const csvPath = getArg('--csv')
  const playOptInUrl = getArg('--play-url')
  const activate = process.argv.includes('--activate')

  const contacts = csvPath ? parseCsv(csvPath) : []
  console.log(`Staging Sprint G -> ${BASE_URL} (contacts=${contacts.length}, activate=${activate})`)

  const CHUNK = 50
  const chunks = contacts.length > 0 ? [] : [[]]
  for (let i = 0; i < contacts.length; i += CHUNK) {
    chunks.push(contacts.slice(i, i + CHUNK))
  }

  let totals = {
    contactsCreated: 0,
    contactsExisting: 0,
    enrolledCreated: 0,
    enrolledExisting: 0,
    invalidSkipped: 0,
    sequenceId: null,
    dailyCap: 40,
  }

  for (let i = 0; i < chunks.length; i++) {
    const res = await fetch(`${BASE_URL}/api/provision-ops/stage-sprint-g`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${secret}`,
      },
      body: JSON.stringify({
        tenantId: 1,
        playOptInUrl: playOptInUrl || undefined,
        activate: i === chunks.length - 1 ? activate : false,
        contacts: chunks[i],
      }),
      signal: AbortSignal.timeout(60_000),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok || !data.ok) {
      console.error(`Chunk ${i + 1}/${chunks.length} failed (HTTP ${res.status}):`, data)
      process.exit(1)
    }
    totals.sequenceId = data.sequenceId
    totals.dailyCap = data.dailyCap
    totals.contactsCreated += data.contactsCreated || 0
    totals.contactsExisting += data.contactsExisting || 0
    totals.enrolledCreated += data.enrolledCreated || 0
    totals.enrolledExisting += data.enrolledExisting || 0
    totals.invalidSkipped += data.invalidSkipped || 0
    console.log(
      `  Chunk ${i + 1}/${chunks.length}: +${data.contactsCreated} contacts (${data.contactsExisting} existing), +${data.enrolledCreated} enrolled`,
    )
  }

  console.log('\n=== Sprint G Staging Complete ===')
  console.log(JSON.stringify({ ...totals, isActive: activate }, null, 2))
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
