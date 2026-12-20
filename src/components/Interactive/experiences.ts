export type Experience = {
  title: string
  src?: string
  poster?: string
  creator?: string
  credit?: string
  download?: string
  version?: string
  url: string
}

const kit = 'https://pub-ed4eb11a0460494d9f2afc84c70e988c.r2.dev/hm001-r01.zip'
const expedition: Experience = {
  title: 'The Last Footprint',
  version: 'HM–001  /  R01',
  creator: 'Haunted Moon',
  credit: 'https://hauntedmoon.spacesangels.com',
  url: '/experiences/hm001-r01.html',
  src: '/experiences/hm001-r01.html',
  poster: '/experiences/hm001-r01.jpg',
  download: kit,
}

// Reviewed self-contained releases only. A CMS link never supplies executable HTML.
const greavesKit = kit.replace('hm001-r01.zip', 'mc001-r01.zip')
const galleryKit = kit.replace('hm001-r01.zip', 'mc001-r02.zip')
const relayKit = kit.replace('hm001-r01.zip', 'mc001-r03.zip')
const secondKit = kit.replace('hm001-r01.zip', 'hm001-r02.zip')
const releases = new Map<string, Experience>([
  [kit, expedition],
  [relayKit, {
    ...expedition,
    title: 'The return line',
    version: 'MC–001  /  R03',
    url: '/experiences/mc001-r03.html',
    src: '/experiences/mc001-r03.html',
    poster: '/experiences/mc001-r03.jpg',
    download: relayKit,
  }],
  [galleryKit, {
    ...expedition,
    title: 'The last wall • Greaves Gallery',
    version: 'MC–001  /  R02',
    url: '/experiences/mc001-r02.html',
    src: '/experiences/mc001-r02.html',
    poster: '/experiences/mc001-r02.jpg',
    download: galleryKit,
  }],
  [greavesKit, {
    ...expedition,
    title: 'Greaves • Mare Crisium',
    version: 'MC–001  /  R01',
    url: '/experiences/mc001-r01.html',
    src: '/experiences/mc001-r01.html',
    poster: '/experiences/mc001-r01.jpg',
    download: greavesKit,
  }],
  [secondKit, {
    ...expedition,
    title: 'The Ninth Arch',
    version: 'HM–001  /  R02',
    url: '/experiences/hm001-r02.html',
    src: '/experiences/hm001-r02.html',
    poster: '/experiences/hm001-r02.jpg',
    download: secondKit,
  }],
])

type Node = { children?: Node[]; fields?: { url?: string }; text?: string }
type Column = { richText?: { root?: Node }; enableLink?: boolean; link?: { url?: string; label?: string } }
type Block = { blockType?: string; blockName?: string; columns?: Column[] }

function secure(value?: string) {
  if (!value) return
  try {
    const u = new URL(value)
    if (u.protocol === 'https:' && !u.username && !u.password) return u.href
  } catch { return }
}

// Content preset: first link = title and launch URL, second = author, third = download.
// Keep unknown destinations as ordinary outbound links. Never run pasted HTML.
export function experiences(blocks: Block[] = []): Experience[] {
  const results = new Map<string, Experience>()
  for (const block of blocks) {
    if (block?.blockType !== 'content' || !Array.isArray(block.columns)) continue
    const links: { url: string; label: string }[] = []
    function add(raw?: string, label?: string) {
      const url = secure(raw)
      if (url) links.push({ url, label: label?.trim() || new URL(url).hostname })
    }
    function visit(node?: Node) {
      if (!node) return
      const kids = Array.isArray(node.children) ? node.children : []
      if (node.fields?.url) add(node.fields.url, kids.map(c => c.text).join(''))
      kids.forEach(visit)
    }
    for (const col of block.columns) {
      visit(col?.richText?.root)
      if (col?.enableLink) add(col.link?.url, col.link?.label)
    }
    for (const { url } of links) {
      const release = releases.get(url)
      if (release) results.set(url, release)
    }
    const [game, author, file] = links
    if (block.blockName?.trim().toLowerCase() !== 'interactive-player' || !game || releases.has(game.url)) continue
    const allowed = /^https:\/\/itch\.io\/embed-upload\/\d+\/?(?:\?[^#]*)?$/.test(game.url)
    results.set(game.url, { title: game.label, url: game.url, src: allowed ? game.url : undefined,
      creator: author?.label, credit: author?.url, download: file?.url })
  }
  return [...results.values()]
}
