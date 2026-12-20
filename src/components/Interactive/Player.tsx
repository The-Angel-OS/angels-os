'use client'

import React, { useEffect, useRef, useState } from 'react'
import type { Experience } from './experiences'
import styles from './Player.module.css'

export function Player({ item }: { item: Experience }) {
  const [playing, setPlaying] = useState(false)
  const [wide, setWide] = useState(false)
  const stage = useRef<HTMLElement>(null)
  const [full, setFull] = useState(false)
  useEffect(() => {
    const update = () => setFull(document.fullscreenElement === stage.current)
    document.addEventListener('fullscreenchange', update)
    return () => document.removeEventListener('fullscreenchange', update)
  }, [])
  const link = { target: '_blank', rel: 'noopener noreferrer' }
  return (
    <section ref={stage} aria-label={item.title} className={styles.player}
      onKeyDown={e => { if (e.key === 'Escape') setWide(false) }}
      data-wide={wide}>
      {playing && item.src ? (
        <iframe title={item.title} src={item.src} sandbox="allow-scripts allow-pointer-lock"
          referrerPolicy="no-referrer" allow="fullscreen" />
      ) : (
        <div className={styles.cover}>
          {item.poster && <img alt="" src={item.poster} />}
          <div>
            <small>{item.version || 'INTERACTIVE'}</small>
            <h2>{item.title}</h2>
            {item.src ? <button type="button" onClick={() => setPlaying(true)}>
              {item.poster ? '▶  Explore in 3D' : '▶  Play here'}
            </button> : <a href={item.url} {...link}>Visit {new URL(item.url).hostname} ↗</a>}
          </div>
        </div>
      )}
      <div className={styles.bar}>
        {item.credit && <a href={item.credit} {...link}>{item.creator} ↗</a>}
        {item.download && <a href={item.download} {...link}>Download{item.poster ? ' ZIP' : ''}</a>}
        {item.src && <a href={item.url} {...link}>Open separately ↗</a>}
        {playing && <>
          <button type="button" onClick={() => {
            if (wide) setWide(false)
            else if (document.fullscreenElement === stage.current) void document.exitFullscreen()
            else if (!stage.current?.requestFullscreen) setWide(!wide)
            else void stage.current.requestFullscreen().catch(() => setWide(!wide))
          }}>{wide || full ? 'Restore' : 'Full screen'}</button>
          <button type="button" onClick={() => {
            if (document.fullscreenElement === stage.current) void document.exitFullscreen()
            setPlaying(false); setWide(false)
          }}>Close</button>
        </>}
      </div>
    </section>
  )
}
