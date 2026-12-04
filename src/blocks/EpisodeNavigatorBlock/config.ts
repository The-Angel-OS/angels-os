import type { Block } from 'payload'

export const EpisodeNavigatorBlock: Block = {
  slug: 'episodeNavigator',
  interfaceName: 'EpisodeNavigatorBlock',
  labels: {
    singular: 'Video / Episode Navigator',
    plural: 'Video / Episode Navigators',
  },
  fields: [
    {
      name: 'orderingMode',
      type: 'select',
      defaultValue: 'published_date',
      options: [
        { label: 'Published Date (Universal YouTube Prev / Next)', value: 'published_date' },
        { label: 'Episode Number (Archive Series Navigator)', value: 'episode_number' },
      ],
      admin: {
        description:
          'Choose how Previous / Next videos are ordered. Published Date works on any portal.',
      },
    },
    {
      name: 'scopeToCategory',
      type: 'checkbox',
      defaultValue: true,
      admin: {
        description:
          'Keep Previous / Next within the current post’s primary category (e.g. Videos vs Shorts).',
      },
    },
    {
      name: 'showThumbnails',
      type: 'checkbox',
      defaultValue: true,
      admin: {
        description: 'Display thumbnail previews on Previous / Next navigation cards.',
      },
    },
    {
      name: 'heading',
      type: 'text',
      admin: {
        description: 'Optional custom label above the Previous / Next bar.',
      },
    },
  ],
}
