'use client'
import { SubmitReview } from '@/components/CreditDesk'
import { useState } from 'react'
type Item = {
  restored?: boolean
  mediaId: number
  uploadedAt: string
  ownership: string
  bytes: number
  channels: string[]
}
export function Suitcase({ site, space, items }: { site: number; space: number; items: Item[] }) {
  const [selection, select] = useState<number[]>([])
  const [consent, authorize] = useState(false)
  const chosen = items.filter(
    (item) => item.ownership === 'review' && selection.includes(item.mediaId),
  )
  const review = items.filter((i) => i.ownership !== 'verified').length
  const restored = items.filter((i) => i.restored && i.ownership === 'verified')
  const limited = items.length > 5000
  function download(request = false) {
    if (limited || !items.length || (request && (!consent || !chosen.length))) return
    const json = JSON.stringify(
      {
        version: 1,
        site,
        space,
        createdAt: new Date().toISOString(),
        items: request ? chosen : items,
        ...(request
          ? {
              intent:
                'I created the selected files and authorize review of their creator credit only. Verify identity and source records independently.',
            }
          : {}),
      },
      null,
      2,
    )
    const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'my-nimue-' + site + (request ? '-review-request.json' : '-inventory.json')
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 30000)
  }
  return (
    <section className="rounded-xl border p-5">
      <h2 className="text-xl font-semibold">Suitcase inventory</h2>
      <p className="my-2">
        {limited
          ? 'Over 5,000 linked files. This preview is too large to export.'
          : items.length +
            ' distinct linked files · ' +
            (items.length - review) +
            ' verified uploads · ' +
            review +
            ' need ownership review'}
      </p>
      <p className="mb-4 text-sm text-muted-foreground">
        This inventory lists file IDs, channels, upload dates and sizes. It excludes image contents,
        messages and location data. Downloading leaves sync and published links unchanged.
      </p>
      <p className="mb-3">
        Creator credit identifies your uploads. Only files with a matching upload signature and
        supported format can travel through Suitcase.
      </p>
      {restored.length > 0 && (
        <details className="mb-4">
          <summary className="cursor-pointer">
            Restored with owner confirmation ({restored.length})
          </summary>
          <ul className="max-h-64 overflow-auto">
            {restored.map((i) => (
              <li key={i.mediaId}>
                Media {i.mediaId} · {i.channels.join(', ')} · {i.uploadedAt.slice(0, 10)} ·{' '}
                {i.bytes} bytes
              </li>
            ))}
          </ul>
        </details>
      )}
      {review > 0 && (
        <details id="ownership-review" open className="mb-4">
          <summary className="cursor-pointer">Review older files ({review})</summary>
          <p>
            These feed entries lack a recorded creator. An attachment alone cannot establish who
            owns a file. Send the media IDs and dates to your portal administrator for an ownership
            check. Previewing a file does not grant credit or enable copying.
          </p>
          <ul className="max-h-64 overflow-auto">
            {items
              .filter((i) => i.ownership === 'review')
              .map((i) => (
                <li className="border-b py-2" key={i.mediaId}>
                  <label>
                    <input
                      type="checkbox"
                      checked={selection.includes(i.mediaId)}
                      onChange={(e) => {
                        select(
                          e.target.checked
                            ? [...selection, i.mediaId]
                            : selection.filter((id) => id !== i.mediaId),
                        )
                        authorize(false)
                      }}
                    />{' '}
                    Select media {i.mediaId}{' '}
                  </label>
                  <a
                    className="underline"
                    href={'/dashboard/spaces/' + space + '/' + encodeURIComponent(i.channels[0])}
                  >
                    #{i.channels[0]}
                  </a>{' '}
                  · Media {i.mediaId} · {i.bytes} bytes · {i.uploadedAt.slice(0, 10)}
                </li>
              ))}
          </ul>
          {chosen.length > 0 && !limited && (
            <div>
              <p>Selected IDs · {chosen.map((i) => i.mediaId).join(', ')}</p>
              <label>
                <input
                  type="checkbox"
                  checked={consent}
                  onChange={(e) => authorize(e.target.checked)}
                />{' '}
                I created these files and authorize an administrator to review their creator credit.
              </label>
              <button
                className="underline block py-2"
                type="button"
                disabled={!consent}
                onClick={() => download(true)}
              >
                Download review request
              </button>
              <SubmitReview
                key={selection.join(',') + String(consent)}
                consent={consent}
                files={chosen.map((i) => i.mediaId)}
              />
              <p>
                Download for offline review or submit directly from this portal. No creator credit
                changes automatically.
              </p>
            </div>
          )}
        </details>
      )}
      <button
        type="button"
        disabled={limited || !items.length}
        onClick={() => download()}
        className="rounded-lg bg-primary px-4 py-2 text-primary-foreground disabled:opacity-50"
      >
        Download inventory
      </button>
    </section>
  )
}
