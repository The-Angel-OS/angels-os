import type { CollectionBeforeChangeHook } from 'payload'

// A publication alias only. Never use these values to identify an authenticated user.
const display = 'Clearwater Cruisin'
const previous = 'kenneth.courtney@gmail.com'
const publisher = 'clearwatercruisin@gmail.com'

export function publicCredit(name: string) {
  return /^(kenneth[ .]courtney(?:@gmail\.com)?|clearwatercruisin(?:@gmail\.com)?)$/i.test(name.trim())
    ? display : name
}

export function workCredit(value: string) {
  return value.trim().toLowerCase() === previous ? publisher : value
}

// Only edit explicit credit lines. Body quotations, links and transcript segments
// must stay intact so an editor can trace them back to the recorded source.
export function creditLine(text: string) {
  return text.replace(/^(\s*(?:(?:by|written by|author|a work by|posted by|published by|photography by|video by)[:\s]+|[—–-]\s*)?)kenneth[ .]courtney(?:@gmail\.com)?(?=\s*(?:$|[,—–|]))/gim,
    (_, prefix: string) => prefix + display)
}

export const publishCredits: CollectionBeforeChangeHook = ({ data, originalDoc }) => {
  if ((data._status ?? originalDoc?._status) !== 'published' ||
      (data.access ?? originalDoc?.access ?? 'public') !== 'public') return data
  function visit(node: any) {
    if (node?.type === 'text' && typeof node.text === 'string') node.text = creditLine(node.text)
    if (Array.isArray(node?.children)) node.children.forEach(visit)
  }
  visit(data.hero?.richText?.root)
  if (typeof data.meta?.description === 'string') data.meta.description = creditLine(data.meta.description)
  for (const block of data.layout ?? []) {
    if (block?.blockType !== 'content') continue
    for (const column of block.columns ?? []) visit(column.richText?.root)
  }
  return data
}
