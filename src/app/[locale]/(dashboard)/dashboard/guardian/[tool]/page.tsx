import {FieldQuest} from '@/components/FieldQuest'
import { headers } from 'next/headers'
import { notFound, redirect } from 'next/navigation'
import Link from 'next/link'
import { getPayload } from 'payload'
import config from '@payload-config'
import { authorized } from '@/services/guardianReview'
import { pool } from '@/services/guardianTurn'
import { fieldNotes } from '@/services/fieldNotes'
import { recap } from '@/services/researchDesk'
import GuardianPanel from './GuardianPanel'

export const dynamic = 'force-dynamic'
export default async function GuardianPage({
  params,
}: {
  params: Promise<{ tool: string; locale: string }>
}) {
  const { tool, locale } = await params
  const root = (locale === 'en' ? '' : '/' + locale) + '/dashboard'
  const h = await headers()
  const host = h.get('host')?.split(':')[0] || ''
  const payload = await getPayload({ config })
  const { user } = await payload.auth({ headers: h })
  if (!user || user.collection !== 'users') redirect('/login?redirect=/dashboard')
  const admin = ['bridge', 'engineering', 'reviews'].includes(tool)
  if (admin && !(await authorized(payload, { userId: user.id, roles: user.roles ?? [] })))
    redirect(root)
  const flagship = 'www.spacesangels.com'
  let panel
  if (tool === 'field-notes') {
    const notes = await fieldNotes(payload)
    panel = (
      <>
        <h1>Field notes</h1>
        <p>
          Questions from My Lunch Break with related UAP clips. Similar language alone cannot
          corroborate a claim.
        </p>
        {notes.length === 0 && <p>No eligible sources yet.</p>}
        {notes.map((n) => (
          <article key={n.primary.source + n.day}>
            <small>{n.day}</small>
            <h2>{n.motif}</h2>
            <p>{n.question}</p>
            {[n.primary, n.comparison].map(
              (s) =>
                s && (
                  <p key={s.source}>
                    <a href={s.source} target="_blank" rel="noopener noreferrer">
                      {s.portal} · {s.title} ↗
                    </a>{' '}
                    ·{' '}
                    <a href={s.watch} target="_blank" rel="noopener noreferrer">
                      Play from reference ↗
                    </a>
                  </p>
                ),
            )}
          </article>
        ))}
        <Link
          href={
            host === 'uap.spacesangels.com'
              ? root + '/guardian/research'
              : 'https://uap.spacesangels.com/dashboard/guardian/research'
          }
        >
          Explore UAP investigations
        </Link>
      </>
    )
  } else if (tool === 'research' && host === 'uap.spacesangels.com') {
    const desk = await recap(payload)
    panel = (
      <>
        <h1>Research desk</h1>
        <p>
          {desk.clips} segments compared through {desk.asOf?.slice(0, 10) || 'pending'} UTC. Novelty
          measures distance from similar clips. Claims still need independent verification.
        </p>
        {!desk.picks.length && <p>No qualifying leads yet.</p>}
        {desk.picks.map((p) => (
          <article key={p.watch}>
            <small>
              {p.topic} · Novelty {p.novelty}/100 ·{' '}
              {new Date(p.published).toISOString().slice(0, 10)}
            </small>
            <h2>{p.title}</h2>
            <p>{p.summary}</p>
            <strong>{p.question}</strong>
            <p>
              <a href={p.watch} target="_blank" rel="noopener noreferrer">
                Watch from {Math.floor(p.start / 60)}:{String(p.start % 60).padStart(2, '0')} ↗
              </a>{' '}
              ·{' '}
              <a href={p.source} target="_blank" rel="noopener noreferrer">
                Read analysis ↗
              </a>
            </p>
          </article>
        ))}
      </>
    )
  } else if (admin || tool === 'quests') {
    if (!admin) {
      const member = await pool(payload).query(
        `SELECT 1 FROM tenant_memberships m JOIN tenants t ON t.id=m.tenant_id
        WHERE t.domain=$1 AND m.user_id=$2 AND m.status='active' LIMIT 1`,
        [host === 'spacesangels.com' ? flagship : host, user.id],
      )
      if (!member.rows.length) redirect(root)
    }
    panel = (
      <>
        {tool==='quests'&&host==='clearwater-cruisin.spacesangels.com'&&<FieldQuest owner={String(user.id)}/>}
        <GuardianPanel key={tool} root={root} tool={tool} readOnly={admin && host !== flagship} />
      </>
    )
  } else notFound()
  return (
    <div className="mx-auto w-full max-w-5xl space-y-5 p-5 pb-24 [overflow-wrap:anywhere] [&_a]:text-primary [&_a]:underline [&_h1]:text-3xl [&_h1]:font-semibold [&_h2]:text-xl [&_h2]:font-semibold [&_article]:rounded-xl [&_article]:border [&_article]:p-5 [&_section]:rounded-xl [&_section]:border [&_section]:p-5 [&_p]:my-3 [&_small]:text-muted-foreground">
      <Link href={root}>← Overview</Link>
      {panel}
    </div>
  )
}
