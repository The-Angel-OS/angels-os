'use client'

import React, { useEffect, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import {
  buildEditModeLinks,
  EDIT_MODE_EVENT,
  readEditMode,
} from '@/utilities/editMode'

interface EditableBlockChromeProps {
  className?: string
  blockType: string
  blockName?: string | null
  blockIndex: number
  docContext?: {
    id: number
    collection: 'posts' | 'products' | 'pages' | 'events'
  }
  children: React.ReactNode
}

/**
 * Wraps a rendered Payload CMS block with Oqtane-style in-context quick actions
 * ONLY when Edit Mode is actively toggled on by an authorized portal manager.
 * When Edit Mode is off (the default for all visitors), renders a plain div.
 */
export function EditableBlockChrome({
  className,
  blockType,
  blockName,
  blockIndex,
  docContext,
  children,
}: EditableBlockChromeProps) {
  const [editMode, setEditMode] = useState(false)
  const pathname = usePathname() || '/'

  useEffect(() => {
    const sync = () => {
      const domFlag = document.documentElement.dataset.aosEditMode
      if (domFlag === 'on') setEditMode(true)
      else if (domFlag === 'off') setEditMode(false)
      else setEditMode(readEditMode())
    }
    sync()

    const onToggle = (ev: Event) => {
      const detail = (ev as CustomEvent<{ enabled?: boolean }>).detail
      if (typeof detail?.enabled === 'boolean') setEditMode(detail.enabled)
      else sync()
    }
    window.addEventListener(EDIT_MODE_EVENT, onToggle)
    window.addEventListener('storage', sync)
    return () => {
      window.removeEventListener(EDIT_MODE_EVENT, onToggle)
      window.removeEventListener('storage', sync)
    }
  }, [])

  if (!editMode) {
    return <div className={className}>{children}</div>
  }

  const links = buildEditModeLinks({
    pathname,
    collection: docContext?.collection ?? null,
    docId: docContext?.id ?? null,
    blockIndex,
    blockType,
    blockName,
  })

  return (
    <div
      className={[
        className,
        'group/editblock relative rounded-md outline-1 outline-dashed outline-amber-500/45 hover:outline-2 hover:outline-amber-400 transition-all',
      ]
        .filter(Boolean)
        .join(' ')}
      data-aos-block-type={blockType}
      data-aos-block-index={blockIndex}
    >
      {/* Floating Oqtane-style block toolbar */}
      <div className="pointer-events-auto absolute right-2 top-2 z-30 flex flex-wrap items-center gap-1 rounded-md border border-amber-500/40 bg-zinc-950/90 px-2 py-1 text-[11px] text-white shadow-lg backdrop-blur-sm opacity-90 group-hover/editblock:opacity-100">
        <span className="font-mono text-[10px] font-semibold text-amber-400 pr-1">
          #{blockIndex + 1} · {links.blockLabel}
        </span>
        <Link
          href={links.askLeoHref}
          className="rounded bg-indigo-500/25 border border-indigo-400/40 px-1.5 py-0.5 text-[10px] font-medium text-indigo-200 hover:bg-indigo-500/40 transition-colors"
          title="Ask LEO to modify this block"
        >
          ✨ Ask LEO
        </Link>
        {links.openInAdminHref && (
          <Link
            href={links.openInAdminHref}
            className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-medium text-white hover:bg-white/20 transition-colors"
            title="Open this document in Payload Admin"
          >
            Open in Admin
          </Link>
        )}
        {links.addBlockHref && (
          <Link
            href={links.addBlockHref}
            className="rounded bg-amber-500/20 border border-amber-400/40 px-1.5 py-0.5 text-[10px] font-medium text-amber-200 hover:bg-amber-500/35 transition-colors"
            title="Add another block to this layout"
          >
            + Add Block
          </Link>
        )}
      </div>

      {children}
    </div>
  )
}
