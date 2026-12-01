import React from 'react'
import type { Metadata } from 'next'
import { Match3Game } from '@/components/games/Match3Game'

export const metadata: Metadata = {
  title: 'Sanctuary Arcade — Fair Match-3 | Angel OS',
  description:
    'Provably fair, zero-paywall Gardenscapes-class Match-3 game with deterministic daily seeds, boosters, and Spaces leaderboards.',
}

export default function ArcadePage() {
  return (
    <main className="min-h-[calc(100vh-4rem)] bg-background py-6">
      <div className="container mx-auto px-3">
        <Match3Game title="Sanctuary Match-3" />
      </div>
    </main>
  )
}
