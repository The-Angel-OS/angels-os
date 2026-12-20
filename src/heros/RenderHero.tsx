import { isPostImage } from './postCover'
import React from 'react'

import type { Page } from '@/payload-types'

import { FullScreenHero } from '@/heros/FullScreen'
import { HighImpactHero } from '@/heros/HighImpact'
import { LowImpactHero } from '@/heros/LowImpact'
import { MediumImpactHero } from '@/heros/MediumImpact'
import { SplitPanelHero } from '@/heros/SplitPanel'

const heroes = {
  fullScreen: FullScreenHero,
  highImpact: HighImpactHero,
  lowImpact: LowImpactHero,
  mediumImpact: MediumImpactHero,
  splitPanel: SplitPanelHero,
}

export const RenderHero: React.FC<Page['hero'] & { postCover?: boolean }> = ({ postCover, ...props }) => {
  const { type } = props || {}

  if (!type || type === 'none') return null

  if (postCover && isPostImage(props.media)) {
    if (type === 'highImpact') return <HighImpactHero {...props} postCover />
    if (type === 'mediumImpact') return <MediumImpactHero {...props} postCover />
  }

  const HeroToRender = heroes[type]

  if (!HeroToRender) return null

  return <HeroToRender {...props} />
}
