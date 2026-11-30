'use client'

import React from 'react'
import Link from 'next/link'
import { Check, X, Minus, ArrowRight, MessageSquare, Sparkles } from 'lucide-react'

export interface ComparisonRow {
  feature: string
  aiBuilders: { status: 'no' | 'partial' | 'yes'; note: string }
  saasStack: { status: 'no' | 'partial' | 'yes'; note: string }
  angelOs: { status: 'no' | 'partial' | 'yes'; note: string }
}

export const WHY_SPACES_COMPARISON_ROWS: ComparisonRow[] = [
  {
    feature: 'Live Community Spaces & Voice Rooms',
    aiBuilders: { status: 'no', note: 'Static pages only' },
    saasStack: { status: 'partial', note: 'Separate Circle/Discord ($89/mo)' },
    angelOs: { status: 'yes', note: 'Native Spaces + public preview channels' },
  },
  {
    feature: 'AI Trained on Your Content (Live RAG)',
    aiBuilders: { status: 'no', note: 'Generic chat widget at best' },
    saasStack: { status: 'no', note: 'Requires third-party bots' },
    angelOs: { status: 'yes', note: 'LEO indexes posts, videos & transcripts' },
  },
  {
    feature: 'Direct Dual-Rail Payments (Square + PayPal)',
    aiBuilders: { status: 'partial', note: 'DIY webhook & PCI headaches' },
    saasStack: { status: 'partial', note: '8–12% platform cuts + escrow' },
    angelOs: { status: 'yes', note: 'Direct payouts · 4% Creator / 0% Studio' },
  },
  {
    feature: 'Zero-Inventory POD Merch & Digital Store',
    aiBuilders: { status: 'no', note: 'No fulfillment pipeline' },
    saasStack: { status: 'partial', note: 'Shopify ($39/mo) + plugins' },
    angelOs: { status: 'yes', note: 'Printful & Printify built in' },
  },
  {
    feature: '1-on-1 Bookings & Paid Event Ticketing',
    aiBuilders: { status: 'no', note: 'Embed iframe workarounds' },
    saasStack: { status: 'partial', note: 'Calendly + Eventbrite fees' },
    angelOs: { status: 'yes', note: 'Native scheduling, deposits & tickets' },
  },
  {
    feature: 'Sovereign Remote MCP & Full Data Export',
    aiBuilders: { status: 'partial', note: 'Export code, lose backend' },
    saasStack: { status: 'no', note: 'Walled garden lock-in' },
    angelOs: { status: 'yes', note: 'OAuth 2.1 MCP + Article VI suitcase' },
  },
  {
    feature: 'Total Monthly Cost',
    aiBuilders: { status: 'partial', note: '$20–$50/mo + DIY hosting' },
    saasStack: { status: 'no', note: '$140–$260+/mo + 8–12% cuts' },
    angelOs: { status: 'yes', note: '$0 Preview · $10 Creator · $29 Pro' },
  },
]

function StatusIcon({ status }: { status: 'no' | 'partial' | 'yes' }) {
  if (status === 'yes') {
    return (
      <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-emerald-500/15 text-emerald-500 shrink-0">
        <Check className="w-3.5 h-3.5" />
      </span>
    )
  }
  if (status === 'partial') {
    return (
      <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-amber-500/15 text-amber-500 shrink-0">
        <Minus className="w-3.5 h-3.5" />
      </span>
    )
  }
  return (
    <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-rose-500/15 text-rose-500 shrink-0">
      <X className="w-3.5 h-3.5" />
    </span>
  )
}

export const WhySpacesComparison: React.FC = () => {
  return (
    <section id="why-angel-os" className="relative w-full py-16 overflow-hidden scroll-mt-16">
      <div className="container relative z-10">
        <div className="mx-auto max-w-3xl text-center mb-10">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-violet-500/30 bg-violet-500/10 text-violet-600 dark:text-violet-400 text-xs font-semibold uppercase tracking-wider mb-4">
            <Sparkles className="w-3.5 h-3.5" />
            The Community &amp; AI Moat
          </div>
          <h2 className="text-3xl font-extrabold tracking-tight sm:text-4xl text-foreground">
            AI Site Builders Stop at Static Pages. Angel OS Gives You a Living Universe.
          </h2>
          <p className="mt-4 text-base sm:text-lg text-muted-foreground">
            Anyone can prompt a landing page in 30 seconds — and then spend months wrestling with DNS, payment webhooks, auth, merch fulfillment, and a disconnected Discord. Angel OS ships the entire living infrastructure on day one.
          </p>
        </div>

        {/* Comparison Table */}
        <div className="max-w-5xl mx-auto overflow-x-auto rounded-2xl border border-border bg-card/80 backdrop-blur shadow-sm">
          <table className="w-full text-left border-collapse min-w-[680px]">
            <thead>
              <tr className="border-b border-border bg-muted/40">
                <th className="py-4 px-5 text-xs font-bold uppercase tracking-wider text-muted-foreground w-[28%]">
                  Capability
                </th>
                <th className="py-4 px-5 text-xs font-bold uppercase tracking-wider text-muted-foreground w-[24%]">
                  AI Site Builders
                  <span className="block font-normal normal-case text-[11px] opacity-80">
                    Lovable, Bolt, Wix AI
                  </span>
                </th>
                <th className="py-4 px-5 text-xs font-bold uppercase tracking-wider text-muted-foreground w-[24%]">
                  Fragmented SaaS
                  <span className="block font-normal normal-case text-[11px] opacity-80">
                    Patreon + Shopify + Circle
                  </span>
                </th>
                <th className="py-4 px-5 text-xs font-bold uppercase tracking-wider text-primary w-[24%] bg-primary/5">
                  Angel OS
                  <span className="block font-normal normal-case text-[11px] text-foreground/80">
                    Spaces + LEO + Commerce
                  </span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70 text-sm">
              {WHY_SPACES_COMPARISON_ROWS.map((row) => (
                <tr key={row.feature} className="hover:bg-muted/20 transition-colors">
                  <td className="py-3.5 px-5 font-semibold text-foreground">{row.feature}</td>
                  <td className="py-3.5 px-5 text-muted-foreground">
                    <div className="flex items-start gap-2">
                      <StatusIcon status={row.aiBuilders.status} />
                      <span className="text-xs leading-snug">{row.aiBuilders.note}</span>
                    </div>
                  </td>
                  <td className="py-3.5 px-5 text-muted-foreground">
                    <div className="flex items-start gap-2">
                      <StatusIcon status={row.saasStack.status} />
                      <span className="text-xs leading-snug">{row.saasStack.note}</span>
                    </div>
                  </td>
                  <td className="py-3.5 px-5 bg-primary/5 text-foreground font-medium">
                    <div className="flex items-start gap-2">
                      <StatusIcon status={row.angelOs.status} />
                      <span className="text-xs leading-snug">{row.angelOs.note}</span>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Action Bar */}
        <div className="max-w-5xl mx-auto mt-6 flex flex-col sm:flex-row items-center justify-between gap-4 rounded-xl border border-border bg-muted/30 px-6 py-4">
          <div className="flex items-center gap-3 text-sm text-foreground">
            <MessageSquare className="w-5 h-5 text-primary shrink-0" />
            <span>
              <strong>See the moat live:</strong> browse our open Community Spaces or spin up your own free portal in 60 seconds.
            </span>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <Link
              href="/spaces"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-border bg-background text-foreground text-xs font-semibold hover:bg-muted transition-colors"
            >
              Preview Spaces
            </Link>
            <Link
              href="/start"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-semibold hover:opacity-90 transition-opacity"
            >
              Start Free Portal
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>
      </div>
    </section>
  )
}
