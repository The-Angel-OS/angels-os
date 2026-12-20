import type { CollectionAfterChangeHook, PayloadRequest } from 'payload'
import type { Media } from '@/payload-types'
import { autoAnalyzeUpload } from './autoAnalyzeUpload'
import { mediaToAiBus } from './mediaToAiBus'

function owner(doc: Media) {
  return typeof doc.tenant === 'object' ? doc.tenant?.id : doc.tenant
}

// Payload runs afterChange before COMMIT. Only retry the read, never a write or
// a provider call. Both consumers share one read in the common case.
export async function processUpload(doc: Media, req: PayloadRequest) {
  const { payload } = req
  for (const ms of [0, 100, 250, 500, 1000, 2000, 4000, 8000]) {
    if (ms) await new Promise<void>((resolve) => setTimeout(resolve, ms))
    // Intentionally no req: a read in the original transaction sees uncommitted rows.
    const saved = await payload.findByID({
      collection: 'media',
      id: doc.id,
      depth: 0,
      disableErrors: true,
      overrideAccess: true,
    })
    if (!saved) continue
    if (String(owner(saved) ?? '') !== String(owner(doc) ?? '')) {
      throw new Error('Media tenant changed before processing')
    }
    const results = await Promise.allSettled([
      autoAnalyzeUpload(saved, payload),
      mediaToAiBus(saved, req),
    ])
    results.forEach((result, index) => {
      if (result.status === 'rejected') {
        const reason = result.reason
        payload.logger.warn(
          `[${index === 0 ? 'AutoAnalyzeUpload' : 'mediaToAiBus'}] media ${doc.id}: ${reason instanceof Error ? reason.message : String(reason)}`,
        )
      }
    })
    return
  }
  throw new Error('Upload not visible after 8 reads, skipping linked writes')
}

// Short-lived importers can await their own request's work before exiting.
const pending = new WeakMap<PayloadRequest, Set<Promise<void>>>()
export async function drainMediaUploads(req: PayloadRequest) {
  await Promise.all(pending.get(req) ?? [])
}

export const onMediaCreated: CollectionAfterChangeHook<Media> = ({ doc, operation, req }) => {
  if (operation === 'create') {
    const jobs = pending.get(req) ?? new Set<Promise<void>>()
    pending.set(req, jobs)
    const job = new Promise<void>((resolve) => setImmediate(resolve))
      .then(() => processUpload(doc, req))
      .catch((err) => {
        req.payload.logger.warn(`[onMediaCreated] media ${doc.id}: ${String(err)}`)
      })
      .finally(() => {
        jobs.delete(job)
      })
    jobs.add(job)
  }
  return doc
}
