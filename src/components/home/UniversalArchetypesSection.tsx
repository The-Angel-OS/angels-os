'use client'

import React, { useState } from 'react'
import Link from 'next/link'
import {
  Youtube,
  GraduationCap,
  Store,
  HeartHandshake,
  Building2,
  CheckCircle2,
  Sparkles,
  ArrowRight,
} from 'lucide-react'

export interface UniverseArchetype {
  id: 'creator' | 'coach' | 'business' | 'ministry' | 'agency'
  label: string
  shortLabel: string
  headline: string
  subheadline: string
  replaces: string
  monthlySavings: string
  recommendedPlan: string
  leoSuperpower: string
  capabilities: string[]
  ctaLabel: string
  ctaHref: string
}

export const UNIVERSE_ARCHETYPES: UniverseArchetype[] = [
  {
    id: 'creator',
    label: 'Creators & YouTubers',
    shortLabel: 'Creators',
    headline: 'Turn Your Channel Into an Owned Media & Merch Empire',
    subheadline:
      'Auto-import your YouTube catalog, transcribe every episode into searchable AI memory, unlock Patreon-style memberships, and sell Print-on-Demand merch — all on your own domain.',
    replaces: 'Patreon (8–12%) + Shopify ($39) + Circle ($89) + Linktree ($9)',
    monthlySavings: 'Save $1,800–$4,500/yr',
    recommendedPlan: '$10/mo Creator (4% fee)',
    leoSuperpower:
      'LEO indexes your entire video back-catalog so fans can ask questions and jump straight to exact [MM:SS] timestamps.',
    capabilities: [
      '60-second YouTube channel mirror with collapsible searchable transcripts',
      'Members-only videos, posts, and JoinToUnlockModal paywalls',
      'Zero-inventory Printful & Printify POD merch storefront',
      'Real-time Community Spaces with voice rooms and direct broadcasts',
    ],
    ctaLabel: 'Launch a Creator Portal',
    ctaHref: '/start?archetype=creator&focus=memberships,storefront,spaces',
  },
  {
    id: 'coach',
    label: 'Coaches & LMS Educators',
    shortLabel: 'Coaches & LMS',
    headline: 'Courses, Cohorts, 1-on-1 Coaching & Community Under One Roof',
    subheadline:
      'Built from the DNA of Next LMS — deliver structured lessons, quizzes, paid workshops, 1-on-1 client bookings, and cohort discussion Spaces without paying $199/mo for Kajabi.',
    replaces: 'Kajabi ($149) + Circle ($89) + Calendly ($12) + Zoom ($16)',
    monthlySavings: 'Save $2,400+/yr',
    recommendedPlan: '$10/mo Creator or $29/mo Pro',
    leoSuperpower:
      'LEO acts as a 24/7 study assistant trained on your curriculum, answering student questions and guiding them to the right module.',
    capabilities: [
      'Built-in Course Player, interactive quizzes, and member-gated lessons',
      '1-on-1 booking calendar with availability windows and Square deposits',
      'Cohort Spaces where students share progress and stay accountable',
      'Paid live workshops and masterclasses with automatic ticketing',
    ],
    ctaLabel: 'Launch a Coaching & LMS Portal',
    ctaHref: '/start?archetype=coach&focus=memberships,events,spaces',
  },
  {
    id: 'business',
    label: 'Local & Service Businesses',
    shortLabel: 'Local Business',
    headline: 'More Than a Brochure Site — Bookings, Payments & AI Concierge Built In',
    subheadline:
      'Whether you run a studio, consultancy, repair shop, or local brand, get a fast custom-domain website wired to Square/PayPal checkout, appointment scheduling, and customer chat.',
    replaces: 'Squarespace ($36) + Acuity ($20) + Podium ($150) + Mailchimp ($45)',
    monthlySavings: 'Save $2,000+/yr',
    recommendedPlan: '$10/mo Creator or $29/mo Pro',
    leoSuperpower:
      'LEO answers customer questions about pricing, hours, and services 24/7 — and routes ready-to-buy leads straight to your booking page.',
    capabilities: [
      'Instant custom domain with free Cloudflare edge SSL',
      'Direct Square & PayPal checkout for products, deposits, and invoices',
      'Service scheduling, availability management, and client portals',
      'Built-in CRM contacts, support ticketing, and customer Spaces',
    ],
    ctaLabel: 'Launch a Business Portal',
    ctaHref: '/start?archetype=business&focus=events,storefront,spaces',
  },
  {
    id: 'ministry',
    label: 'Ministries & Nonprofits',
    shortLabel: 'Ministries',
    headline: 'Unite Sermons, Giving, Small Groups & Prayer Communities',
    subheadline:
      'Mirror your YouTube messages, accept recurring tithes and donations directly via Square or PayPal with zero escrow hold, and host safe, algorithm-free community Spaces.',
    replaces: 'Subsplash ($149) + Tithe.ly ($59) + Planning Center ($60)',
    monthlySavings: 'Save $2,500+/yr',
    recommendedPlan: '$10/mo Creator (4% fee)',
    leoSuperpower:
      'LEO searches years of archived sermons and devotionals so members can find specific teachings and timestamps in seconds.',
    capabilities: [
      'Direct donation & recurring supporter pages with transparent receipts',
      'Searchable sermon video library with automatic timestamped transcripts',
      'Private small-group Spaces, prayer channels, and event RSVPs',
      '100% data ownership — export your congregation & archive anytime',
    ],
    ctaLabel: 'Launch a Ministry Portal',
    ctaHref: '/start?archetype=ministry&focus=memberships,spaces,events',
  },
  {
    id: 'agency',
    label: 'Agencies & Studios',
    shortLabel: 'Agencies',
    headline: 'Spin Up Client Portals in 60 Seconds — Managed via Sovereign AI & MCP',
    subheadline:
      'Stop rebuilding auth, payments, CMS, and community from scratch for every client. Run up to 10 white-label portals with 0% platform fees and automate operations over OAuth 2.1 Remote MCP.',
    replaces: 'Webflow Agency ($84) + Memberstack ($49) + Custom DevOps ($300+)',
    monthlySavings: 'Save $4,000+/yr',
    recommendedPlan: '$79/mo Studio (10 portals · 0% fee)',
    leoSuperpower:
      'Connect Antigravity, ChatGPT, or Claude directly to LEO across your client portals via tenant-pinned OAuth 2.1 Remote MCP with Constitutional Airlock guardrails.',
    capabilities: [
      'Up to 10 isolated multi-tenant portals under one Studio umbrella',
      '0% platform fee + white-label footer removal + custom domains',
      'Sovereign Remote MCP API keys with per-action audit trail & 1-click revoke',
      'Reusable Payload CMS blocks editable by both clients and AI agents',
    ],
    ctaLabel: 'Launch a Studio Portal',
    ctaHref: '/start?archetype=agency&plan=studio&focus=storefront,spaces,events',
  },
]

const ARCHETYPE_ICONS: Record<UniverseArchetype['id'], React.ComponentType<{ className?: string }>> = {
  creator: Youtube,
  coach: GraduationCap,
  business: Store,
  ministry: HeartHandshake,
  agency: Building2,
}

export const UniversalArchetypesSection: React.FC = () => {
  const [activeId, setActiveId] = useState<UniverseArchetype['id']>('creator')
  const current = UNIVERSE_ARCHETYPES.find((a) => a.id === activeId) || UNIVERSE_ARCHETYPES[0]
  const CurrentIcon = ARCHETYPE_ICONS[current.id]

  return (
    <section id="built-for-every-universe" className="relative w-full py-16 overflow-hidden scroll-mt-16">
      <div className="container relative z-10">
        <div className="mx-auto max-w-3xl text-center mb-10">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-primary/30 bg-primary/10 text-primary text-xs font-semibold uppercase tracking-wider mb-4">
            Built For Every Universe
          </div>
          <h2 className="text-3xl font-extrabold tracking-tight sm:text-4xl text-foreground">
            One Sovereign Platform. Every Kind of Mission.
          </h2>
          <p className="mt-4 text-base sm:text-lg text-muted-foreground">
            Whether you&apos;re a solo YouTuber, an online educator, a local service business, a ministry, or a multi-client studio — Angel OS adapts to your workflow in 60 seconds.
          </p>
        </div>

        {/* 5-Tab Archetype Selector */}
        <div
          role="tablist"
          aria-label="Choose your mission"
          className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2 p-1.5 rounded-xl bg-card/70 backdrop-blur border border-border max-w-5xl mx-auto mb-8"
        >
          {UNIVERSE_ARCHETYPES.map((arch) => {
            const Icon = ARCHETYPE_ICONS[arch.id]
            const isSelected = arch.id === activeId
            return (
              <button
                key={arch.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => setActiveId(arch.id)}
                className={`flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg text-xs sm:text-sm font-semibold transition-all ${
                  isSelected
                    ? 'bg-primary text-primary-foreground shadow-md'
                    : 'text-muted-foreground hover:text-foreground hover:bg-muted/50'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{arch.shortLabel}</span>
              </button>
            )
          })}
        </div>

        {/* Active Archetype Showcase Card */}
        <div className="max-w-5xl mx-auto rounded-2xl border border-border bg-card/80 backdrop-blur p-6 sm:p-8 shadow-sm">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            <div className="lg:col-span-7 space-y-5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-primary/10 text-primary border border-primary/20">
                  <CurrentIcon className="w-3.5 h-3.5" />
                  {current.label}
                </span>
                <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                  {current.monthlySavings}
                </span>
              </div>

              <div>
                <h3 className="text-2xl sm:text-3xl font-bold text-foreground tracking-tight">
                  {current.headline}
                </h3>
                <p className="mt-3 text-sm sm:text-base text-muted-foreground leading-relaxed">
                  {current.subheadline}
                </p>
              </div>

              <ul className="space-y-2.5">
                {current.capabilities.map((cap) => (
                  <li key={cap} className="flex items-start gap-2.5 text-sm text-foreground">
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                    <span>{cap}</span>
                  </li>
                ))}
              </ul>

              <div className="pt-2 flex flex-wrap items-center gap-3">
                <Link
                  href={current.ctaHref}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-primary text-primary-foreground text-sm font-semibold hover:opacity-90 transition-opacity"
                >
                  {current.ctaLabel}
                  <ArrowRight className="w-4 h-4" />
                </Link>
                <span className="text-xs text-muted-foreground">
                  Recommended: <strong className="text-foreground">{current.recommendedPlan}</strong>
                </span>
              </div>
            </div>

            <div className="lg:col-span-5 space-y-4">
              {/* LEO Superpower Card */}
              <div className="rounded-xl border border-indigo-500/25 bg-indigo-500/5 p-5 space-y-2">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                  <Sparkles className="w-4 h-4" />
                  How LEO Guides Your {current.shortLabel} Portal
                </div>
                <p className="text-sm text-foreground leading-relaxed">{current.leoSuperpower}</p>
              </div>

              {/* Replaced SaaS Stack Box */}
              <div className="rounded-xl border border-border bg-muted/40 p-5 space-y-2">
                <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Replaces Fragmented Stack
                </div>
                <p className="text-sm font-medium text-foreground">{current.replaces}</p>
                <div className="pt-2 border-t border-border/60 flex items-center justify-between text-xs">
                  <span className="text-muted-foreground">With Angel OS</span>
                  <span className="font-bold text-emerald-600 dark:text-emerald-400">
                    {current.recommendedPlan}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
