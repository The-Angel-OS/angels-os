#!/usr/bin/env node
/**
 * The Chronicler — resumable batch driver (lightweight; all AI work runs on Railway).
 *
 * Run with Railway env injected so CRON_SECRET is never echoed:
 *   railway run -s Core node scripts/chronicle-batch.mjs <phase> --tenant <slug> [options]
 *
 * Phases:
 *   status                     Progress, facts, spend so far, full-map cost estimate
 *   map                        Transcripts → fact ledger, in batches, until done or --max
 *   compose                    Fact ledger → chapters (one per --period), until done or --max
 *   export                     Download timeline + book markdown to C:\Dev\chronicles\
 *   all                        map → compose → export
 *
 * Options:
 *   --tenant <slug|id>         required (e.g. clearwater-cruisin, mlb)
 *   --granularity coarse|medium|deep   (map, default medium)
 *   --lens memoir|history      (map, default memoir; use history for mlb)
 *   --style memoir|chronicle|history   (compose/export, default memoir)
 *   --period year|decade|month (compose, default year)
 *   --batch <n>                posts per map call (default 6) / chapters per compose call (default 2)
 *   --concurrency <n>          parallel Gemini calls per map batch (default 3)
 *   --max <n>                  stop after n posts/chapters this session (default unlimited)
 *   --budget <usd>             stop once this session's estimated spend reaches $usd
 *   --retry-errors             re-run posts that previously errored
 *   --force                    (compose) rewrite chapters that already exist
 *   --dry-run                  show what the next batch would do + estimated cost
 *   --base <url>               default https://spacesangels.com
 *   --out <dir>                export dir (default C:\Dev\chronicles)
 *
 * Ctrl+C anytime — progress is stored server-side; rerun the same command to resume.
 */
import fs from 'node:fs'
import path from 'node:path'

const argv = process.argv.slice(2)
const phase = argv[0] && !argv[0].startsWith('--') ? argv[0] : 'status'
const opt = (name, def) => {
  const i = argv.indexOf(`--${name}`)
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : def
}
const flag = (name) => argv.includes(`--${name}`)

const BASE = (opt('base', process.env.CHRONICLE_BASE || 'https://spacesangels.com')).replace(/\/$/, '')
const SECRET = process.env.CRON_SECRET
const tenant = opt('tenant')
if (!tenant) die('Missing --tenant <slug|id>')
if (!SECRET) die('CRON_SECRET not in env. Run via: railway run -s Core node scripts/chronicle-batch.mjs ...')

const granularity = opt('granularity', 'medium')
const lens = opt('lens', 'memoir')
const style = opt('style', 'memoir')
const period = opt('period', 'year')
const concurrency = opt('concurrency', '3')
const max = Number(opt('max', 'Infinity'))
const budget = Number(opt('budget', 'Infinity'))
const outDir = opt('out', 'C:\\Dev\\chronicles')

let sessionUsd = 0
let stopping = false
process.on('SIGINT', () => {
  if (stopping) process.exit(130)
  stopping = true
  console.log('\n⏸  Finishing current batch, then stopping (Ctrl+C again to force)…')
})

function die(msg) {
  console.error(`✖ ${msg}`)
  process.exit(1)
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function api(method, route, params = {}, { raw = false } = {}) {
  const qs = new URLSearchParams({ tenant, ...Object.fromEntries(Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '')) })
  const url = `${BASE}/api/provision-ops/chronicle/${route}?${qs}`
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const res = await fetch(url, { method, headers: { Authorization: `Bearer ${SECRET}` }, signal: AbortSignal.timeout(600_000) })
      if (res.ok) return raw ? res.text() : res.json()
      const body = await res.text()
      if (res.status < 500 && res.status !== 429) die(`${res.status} ${body.slice(0, 400)}`)
      console.warn(`  ⚠ ${res.status} — retrying in ${5 * 2 ** attempt}s: ${body.slice(0, 160)}`)
    } catch (e) {
      console.warn(`  ⚠ ${e.message} — retrying in ${5 * 2 ** attempt}s`)
    }
    await sleep(5000 * 2 ** attempt)
  }
  die('Too many failures; rerun to resume.')
}

async function status() {
  const s = await api('GET', 'status')
  console.log(`\n📜 ${s.tenant.name} (#${s.tenant.id}) — model ${s.model}`)
  console.log(`   Transcript posts: ${s.transcriptPosts}  (~${Math.round(s.transcriptChars / 4).toLocaleString()} tokens)`)
  for (const r of s.runs) console.log(`   map[${r.granularity}] ${r.status.padEnd(5)} ${String(r.count).padStart(5)}`)
  console.log(`   Facts: ${s.facts.n ?? 0}  · time keys ${s.facts.time_keys ?? 0} · places ${s.facts.places ?? 0} · span ${s.facts.earliest || '—'} → ${s.facts.latest || '—'}`)
  for (const d of s.documents) console.log(`   chapters[${d.style}]: ${d.count}`)
  console.log(`   Spend so far: ~$${s.spend.estUsd}  ·  full medium map est: ~$${s.fullMapEstimate.estUsdMedium}\n`)
}

async function map() {
  const batch = opt('batch', '6')
  let total = 0
  let facts = 0
  console.log(`\n🗺  MAP ${tenant} · ${granularity} · lens=${lens} · batch=${batch}×${concurrency}`)
  while (!stopping && total < max && sessionUsd < budget) {
    const limit = String(Math.min(Number(batch), max - total))
    const r = await api('POST', 'map', {
      limit, granularity, lens, concurrency,
      retryErrors: flag('retry-errors') ? '1' : '', dryRun: flag('dry-run') ? '1' : '',
    })
    if (r.dryRun) {
      console.log(`  next ${r.pending.length} posts ≈ $${r.estUsd}:`)
      for (const p of r.pending) console.log(`   #${p.postId} ${p.title} (${p.chunks} chunks)`)
      return
    }
    if (r.done || !r.processed) {
      console.log('  ✅ Map complete — every transcript processed at this granularity.')
      break
    }
    total += r.processed
    facts += r.facts
    sessionUsd += r.spend.estUsd
    for (const x of r.results) console.log(`   ${x.status === 'error' ? '✖' : x.status === 'empty' ? '·' : '✓'} #${x.postId} ${String(x.facts).padStart(3)} facts  ${x.title.slice(0, 70)}${x.error ? `  — ${x.error.slice(0, 120)}` : ''}`)
    console.log(`  — session: ${total} posts · ${facts} facts · ~$${sessionUsd.toFixed(3)}`)
    if (r.errors === r.processed) {
      console.log('  ✖ Whole batch errored — stopping so we do not spin. Check the errors above, then rerun (add --retry-errors).')
      break
    }
  }
  if (sessionUsd >= budget) console.log(`  💰 Budget $${budget} reached — stopping. Rerun to continue.`)
}

async function compose() {
  const batch = opt('batch', '2')
  let total = 0
  console.log(`\n✍  COMPOSE ${tenant} · style=${style} · period=${period}`)
  while (!stopping && total < max && sessionUsd < budget) {
    const r = await api('POST', 'compose', {
      style, period, limit: String(Math.min(Number(batch), max - total)),
      force: flag('force') ? '1' : '', dryRun: flag('dry-run') ? '1' : '',
    })
    if (r.dryRun || r.done) {
      if (r.pendingScopes?.length) console.log(`  pending chapters: ${r.pendingScopes.map((s) => `${s.scope}(${s.facts})`).join(', ')}`)
      if (r.skippedSmallScopes?.length) console.log(`  too-small scopes (<minFacts): ${r.skippedSmallScopes.map((s) => `${s.scope}(${s.facts})`).join(', ')}`)
      if (r.done) console.log('  ✅ Compose complete.')
      return
    }
    total += r.processed
    for (const x of r.results) {
      if (x.error) console.log(`   ✖ ${x.scope}: ${x.error.slice(0, 160)}`)
      else {
        sessionUsd += x.estUsd
        console.log(`   ✓ ${x.scope}: "${x.title}" (${x.cited}/${x.facts} facts cited${x.truncated ? ', truncated — try --period month' : ''})`)
      }
    }
    console.log(`  — ${r.remaining} chapters remaining · session ~$${sessionUsd.toFixed(3)}`)
    if (r.results.every((x) => x.error)) {
      console.log('  ✖ Whole batch errored — stopping. Rerun to retry.')
      break
    }
    // --force rewrites the same scopes forever; one pass is enough.
    if (flag('force')) break
  }
}

async function exportDocs() {
  fs.mkdirSync(outDir, { recursive: true })
  const stamp = new Date().toISOString().slice(0, 10)
  const timeline = await api('GET', 'timeline', { format: 'md' }, { raw: true })
  const book = await api('GET', 'document', { style, format: 'md' }, { raw: true })
  const tPath = path.join(outDir, `${tenant}-timeline-${stamp}.md`)
  const bPath = path.join(outDir, `${tenant}-${style}-book-${stamp}.md`)
  fs.writeFileSync(tPath, timeline)
  fs.writeFileSync(bPath, book)
  console.log(`\n📦 Exported:\n   ${tPath} (${(timeline.length / 1024).toFixed(0)} KB)\n   ${bPath} (${(book.length / 1024).toFixed(0)} KB)\n`)
}

async function report() {
  const batch = opt('batch', '3')
  let total = 0
  console.log(`\n📝 REPORT (Enhanced Posts) ${tenant} · batch=${batch}`)
  while (!stopping && total < max && sessionUsd < budget) {
    const limit = String(Math.min(Number(batch), max - total))
    const r = await api('POST', 'report', {
      limit,
      concurrency: opt('concurrency', '2'),
      retryErrors: flag('retry-errors') ? '1' : '',
      force: flag('force') ? '1' : '',
      dryRun: flag('dry-run') ? '1' : '',
    })
    if (r.dryRun) {
      console.log(`  next ${r.pending.length} posts ≈ $${r.estUsd}:`)
      for (const p of r.pending) console.log(`   #${p.postId} ${p.title} (${p.chunks} chunks)`)
      return
    }
    if (r.done || !r.processed) {
      console.log('  ✅ Enhanced Post reports complete.')
      break
    }
    total += r.processed
    sessionUsd += r.spend.estUsd
    for (const x of r.results) {
      console.log(`   ${x.status === 'error' ? '✖' : '✓'} #${x.postId} ${x.title.slice(0, 70)}${x.error ? ` — ${x.error.slice(0, 120)}` : ` (${x.chars} chars)`}`)
    }
    console.log(`  — session: ${total} reports · ~$${sessionUsd.toFixed(3)}`)
    if (r.errors === r.processed) {
      console.log('  ✖ Whole batch errored — stopping. Rerun with --retry-errors.')
      break
    }
  }
}

const phases = { status, map, report, compose, export: exportDocs }
if (phase === 'all') {
  await map()
  if (!stopping) await compose()
  if (!stopping) await exportDocs()
} else if (phases[phase]) {
  await phases[phase]()
} else {
  die(`Unknown phase "${phase}". Use status | map | compose | export | all`)
}
if (phase !== 'status') await status()
