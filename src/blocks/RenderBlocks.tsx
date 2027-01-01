import { Conversation } from './Conversation/Component'
import { StreetSign } from './StreetSign/StreetSign'
import { readSign, signName } from '@/utilities/streetSignBlock'
import { Player } from '@/components/Interactive/Player'
import { experiences } from '@/components/Interactive/experiences'
import { ArchiveBlock } from '@/blocks/ArchiveBlock/Component'
import { BannerBlock } from '@/blocks/Banner/Component'
import { CallToActionBlock } from '@/blocks/CallToAction/Component'
import { CarouselBlock } from '@/blocks/Carousel/Component'
import { CommentsBlock } from '@/blocks/Comments/Component'
import { ContentBlock } from '@/blocks/Content/Component'
import { FormBlock } from '@/blocks/Form/Component'
import { MediaBlock } from '@/blocks/MediaBlock/Component'
import { ThreeItemGridBlock } from '@/blocks/ThreeItemGrid/Component'
import { CalendarBlock } from '@/blocks/Calendar/Component'
import { DonationBlock } from '@/blocks/Donation/Component'
import { MembershipBlock } from '@/blocks/Membership/Component'
import { FeaturedEndeavorsBlock } from '@/blocks/FeaturedEndeavors/Component'
import { GalleryBlock } from '@/blocks/Gallery/Component'
import { MerlinControlBlock } from '@/blocks/MerlinControl/Component'
import { GoogleReviewsBlock } from '@/blocks/GoogleReviews/Component'
import { MediaTextBlock } from '@/blocks/MediaText/Component'
import { buildAlternateIndex } from '@/blocks/MediaText/alternateIndex'
import { TicketFormBlockComponent } from '@/blocks/TicketForm/Component'
import { TrustRowBlock } from '@/blocks/TrustRow/Component'
import { FaqBlock } from '@/blocks/Faq/Component'
import { WorkQuizBlockComponent } from '@/blocks/WorkQuiz/Component'
import { CoursePlayerBlockComponent } from '@/blocks/CoursePlayer/Component'
import { CourseStudioBlockComponent } from '@/blocks/CourseStudio/Component'
import { VideoBlockComponent } from '@/blocks/Video/Component'
import { ShowcaseBlock } from '@/blocks/Showcase/Component'
import { ProductPanelBlock } from '@/blocks/ProductPanel/Component'
import { OldWorldAtlas } from '@/components/OldWorldAtlas'
import { UAPGlobeAtlas } from '@/components/UAPGlobeAtlas'
import { NDEGlobeAtlas } from '@/components/NDEGlobeAtlas'
import { GlobeAtlasBlockComponent } from '@/blocks/GlobeAtlas/Component'
import { TranscriptBlockComponent } from '@/blocks/Transcript/Component'
import { EpisodeNavigatorBlockComponent } from '@/blocks/EpisodeNavigatorBlock/Component'
import { YouTubeControlsBlockComponent } from '@/blocks/YouTubeControlsBlock/Component'
import { UserPortalsBlockComponent } from '@/blocks/UserPortals/Component'
import { FourPillarsMonetization } from '@/components/home/FourPillarsMonetization'
import { CreatorStorefrontSection } from '@/components/home/CreatorStorefrontSection'
import { FeeCalculator } from '@/components/home/FeeCalculator'
import { LeoAiSection } from '@/components/home/LeoAiSection'
import { PricingLadderSection } from '@/components/home/PricingLadderSection'
import { CreatorCtaBanner } from '@/components/home/CreatorCtaBanner'
import { UniversalArchetypesSection } from '@/components/home/UniversalArchetypesSection'
import { WhySpacesComparison } from '@/components/home/WhySpacesComparison'
import { Match3Game } from '@/components/games/Match3Game'
import { EditableBlockChrome } from '@/components/EditMode/EditableBlockChrome'
import { toKebabCase } from '@/utilities/toKebabCase'
import React, { Fragment } from 'react'

import type { Page } from '../payload-types'

export type DocContext = {
  id: number
  collection: 'posts' | 'products' | 'pages' | 'events'
  sourceUrl?: string | null
  slug?: string | null
  title?: string | null
  publishedOn?: string | null
  primaryCategoryId?: number | string | null
  hasTranscript?: boolean
  hasDescription?: boolean
  hasDigest?: boolean
}

const blockComponents = {
  conversation: Conversation,
  archive: ArchiveBlock,
  banner: BannerBlock,
  carousel: CarouselBlock,
  comments: CommentsBlock,
  content: ContentBlock,
  cta: CallToActionBlock,
  formBlock: FormBlock,
  mediaBlock: MediaBlock,
  threeItemGrid: ThreeItemGridBlock,
  calendar: CalendarBlock,
  donation: DonationBlock,
  membership: MembershipBlock,
  featuredEndeavors: FeaturedEndeavorsBlock,
  gallery: GalleryBlock,
  globeAtlas: GlobeAtlasBlockComponent,
  merlinControl: MerlinControlBlock,
  googleReviews: GoogleReviewsBlock,
  mediaText: MediaTextBlock,
  ticketForm: TicketFormBlockComponent,
  trustRow: TrustRowBlock,
  faq: FaqBlock,
  workQuiz: WorkQuizBlockComponent,
  coursePlayer: CoursePlayerBlockComponent,
  courseStudio: CourseStudioBlockComponent,
  video: VideoBlockComponent,
  transcript: TranscriptBlockComponent,
  episodeNavigator: EpisodeNavigatorBlockComponent,
  youtubeControls: YouTubeControlsBlockComponent,
  userPortals: UserPortalsBlockComponent,
  showcase: ShowcaseBlock,
  productPanel: ProductPanelBlock,
}

/**
 * Blocks that paint their own full-width band (their component carries the
 * background and its own py-*). These get NO wrapper margin, so a band butts
 * directly against the hero above it and the copy below — which is what makes
 * a page read as one surface instead of a column of floating cards.
 */
const FULL_BLEED_BLOCKS = new Set(['showcase', 'threeItemGrid', 'featuredEndeavors'])

export const RenderBlocks: React.FC<{
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  blocks: any[]
  docContext?: DocContext
  /** The hosting page's endeavor/tenant slug — used as the default endeavor for
   *  context-aware blocks (e.g. Merlin Control) so editors don't retype it. */
  tenantSlug?: string
  searchParams?: Record<string, string | string[] | undefined>
  currentPath?: string
}> = (props) => {
  const { blocks, docContext, tenantSlug, searchParams, currentPath } = props

  const hasBlocks = blocks && Array.isArray(blocks) && blocks.length > 0

  if (hasBlocks) {
    // Media + Text's "alternate" side is a property of POSITION, which a block
    // cannot know about itself.
    const mediaTextIndex = buildAlternateIndex(blocks)

    return (
      <Fragment>
        {blocks.map((block, index) => {
          const { blockName, blockType } = block
          const normalizedName = typeof blockName === 'string' ? blockName.trim().toLowerCase() : ''

          const sign = blockType==='content' && signName(blockName) ? readSign(block) : null
          if (blockType==='content' && signName(blockName) && (!sign || sign.paused)) return null
          // Zero-migration directives:
          // - "spy-satellite-atlas" / "old-world-atlas" -> renders 3D Globe + Sector Scanner (showAudienceMonitor: false if "spy-satellite-atlas")
          // - "audience-monitor" -> renders 11-platform Audience Monitor
          if (
            blockType === 'content' &&
            (normalizedName === 'old-world-atlas' ||
              normalizedName === 'spy-satellite-atlas' ||
              normalizedName === 'audience-monitor')
          ) {
            return (
              <div className="container my-8" key={index}>
                <OldWorldAtlas
                  showExcavationHero={normalizedName === 'old-world-atlas'}
                  showAudienceMonitor={normalizedName === 'audience-monitor' || normalizedName === 'old-world-atlas'}
                  showGlobeAndRecon={normalizedName !== 'audience-monitor'}
                />
              </div>
            )
          }

          if (
            blockType === 'content' &&
            (normalizedName === 'uap-radar-atlas' || normalizedName === 'uap-archive')
          ) {
            return (
              <div className="container my-8" key={index}>
                <UAPGlobeAtlas />
              </div>
            )
          }

          if (
            blockType === 'content' &&
            (normalizedName === 'nde-archive' || normalizedName === 'past-lives-archive')
          ) {
            return (
              <div className="container my-8" key={index}>
                <NDEGlobeAtlas />
              </div>
            )
          }

          // Sprint H Universal Positioning & Why Spaces Zero-Migration Directives:
          if (
            blockType === 'content' &&
            (normalizedName === 'universal-archetypes' || normalizedName === 'built-for-every-universe')
          ) {
            return <UniversalArchetypesSection key={index} />
          }
          if (
            blockType === 'content' &&
            (normalizedName === 'why-spaces-comparison' || normalizedName === 'why-angel-os')
          ) {
            return <WhySpacesComparison key={index} />
          }
          if (
            blockType === 'content' &&
            (normalizedName === 'match3-arcade' || normalizedName === 'sanctuary-match3')
          ) {
            return (
              <section key={index} className="py-10">
                <div className="container mx-auto px-3">
                  <Match3Game title="Sanctuary Match-3" />
                </div>
              </section>
            )
          }

          // Sprint F Creator Platform Zero-Migration Directives:
          if (
            blockType === 'content' &&
            (normalizedName === 'four-pillars' || normalizedName === 'creator-pillars')
          ) {
            return <FourPillarsMonetization key={index} />
          }
          if (
            (blockType === 'content' || blockType === 'productPanel') &&
            (normalizedName === 'creator-storefront' || normalizedName === 'creator-merch')
          ) {
            return <CreatorStorefrontSection key={index} />
          }
          if (
            blockType === 'content' &&
            (normalizedName === 'fee-calculator' || normalizedName === 'earnings-calculator')
          ) {
            return <FeeCalculator key={index} />
          }
          if (
            blockType === 'content' &&
            (normalizedName === 'leo-rag-spotlight' || normalizedName === 'leo-ai-spotlight')
          ) {
            return <LeoAiSection key={index} />
          }
          if (
            blockType === 'content' &&
            (normalizedName === 'pricing-ladder' || normalizedName === 'creator-pricing')
          ) {
            return <PricingLadderSection key={index} />
          }
          if (
            (blockType === 'cta' || blockType === 'content') &&
            (normalizedName === 'creator-onboarding-cta' || normalizedName === 'creator-cta')
          ) {
            return <CreatorCtaBanner key={index} />
          }

          if (blockType && blockType in blockComponents) {
            // Each block has its own prop shape; cast to generic ComponentType
            const Block = blockComponents[blockType as keyof typeof blockComponents] as React.ComponentType<
              { id: string } & Record<string, unknown>
            >

            if (Block) {
              const blockProps =
                (blockType === 'comments' ||
                  blockType === 'episodeNavigator' ||
                  blockType === 'youtubeControls') &&
                docContext
                  ? { ...block, docContext }
                  : blockType === 'merlinControl'
                    ? { ...block, endeavor: block.endeavor || tenantSlug }
                    : blockType === 'mediaText'
                      ? { ...block, blockIndex: mediaTextIndex.get(index) ?? 0 }
                      : blockType === 'transcript'
                        ? { ...block, fallbackVideoUrl: docContext?.sourceUrl ?? null }
                        : blockType === 'archive'
                          ? { ...block, searchParams, currentPath }
                          : block
              return (
                /* One place decides the rhythm between blocks. It used to be two:
                   this wrapper said my-16 and half the blocks said my-16 again
                   inside it, so a 32px line of copy sat in 64px of air and a
                   page of short Content blocks read as a column of islands. The
                   inner margins are gone; blocks that need their own band still
                   carry py-* internally, which butts them right up against this. */
                <EditableBlockChrome
                  className={[
                    'block-reveal',
                    FULL_BLEED_BLOCKS.has(blockType) ? undefined : 'my-8',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  blockType={blockType}
                  blockName={blockName}
                  blockIndex={index}
                  docContext={docContext}
                  key={index}
                >
                  {!sign && docContext?.collection === 'posts' && blockType === 'content' &&
                    experiences([block]).map(item => <div className="container" key={item.url}><Player item={item} /></div>)}
                  {sign ? <StreetSign sign={sign} placement={String(block.id || index)} /> : <Block id={toKebabCase(blockName!)} {...blockProps} />}
                </EditableBlockChrome>
              )
            }
          }
          return null
        })}
      </Fragment>
    )
  }

  return null
}
