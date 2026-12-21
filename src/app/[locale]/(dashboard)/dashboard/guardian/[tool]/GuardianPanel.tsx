'use client'

import React, { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'next/navigation'

// Reuse the authenticated, script-free form documents. Rebuild only supported
// controls and text, never insert raw markup, styles or supplied form targets.
const tags = new Set(
  'article section nav div p span h1 h2 h3 b strong em small br hr pre code ul ol li details summary a form input textarea button label select option time'.split(
    ' ',
  ),
)
const attrs =
  'id name type value required maxlength minlength rows min max checked selected placeholder aria-label disabled for open'.split(
    ' ',
  )
export default function GuardianPanel({
  root,
  tool,
  readOnly,
}: {
  root: string
  tool: string
  readOnly: boolean
}) {
  const container = useRef<HTMLDivElement>(null)
  const [message, setMessage] = useState('Loading…')
  const search = useSearchParams()
  const query = new URLSearchParams()
  const key = tool === 'reviews' ? 'id' : 'day'
  if (search.get(key)) query.set(key, search.get(key)!)
  const api =
    '/api/guardian/' + (tool === 'engineering' ? 'bridge' : tool) + (query.size ? '?' + query : '')
  useEffect(() => {
    const target = container.current!
    const controller = new AbortController()
    const { signal } = controller
    const page = root + '/guardian/' + tool
    let busy = false
    function copy(node: Node): Node {
      if (node.nodeType === Node.TEXT_NODE) return document.createTextNode(node.textContent || '')
      if (!(node instanceof HTMLElement) || !tags.has(node.localName))
        return document.createTextNode('')
      const tag = node.localName
      const out = document.createElement(tag)
      for (const attr of attrs)
        if (node.hasAttribute(attr)) out.setAttribute(attr, node.getAttribute(attr)!)
      if (tag === 'a') {
        const href = node.getAttribute('href') || ''
        let url: URL
        try {
          url = new URL(href, new URL(api, location.origin))
        } catch {
          return document.createTextNode(node.textContent || '')
        }
        if (
          url.protocol === 'https:' ||
          (url.protocol === 'http:' && url.origin === location.origin)
        ) {
          if (url.origin === location.origin && href.startsWith('#')) out.setAttribute('href', href)
          else if (url.origin === location.origin && url.pathname === '/dashboard')
            return document.createTextNode('')
          else if (
            /^(www|uap)\.spacesangels\.com$/.test(url.hostname) ||
            url.origin === location.origin
          ) {
            if (
              /^\/api\/guardian\/(bridge|reviews|quests|field-notes|research)$/.test(
                url.pathname,
              ) &&
              !url.searchParams.has('download')
            ) {
              url.pathname = url.pathname.replace('/api/', root + '/')
            } else if (!url.pathname.includes('/dashboard')) out.setAttribute('target', '_blank')
            out.setAttribute('href', url.href)
          } else {
            out.setAttribute('href', url.href)
            out.setAttribute('target', '_blank')
          }
          out.setAttribute('rel', 'noopener noreferrer')
        }
      }
      if (tag === 'form') {
        if (node.getAttribute('method')?.toLowerCase() === 'post') {
          if (readOnly) return document.createTextNode('')
          out.setAttribute('method', 'post')
        } else out.setAttribute('action', page + '#timeline')
      }
      for (const child of Array.from(node.childNodes)) out.append(copy(child))
      return out
    }
    async function load(body?: URLSearchParams) {
      if (busy) return
      busy = true
      setMessage(body ? 'Saving…' : 'Loading…')
      try {
        const res = await fetch(api, {
          cache: 'no-store',
          mode: 'same-origin',
          signal,
          method: body ? 'POST' : 'GET',
          body,
        })
        if (!res.ok) throw Error()
        if (res.headers.get('content-disposition')?.startsWith('attachment')) {
          const link = document.createElement('a')
          link.href = URL.createObjectURL(await res.blob())
          link.download =
            body?.get('action') === 'proposal' ? 'guardian-pr.txt' : 'guardian-review.json'
          link.click()
          setTimeout(() => URL.revokeObjectURL(link.href), 30000)
          setMessage('')
          return
        }
        if (!res.headers.get('content-type')?.includes('text/html')) throw Error()
        const url = new URL(res.url)
        if (
          !['/api/guardian/bridge', '/api/guardian/quests', '/api/guardian/reviews'].includes(
            url.pathname,
          )
        )
          throw Error()
        if (
          body &&
          url.pathname.endsWith('/reviews') &&
          (tool !== 'reviews' || location.search !== url.search)
        ) {
          location.assign(root + '/guardian/reviews' + url.search)
          return
        }
        const doc = new DOMParser().parseFromString(await res.text(), 'text/html')
        if (signal.aborted) return
        const source = tool === 'engineering' ? doc.getElementById('engineering') : doc.body
        if (!source) throw Error()
        target.replaceChildren(...Array.from(source.childNodes).map(copy))
        setMessage(body ? 'Saved.' : '')
        const hash = body && tool === 'quests' ? 'q' + body.get('id') : location.hash.slice(1)
        if (hash) document.getElementById(hash)?.scrollIntoView?.()
      } catch {
        if (!signal.aborted)
          setMessage(
            body
              ? 'Could not confirm this change. Refresh before trying again.'
              : 'Unable to load this view. Check your portal membership and refresh.',
          )
      } finally {
        busy = false
      }
    }
    function submit(event: SubmitEvent) {
      const form = event.target
      if (!(form instanceof HTMLFormElement) || form.method !== 'post') return
      event.preventDefault()
      if (readOnly || busy) return
      const body = new URLSearchParams()
      new FormData(form, event.submitter).forEach((v, k) => body.append(k, String(v)))
      void load(body)
    }
    target.addEventListener('submit', submit)
    void load()
    return () => {
      controller.abort()
      target.removeEventListener('submit', submit)
    }
  }, [api, readOnly, root, tool])
  return (
    <>
      {readOnly && (
        <p>
          Read only on this portal.{' '}
          <a
            href={
              'https://www.spacesangels.com' +
              root +
              '/guardian/' +
              tool +
              (query.size ? '?' + query : '')
            }
          >
            Open flagship dashboard to make changes →
          </a>
        </p>
      )}
      <div role="status">{message}</div>
      <div
        ref={container}
        className="space-y-4 [&_pre]:overflow-auto [&_pre]:bg-muted [&_pre]:p-4 [&_form]:my-3 [&_summary]:cursor-pointer [&_details]:py-3 [&_input]:bg-background [&_select]:bg-background [&_textarea]:bg-background [&_textarea]:w-full [&_textarea]:border [&_input]:border [&_select]:border [&_button]:rounded-lg [&_button]:bg-primary [&_button]:text-primary-foreground [&_button]:p-2 [&_button]:m-1 [&_nav]:flex [&_nav]:flex-wrap [&_nav]:gap-4"
      />
    </>
  )
}
