import {choicesFor} from '@/services/portalReview'
import { publishCredits } from '@/utilities/publicCredit'
import type { CollectionConfig } from 'payload'

import { Banner } from '@/blocks/Banner/config'
import { Carousel } from '@/blocks/Carousel/config'
import { ThreeItemGrid } from '@/blocks/ThreeItemGrid/config'
import { generatePreviewPath } from '@/utilities/generatePreviewPath'
import { adminOnly } from '@/access/adminOnly'
import { adminOrPortalManager, adminOrPortalManagerCreate } from '@/access/portalManager'
import { enforceManagedTenant, enforceManagedTenantOnChange } from '@/hooks/enforceManagedTenant'
import { Archive } from '@/blocks/ArchiveBlock/config'
import { CallToAction } from '@/blocks/CallToAction/config'
import { Content } from '@/blocks/Content/config'
import { Gallery } from '@/blocks/Gallery/config'
import { Comments } from '@/blocks/Comments/config'
import { FormBlock } from '@/blocks/Form/config'
import { MediaBlock } from '@/blocks/MediaBlock/config'
import { Calendar } from '@/blocks/Calendar/config'
import { GoogleReviews } from '@/blocks/GoogleReviews/config'
import { MediaText } from '@/blocks/MediaText/config'
import { hero } from '@/fields/hero'
import { Video } from '@/blocks/Video/config'
import { Transcript } from '@/blocks/Transcript/config'
import { EpisodeNavigatorBlock } from '@/blocks/EpisodeNavigatorBlock/config'
import { YouTubeControlsBlock } from '@/blocks/YouTubeControlsBlock/config'
import { simpleSlugField } from '@/fields/simpleSlugField'
import { adminOrPublishedWithTenantScope } from '@/access/adminOrPublishedWithTenantScope'
import {
  MetaDescriptionField,
  MetaImageField,
  MetaTitleField,
  OverviewField,
  PreviewField,
} from '@payloadcms/plugin-seo/fields'
import { revalidateDelete, revalidatePost } from './hooks/revalidatePost'
import {
  ensurePostCoverAfterChange,
  fillMetaFromContent,
} from './hooks/fillMetaFromContent'
import {
  indexTranscriptChunksAfterChange,
  deleteTranscriptChunksAfterDelete,
} from './hooks/indexTranscriptChunks'
import { PAGE_ACCESS_OPTIONS } from '@/utilities/pageAccess'
import { createRecycleBinBeforeDeleteHook } from '@/utilities/recycleBin'

export const Posts: CollectionConfig = {
  slug: 'posts',
  // Document locking off (Answer 53) — see Pages/index.ts: avoids the fragile
  // payload_locked_documents lock query that breaks admin saves on the angels node.
  lockDocuments: false,
  access: {
    // A portal's own tenant_admin may run their own blog. Scoped by ROLE, not by
    // tenant membership — see access/portalManager.ts for why that distinction
    // is the whole ballgame. Read is unchanged: it is already public/published.
    create: adminOrPortalManagerCreate,
    delete: adminOrPortalManager,
    read: adminOrPublishedWithTenantScope,
    update: adminOrPortalManager,
  },
  admin: {
    group: 'Content',
    defaultColumns: ['title', 'slug', 'updatedAt'],
    listSearchableFields: ['title', 'slug', 'sourceUrl', 'geo.locationName', 'geo.category'],
    livePreview: {
      url: ({ data, req }) =>
        generatePreviewPath({
          slug: data?.slug,
          collection: 'posts',
          req,
        }),
    },
    preview: (data, { req }) =>
      generatePreviewPath({
        slug: data?.slug as string,
        collection: 'posts',
        req,
      }),
    useAsTitle: 'title',
    description: 'Blog posts and articles with rich content and categorization',
  },
  fields: [
    {
      name: 'title',
      type: 'text',
      required: true,
    },
    // Who may READ the body. Same ladder as Pages.access — one vocabulary, so a
    // "members in good standing" post and page mean the same thing. The archive
    // card (title/excerpt/image) stays public on purpose: that IS the teaser.
    {
      name: 'access',
      type: 'select',
      defaultValue: 'public',
      options: PAGE_ACCESS_OPTIONS,
      admin: {
        position: 'sidebar',
        description:
          'Who can read this post. Ineligible visitors still see it listed, but get a join prompt instead of the body. Admins always have access.',
      },
    },
    {
      name: 'publishedOn',
      type: 'date',
      admin: {
        date: {
          pickerAppearance: 'dayAndTime',
        },
        position: 'sidebar',
      },
      hooks: {
        beforeChange: [
          ({ siblingData, value }) => {
            if (siblingData._status === 'published' && !value) {
              return new Date()
            }
            return value
          },
        ],
      },
    },
    {
      type: 'tabs',
      tabs: [
        {
          fields: [hero],
          label: 'Hero',
        },
        {
          fields: [
            {
              name: 'layout',
              admin: {
                description: 'For an interactive player, name a Content block interactive-player. Link the title to an itch.io embed-upload URL, then link the creator and optional download. Other sites open separately.',
              },
              type: 'blocks',
              blocks: [
                CallToAction,
                Content,
                MediaBlock,
                Gallery,
                Archive,
                Carousel,
                ThreeItemGrid,
                Banner,
                FormBlock,
                Comments,
                Calendar,
                GoogleReviews,
                MediaText,
                Video,
                Transcript,
                EpisodeNavigatorBlock,
                YouTubeControlsBlock,
              ],
              required: true,
              // `required` alone reports "The following field is invalid:
              // Content > Layout" — a path, not a problem. An author who just
              // deleted their last block has no idea what to do with that.
              validate: (value: unknown) =>
                Array.isArray(value) && value.length > 0
                  ? true
                  : 'A post needs at least one content block — add a Content block and write the body there.',
            },
          ],
          label: 'Content',
        },
        {
          name: 'meta',
          label: 'SEO',
          fields: [
            OverviewField({
              titlePath: 'meta.title',
              descriptionPath: 'meta.description',
              imagePath: 'meta.image',
            }),
            MetaTitleField({
              hasGenerateFn: true,
            }),
            MetaImageField({
              relationTo: 'media',
            }),
            MetaDescriptionField({}),
            PreviewField({
              hasGenerateFn: true,
              titlePath: 'meta.title',
              descriptionPath: 'meta.description',
            }),
          ],
        },
      ],
    },
    {
      name: 'categories',
      filterOptions:choicesFor('posts'),
      type: 'relationship',
      relationTo: 'categories',
      hasMany: true,
      admin: {
        position: 'sidebar',
      },
    },
    {
      name: 'relatedPosts',
      type: 'relationship',
      relationTo: 'posts',
      hasMany: true,
      admin: {
        position: 'sidebar',
        description: 'Related posts for internal linking',
      },
    },
    {
      name: 'sourceUrl',
      type: 'text',
      admin: {
        position: 'sidebar',
        description: 'Original URL if ingested from external source (YouTube, etc.)',
      },
      index: true,
    },
    {
      name: 'sourceType',
      type: 'select',
      options: [
        { label: 'YouTube', value: 'youtube' },
        { label: 'Vimeo', value: 'vimeo' },
        { label: 'RSS Feed', value: 'rss' },
        { label: 'Manual', value: 'manual' },
      ],
      admin: {
        position: 'sidebar',
        description: 'Where this post was sourced from',
      },
    },
    {
      name: 'durationSeconds',
      type: 'number',
      index: true,
      admin: {
        position: 'sidebar',
        description: 'Video duration in seconds (3h+ = 10800s+ Road Trip)',
      },
    },
    {
      name: 'videoMeta',
      type: 'json',
      admin: {
        position: 'sidebar',
        description:
          'Structured video framing metadata: featuredStartSec, lengthBucket, playlistId, and indexed clips[] pointers',
      },
    },
    {
      name: 'geo',
      type: 'group',
      label: 'Geo-Archive Coordinates & Metadata',
      admin: {
        position: 'sidebar',
        description:
          'Optional WGS-84 coordinates. Any published post with latitude & longitude automatically plots as a pin on this portal’s 3D Globe Atlas.',
      },
      fields: [
        {
          name: 'latitude',
          type: 'number',
          index: true,
          admin: {
            description: 'WGS-84 Latitude (e.g. 34.0537)',
          },
        },
        {
          name: 'longitude',
          type: 'number',
          index: true,
          admin: {
            description: 'WGS-84 Longitude (e.g. -105.3406)',
          },
        },
        {
          name: 'locationName',
          type: 'text',
          admin: {
            description: 'Human-readable place name (e.g. Corona, NM, USA)',
          },
        },
        {
          name: 'eventDate',
          type: 'text',
          admin: {
            description: 'Event date, era, or recorded year (e.g. 1947-07-04 or 1700 CE)',
          },
        },
        {
          name: 'category',
          type: 'text',
          index: true,
          admin: {
            description: 'Atlas pin category (e.g. CRASH RETRIEVAL, NDE PAST-LIFE FLASH)',
          },
        },
        {
          name: 'meta',
          type: 'json',
          admin: {
            description: 'Flexible per-archive dossier metadata (blindness rating, scores, witnesses, anomalies)',
          },
        },
      ],
    },
    {
      name: 'youtubeStudioSidebar',
      type: 'ui',
      admin: {
        position: 'sidebar',
        components: {
          Field: '@/components/AdminYouTubeSidebar#AdminYouTubeSidebar',
        },
      },
    },
    simpleSlugField,
  ],
  hooks: {
    beforeValidate: [enforceManagedTenant],
    beforeChange: [enforceManagedTenantOnChange, fillMetaFromContent, publishCredits],
    beforeDelete: [createRecycleBinBeforeDeleteHook('posts')],
    afterChange: [revalidatePost, indexTranscriptChunksAfterChange, ensurePostCoverAfterChange],
    afterDelete: [revalidateDelete, deleteTranscriptChunksAfterDelete],
  },
  versions: {
    drafts: {
      autosave: {
        interval: 100,
      },
    },
    maxPerDoc: 50,
  },
}
