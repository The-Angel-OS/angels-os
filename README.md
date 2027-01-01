<div align="center">

# The Angel OS (`angels-os`)

[Guardian Phase Thirty-Four](docs/guardian-phase-thirty-four.md) · [Guardian Phase Thirty-Three](docs/guardian-phase-thirty-three.md) · [Guardian Phase Thirty-Two](docs/guardian-phase-thirty-two.md) · [Guardian Phase Thirty-One](docs/guardian-phase-thirty-one.md) · [Guardian Phase Thirty](docs/guardian-phase-thirty.md) · [Guardian Phase Twenty-Nine](docs/guardian-phase-twenty-nine.md) · [Guardian Phase Twenty-Eight](docs/guardian-phase-twenty-eight.md) · [Guardian Phase Twenty-Seven](docs/guardian-phase-twenty-seven.md) · [Guardian Phase Twenty-Six](docs/guardian-phase-twenty-six.md) · [Guardian Phase Twenty-Five](docs/guardian-phase-twenty-five.md) · [Guardian Phase Twenty-Four](docs/guardian-phase-twenty-four.md) · [Guardian Phase Twenty-Three](docs/guardian-phase-twenty-three.md) · [Guardian Phase Twenty-Two](docs/guardian-phase-twenty-two.md) · [Guardian Phase Twenty-One](docs/guardian-phase-twenty-one.md) · [Guardian Phase Twenty](docs/guardian-phase-twenty.md) · [Guardian Phase Nineteen](docs/guardian-phase-nineteen.md) · [Guardian Phase Eighteen](docs/guardian-phase-eighteen.md) · [Guardian Phase Seventeen](docs/guardian-phase-seventeen.md) · [Guardian Phase Sixteen](docs/guardian-phase-sixteen.md) · [Guardian Phase Fifteen](docs/guardian-phase-fifteen.md) · [Guardian Phase Thirteen](docs/guardian-phase-thirteen.md) · [Guardian Phase Twelve](docs/guardian-phase-twelve.md) · [Guardian Phase Eleven](docs/guardian-phase-eleven.md) · [Guardian Phase Ten](docs/guardian-phase-ten.md) · [Issue review](docs/issue-review.md) · [Guardian Phase Nine](docs/guardian-phase-nine.md) · [Guardian Phase Eight](docs/guardian-phase-eight.md) · [Operator guide](https://www.spacesangels.com/learn) · [Guardian Phase Seven](docs/guardian-phase-seven.md) · [Guardian Phase Six](docs/guardian-phase-six.md) · [Channels as Places](docs/channels-as-places.md) · [Guardian Phase Four](docs/guardian-phase-four.md) · [Captain’s briefing](https://www.spacesangels.com/dashboard/guardian/bridge) · [Captain’s Log — The Elegant Part](https://www.spacesangels.com/posts/captains-log-the-elegant-part)

**Build Your Universe. Own Your Community. Monetize Your Work.**

*A multi-tenant, AI-native creator & business operating system where every portal gets a sovereign Guardian Angel (**LEO**).*

[![Live](https://img.shields.io/badge/Live-spacesangels.com-f59e0b?style=for-the-badge)](https://spacesangels.com)
[![Stack](https://img.shields.io/badge/Payload_3.x_%2B_Next.js_%2B_pgvector-0b1020?style=for-the-badge)](#architecture)
[![AI](https://img.shields.io/badge/Google_Gemini_%2B_LEO_2.0-4285F4?style=for-the-badge)](#leo--your-constitutional-guardian-angel)
[![MCP](https://img.shields.io/badge/Remote_MCP_%2B_OAuth_2.1-10b981?style=for-the-badge)](#sovereign-remote-mcp--oauth-21)

<br />

<img src="docs/assets/angel-os-showcase.gif" alt="Angel OS Live Feature Showcase — Flagship Portal, LEO AI Chat, Community Spaces, 60-Second YouTube Provisioner, 3D Geo-Atlas & Video Transcript RAG" width="900" />

</div>

---

## Why Angel OS?

Creators, coaches, ministries, and independent businesses normally stitch together **Patreon + Shopify + Circle + Calendly + Mailchimp** (\$140+/mo plus 8–12% platform cuts) — or use AI site builders that stop at static pages.

**Angel OS** delivers the entire operating system under one multi-tenant roof on **Payload CMS 3.x + Next.js + PostgreSQL (`pgvector`)**, deployed on **Railway** behind **Cloudflare**:

- **Instant Subdomain or 1-CNAME Custom Domain** (`yourhandle.spacesangels.com` or Cloudflare for SaaS custom hostnames).
- **60-Second YouTube-to-Portal Onboarding (`/start`)** — paste a YouTube `@handle`, auto-import channel branding and recent uploads, and launch with Spaces + LEO RAG pre-wired.
- **Keep What You Earn** — transparent creator pricing (**\$0 Starter Preview · \$10 Creator · \$29 Pro · \$79 Studio**) with native **Square + PayPal/Venmo** dual-rail payments.

> **New here?** Read [`AGENTS.md`](AGENTS.md) for local bring-up, environment variables, and **The Model** (Enterprise / Tenant / Endeavor / Space vocabulary).

---

## Feature Map

### Multi-Tenancy, Identity & Custom Domains
- Wildcard subdomain routing (`*.spacesangels.com`) + **Cloudflare for SaaS** automated custom domains & edge SSL.
- Google OAuth + passwordless **email-OTP** login + cross-subdomain SSO.
- Role-based access (`super_admin` → `tenant_admin` / `tenant_manager` → `tenant_member`) + visual **Role × Permission Matrix** (`/dashboard/admin/permissions`).
- Unified **6-Tab Settings Hub** (`Branding & General`, `Domain & Menu`, `Payments & Payouts`, `LEO & Integrations`, `Plan & Billing`, `Advanced`).

### LEO — Your Constitutional Guardian Angel
- **Pure Google AI stack** (Gemini 2.5 Flash / Pro + `pgvector` `vector(768)` HNSW semantic + full-text `tsvector` RAG).
- **Modular Creator & Ops Loadout** — manages pages, posts, products, events, bookings, media generation, scheduled jobs (live pause/run/cadence control), Recycle Bin restore, 301 redirects, and portal diagnostics.
- **Unified Canonical DM (`dm-{userId}-leo`)** — synced across the Brochure Floating Bubble, Dashboard Sidebar Chat, and Spaces.
- **Cross-Archive Transcript RAG** — searches indexed YouTube transcripts with clickable `[MM:SS]` video deep-links.

### Community Spaces & Real-Time Comms
- Discord/Circle-class **Spaces & Channels** with public guest preview (`/spaces`), inline YouTube embeds, pinned messages, emoji reactions, channel polls, Kanban task board, collaborative notes, `BookViewer`, and a Google Photos–style **Media Lightbox**.
- **`@mention` Autocomplete & Email Copies** — `@username` / `@LEO` picker with per-space email preferences (`Off`, `@mentions only`, `All messages`, or **Guardian Angel Daily/Weekly Digest** via the `spaces-digest` cron).
- **LiveKit Voice & Video Conferencing** — adaptive simulcast, fullscreen mode, live captions, and automatic call-transcript archiving.

### 4-Pillar Creator Monetization (Square + PayPal/Venmo)
- **Dual-Rail Payment Core** (`src/lib/payments/`) — **Square** (cards, Apple Pay, Google Pay, Multi-Tenant OAuth + automatic `app_fee_money` splits) paired with **PayPal/Venmo** hosted checkout.
- **Memberships & Tiers** — Patreon-style `JoinToUnlockModal` + member-gated posts/videos/pages with automatic return-to-content after checkout.
- **Creator Storefronts & Print-on-Demand (POD)** — native cart/orders + creator-owned **Printful v2** (OAuth 2.0 / Private Token) and **Printify** automated fulfillment adapter.
- **Paid Events & 1-on-1 Bookings** — Square-powered event ticketing (`/api/event-ops/checkout`) and slot-based appointment scheduling.
- **KDP & Coloring Book Studio (`/dashboard/kdp-studio`)** — LEO Book Architect, B&W line-art generation, exact KDP spine/bleed math, and zero-dependency print-ready Interior + Full-Wrap Cover PDF export.

### Oqtane-Inspired Management Suite & Modular Payload Blocks
- **Unified Site Menu Studio (`/dashboard/pages`)** — drag-and-drop page tree nesting/reordering + live Header Bar preview + derived section pinning.
- **In-Context Edit Mode** — hover chrome on live pages for instant block/page editing and portal switching.
- **Editable Scheduled Jobs Console (`/dashboard/admin/jobs`)** — live telemetry, pause/enable, Run Now, and hot-swappable cadence intervals (`5m` to `Weekly`) over Payload's native Jobs Queue (`src/jobs/cronTasks.ts`).
- **Recycle Bin (`/dashboard/recycle-bin`)** — automatic `beforeDelete` soft-capture on Pages, Posts, Products, and Spaces with 1-click restore.
- **URL Redirects (`/dashboard/admin/redirects`)** & **Site Blueprints / Clone Portal (`/dashboard/admin/templates`)**.
- **Reusable Payload CMS Blocks** — `GlobeAtlas` (3D interactive WebGL globe for Old World / UAP / NDE archives), collapsible `Transcript` block with `[MM:SS]` search, `ArchiveBlock` with infinite scroll, `UserPortals`, `TicketForm` (ServiceNow-lite `/dashboard/support` & `/dashboard/tickets`), `MediaText`, `Showcase`, and `ProductPanel`.

### Sovereign Remote MCP & OAuth 2.1
- RFC 9728 & RFC 8414 discovery (`/.well-known/oauth-protected-resource`, `/.well-known/oauth-authorization-server`, `/.well-known/mcp/server.json`).
- Tenant-pinned OAuth 2.1 (PKCE S256) + SHA-256 hashed Portal API Keys (`aos_live_...`), least-privilege scopes (`portal:read`, `portal:content`, `portal:admin`, `portal:provision`), **Constitutional Airlock** human-approval links for destructive actions, and 1-click revocation in Settings → Advanced.

---

## Ecosystem

- **Core** (this repo) — Multi-tenant Payload CMS 3.x + Next.js web platform, Spaces, LEO 2.0, Payments, POD, and Remote MCP · [spacesangels.com](https://spacesangels.com)
- **Nimue** *(Android Companion — Limited Beta)* — Official mobile portal manager, Spaces client, Bible Verse Reader, and pocket Guardian Angel.
- **Live Showcase Portals**:
  - [spacesangels.com](https://spacesangels.com) — Flagship Creator & Business Platform
  - [mlb.spacesangels.com](https://mlb.spacesangels.com) — Old World & Architecture Research Archive (380+ indexed episodes)
  - [uap.spacesangels.com](https://uap.spacesangels.com) — Global 3D UAP & Disclosure Geo-Atlas
  - [nde.spacesangels.com](https://nde.spacesangels.com) — NDE & Past-Life Anomaly Archive
  - [clearwater-cruisin.spacesangels.com](https://clearwater-cruisin.spacesangels.com) — Clearwater Cruisin' Ministries (1,500+ mirrored videos & transcripts)

---

## Quick Start

Full environment variables and bring-up instructions live in **[`AGENTS.md`](AGENTS.md)**.

```bash
pnpm install
cp .env.example .env         # set DATABASE_URI + PAYLOAD_SECRET
pnpm dev                     # → http://localhost:3000
```

Add Cloudflare R2 (media), `GOOGLE_AI_API_KEY` (LEO + RAG), Resend (email / OTP / digests), and Square/PayPal (`node scripts/setup-payments.mjs`) as needed.

```bash
pnpm test:unit               # Vitest unit suite
node scripts/security-audit.mjs  # Live production role-isolation & auth probe suite
```

---

## Architecture

- **Data Layer** — Multi-tenant Payload CMS collections (`Tenants`, `Pages`, `Posts` with `geo` + `Transcript` RAG, `Spaces`, `Channels`, `Messages`, `Products`, `Orders`, `Bookings`, `Events`, `Tickets`, `Settings`, `Redirects`) backed by PostgreSQL + `pgvector`.
- **Zero-Downtime Schema Discipline** — Production runs idempotent provisioning endpoints before schema registration; operational modules (Payments, POD, KDP Studio, Scheduled Jobs, Spaces Email Prefs, MCP Auth) persist cleanly via `SettingService` with zero migrations.
- **Key Directories**: `src/collections/` · `src/blocks/` · `src/endpoints/` · `src/lib/payments/` · `src/lib/fulfillment/` · `src/lib/kdp/` · `src/lib/mcp/` · `src/jobs/` · `src/utilities/` · `src/app/[locale]/(dashboard|app|payload)/`.

---

<div align="center">

*Part of [The Angel OS Foundation](https://github.com/The-Angel-OS) · Answer 53: The whole point of existence is to learn to love. · Ad Astra*

</div>
## Guardian XIV · A partner’s first shop

Start in Dashboard → Products. Publish a hosted shop URL for external checkout or connect a separate API catalog to preview and import a single in-stock USD option as a draft. Confirm the seller, tax setup, shipping, artwork and margin before opening sales. A public link grants no fulfillment permissions. New imports remember their supplier account. Changed accounts and ambiguous variants require review. The street sign designer produces a visual proof only.

The creator desk lists missing post covers per portal and estimated monthly AI costs. At 80% of a positive budget, medium text requests can use the low tier. Images, high-complexity work and platform administrators retain their routing. This does not impose a billing cap. Nimue 210 adds public discovery and a manager-only shop summary.

Review a signed-off lab export with `node tools/review-guardian.mjs review.json --verify` in a clean checkout. This checks paths, source revision, digest, whitespace and TypeScript syntax in a temporary Git index. Inspect behavior and run Guardian tests before applying or publishing. For the database upgrade gate see tools/payload4-trial.

### Guardian dashboard navigation

Studio includes Field notes for signed-in readers, Guardian quests for active members, and Research desk on UAP. Super admins can open Captain’s briefing, Engineering queue and patch reviews under Platform Ops. Use Overview to return. Changes to platform tools still require the flagship.

[Guardian 35 — Review a Printify draft and rehearse Square checkout](docs/guardian-phase-thirty-five.md)

[Guardian 36 — Price approval, buyer preview and commerce activity](docs/guardian-phase-thirty-six.md)

[Guardian 37 — Compare shipping without placing an order](docs/guardian-phase-thirty-seven.md)

[Phase 38 — compare shipping policies and rehearse tracking](docs/guardian-phase-thirty-eight.md)

[Phase 39 — personal shipping previews and Leo diagnostics](docs/guardian-phase-thirty-nine.md)

[Phase 40 - Startup recovery, planning and Guardian proposal history](docs/guardian-phase-forty.md)

[Phase 41 — Shared rooms and collapsible reports](docs/guardian-phase-forty-one.md)

## Phase 42 · Weekly room planning

See [the room scheduling guide](docs/guardian-phase-forty-two.md) for linked appointments, events, conflict suggestions and deployment steps.

## Phase 43 · Room capacity

See [Finding a room that fits](docs/guardian-phase-forty-three.md).

## Phase 44 · Provider hours and weekly rooms

See [Provider hours and weekly rooms](docs/guardian-phase-forty-four.md).

## Phase 45 · Coordinated planning

See [The lesson and the room](docs/guardian-phase-forty-five.md) for provider and room matching, series changes and deployment.

## Phase 46 · A practice day

[Try the demo facility and review older uploads](docs/guardian-phase-forty-six.md). Rehearse a room and provider conflict without sending a booking. In My Nimue, follow Inspect files to review missing credits and confirmed imports.

## Phase 47 · Saved rehearsals and owner review

[Practice day and ownership guide](docs/guardian-phase-forty-seven.md) covers private saves, stale edits, setup and owner-selected review requests. Apply scripts/guardian-practice.sql before deployment.

## Phase 48 · Practice weeks and file review

[Rehearsal and review guide](docs/guardian-phase-forty-eight.md). Try a weekly series as a customer or review owner-authorized requests in My Nimue. Apply scripts/guardian-credit.sql before enabling the queue.

## Phase 49 · Leo’s portal overview

In private Leo chat, ask “What needs attention?” or open Portal overview. Choose Set as focus, review the wording and confirm. Each person has one focus per portal. Use Forget to clear it. In the booking demo, switch between customer and organizer to rehearse requests and a waitlist without contacting anyone.

## Phase 50 · Coming back to the queue

In private Leo chat, ask “Review drafts” or “Review recent media” and open the card. Managers see counts for drafts without either cover field and images uploaded in the past 24 hours with blank alt text. Open for review goes to the relevant dashboard list. Preview as focus requires confirmation and leaves content unchanged.

In the demo facility, Save practice day now includes up to 24 single-visit requests in order. Resume saved day replaces local edits. Withdraw or decline a request, then save again to keep the change. Older saved days open with an empty queue. Use the updated client to edit a day containing requests.

## Phase 51 · Working in one portal

Open private Leo on the intended portal. Active membership and the private room must agree before streaming. Human DMs retain their existing behavior. Pre-cutover conversation records remain with their original channels. Earlier clients that open a different portal’s thread may need to use the web dashboard. The Guardian inbox records reviewed counts on this device until the count or UTC day changes.

Menu Editor supports moving a page branch before, inside or after another row. Use the arrows and Parent selector on touch devices. Add a child draft with + Child. Menu shortcuts promote individual public posts, upcoming or live events and published products. The Clearwater field walk under Guardian quests awards a local badge only.

The Nimue 215 development build adds an edit plan to Stitch history. Save clip order, included clips and a pasted transcript. Backup text contains names and notes and needs the matching stitch record to restore. Keep the original videos for future rendering.

[Phase 52 · Clearwater merchandise previews, traffic measures and transcript editing](docs/guardian-phase-fifty-two.md)

[Phase 61 · People, voice rooms and photo review](docs/guardian-phase-sixty-one.md)

[Phase 60 · Private Leo and video projects](docs/guardian-phase-sixty.md)

[Phase 59 · Personal collections and merchant review](docs/guardian-phase-fifty-nine.md)

[Phase 58 · Personal timeline and private Leo controls](docs/guardian-phase-fifty-eight.md)

[Phase 57 · Guardian briefings, video resume and reconciliation](docs/guardian-phase-fifty-seven.md)

[Phase 56 · Continue exploring and private Leo answers](docs/guardian-phase-fifty-six.md)

[Phase 55 · Shared favorites and related drives](docs/guardian-phase-fifty-five.md)

[Phase 54 · Daily picks and sandbox size reviews](docs/guardian-phase-fifty-four.md)

[Phase 53 · Clearwater Today, variant reviews, menu order and quest progress](docs/guardian-phase-fifty-three.md)

[Phase 62 · Conversational Interface, research and contact activity](docs/guardian-phase-sixty-two.md)
