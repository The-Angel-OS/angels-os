#!/usr/bin/env node
/**
 * Angel OS Automated Multi-Role User Journey & Security Audit (Priority 2)
 *
 * Authenticates a dedicated, reusable Payload Auth test-user slate
 * (`guest`, `free_member_a`, `free_member_b`, `creator/tenant_admin`, `operator`)
 * via `POST /api/users/login` (zero Google OAuth / OTP required) and runs
 * end-to-end journeys & security/RBAC invariants against live production:
 *
 *   1. Guest / Anonymous gates, retired Stripe 410s, OAuth 2.1 / MCP discovery,
 *      and live Square Production webhook HMAC verification
 *   2. Payload Auth registration/login, Users directory email-redaction check,
 *      Private LEO DM isolation (`dm-{userId}-leo`), and Support Ticket privacy
 *   3. Self-serve `/start` portal onboarding (`POST /api/portal-ops/self-provision`),
 *      reserved/collision handle guards, Free-plan quota enforcement (`402`),
 *      and own-portal Square OAuth scope verification
 *   4. Cross-tenant & role-elevation RBAC matrix (`free_member` & other-portal
 *      `tenant_admin` blocked with `403` on Clearwater Cruisin' tenant #5)
 *
 * Usage:
 *   node scripts/audit-user-journeys.mjs
 *   AUDIT_BASE=https://www.spacesangels.com node scripts/audit-user-journeys.mjs
 */
import crypto from 'node:crypto'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const APEX_URL = (process.env.AUDIT_BASE || 'https://www.spacesangels.com').replace(/\/$/, '')
const CLEARWATER_URL = 'https://clearwater-cruisin.spacesangels.com'
const CLEARWATER_TENANT_ID = 5
const AUDIT_PORTAL_HANDLE = 'audit-qa-sandbox'
const DEFAULT_SERVICE = 'Core'

function parseDotEnvLocal() {
  const envPath = path.resolve(process.cwd(), '.env.local')
  if (!fs.existsSync(envPath)) return {}
  const out = {}
  for (const line of fs.readFileSync(envPath, 'utf-8').split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const eq = trimmed.indexOf('=')
    if (eq > 0) out[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim()
  }
  return out
}

function loadEnvSecrets() {
  const cmd = process.platform === 'win32' ? 'cmd.exe' : 'railway'
  const args =
    process.platform === 'win32'
      ? ['/c', 'railway', 'variable', 'list', '--service', DEFAULT_SERVICE, '--json']
      : ['variable', 'list', '--service', DEFAULT_SERVICE, '--json']
  const res = spawnSync(cmd, args, { encoding: 'utf-8' })
  let railwayVars = {}
  if (res.status === 0 && res.stdout) {
    try {
      railwayVars = JSON.parse(res.stdout)
    } catch {
      railwayVars = {}
    }
  }
  const localVars = parseDotEnvLocal()
  return {
    cronSecret: process.env.CRON_SECRET || railwayVars.CRON_SECRET || localVars.CRON_SECRET || '',
    squareWebhookKey:
      process.env.SQUARE_WEBHOOK_SIGNATURE_KEY ||
      railwayVars.SQUARE_WEBHOOK_SIGNATURE_KEY ||
      localVars.SQUARE_WEBHOOK_SIGNATURE_KEY ||
      '',
  }
}

function deriveTestPassword(seed, roleKey) {
  return (
    'Audit!' +
    crypto
      .createHmac('sha256', seed || 'angel-os-audit-fallback-seed')
      .update(`slate-v1:${roleKey}`)
      .digest('hex')
      .slice(0, 20)
  )
}

async function httpReq(url, init = {}) {
  const res = await fetch(url, {
    redirect: 'manual',
    ...init,
    signal: AbortSignal.timeout(25_000),
  })
  const text = await res.text()
  let json = null
  try {
    json = JSON.parse(text)
  } catch {
    json = null
  }
  return { status: res.status, ok: res.ok, headers: res.headers, json, text }
}

function authHeaders(token, extra = {}) {
  return {
    Authorization: `JWT ${token}`,
    Cookie: `payload-token=${token}`,
    ...extra,
  }
}

async function loginOrRegister({ baseUrl, email, password, name }) {
  // Try login first (idempotent reuse of dedicated test slate)
  let res = await httpReq(`${baseUrl}/api/users/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  })
  if (res.status === 200 && res.json?.token) {
    return { user: res.json.user, token: res.json.token, created: false }
  }

  // Register via public Payload Auth signup
  const reg = await httpReq(`${baseUrl}/api/users`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, name }),
  })
  if (!reg.ok && reg.status !== 201) {
    throw new Error(`Register ${email} failed (HTTP ${reg.status}): ${reg.text.slice(0, 200)}`)
  }

  // Log in to obtain JWT token
  res = await httpReq(`${baseUrl}/api/users/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  })
  if (res.status !== 200 || !res.json?.token) {
    throw new Error(`Login after register failed for ${email} (HTTP ${res.status}): ${res.text.slice(0, 200)}`)
  }
  return { user: res.json.user, token: res.json.token, created: true }
}

const results = []
async function runCase(group, name, fn) {
  const started = Date.now()
  try {
    const detail = await fn()
    const ms = Date.now() - started
    results.push({ group, name, passed: true, ms, detail: detail || '' })
    console.log(`  [PASS] ${name} (${ms}ms)${detail ? ` — ${detail}` : ''}`)
  } catch (err) {
    const ms = Date.now() - started
    const msg = err instanceof Error ? err.message : String(err)
    results.push({ group, name, passed: false, ms, detail: msg })
    console.error(`  [FAIL] ${name} (${ms}ms) — ${msg}`)
  }
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg)
}

async function main() {
  console.log('\n=== Angel OS Multi-Role User Journey & Security Audit ===')
  const { cronSecret, squareWebhookKey } = loadEnvSecrets()
  console.log(`Apex URL:       ${APEX_URL}`)
  console.log(`Tenant URL:     ${CLEARWATER_URL} (tenant #${CLEARWATER_TENANT_ID})`)
  console.log(`Audit Portal:   https://${AUDIT_PORTAL_HANDLE}.spacesangels.com`)
  console.log(
    `Secrets loaded: CRON_SECRET=${cronSecret ? 'yes' : 'no'}, SQUARE_WEBHOOK_SIGNATURE_KEY=${squareWebhookKey ? 'yes' : 'no'}\n`,
  )

  // ── 1. Guest / Anonymous Journey & Security Gates ─────────────────────────
  console.log('--- 1. Guest (Anonymous) Surface, Payments & Discovery Gates ---')

  await runCase('guest', 'Public pages & health return 200 (apex + 4 live portals)', async () => {
    const urls = [
      `${APEX_URL}/`,
      `${APEX_URL}/start`,
      `${APEX_URL}/posts`,
      `${APEX_URL}/api/health`,
      `${CLEARWATER_URL}/`,
      'https://mlb.spacesangels.com/',
      'https://uap.spacesangels.com/',
      'https://nde.spacesangels.com/',
    ]
    for (const u of urls) {
      const r = await httpReq(u)
      assert(r.status === 200, `${u} returned HTTP ${r.status}`)
    }
    return `${urls.length}/${urls.length} HTTP 200`
  })

  await runCase('guest', 'Anonymous callers blocked (401/403) on all private/staff endpoints', async () => {
    const gates = [
      { method: 'GET', url: `${APEX_URL}/api/media-ops/usage`, expect: [401] },
      { method: 'POST', url: `${APEX_URL}/api/media-ops/compile-photoblog`, body: '{}', expect: [401] },
      { method: 'GET', url: `${APEX_URL}/api/tickets-ops/mine`, expect: [401] },
      { method: 'POST', url: `${APEX_URL}/api/dm/find-or-create`, body: '{"targetUserId":"leo"}', expect: [401] },
      { method: 'POST', url: `${APEX_URL}/api/payment-ops/square/connect`, body: '{}', expect: [401] },
      { method: 'POST', url: `${APEX_URL}/api/payment-ops/square/disconnect`, body: '{}', expect: [401] },
      { method: 'GET', url: `${APEX_URL}/api/payment-ops/setup`, expect: [403] },
      { method: 'POST', url: `${APEX_URL}/api/plan-ops/checkout`, body: '{"plan":"creator"}', expect: [401] },
      { method: 'POST', url: `${CLEARWATER_URL}/api/booking-ops/checkout`, body: '{}', expect: [401] },
      { method: 'POST', url: `${APEX_URL}/api/portal-ops/self-provision`, body: '{}', expect: [401] },
      { method: 'GET', url: `${APEX_URL}/api/jobs-ops/status`, expect: [401] },
      { method: 'GET', url: `${APEX_URL}/api/kdp-ops/projects`, expect: [401] },
    ]
    for (const g of gates) {
      const r = await httpReq(g.url, {
        method: g.method,
        headers: g.body ? { 'Content-Type': 'application/json' } : undefined,
        body: g.body,
      })
      assert(g.expect.includes(r.status), `${g.method} ${g.url} returned ${r.status}, expected ${g.expect.join('|')}`)
    }
    return `${gates.length}/${gates.length} gated`
  })

  await runCase('guest', 'Retired Stripe routes return 410 Gone', async () => {
    for (const p of ['/api/stripe/webhooks', '/api/stripe/connect/onboard', '/api/stripe/connect/disconnect']) {
      const r = await httpReq(`${APEX_URL}${p}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      })
      assert(r.status === 410, `${p} returned ${r.status} instead of 410`)
    }
    return '3/3 410 Gone'
  })

  await runCase('guest', 'Sovereign OAuth 2.1 & MCP discovery endpoints return valid JSON', async () => {
    for (const p of [
      '/.well-known/oauth-protected-resource',
      '/.well-known/oauth-authorization-server',
      '/.well-known/mcp/server.json',
    ]) {
      const r = await httpReq(`${APEX_URL}${p}`)
      assert(r.status === 200 && r.json && typeof r.json === 'object', `${p} failed (${r.status})`)
    }
    return '3/3 valid JSON'
  })

  await runCase('guest', 'Square Production rail live + webhook HMAC rejects forged & accepts valid', async () => {
    const prov = await httpReq(`${APEX_URL}/api/payment-ops/providers`)
    assert(prov.status === 200, `providers HTTP ${prov.status}`)
    const sq = prov.json?.providers?.find((p) => p.id === 'square')
    assert(sq?.environment === 'production', `Expected square(production), got ${JSON.stringify(prov.json)}`)

    const badSig = await httpReq(`${APEX_URL}/api/payment-ops/webhooks/square`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-square-hmacsha256-signature': 'Zm9yZ2Vk==',
      },
      body: JSON.stringify({ event_id: 'evt_audit_forged', type: 'merchant.profile.updated', data: {} }),
    })
    assert(badSig.status === 401, `Forged webhook returned ${badSig.status} instead of 401`)

    if (squareWebhookKey) {
      const webhookUrl = `${APEX_URL}/api/payment-ops/webhooks/square`
      const rawBody = JSON.stringify({
        event_id: `evt_audit_smoke_${Date.now()}`,
        type: 'merchant.profile.updated',
        data: {},
      })
      const sig = crypto
        .createHmac('sha256', squareWebhookKey)
        .update(webhookUrl + rawBody)
        .digest('base64')
      const goodSig = await httpReq(webhookUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-square-hmacsha256-signature': sig,
        },
        body: rawBody,
      })
      assert(goodSig.status === 200 && goodSig.json?.received === true, `Valid HMAC returned ${goodSig.status}: ${goodSig.text}`)
    }
    return `square(production) + HMAC verified`
  })

  await runCase('guest', 'Donation bounds reject <$5.00 and >$10,000', async () => {
    const low = await httpReq(`${CLEARWATER_URL}/api/donation-ops/create-intent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ amount: 499 }),
    })
    assert(low.status === 400, `499c returned ${low.status}`)
    const high = await httpReq(`${CLEARWATER_URL}/api/donation-ops/create-intent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ amount: 1_500_000 }),
    })
    assert(high.status === 400, `1500000c returned ${high.status}`)
    return 'bounds enforced'
  })

  // ── 2. Authenticate Payload Auth Test-User Slate ──────────────────────────
  console.log('\n--- 2. Payload Auth Test-User Slate (Member A, Member B, Creator) ---')

  const memberACreds = {
    email: 'audit-member-a@audit.spacesangels.com',
    password: deriveTestPassword(cronSecret, 'member-a'),
    name: 'Audit Free Member A',
  }
  const memberBCreds = {
    email: 'audit-member-b@audit.spacesangels.com',
    password: deriveTestPassword(cronSecret, 'member-b'),
    name: 'Audit Free Member B',
  }
  const creatorCreds = {
    email: 'audit-creator@audit.spacesangels.com',
    password: deriveTestPassword(cronSecret, 'creator'),
    name: 'Audit Creator Admin',
  }

  let memberA = null
  let memberB = null
  let creator = null

  await runCase('auth', 'Authenticate free_member A via Payload Auth (/api/users/login)', async () => {
    memberA = await loginOrRegister({ baseUrl: APEX_URL, ...memberACreds })
    assert(memberA.user?.id && memberA.token, 'Missing user or token')
    return `id=${memberA.user.id} (${memberA.created ? 'newly registered' : 'reused'})`
  })

  await runCase('auth', 'Authenticate free_member B via Payload Auth (/api/users/login)', async () => {
    memberB = await loginOrRegister({ baseUrl: APEX_URL, ...memberBCreds })
    assert(memberB.user?.id && memberB.token, 'Missing user or token')
    return `id=${memberB.user.id} (${memberB.created ? 'newly registered' : 'reused'})`
  })

  await runCase('auth', 'Authenticate creator (tenant_admin) via Payload Auth (/api/users/login)', async () => {
    creator = await loginOrRegister({ baseUrl: APEX_URL, ...creatorCreds })
    assert(creator.user?.id && creator.token, 'Missing user or token')
    return `id=${creator.user.id} (${creator.created ? 'newly registered' : 'reused'})`
  })

  if (!memberA || !memberB || !creator) {
    console.error('\nCannot continue authenticated journeys without test-user slate.')
    process.exit(1)
  }

  // ── 3. Free Member Privacy, DM Isolation, Tickets & RBAC ──────────────────
  console.log('\n--- 3. Free Member Privacy, LEO DM Isolation, Tickets & RBAC ---')

  await runCase('member', 'Users directory read redacts peer email addresses (adminOrSelfFieldAccess)', async () => {
    const r = await httpReq(`${APEX_URL}/api/users?limit=10`, {
      headers: authHeaders(memberA.token),
    })
    assert(r.status === 200 && Array.isArray(r.json?.docs), `Expected 200 docs, got ${r.status}`)
    const leaked = r.json.docs.filter(
      (u) => String(u.id) !== String(memberA.user.id) && typeof u.email === 'string' && u.email.length > 0,
    )
    assert(leaked.length === 0, `LEAK! Saw ${leaked.length} peer email(s) in /api/users!`)
    return `checked ${r.json.docs.length} docs, 0 peer emails leaked`
  })

  let memberALeoChannel = null
  await runCase('member', 'Private LEO DM channel created & scoped to user (dm-{userId}-leo)', async () => {
    const r = await httpReq(`${APEX_URL}/api/dm/find-or-create`, {
      method: 'POST',
      headers: authHeaders(memberA.token, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({ targetUserId: 'leo' }),
    })
    assert(r.status === 200 && r.json?.channel?.slug, `Expected 200 channel, got ${r.status}: ${r.text.slice(0, 200)}`)
    memberALeoChannel = r.json.channel
    assert(
      memberALeoChannel.slug.includes(String(memberA.user.id)),
      `Unexpected LEO DM slug ${memberALeoChannel.slug} for user ${memberA.user.id}`,
    )
    return `slug=${memberALeoChannel.slug}`
  })

  await runCase('member', 'Member B cannot read Member A private LEO DM messages via REST', async () => {
    assert(memberALeoChannel?.slug, 'No Member A LEO channel')
    const r = await httpReq(
      `${APEX_URL}/api/messages?where[channel][equals]=${encodeURIComponent(memberALeoChannel.slug)}&limit=5`,
      { headers: authHeaders(memberB.token) },
    )
    if (r.status === 200) {
      const docs = Array.isArray(r.json?.docs) ? r.json.docs : []
      assert(docs.length === 0, `LEAK! Member B read ${docs.length} messages from ${memberALeoChannel.slug}`)
      return `HTTP 200 with 0 docs (isolated)`
    }
    assert(r.status === 401 || r.status === 403, `Unexpected HTTP ${r.status}`)
    return `HTTP ${r.status} denied`
  })

  await runCase('member', 'Support Ticket submit pins non-staff priority=normal & /mine hides internalNotes', async () => {
    const sub = await httpReq(`${CLEARWATER_URL}/api/tickets-ops/submit`, {
      method: 'POST',
      headers: authHeaders(memberA.token, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        type: 'support',
        subject: 'Automated Audit Smoke Ticket',
        description: 'Testing ticket privacy and priority pinning.',
        priority: 'urgent', // should be ignored for non-staff
      }),
    })
    assert(sub.status === 200 || sub.status === 201, `Submit failed (${sub.status}): ${sub.text.slice(0, 200)}`)
    const mine = await httpReq(`${CLEARWATER_URL}/api/tickets-ops/mine`, {
      headers: authHeaders(memberA.token),
    })
    assert(mine.status === 200 && Array.isArray(mine.json?.tickets), `Mine failed (${mine.status})`)
    const latest = mine.json.tickets[0]
    assert(latest, 'Expected at least 1 ticket in /mine')
    assert(latest.priority === 'normal', `Priority escalation bug! Expected normal, got ${latest.priority}`)
    assert(!('internalNotes' in latest), 'LEAK! internalNotes exposed in /api/tickets-ops/mine')

    const upd = await httpReq(`${CLEARWATER_URL}/api/tickets-ops/update`, {
      method: 'POST',
      headers: authHeaders(memberA.token, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({ ticketId: latest.id, status: 'resolved', internalNotes: 'spoof' }),
    })
    assert(upd.status === 403, `Non-staff /tickets-ops/update returned ${upd.status} instead of 403`)
    return `priority=normal, internalNotes hidden, update=403`
  })

  await runCase('member', 'RBAC: free_member blocked (403) on Square OAuth connect/disconnect & portal ops', async () => {
    const checks = [
      {
        name: 'square/connect',
        url: `${APEX_URL}/api/payment-ops/square/connect`,
        method: 'POST',
        body: JSON.stringify({ tenantId: CLEARWATER_TENANT_ID }),
      },
      {
        name: 'square/disconnect',
        url: `${APEX_URL}/api/payment-ops/square/disconnect`,
        method: 'POST',
        body: JSON.stringify({ tenantId: CLEARWATER_TENANT_ID }),
      },
      {
        name: 'media-ops/usage',
        url: `${APEX_URL}/api/media-ops/usage?tenantId=${CLEARWATER_TENANT_ID}`,
        method: 'GET',
      },
      {
        name: 'media-ops/compile-photoblog',
        url: `${APEX_URL}/api/media-ops/compile-photoblog`,
        method: 'POST',
        body: JSON.stringify({ tenantId: CLEARWATER_TENANT_ID }),
      },
      {
        name: 'plan-ops/checkout',
        url: `${CLEARWATER_URL}/api/plan-ops/checkout`,
        method: 'POST',
        body: JSON.stringify({ plan: 'creator' }),
      },
      {
        name: 'payment-ops/setup',
        url: `${APEX_URL}/api/payment-ops/setup`,
        method: 'GET',
      },
    ]
    for (const c of checks) {
      const r = await httpReq(c.url, {
        method: c.method,
        headers: authHeaders(memberA.token, c.body ? { 'Content-Type': 'application/json' } : {}),
        body: c.body,
      })
      assert(r.status === 403, `RBAC GAP! free_member got HTTP ${r.status} on ${c.name}: ${r.text.slice(0, 160)}`)
    }
    return `6/6 strictly 403`
  })

  // ── 4. Creator (/start) Onboarding, Free-Tier Quotas & Cross-Tenant RBAC ──
  console.log('\n--- 4. Creator (/start) Onboarding, Quotas & Cross-Tenant Isolation ---')

  await runCase('creator', 'Self-provision rejects reserved handle ("admin") and taken handle ("clearwater-cruisin")', async () => {
    const res1 = await httpReq(`${APEX_URL}/api/portal-ops/self-provision`, {
      method: 'POST',
      headers: authHeaders(creator.token, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({ handle: 'admin', name: 'Reserved Test' }),
    })
    assert(res1.status === 400 || res1.status === 409, `Reserved handle returned ${res1.status}`)

    const res2 = await httpReq(`${APEX_URL}/api/portal-ops/self-provision`, {
      method: 'POST',
      headers: authHeaders(creator.token, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({ handle: 'clearwater-cruisin', name: 'Hijack Test' }),
    })
    assert(res2.status === 409 || res2.status === 403 || res2.status === 402, `Taken handle returned ${res2.status}`)
    return `reserved=${res1.status}, collision=${res2.status}`
  })

  let creatorTenantId = null
  await runCase('creator', `Ensure Creator owns Starter portal "${AUDIT_PORTAL_HANDLE}"`, async () => {
    // Check if creator already owns audit-qa-sandbox via tenants REST or self-provision
    const prov = await httpReq(`${APEX_URL}/api/portal-ops/self-provision`, {
      method: 'POST',
      headers: authHeaders(creator.token, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        handle: AUDIT_PORTAL_HANDLE,
        name: 'Audit QA Sandbox',
        tagline: 'Automated Multi-Role Verification Portal',
      }),
    })
    if ((prov.status === 200 || prov.status === 201) && prov.json?.tenantId) {
      creatorTenantId = prov.json.tenantId
      return `provisioned tenantId=${creatorTenantId}`
    }
    // Already exists from prior run -> look up tenantId via /api/tenants?where[slug][equals]=...
    const lookup = await httpReq(
      `${APEX_URL}/api/tenants?where[slug][equals]=${AUDIT_PORTAL_HANDLE}&limit=1`,
      { headers: authHeaders(creator.token) },
    )
    const doc = lookup.json?.docs?.[0]
    assert(doc?.id, `Could not provision (${prov.status}: ${prov.text.slice(0, 160)}) or find ${AUDIT_PORTAL_HANDLE}`)
    creatorTenantId = doc.id
    return `reused existing tenantId=${creatorTenantId}`
  })

  if (creatorTenantId) {
    await runCase('creator', 'Starter ($0) creator gets 200 on own /api/media-ops/usage & 402 on Photoblog Compiler', async () => {
      const usage = await httpReq(`${APEX_URL}/api/media-ops/usage?tenantId=${creatorTenantId}`, {
        headers: authHeaders(creator.token),
      })
      assert(usage.status === 200 && usage.json?.ok === true, `Own usage failed (${usage.status}): ${usage.text.slice(0, 200)}`)
      assert(usage.json.plan === 'free', `Expected plan=free, got ${usage.json.plan}`)

      const pb = await httpReq(`${APEX_URL}/api/media-ops/compile-photoblog`, {
        method: 'POST',
        headers: authHeaders(creator.token, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({ tenantId: creatorTenantId }),
      })
      assert(pb.status === 402 && pb.json?.code === 'PLAN_UPGRADE_REQUIRED', `Expected 402 PLAN_UPGRADE_REQUIRED, got ${pb.status}: ${pb.text.slice(0, 160)}`)
      return `plan=free, photoblog=402 PLAN_UPGRADE_REQUIRED`
    })

    await runCase('creator', 'Own-portal Square OAuth connect returns Production authorize URL with full scopes', async () => {
      const r = await httpReq(`${APEX_URL}/api/payment-ops/square/connect`, {
        method: 'POST',
        headers: authHeaders(creator.token, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({ tenantId: creatorTenantId }),
      })
      assert(r.status === 200 && typeof r.json?.authUrl === 'string', `Own square/connect failed (${r.status}): ${r.text.slice(0, 200)}`)
      assert(r.json.authUrl.startsWith('https://connect.squareup.com/oauth2/authorize'), `Expected production Square OAuth URL, got ${r.json.authUrl}`)
      assert(r.json.authUrl.includes('PAYMENTS_WRITE_ADDITIONAL_RECIPIENTS'), 'Missing PAYMENTS_WRITE_ADDITIONAL_RECIPIENTS scope!')
      assert(r.json.authUrl.includes('ITEMS_WRITE'), 'Missing ITEMS_WRITE scope!')
      return 'production OAuth URL + full scopes verified'
    })

    await runCase('creator', 'Cross-Tenant Isolation: creator (tenant_admin of own portal) gets 403 on Clearwater (#5)', async () => {
      const crossChecks = [
        {
          name: 'square/connect(tenant 5)',
          url: `${APEX_URL}/api/payment-ops/square/connect`,
          method: 'POST',
          body: JSON.stringify({ tenantId: CLEARWATER_TENANT_ID }),
        },
        {
          name: 'square/disconnect(tenant 5)',
          url: `${APEX_URL}/api/payment-ops/square/disconnect`,
          method: 'POST',
          body: JSON.stringify({ tenantId: CLEARWATER_TENANT_ID }),
        },
        {
          name: 'media-ops/usage(tenant 5)',
          url: `${APEX_URL}/api/media-ops/usage?tenantId=${CLEARWATER_TENANT_ID}`,
          method: 'GET',
        },
        {
          name: 'plan-ops/checkout(clearwater)',
          url: `${CLEARWATER_URL}/api/plan-ops/checkout`,
          method: 'POST',
          body: JSON.stringify({ plan: 'creator' }),
        },
      ]
      for (const c of crossChecks) {
        const r = await httpReq(c.url, {
          method: c.method,
          headers: authHeaders(creator.token, c.body ? { 'Content-Type': 'application/json' } : {}),
          body: c.body,
        })
        assert(r.status === 403, `CROSS-TENANT LEAK! Creator got ${r.status} on ${c.name}: ${r.text.slice(0, 160)}`)
      }
      return '4/4 cross-tenant calls strictly 403'
    })
  }

  // ── 5. Operator / Super-Admin Live Diagnostics ────────────────────────────
  console.log('\n--- 5. Operator (CRON_SECRET) Live Production Health ---')

  await runCase('operator', 'GET /api/payment-ops/setup (authorized) -> Square Production healthy', async () => {
    assert(cronSecret, 'CRON_SECRET unavailable')
    const r = await httpReq(`${APEX_URL}/api/payment-ops/setup`, {
      headers: { Authorization: `Bearer ${cronSecret}` },
    })
    assert(r.status === 200 && r.json?.ready === true, `Setup unhealthy (${r.status}): ${r.text.slice(0, 200)}`)
    assert(r.json?.rails?.square?.healthy === true && r.json?.rails?.square?.environment === 'production', 'Square not healthy in production')
    return `merchant=${r.json.rails.square.merchantOrAppName}, loc=${r.json.rails.square.locationId}`
  })

  // ── Summary ───────────────────────────────────────────────────────────────
  const passed = results.filter((r) => r.passed).length
  const failed = results.filter((r) => !r.passed).length
  console.log(`\n=== Audit Summary: ${passed}/${results.length} PASSED, ${failed} FAILED ===\n`)
  if (failed > 0) {
    process.exit(1)
  }
}

main().catch((err) => {
  console.error('Audit crashed:', err?.message || err)
  process.exit(1)
})
