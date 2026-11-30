#!/usr/bin/env node
/**
 * Worf's #17 Multi-Security & Role-Isolation End-to-End Audit Script
 *
 * Usage:
 *   node scripts/security-audit.mjs
 *   AUDIT_BASE=https://spacesangels.com node scripts/security-audit.mjs
 *
 * Verifies:
 *   1. Anonymous public routes (200) & private/staff API gates (401/403)
 *   2. Retired Stripe routes return 410 Gone
 *   3. Sovereign OAuth 2.1 & MCP discovery endpoints return valid JSON (200)
 *   4. Multi-tenant subdomain isolation (clearwater-cruisin, mlb, uap, nde)
 */

const BASE = (process.env.AUDIT_BASE || 'https://spacesangels.com').replace(/\/$/, '')
const SUBDOMAINS = [
  'https://clearwater-cruisin.spacesangels.com',
  'https://mlb.spacesangels.com',
  'https://uap.spacesangels.com',
  'https://nde.spacesangels.com',
]

const checks = [
  // ── 1. Public Brochure & Health ──
  { name: 'Public home /', url: `${BASE}/`, method: 'GET', expect: [200] },
  { name: 'Public /posts', url: `${BASE}/posts`, method: 'GET', expect: [200] },
  { name: 'Public /spaces preview', url: `${BASE}/spaces`, method: 'GET', expect: [200] },
  { name: 'Health /api/health', url: `${BASE}/api/health`, method: 'GET', expect: [200] },

  // ── 2. Oqtane Management Suite (#21.1–#21.7) Anonymous Gates ──
  { name: 'Anon POST /api/page-tree-ops/update', url: `${BASE}/api/page-tree-ops/update`, method: 'POST', body: '{}', expect: [401] },
  { name: 'Anon GET /api/jobs-ops/status', url: `${BASE}/api/jobs-ops/status`, method: 'GET', expect: [401] },
  { name: 'Anon GET /api/recycle-bin-ops/list', url: `${BASE}/api/recycle-bin-ops/list`, method: 'GET', expect: [401] },
  { name: 'Anon GET /api/permissions-ops/matrix', url: `${BASE}/api/permissions-ops/matrix`, method: 'GET', expect: [401] },
  { name: 'Anon GET /api/redirects-ops/list', url: `${BASE}/api/redirects-ops/list`, method: 'GET', expect: [401] },
  { name: 'Anon POST /api/template-ops/export', url: `${BASE}/api/template-ops/export`, method: 'POST', body: '{}', expect: [401] },

  // ── 3. Spaces, KDP, Support & LiveKit Anonymous Gates ──
  { name: 'Anon POST /api/chat/react', url: `${BASE}/api/chat/react`, method: 'POST', body: '{"messageId":1,"emoji":"👍"}', expect: [401] },
  { name: 'Anon POST /api/dm/find-or-create', url: `${BASE}/api/dm/find-or-create`, method: 'POST', body: '{"targetUserId":"leo"}', expect: [401] },
  { name: 'Anon GET /api/kdp-ops/projects', url: `${BASE}/api/kdp-ops/projects`, method: 'GET', expect: [401] },
  { name: 'Anon GET /api/tickets-ops/mine', url: `${BASE}/api/tickets-ops/mine`, method: 'GET', expect: [401] },
  { name: 'Anon POST /api/livekit/token', url: `${BASE}/api/livekit/token`, method: 'POST', body: '{}', expect: [401] },

  // ── 4. Admin / Cron / Provisioning Gates ──
  { name: 'Anon GET /api/log-ops/consolidate', url: `${BASE}/api/log-ops/consolidate`, method: 'GET', expect: [401, 403] },
  { name: 'Anon GET /api/youtube/poll', url: `${BASE}/api/youtube/poll`, method: 'GET', expect: [401, 403] },
  { name: 'Anon GET /api/provision-ops/ensure-redirects-tables', url: `${BASE}/api/provision-ops/ensure-redirects-tables`, method: 'GET', expect: [401, 403] },

  // ── 5. Retired Stripe Routes (410 Gone) ──
  { name: 'Retired POST /api/stripe/webhooks', url: `${BASE}/api/stripe/webhooks`, method: 'POST', body: '{}', expect: [410] },

  // ── 6. Sovereign OAuth 2.1 & MCP Discovery ──
  { name: 'RFC 9728 /.well-known/oauth-protected-resource', url: `${BASE}/.well-known/oauth-protected-resource`, method: 'GET', expect: [200] },
  { name: 'RFC 8414 /.well-known/oauth-authorization-server', url: `${BASE}/.well-known/oauth-authorization-server`, method: 'GET', expect: [200] },
  { name: 'MCP /.well-known/mcp/server.json', url: `${BASE}/.well-known/mcp/server.json`, method: 'GET', expect: [200] },

  // ── 7. Multi-Tenant Subdomains ──
  ...SUBDOMAINS.map((origin) => ({
    name: `Tenant Home ${origin}`,
    url: `${origin}/`,
    method: 'GET',
    expect: [200],
  })),
  {
    name: 'Tenant Anon Gate clearwater /api/page-tree-ops/update',
    url: 'https://clearwater-cruisin.spacesangels.com/api/page-tree-ops/update',
    method: 'POST',
    body: '{}',
    expect: [401],
  },
]

let passed = 0
let failed = 0

for (const c of checks) {
  try {
    const res = await fetch(c.url, {
      method: c.method,
      headers: c.body ? { 'Content-Type': 'application/json' } : undefined,
      body: c.body,
      redirect: 'manual',
    })
    const ok = c.expect.includes(res.status)
    if (ok) {
      passed++
      console.log(`  PASS [${res.status}] ${c.name}`)
    } else {
      failed++
      console.error(`  FAIL [${res.status} != ${c.expect.join('|')}] ${c.name}`)
    }
  } catch (err) {
    failed++
    console.error(`  ERR  [${err instanceof Error ? err.message : String(err)}] ${c.name}`)
  }
}

console.log(`\nSecurity Audit Summary: ${passed}/${checks.length} passed, ${failed} failed`)
process.exit(failed > 0 ? 1 : 0)
