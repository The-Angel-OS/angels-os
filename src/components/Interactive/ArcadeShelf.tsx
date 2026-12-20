'use client'

import React, { useEffect, useState } from 'react'
import { Player } from './Player'
import { experiences, type Experience } from './experiences'

export function ArcadeShelf({ scope }: { scope: string }) {
  const [items, setItems] = useState<Experience[]>([])
  const [status, setStatus] = useState('Checking recent posts…')
  const [page, setPage] = useState(1)
  const [more, setMore] = useState(false)
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    if (!scope) return
    let live = true
    setStatus('Checking posts…')
    setMore(false)
    async function load() {
      const res = await fetch('/api/posts?depth=0&limit=20&sort=-createdAt&where[_status][equals]=published&select[layout]=true&page=' + page + scope)
      if (!res.ok) throw Error()
      const data = await res.json()
      if (!live) return
      const found = new Map<string, Experience>()
      for (const doc of data.docs) {
        for (const item of experiences(doc.layout || [])) found.set(item.url, item)
      }
      setItems(prev => [...prev, ...[...found.values()].filter(i => !prev.some(p => p.url === i.url))])
      setMore(Boolean(data.hasNextPage))
      setStatus('')
    }
    load().catch(() => { if (live) setStatus('Could not load posts.') })
    return () => { live = false }
  }, [scope, page, retry])
  if (!scope) return <p>Select a portal to see its interactive posts.</p>
  return <section style={{padding:'12px 16px'}} aria-label="Interactive posts">
    <strong>Interactive posts</strong>
    {items.map(item => <Player key={item.url} item={item} />)}
    <div role="status">{status || (!items.length && 'No interactive posts found yet.')}</div>
    {status.startsWith('Could') && <button type="button" style={{minHeight:44}} onClick={() => setRetry(r => r+1)}>Try again</button>}
    {more && <button type="button" style={{minHeight:44, textDecoration:'underline'}} onClick={() => setPage(p => p+1)}>Check older posts</button>}
  </section>
}
