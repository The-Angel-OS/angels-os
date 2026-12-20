'use client'

import React from 'react'
import { LayoutGrid, X, Check, MessageSquare, FolderOpen, CheckSquare, Headphones, ListTree, BookOpen, BarChart2, Gamepad2 } from 'lucide-react'
import type { Applet } from './types'

// ─── Icon resolver ──────────────────────────────────────────────
// Maps Applet.icon (string name) to Lucide component.
// New applets register their icon here.
const ICON_MAP: Record<string, React.FC<{ size?: number; className?: string }>> = {
  MessageSquare,
  FolderOpen,
  CheckSquare,
  Headphones,
  ListTree,
  BookOpen,
  BarChart2,
  Gamepad2,
}

interface AppletBarProps {
  applets: Applet[]
  activeApplet: string
  onAppletChange: (appletId: string) => void
}


export function AppletBar({ applets, activeApplet, onAppletChange }: AppletBarProps) {
  const dialog = React.useRef<HTMLDialogElement>(null)
  if (applets.length <= 1) return null
  const current = applets.find(a => a.id === activeApplet)
  return (
    <>
      <button type="button" aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}
        className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl border border-border bg-muted/60 px-3 text-sm font-semibold hover:bg-muted">
        <LayoutGrid size={17} aria-hidden /> Tools
        <span className="text-xs text-muted-foreground">{current?.label}</span>
      </button>
      <dialog ref={dialog} aria-label="Channel tools"
        className="m-auto w-[min(92vw,28rem)] max-h-[85dvh] rounded-2xl border border-border bg-background p-4 text-foreground shadow-xl backdrop:bg-black/50">
        <div className="mb-3 flex items-center justify-between">
          <strong>Channel tools</strong>
          <button type="button" className="grid size-11 place-items-center" aria-label="Close tools" onClick={() => dialog.current?.close()}><X size={18} /></button>
        </div>
        <div className="grid grid-cols-2 gap-2">
          {applets.map(a => {
            const Icon = ICON_MAP[a.icon] || LayoutGrid
            const selected = a.id === activeApplet
            return <button key={a.id} type="button" aria-pressed={selected}
              onClick={() => { dialog.current?.close(); onAppletChange(a.id) }}
              className={`flex min-h-16 items-center gap-2 rounded-xl border px-3 text-sm font-medium ${selected ? 'border-primary bg-primary/10 text-primary' : 'border-border hover:bg-muted'}`}>
              <Icon size={18} />{a.label}{selected && <Check size={15} className="ml-auto" />}
            </button>
          })}
        </div>
      </dialog>
    </>
  )
}
