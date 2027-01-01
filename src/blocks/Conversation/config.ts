import type { Block } from 'payload'
export const Conversation: Block = {
  slug: 'conversation',
  labels: { singular: 'Conversational Interface', plural: 'Conversational Interfaces' },
  fields: [
    { name: 'heading', type: 'text', defaultValue: 'What would you like to explore?' },
    {
      name: 'prompts',
      type: 'textarea',
      admin: { description: 'One suggested question per line, up to five.' },
    },
    {
      name: 'allowGuests',
      type: 'checkbox',
      defaultValue: true,
      label: 'Allow visitors to search public content without saving history',
    },
  ],
}
