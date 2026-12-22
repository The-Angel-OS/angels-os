import { getJsonSetting, setJsonSetting } from './SettingService'
import { shippingPreference } from '@/components/merchantPlan'
import { shopChecks } from './shopChecks'
import { compareRemote, sampleRates, destination, reconcileSQL } from './checkoutReview'
import { draftBasket, basketKey } from './draftRehearsal'
import { sandboxCycle } from './sandboxCycle'
import type { PayloadHandler } from 'payload'
import { applyRateLimit } from '@/utilities/apiRateLimiter'
import { pool } from './guardianTurn'
import { canCompare, merchantCards } from './merchantReview'
import { categorySQL, scopeSQL, labelSQL, canAssign } from './portalReview'
import { validPolicy, merchantIntent, priceCheck } from '@/components/merchantPlan'
const saveSQL = `insert into angel_journal.pricing_policy(tenant_id,target,fixed,rate,reserve,manager_id)
select $1,$2,$3,$4,$5,$6 where $7::int=0 or exists(select 1 from angel_journal.pricing_policy where tenant_id=$1 and revision=$7)
on conflict(tenant_id) do update set target=excluded.target,fixed=excluded.fixed,rate=excluded.rate,reserve=excluded.reserve,manager_id=excluded.manager_id,revision=pricing_policy.revision+1,updated_at=now()
where pricing_policy.revision=$7 returning revision`
const usd = (n: number) => (n < 0 ? '−$' : '$') + (Math.abs(n) / 100).toFixed(2)
export const merchantDesk: PayloadHandler = async (req) => {
  const headers = { 'Cache-Control': 'private, no-store', Vary: 'Authorization, Cookie, Origin' }
  const fail = (status: number) =>
    Response.json({ error: 'Check portal, permissions and record.' }, { headers, status })
  if (req.user?.collection !== 'users') return fail(401)
  const host = req.headers.get('host')?.toLowerCase()
  const native =
    /^JWT [^ ]+$/i.test(req.headers.get('authorization') || '') && !req.headers.get('cookie')
  if (
    !host ||
    !req.headers.get('content-type')?.startsWith('application/json') ||
    (!native &&
      (req.headers.get('origin') !== 'https://' + host ||
        req.headers.get('sec-fetch-site') !== 'same-origin'))
  )
    return fail(403)
  const limit = applyRateLimit(req, 'default')
  if (limit) return limit
  try {
    const body: any = req.data ?? (await (req as Request).json().catch(() => null))
    if (
      !body ||
      ![
        'load',
        'save',
        'confirm',
        'rehearse',
        'approve',
        'quote',
        'reconcile',
        'remember',
      ].includes(body.action) ||
      typeof body.question !== 'string' ||
      body.question.length > 120
    )
      return fail(400)
    const intent = merchantIntent(body.question)
    if (!intent) return fail(400)
    const conn = pool(req.payload),
      owner = Number(req.user.id)
    const sites = await conn.query('select id from tenants where domain=$1', [
      host === 'spacesangels.com' ? 'www.spacesangels.com' : host,
    ])
    if (sites.rows.length !== 1) return fail(403)
    const site = sites.rows[0].id
    const roles = (req.user as { roles?: string[] }).roles || []
    if (native || body.space !== undefined || body.channel !== undefined) {
      if (
        !(await canCompare(req.payload, {
          tenantId: site,
          userId: owner,
          spaceId: Number(body.space),
          channelSlug: body.channel,
          roles,
          merchantRequested: true,
        }))
      )
        return fail(403)
    } else if (
      !roles.includes('super_admin') &&
      !(
        await conn.query(
          "select 1 from tenant_memberships where tenant_id=$1 and user_id=$2 and status='active' and role in ('tenant_admin','tenant_manager') limit 1",
          [site, owner],
        )
      ).rows.length
    )
      return fail(403)
    if (body.action !== 'load' && (owner !== body.owner || site !== body.site)) return fail(403)
    const sandboxAllowed =
      roles.includes('super_admin') &&
      !native &&
      body.space === undefined &&
      body.channel === undefined &&
      intent.kind === 'view'
    if ((body.action === 'rehearse' || body.action === 'reconcile') && !sandboxAllowed)
      return fail(403)
    const read = async () =>
      (
        await conn.query(
          'select target,fixed,rate,reserve,revision from angel_journal.pricing_policy where tenant_id=$1',
          [site],
        )
      ).rows[0]
    let policy = await read()
    const categories = (await conn.query(categorySQL, [site])).rows
    let revision = String(policy?.revision ?? 0),
      confirm: string | undefined,
      message = 'Estimates only · No changes to published prices or orders.'
    const lines: string[] = []
    if (intent.kind === 'label' || intent.kind === 'scope') {
      const label = intent.kind === 'label'
      const category = categories.find((c) => c.id === (label ? Number(intent.value) : intent.id))
      if (!category || (label && !canAssign(category, 'media'))) return fail(400)
      const file = label
        ? (
            await conn.query(
              `select f.filename,l.category_id,l.updated_at::text as stamp from media f left join angel_journal.media_labels l on l.media_id=f.id and l.tenant_id=f.tenant_id where f.tenant_id=$1 and f.id=$2`,
              [site, intent.id],
            )
          ).rows[0]
        : null
      if (label && !file) return fail(400)
      revision = JSON.stringify([
        revision,
        body.question,
        category.title,
        category.scope,
        file?.filename,
        file?.stamp,
      ])
      confirm = label
        ? 'Label ' +
          file.filename +
          ' · ' +
          (file.category_id ? 'replace #' + file.category_id + ' with ' : '') +
          category.title
        : category.title + ' · ' + category.scope + ' → ' + intent.value
    }
    if (body.action !== 'load' && revision !== body.revision) return fail(409)
    const scope = { tenantId: site, entityName: 'MerchantPreview', entityId: String(owner) }
    const setting = 'shipping-v1'
    if (body.action === 'remember') {
      const preference = shippingPreference(body.preference)
      if (intent.kind !== 'view' || !preference) return fail(400)
      await setJsonSetting(req.payload, scope, setting, preference, { isPrivate: true })
      return Response.json(
        {
          site,
          owner,
          revision,
          preference,
          lines: [],
          message: 'Preview preference saved. Checkout is unchanged.',
        },
        { headers },
      )
    }
    const preference =
      intent.kind === 'view'
        ? shippingPreference(
            await getJsonSetting(req.payload, scope, setting).catch(() => undefined),
          )
        : undefined
    let auditStatus
    let catalogCount: number | undefined
    if (body.action === 'confirm') {
      if (!confirm) return fail(400)
      const changed = await conn.query(intent.kind === 'label' ? labelSQL : scopeSQL, [
        site,
        intent.id,
        intent.value,
        owner,
      ])
      if (!changed.rows.length) return fail(409)
      return Response.json(
        {
          site,
          owner,
          policy: policy ?? null,
          revision: 'refresh',
          lines: [],
          message: 'Saved. Refresh to review.',
        },
        { headers },
      )
    }
    if (body.action === 'save') {
      const p = body.policy
      if (!validPolicy(p)) return fail(400)
      const result = await conn.query(saveSQL, [
        site,
        p.target,
        p.fixed,
        p.rate,
        p.reserve,
        owner,
        policy?.revision ?? 0,
      ])
      if (!result.rows.length) return fail(409)
      policy = await read()
      revision = String(policy.revision)
      message = 'Portal targets saved. No product prices changed.'
      confirm = undefined
    }
    const baskets = []
    let delivery
    const approvals =
      intent.kind === 'view'
        ? (
            await conn.query(
              'select product_id,proposal from angel_journal.price_reviews where tenant_id=$1',
              [site],
            )
          ).rows
        : []
    if (intent.kind === 'view') {
      const audit = (await conn.query(reconcileSQL, [site]).catch(() => null))?.rows[0]
      auditStatus = audit
      lines.push(
        audit
          ? 'Printify · 90 days · ' +
              audit.total +
              ' local lines · ' +
              audit.unlinked +
              ' missing links · ' +
              audit.untracked +
              ' shipped without tracking · ' +
              audit.conflicts +
              ' duplicate supplier references. Dispatch disabled.'
          : 'Local order reconciliation unavailable.',
      )
    }
    if (!confirm) {
      const catalog = await merchantCards(req.payload, site, 1, true).catch(() => null)
      catalogCount = catalog?.quotes?.length
      if (!catalog) lines.push('Supplier checks unavailable. Connect Printify or retry.')
      for (const [index, q] of (catalog?.quotes ?? []).entries()) {
        const productId = catalog?.productIds[index]
        if (intent.kind === 'preview' && productId !== intent.id) continue
        const name = '#' + productId + ' · ' + q.title
        if (q.issue || !q.usRates.length || !q.cost || !q.price) {
          lines.push(name + ' · ' + (q.issue || 'Check shipping'))
          continue
        }
        const basket = draftBasket(Number(productId), q, policy)
        if (basket && intent.kind === 'view') {
          const proposal = basketKey(
            site,
            basket,
            'review-' + revision + ':' + (catalog?.draftBindings?.[index] ?? ''),
          )
          baskets.push({
            ...basket,
            proposal,
            approved: approvals.some((r) => r.product_id === basket.id && r.proposal === proposal),
            key: sandboxAllowed ? basketKey(site, basket) : undefined,
          })
        }
        const price = intent.amount ?? q.price,
          ship = Math.max(...q.usRates)
        const calc = policy ? priceCheck(policy, q.cost, ship, price) : null
        lines.push(
          name +
            ' · ' +
            usd(price) +
            ' less ' +
            usd(q.cost) +
            ' production and ' +
            usd(ship) +
            ' shipping · ' +
            (calc
              ? usd(calc.left) +
                ' after policy costs · ' +
                (calc.meets ? 'Meets target' : 'Below target') +
                ' · minimum ' +
                usd(calc.floor)
              : usd(price - q.cost - ship) + ' before fees and reserves'),
        )
      }
      if (!lines.length) lines.push('No matching Printify draft among the latest 20.')
      lines.push(
        ...categories
          .slice(0, 60)
          .map(
            (c) =>
              'Category #' + c.id + ' · ' + c.title + ' · ' + c.scope + ' · ' + c.media + ' files',
          ),
      )
    }
    if (body.action === 'approve' || body.action === 'quote') {
      const item = baskets.find((b) => b.id === body.product && b.proposal === body.proposal)
      if (!item) return fail(409)
      if (body.action === 'approve') {
        if (body.reviewed !== true) return fail(400)
        const result = await conn.query(
          `insert into angel_journal.price_reviews(tenant_id,product_id,proposal,cents,reviewer)
        select tenant_id,id,$3,$4,$5 from products where tenant_id=$1 and id=$2 and deleted_at is null and _status='draft' and price_in_u_s_d=$6
        on conflict(tenant_id,product_id) do update set proposal=excluded.proposal,cents=excluded.cents,reviewer=excluded.reviewer,reviewed_at=now() returning product_id`,
          [site, item.id, item.proposal, item.amount, owner, item.current],
        )
        if (!result.rows.length) return fail(409)
        item.approved = true
        message = 'Reviewed ' + usd(item.amount) + ' for #' + item.id + '. Draft price unchanged.'
      } else {
        const code = destination(body.destination)
        if (!code) return fail(400)
        const options = await sampleRates(req.payload, site, item.id, code).catch(() => null)
        const cents = options?.find((r) => r.id === 'standard')?.cents ?? null
        if (options?.length)
          delivery = {
            product: item.id,
            proposal: item.proposal,
            code,
            options,
            checked: new Date().toISOString(),
          }
        message =
          '#' +
          item.id +
          ' · ' +
          (code === 'dc' ? 'Washington DC 20500' : 'New York NY 10018') +
          ' · ' +
          (cents === null
            ? options?.length
              ? 'Standard service unavailable. See other quoted services.'
              : 'Destination quote unavailable. Catalog estimate only.'
            : 'Standard shipping ' +
              usd(cents) +
              ' · ' +
              usd(item.left + item.shipping - cents) +
              ' left before taxes at trial price.')
      }
    }
    if (body.action === 'reconcile')
      message = await compareRemote(req.payload, site).catch(
        () => 'Order review unavailable. Check Printify orders.read access.',
      )
    if (body.action === 'rehearse') {
      const item = baskets.find((b) => b.id === body.product && b.key && b.key === body.key)
      if (!item?.key) return fail(409)
      const result = await sandboxCycle(item.key, process.env, item.amount)
      message =
        'Sandbox · #' +
        item.id +
        ' · ' +
        usd(item.amount) +
        ' · ' +
        (result.providerVerified
          ? 'Payment and full refund verified'
          : result.status + ' · not verified') +
        ' · ' +
        result.fixtures +
        ' simulated checks passed. No supplier order.'
    }
    return Response.json(
      {
        site,
        owner,
        preference,
        advice:
          intent.kind === 'view'
            ? shopChecks(
                auditStatus,
                catalogCount,
                baskets.length,
                body.action === 'quote' && !delivery,
              )
            : undefined,
        policy: policy ?? null,
        lines,
        message,
        revision,
        confirm,
        baskets,
        delivery,
      },
      { headers },
    )
  } catch {
    return fail(503)
  }
}
