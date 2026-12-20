// Work readers and login callbacks keep their separate origin policies.
export function editorialOrigin(origin: string) {
  return /^https?:\/\/(?:platform\.)?spacesangels\.com$/i.test(origin)
    ? 'https://www.spacesangels.com' : origin
}
