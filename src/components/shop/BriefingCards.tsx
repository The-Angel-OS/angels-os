'use client'
import React from 'react'
export function briefingCards(text: string) {
  if (!text.startsWith('Your Guardian briefing\n\n')) return []
  return text
    .split('\n\n')
    .slice(1)
    .map((line) => {
      const match =
        /^(.{1,90}) · \[([^\[\]\n]{1,120})\]\((\/posts\/[a-z0-9-]+(?:\?t=[1-9]\d{0,5})?)\)$/i.exec(
          line,
        )
      return match
        ? { label: match[1], title: match[2], path: match[3] }
        : { label: line, title: '', path: '' }
    })
}
export function BriefingCards({ text, open }: { text: string; open?: (path: string) => void }) {
  const cards = briefingCards(text)
  if (!cards.length) return null
  return (
    <section aria-label="Guardian briefing">
      <strong> Your Guardian briefing</strong>
      <div style={{ display: 'grid', gap: 8, marginBlock: 10 }}>
        {cards.map(({ path, title, label }, i) => {
          const body = (
            <>
              <span style={{ fontSize: '0.85em', opacity: 0.85 }}>{label}</span>
              <br />
              <strong>{title} ↗</strong>
            </>
          )
          const style = {
            padding: 12,
            background: 'transparent',
            color: 'inherit',
            border: '1px solid #8196ab88',
            borderRadius: 12,
            overflowWrap: 'anywhere' as const,
            textAlign: 'left' as const,
          }
          if (!path)
            return (
              <p style={{ margin: 0 }} key={i}>
                {label}
              </p>
            )
          return open ? (
            <button type="button" style={style} key={i} onClick={() => open(path)}>
              {body}
            </button>
          ) : (
            <a key={i} href={path} style={style}>
              {body}
            </a>
          )
        })}
      </div>
    </section>
  )
}
