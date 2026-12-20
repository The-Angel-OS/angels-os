// Legacy catalog imports embed the supplier URL in a Lexical link.
export function spreadshopLink(description: unknown): string | undefined {
  function visit(node: any): string | undefined {
    if (node?.type === 'link' && typeof node.fields?.url === 'string') {
      try {
        const url = new URL(node.fields.url)
        if (url.protocol === 'https:' && !url.username && !url.password && !url.port &&
          /^[a-z0-9-]+\.myspreadshop\.com$/.test(url.hostname) && url.pathname.length > 1) return url.href
      } catch { /* Ignore malformed editorial links. */ }
    }
    if (Array.isArray(node?.children)) {
      for (const child of node.children) {
        const result = visit(child)
        if (result) return result
      }
    }
  }
  return visit((description as {root?:unknown})?.root)
}
