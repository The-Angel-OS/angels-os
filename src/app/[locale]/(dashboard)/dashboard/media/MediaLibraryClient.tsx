'use client'

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { Loader2 } from 'lucide-react'
import { MediaFilterBar, type MediaTypeFilter } from '@/components/MediaBrowser/MediaFilterBar'
import { MediaGridViewer, type MediaBrowserItem } from '@/components/MediaBrowser/MediaGridViewer'

export interface SerializedMediaDoc {
  id: number | string
  url: string
  thumbnailURL?: string | null
  filename: string
  alt?: string | null
  mimeType: string
  filesize?: number
  width?: number | null
  height?: number | null
}

export interface R2StorageStats {
  usingR2: boolean
  totalBytes: number
  totalFiles: number
  imageCount: number
  videoCount: number
  tenantBytes: number
  tenantFiles: number
  freeTierBytes: number
  plan?: string
  planLimitBytes?: number | null
  aiVisionUsed?: number
  aiVisionLimit?: number | null
}

interface MediaLibraryClientProps {
  initialDocs: SerializedMediaDoc[]
  initialTotalDocs: number
  initialTotalPages: number
  initialQuery: string
  initialType: MediaTypeFilter
  pageSize: number
  storageStats?: R2StorageStats
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB'
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function toBrowserItem(doc: SerializedMediaDoc): MediaBrowserItem {
  const mime = doc.mimeType || ''
  const isImage = mime.startsWith('image/')
  const isVideo = mime.startsWith('video/')
  return {
    key: String(doc.id),
    url: doc.url,
    thumbnailUrl: doc.thumbnailURL || doc.url,
    filename: doc.filename || 'Untitled',
    caption: doc.alt || undefined,
    mimeType: mime,
    filesize: doc.filesize,
    dimensions: isImage && doc.width && doc.height ? `${doc.width}×${doc.height}` : undefined,
    isImage,
    isVideo,
    editHref: `/admin/collections/media/${doc.id}?returnTo=/dashboard/media&returnLabel=Media`,
  }
}

export function MediaLibraryClient({
  initialDocs,
  initialTotalDocs,
  initialTotalPages,
  initialQuery,
  initialType,
  pageSize,
  storageStats,
}: MediaLibraryClientProps) {
  const [folder,setFolder]=useState('')
  const [day,setDay]=useState('')
  const [loadError,setLoadError]=useState(false)
  const [docs, setDocs] = useState<SerializedMediaDoc[]>(initialDocs)
  const [totalDocs, setTotalDocs] = useState(initialTotalDocs)
  const [page, setPage] = useState(1)
  const [totalPages, setTotalPages] = useState(initialTotalPages)
  const [query, setQuery] = useState(initialQuery)
  const [debouncedQuery, setDebouncedQuery] = useState(initialQuery)
  const [typeFilter, setTypeFilter] = useState<MediaTypeFilter>(initialType)
  const [loadingInitial, setLoadingInitial] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const isFirstMount = useRef(true)
  const abortRef = useRef<AbortController | null>(null)

  // Debounce search input so server queries stay snappy
  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(query.trim()), 250)
    return () => clearTimeout(t)
  }, [query])

  const fetchPage = useCallback(
    async (targetPage: number, q: string, type: MediaTypeFilter, append: boolean) => {
      abortRef.current?.abort()
      const ctrl = new AbortController()
      abortRef.current = ctrl
      if (append) setLoadingMore(true)
      else setLoadingInitial(true)

      try {
        const params = new URLSearchParams({
          page: String(targetPage),
          limit: String(pageSize),
          type,
        })
        setLoadError(false)
        if(folder)params.set('folder',folder)
        if(folder&&day)params.set('day',day)
        if (q) params.set('q', q)

        const res = await fetch(`/api/media-library?${params.toString()}`, {
          signal: ctrl.signal,
          credentials: 'include',
        })
        if (!res.ok) throw Error('Media unavailable')
        const data = await res.json()
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const incoming: SerializedMediaDoc[] = (data.docs || []).map((d: any) => ({
          id: d.id,
          url: String(d.url || ''),
          thumbnailURL: d.thumbnailURL ?? null,
          filename: String(d.filename || 'Untitled'),
          alt: d.alt ?? null,
          mimeType: String(d.mimeType || ''),
          filesize: typeof d.filesize === 'number' ? d.filesize : undefined,
          width: typeof d.width === 'number' ? d.width : null,
          height: typeof d.height === 'number' ? d.height : null,
        }))

        setTotalDocs(typeof data.totalDocs === 'number' ? data.totalDocs : incoming.length)
        setTotalPages(typeof data.totalPages === 'number' ? data.totalPages : 1)
        setPage(targetPage)

        if (append) {
          setDocs((prev) => {
            const seen = new Set(prev.map((x) => String(x.id)))
            return [...prev, ...incoming.filter((x) => !seen.has(String(x.id)))]
          })
        } else {
          setDocs(incoming)
        }
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          setLoadError(true);setDocs([]);setTotalDocs(0);setTotalPages(1)
        }
      } finally {
        if (!ctrl.signal.aborted) {
          setLoadingInitial(false)
          setLoadingMore(false)
        }
      }
    },
    [pageSize,folder,day],
  )

  // Re-query server whenever filter or debounced search changes
  useEffect(() => {
    if (isFirstMount.current) {
      isFirstMount.current = false
      return
    }
    void fetchPage(1, debouncedQuery, typeFilter, false)
  }, [debouncedQuery, typeFilter, fetchPage])

  const handleLoadMore = useCallback(() => {
    if (loadingMore || loadingInitial || page >= totalPages) return
    void fetchPage(page + 1, debouncedQuery, typeFilter, true)
  }, [fetchPage, page, totalPages, debouncedQuery, typeFilter, loadingMore, loadingInitial])

  const items = useMemo(() => docs.map(toBrowserItem), [docs])
  const hasFilter = Boolean(folder || debouncedQuery || typeFilter !== 'all')

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Media Library</h1>
          <p className="text-sm text-muted-foreground">
            {totalDocs} file{totalDocs !== 1 ? 's' : ''}
            {docs.length > 0 && ` · loaded ${docs.length} of ${totalDocs}`}
          </p>
        </div>
        <Link
          href="/admin/collections/media/create?returnTo=/dashboard/media&returnLabel=Media"
          className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
        >
          Upload
        </Link>
      </div>

      <nav aria-label="Media folders" className="mb-4 rounded-lg border border-border p-4">
        <p className="mb-3 text-sm font-medium"><button onClick={()=>{setFolder('');setDay('')}}>Portal library</button> {folder && <><span> / </span><button onClick={()=>{setFolder('mine');setDay('')}}>My recent</button></>} {folder && folder!=='mine' && <button onClick={()=>setDay('')}> / {folder==='week'?'Last 7 days':folder}</button>} {folder && day && ' / '+day}</p>
        <div className="flex flex-wrap items-center gap-2">
        {Object.entries({'':'All files',mine:'My recent',week:'Last 7 days',photos:'Photos',screenshots:'Screenshots',receipts:'Receipts',uploads:'My uploads'}).map(([key,label])=>
          <button type="button" key={key} aria-pressed={key===folder} onClick={()=>{setFolder(key);setDay('')}} className={'rounded-md border px-3 py-1.5 text-sm '+(folder===key?'bg-primary text-primary-foreground':'hover:bg-muted')}>{label}</button>)}
        {folder&&folder!=='week'&&<label className="text-sm">Uploaded · ET <input type="date" className="rounded bg-muted px-2" value={day} onChange={ev=>setDay(ev.target.value)}/></label>}
        </div>
        <p className="mt-2 text-xs text-muted-foreground">My recent includes your uploads and channel attachments. Categories use channels and filename hints. Files stay in place.</p>
        {loadError&&<p role="alert">Could not load this folder. Try another filter or reload.</p>}
      </nav>
      {/* Live Cloudflare R2 Storage Meter */}
      {storageStats && (
        <div className="mb-5 rounded-lg border border-border bg-card p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 font-medium">
              <span className="inline-block h-2 w-2 rounded-full bg-emerald-500" />
              <span>{storageStats.usingR2 ? 'Cloudflare R2 Storage' : 'Media Storage'}</span>
              <span className="rounded-full border border-border px-2 py-0.5 text-[10px] font-normal text-muted-foreground">
                Auto-cleanup on delete ✓
              </span>
            </div>
            <div className="font-mono text-muted-foreground">
              This portal: <strong className="text-foreground">{formatBytes(storageStats.tenantBytes)}</strong> ({storageStats.tenantFiles} files)
              {' · '}
              Platform: <strong className="text-foreground">{formatBytes(storageStats.totalBytes)}</strong> / 10 GB free
            </div>
          </div>
          <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-muted">
            <div
              className={`h-full rounded-full transition-all ${
                storageStats.totalBytes / storageStats.freeTierBytes > 0.9
                  ? 'bg-red-500'
                  : storageStats.totalBytes / storageStats.freeTierBytes > 0.7
                    ? 'bg-amber-500'
                    : 'bg-emerald-500'
              }`}
              style={{
                width: `${Math.min(100, Math.max(1, (storageStats.totalBytes / storageStats.freeTierBytes) * 100))}%`,
              }}
            />
          </div>
          <div className="mt-1.5 flex flex-wrap justify-between gap-2 text-[11px] text-muted-foreground">
            <span>
              {storageStats.imageCount.toLocaleString()} images · {storageStats.videoCount.toLocaleString()} videos across {storageStats.totalFiles.toLocaleString()} total objects
            </span>
            <span className="flex items-center gap-2">
              {storageStats.plan && (
                <span>
                  Plan: <strong className="uppercase text-foreground">{storageStats.plan}</strong>
                  {storageStats.planLimitBytes != null && ` (${formatBytes(storageStats.planLimitBytes)} cap)`}
                </span>
              )}
              {typeof storageStats.aiVisionUsed === 'number' && (
                <span>
                  · AI Scans: <strong className="text-foreground">{storageStats.aiVisionUsed}</strong>
                  {storageStats.aiVisionLimit != null ? ` / ${storageStats.aiVisionLimit}` : ' / ∞'}
                </span>
              )}
              <Link
                href="/dashboard/admin/settings?tab=plan"
                className="font-medium text-primary hover:underline"
              >
                Manage Plan →
              </Link>
            </span>
          </div>
        </div>
      )}

      <MediaFilterBar
        query={query}
        onQueryChange={setQuery}
        typeFilter={typeFilter}
        onTypeFilterChange={setTypeFilter}
        searchPlaceholder="Search by filename…"
      />

      {loadingInitial ? (
        <div className="flex items-center justify-center py-16 text-muted-foreground">
          <Loader2 className="size-5 animate-spin mr-2" />
          <span className="text-xs">Filtering media…</span>
        </div>
      ) : (
        <MediaGridViewer
          items={items}
          totalCount={totalDocs}
          hasMore={page < totalPages}
          loadingMore={loadingMore}
          onLoadMore={handleLoadMore}
          density="library"
          emptyState={
            <div className="rounded-lg border border-dashed border-border bg-muted/10 p-12 text-center">
              <h3 className="mb-2 text-lg font-semibold">
                {hasFilter ? 'No files match your filters' : 'Your media library is empty'}
              </h3>
              <p className="mb-6 text-sm text-muted-foreground max-w-md mx-auto">
                {hasFilter
                  ? 'Try a different search term or file type.'
                  : 'Upload images, videos, and documents to use across your site.'}
              </p>
              {!hasFilter && (
                <Link
                  href="/admin/collections/media/create?returnTo=/dashboard/media&returnLabel=Media"
                  className="inline-flex items-center gap-2 rounded-md bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground hover:bg-primary/90 transition-colors"
                >
                  Upload Your First File
                </Link>
              )}
            </div>
          }
        />
      )}
    </div>
  )
}
