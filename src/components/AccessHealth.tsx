import type { Payload } from 'payload'
import { pool } from '@/services/guardianTurn'
export const healthSQL = `with checks as (
 select s.tenant_id,s.id,case when s.slug like 'my-nimue-%' then 'personal' when s.slug='ai-bus' then 'bus' when s.slug='direct-messages' then 'dm' else 'other' end kind,
 count(m.id)::int members,
 count(m.id) filter(where m.status='active')::int active,
 count(m.id) filter(where m.status='active' and m.role='member')::int ordinary,
 count(m.id) filter(where m.tenant_id is distinct from s.tenant_id)::int mismatched,
 count(m.id) filter(where m.status='active' and m.role='member' and (m.created_at at time zone 'UTC')::time >= time '03:00:00' and (m.created_at at time zone 'UTC')::time < time '03:05:00')::int scheduled,
 count(m.id) filter(where m.status='active' and m.role='member' and (m.created_at at time zone 'UTC')::time >= time '03:00:00' and (m.created_at at time zone 'UTC')::time < time '03:05:00' and not exists(select 1 from tenant_memberships t where t.tenant_id=s.tenant_id and t.user_id=m.user_id and t.status='active'))::int missing,
 count(m.id) filter(where m.status='active' and m.role='member' and (m.created_at at time zone 'UTC')::time >= time '03:00:00' and (m.created_at at time zone 'UTC')::time < time '03:05:00' and m.updated_at<>m.created_at)::int changed,
 count(m.id) filter(where m.status='active' and m.role='member' and (m.created_at at time zone 'UTC')::time >= time '03:00:00' and (m.created_at at time zone 'UTC')::time < time '03:05:00' and (m.invited_by_id is not null or m.invitation_details_invitation_token is not null or m.invitation_details_invitation_email is not null or m.invitation_details_invitation_phone is not null or m.invitation_details_invitation_message is not null or m.invitation_details_invitation_name is not null))::int invited,
 count(m.id) filter(where m.status='active' and m.role='space_admin' and m.tenant_id=s.tenant_id and s.slug='my-nimue-'||s.tenant_id||'-'||m.user_id and s.visibility='private' and not s.is_main and not s.is_system)::int owners
 from spaces s left join space_memberships m on m.space_id=s.id
 where (s.visibility='private' or s.slug like 'my-nimue-%') and s.tenant_id=$1
 group by s.id
)
select kind,count(*)::int spaces,count(distinct tenant_id)::int portals,sum(members)::int members,sum(active)::int active,sum(ordinary)::int ordinary,sum(scheduled)::int scheduled,sum(missing)::int missing,sum(changed)::int changed,sum(invited)::int invited,sum(mismatched)::int mismatched,
 count(*) filter(where kind='personal' and (owners<>1 or members<>1))::int conflicts from checks group by kind order by kind`
export async function AccessHealth({ payload, site }: { payload: Payload; site: number }) {
  if (!Number.isSafeInteger(site) || site <= 0) return null
  try {
    const { PortalReview } = await import('./PortalReview')
    const { rows } = await pool(payload).query(healthSQL, [site])
    const sum = (key: string) => rows.reduce((n, r) => n + r[key], 0)
    const count = (kind: string) => rows.find((r) => r.kind === kind)?.spaces ?? 0
    return (
      <section className="rounded-xl border p-4 space-y-2">
        <h2 className="font-semibold">Private space access</h2>
        <p>
          {sum('spaces')} private or reserved spaces · {count('personal')} My Nimue · {count('bus')}{' '}
          AI Bus
        </p>
        <p role="status">
          {sum('conflicts')} personal ownership conflicts · {sum('mismatched')} portal mismatches
        </p>
        {count('bus') > 1 && <p>Multiple private AI Bus spaces. Review before consolidating.</p>}
        {sum('scheduled') > 0 && (
          <details>
            <summary>Review {sum('scheduled')} memberships created near onboarding</summary>
            <p>
              {sum('invited')} with invitation details · {sum('changed')} edited later ·{' '}
              {sum('missing')} without an active portal membership. Counts may overlap.
            </p>
            <ul>
              {rows
                .filter((r) => r.scheduled)
                .map((r) => (
                  <li key={r.kind}>
                    {r.kind === 'bus'
                      ? 'AI Bus'
                      : r.kind === 'personal'
                        ? 'My Nimue'
                        : r.kind === 'dm'
                          ? 'Direct messages'
                          : 'Other private spaces'}{' '}
                    · {r.scheduled}
                  </li>
                ))}
            </ul>
            <p>
              Active member grants created between 03:00 and 03:05 UTC across all dates. Timing
              alone cannot establish who intended access. Check the member list in Spaces before
              making changes.
            </p>
          </details>
        )}
        <PortalReview payload={payload} site={site} />
      </section>
    )
  } catch {
    return <p>Private space access check unavailable.</p>
  }
}
