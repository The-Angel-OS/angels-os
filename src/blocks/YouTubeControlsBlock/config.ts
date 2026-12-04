import type { Block } from 'payload'

export const YouTubeControlsBlock: Block = {
  slug: 'youtubeControls',
  interfaceName: 'YouTubeControlsBlock',
  labels: {
    singular: 'YouTube Studio Controls',
    plural: 'YouTube Studio Controls',
  },
  fields: [
    {
      name: 'videoUrl',
      type: 'text',
      admin: {
        description:
          'Optional YouTube URL override. Leave blank to automatically inherit the Post’s sourceUrl.',
      },
    },
    {
      name: 'defaultDigestPreset',
      type: 'select',
      defaultValue: 'trip_memoir',
      options: [
        { label: 'Trip Memoir / Ride-Along', value: 'trip_memoir' },
        { label: 'Deep Analysis / Research Dossier', value: 'history_dossier' },
        { label: 'Standard Creator Digest', value: 'creator_doc' },
      ],
    },
    {
      name: 'defaultCollapsed',
      type: 'checkbox',
      defaultValue: true,
    },
  ],
}
