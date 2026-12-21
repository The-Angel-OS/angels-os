import type { Payload } from 'payload'
import { pool } from './guardianTurn'
export type Listing = { title: string; slug: string; cents: number | null }
export async function listings(payload: Payload, tenant: number): Promise<Listing[]> {
  const { rows } = await pool(payload).query(
    `select title,slug,case when price_in_u_s_d_enabled and not coalesce(enable_variants,false) and price_in_u_s_d>0 then price_in_u_s_d else null end cents from products where tenant_id=$1 and _status='published' and deleted_at is null and (available_until is null or available_until>now()) and (inventory is null or inventory>0 or enable_variants) and slug ~ '^[a-z0-9][a-z0-9-]{0,98}$' order by updated_at desc,id desc limit 60`,
    [tenant],
  )
  return rows.map((r) => ({
    title: r.title,
    slug: r.slug,
    cents: r.cents === null ? null : Number(r.cents),
  }))
}
