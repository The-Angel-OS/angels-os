import { headers } from 'next/headers'
import { revalidatePath } from 'next/cache'
import { getPayload, type Payload } from 'payload'
import config from '@payload-config'
import { pool } from '@/services/guardianTurn'
import {
  categorySQL,
  canAssign,
  grantsSQL,
  reviewSQL,
  scopeSQL,
  labelSQL,
  validDecision,
} from '@/services/portalReview'

async function record(site: number, form: FormData) {
  'use server'
  const h = await headers()
  const host = h.get('host')?.toLowerCase().split(':')[0]
  if (!host || h.get('origin') !== 'https://' + host) return
  const db = await getPayload({ config })
  const { user } = await db.auth({ headers: h })
  if (!user || user.collection !== 'users') return
  const conn = pool(db)
  const admin = (user.roles || []).some((role: string) =>
    ['admin', 'archangel', 'super_admin'].includes(role),
  )
  const allowed = await conn.query(
    `select 1 from tenants t where t.id=$1 and t.domain=$2 and ($3::boolean or exists(select 1 from tenant_memberships m where m.tenant_id=t.id and m.user_id=$4 and m.status='active' and m.role in ('tenant_manager','tenant_admin')))`,
    [site, host === 'spacesangels.com' ? 'www.spacesangels.com' : host, admin, user.id],
  )
  if (allowed.rows.length !== 1) return
  const op = form.get('op'),
    id = Number(form.get('id')),
    value = String(form.get('value') || '')
  if (!validDecision(op, id, value)) return
  if (op === 'review') {
    const revision = String(form.get('revision') || '')
    if (!Number.isFinite(Date.parse(revision))) return
    await conn.query(reviewSQL, [site, id, revision, value, user.id])
  } else if (op === 'scope') {
    if (value === 'auto')
      await conn.query(
        'delete from angel_journal.category_scope where tenant_id=$1 and category_id=$2',
        [site, id],
      )
    else await conn.query(scopeSQL, [site, id, value, user.id])
  } else if (op === 'label') {
    if (value !== 'remove') {
      const category = (await conn.query(categorySQL, [site])).rows.find(
        (r) => r.id === Number(value),
      )
      if (!category || !canAssign(category, 'media')) return
    }
    if (value === 'remove')
      await conn.query(
        'delete from angel_journal.media_labels where tenant_id=$1 and media_id=$2',
        [site, id],
      )
    else await conn.query(labelSQL, [site, id, Number(value), user.id])
  }
  revalidatePath('/dashboard')
  revalidatePath('/dashboard/media')
}

export async function PortalReview({ payload, site }: { payload: Payload; site: number }) {
  try {
    const conn = pool(payload)
    const categories = (await conn.query(categorySQL, [site])).rows
    const grants = (await conn.query(grantsSQL, [site])).rows
    const labels = (
      await conn.query(
        `select l.media_id,c.title from angel_journal.media_labels l join categories c on c.id=l.category_id and c.tenant_id=l.tenant_id join media f on f.id=l.media_id and f.tenant_id=l.tenant_id where l.tenant_id=$1 order by l.updated_at desc limit 30`,
        [site],
      )
    ).rows
    const save = record.bind(null, site)
    const style = 'rounded border bg-background px-3 py-2'
    return (
      <>
        <details className="mt-3">
          <summary>
            Review onboarding grants · {grants.filter((g) => !g.decision).length} pending
          </summary>
          <p>
            Confirm intent with the space owner. Decisions record a review only. Changed grants
            return to pending.
          </p>
          <div className="max-h-96 overflow-auto">
            {grants.map((g) => (
              <form key={g.id} action={save} className="border-b py-3 space-y-2">
                <input type="hidden" name="op" value="review" />
                <input type="hidden" name="id" value={g.id} />
                <input type="hidden" name="revision" value={g.revision} />
                <p>
                  {g.name} · Account #{g.user_id} ·{' '}
                  {new Date(g.created_at).toISOString().slice(0, 10)} ·{' '}
                  {g.enrollment_source || 'Origin unrecorded'} · {g.decision || 'pending'}
                </p>
                <button name="value" value="investigate" className={style}>
                  Investigate
                </button>{' '}
                <button name="value" value="confirmed" className={style}>
                  Owner confirmed
                </button>
              </form>
            ))}
          </div>
        </details>
        <details className="mt-3">
          <summary>Category management · {categories.length} categories</summary>
          <p>
            Choose where editors can assign a category. Auto follows existing use and leaves unused
            categories open. Shared allows all three. Existing assignments stay in place.
          </p>
          <div className="max-h-96 overflow-auto">
            {categories.map((c) => (
              <form
                key={c.id + c.scope}
                action={save}
                className="flex flex-wrap gap-2 items-center border-b py-2"
              >
                <input type="hidden" name="op" value="scope" />
                <input type="hidden" name="id" value={c.id} />
                <span className="grow">
                  {c.title} · {c.posts} posts · {c.products} products · {c.media} media
                </span>
                <select
                  className={style}
                  aria-label={'Scope for ' + c.title}
                  name="value"
                  defaultValue={c.scope}
                >
                  {['auto', 'posts', 'products', 'media', 'shared'].map((k) => (
                    <option key={k} value={k}>
                      {k}
                    </option>
                  ))}
                </select>
                <button className={style}>Save scope</button>
              </form>
            ))}
          </div>
          <form action={save} className="flex flex-wrap gap-2 my-3">
            <input type="hidden" name="op" value="label" />
            <input
              required
              name="id"
              type="number"
              min="1"
              placeholder="Media ID"
              aria-label="Media ID"
              className={style}
            />
            <select
              required
              name="value"
              aria-label="Media category"
              className={style}
              defaultValue=""
            >
              <option disabled value="">
                Choose media category
              </option>
              {categories
                .filter((c) => canAssign(c, 'media'))
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title}
                  </option>
                ))}
              <option value="remove">Remove label</option>
            </select>
            <button className={style}>Update media label</button>
          </form>
          {labels.length > 0 && (
            <p>
              Recent media labels ·{' '}
              {labels.map((l) => '#' + l.media_id + ' ' + l.title).join(' · ')}
            </p>
          )}
        </details>
      </>
    )
  } catch {
    return <p>Review controls unavailable.</p>
  }
}

export async function MediaLabels({
  payload,
  site,
  files,
}: {
  payload: Payload
  site: number
  files: { id: number | string; filename: string }[]
}) {
  if (!files.length) return null
  try {
    const conn = pool(payload)
    const cats = (await conn.query(categorySQL, [site])).rows
    const labels = (
      await conn.query(
        'select media_id,category_id from angel_journal.media_labels where tenant_id=$1 and media_id=any($2::int[])',
        [site, files.map((f) => f.id)],
      )
    ).rows
    const save = record.bind(null, site)
    return (
      <details className="rounded-xl border p-4 mb-4">
        <summary>Organize media · {files.length} files from this page</summary>
        <p className="my-2">
          Set a category for a file in this list. Manage category choices in Overview. Labels do not
          move files or change access.
        </p>
        <div className="max-h-80 overflow-auto">
          {files.map((f) => {
            const active = labels.find((l) => l.media_id === Number(f.id))?.category_id
            return (
              <form
                action={save}
                key={f.id + '-' + active}
                className="flex flex-wrap gap-2 py-2 border-b"
              >
                <input type="hidden" name="op" value="label" />
                <input type="hidden" name="id" value={f.id} />
                <span className="grow break-all">
                  #{f.id} · {f.filename}
                </span>
                <select
                  required
                  name="value"
                  aria-label={'Category for ' + f.filename}
                  defaultValue={active || ''}
                  className="rounded border bg-background p-2"
                >
                  <option value="" disabled>
                    Choose category
                  </option>
                  {cats
                    .filter((c) => c.id === active || canAssign(c, 'media'))
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.title}
                      </option>
                    ))}
                  {active && <option value="remove">Remove label</option>}
                </select>
                <button className="rounded border px-3">Save</button>
              </form>
            )
          })}
        </div>
      </details>
    )
  } catch {
    return <p>Media categories unavailable.</p>
  }
}
