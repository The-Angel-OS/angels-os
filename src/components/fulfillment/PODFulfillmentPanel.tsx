'use client'

import React, { useCallback, useEffect, useState } from 'react'
import type { SanitizedPODStatus } from '@/lib/fulfillment/types'

interface PODFulfillmentPanelProps {
  tenantId: number | string
  tenantName?: string
  compact?: boolean
}

function MarginPreview({cost,retail}:{cost:number;retail:number}) {
  const [price,setPrice]=useState((retail/100).toFixed(2))
  const [extras,setExtras]=useState('')
  const money=(s:string)=>/^\d{1,6}(\.\d{1,2})?$/.test(s)?Math.round(Number(s)*100):null
  const cents=money(price)
  const outlay=money(extras)
  const result=cents!==null&&outlay!==null?cents-cost-outlay:null
  return <details className="rounded-lg border p-3 text-sm">
    <summary className="cursor-pointer font-medium">Test a price in USD</summary>
    <div className="mt-3 grid gap-3 sm:grid-cols-2">
      <label>Proposed price<input inputMode="decimal" className="block w-full rounded border bg-background p-2" value={price} onChange={e=>setPrice(e.target.value)}/></label>
      <label>Other costs per shirt<input inputMode="decimal" placeholder="Enter your estimate" className="block w-full rounded border bg-background p-2" value={extras} onChange={e=>setExtras(e.target.value)}/></label>
    </div>
    <p className="my-2">Include seller-paid shipping, fees and any taxes you absorb. This estimate never changes the supplier price.</p>
    <output>{result===null?'Enter both amounts to estimate earnings.':'Estimated remainder $'+(result/100).toFixed(2)+' per shirt'}</output>
  </details>
}

export function PODFulfillmentPanel({
  tenantId,
  tenantName = 'your storefront',
  compact = false,
}: PODFulfillmentPanelProps) {
  const [status, setStatus] = useState<SanitizedPODStatus | null>(null)
  const [webhookUrl, setWebhookUrl] = useState('')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null)

  // Printful Private Token + Printify inputs
  const [printfulToken, setPrintfulToken] = useState('')
  const [printifyToken, setPrintifyToken] = useState('')
  const [printifyShopId, setPrintifyShopId] = useState('')

  // Operational preferences
  const [autoConfirm, setAutoConfirm] = useState(false)
  const [packingSlipMessage, setPackingSlipMessage] = useState('')
  const [packingSlipPhone, setPackingSlipPhone] = useState('')

  const loadStatus = useCallback(async () => {
    try {
      const res = await fetch(
        `/api/fulfillment-ops/pod/status?tenantId=${encodeURIComponent(String(tenantId))}`,
        { credentials: 'include' },
      )
      const json = (await res.json()) as {
        ok?: boolean
        status?: SanitizedPODStatus
        webhookUrl?: string
        error?: string
      }
      if (json.ok && json.status) {
        setStatus(json.status)
        setWebhookUrl(json.webhookUrl || '')
        setUrl(json.status.storefrontUrl||'')
        setAutoConfirm(json.status.autoConfirmOrders)
        setPackingSlipMessage(json.status.packingSlipMessage || '')
        setPackingSlipPhone(json.status.packingSlipPhone || '')
      }
    } catch {
      /* non-fatal initial load */
    } finally {
      setLoading(false)
    }
  }, [tenantId])

  useEffect(() => {
    void loadStatus()
  }, [loadStatus])

  const startPrintfulOAuth = async () => {
    setBusy('printful-oauth')
    setFeedback(null)
    try {
      const res = await fetch('/api/fulfillment-ops/pod/printful/connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ tenantId, mode: 'oauth' }),
      })
      const json = (await res.json()) as { authorizeUrl?: string; error?: string }
      if (!res.ok || !json.authorizeUrl) {
        setFeedback({ type: 'error', text: json.error || 'Could not start Printful OAuth.' })
      } else {
        window.location.href = json.authorizeUrl
      }
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'OAuth error' })
    } finally {
      setBusy(null)
    }
  }

  const connectPrintfulToken = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!printfulToken.trim()) return
    setBusy('printful-token')
    setFeedback(null)
    try {
      const res = await fetch('/api/fulfillment-ops/pod/printful/connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ tenantId, mode: 'private_token', apiToken: printfulToken.trim() }),
      })
      const json = (await res.json()) as {
        ok?: boolean
        status?: SanitizedPODStatus
        webhookUrl?: string
        error?: string
      }
      if (!res.ok || !json.ok || !json.status) {
        setFeedback({ type: 'error', text: json.error || 'Invalid Printful API token.' })
      } else {
        setPrintfulToken('')
        setStatus(json.status)
        if (json.webhookUrl) setWebhookUrl(json.webhookUrl)
        setFeedback({
          type: 'success',
          text: `Connected Printful store: ${json.status.printful.storeName || 'Active'}.`,
        })
      }
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Connect failed' })
    } finally {
      setBusy(null)
    }
  }

  const connectPrintify = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!printifyToken.trim()) return
    setBusy('printify')
    setFeedback(null)
    try {
      const res = await fetch('/api/fulfillment-ops/pod/printify/connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          tenantId,
          apiToken: printifyToken.trim(),
          ...(printifyConnected ? {shopId:String(status?.printify.shopId||''),replace:true} : printifyShopId.trim() ? { shopId: printifyShopId.trim() } : {}),
        }),
      })
      const json = (await res.json()) as {
        ok?: boolean
        status?: SanitizedPODStatus
        webhookUrl?: string
        error?: string
      }
      if (!res.ok || !json.ok || !json.status) {
        setFeedback({ type: 'error', text: json.error || 'Could not connect Printify.' })
      } else {
        setPrintifyToken('')
        setStatus(json.status)
        if (json.webhookUrl) setWebhookUrl(json.webhookUrl)
        setFeedback({
          type: 'success',
          text: `Connected Printify shop: ${json.status.printify.shopTitle || 'Active'}.`,
        })
      }
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Connect failed' })
    } finally {
      setBusy(null)
    }
  }

  type Row = {id:string;title:string;variants:{id:string;name:string;cents:number;costCents?:number}[]}
  const [preview,setPreview]=useState<{provider:string;account:string;products:Row[];page:number}>()
  const [product,setProduct]=useState('')
  const [variant,setVariant]=useState('')
  const [url,setUrl]=useState('')
  const item=preview?.products.find(x=>x.id===product)
  const option=item?.variants.find(x=>x.id===variant)
  async function send(action:'link'|'preview'|'import',provider?:string,page=1){
    setBusy(action)
    setFeedback(null)
    try{
      const res=await fetch('/api/fulfillment-ops/pod/'+(action==='link'?'settings':'sync'),{
        method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({tenantId,...(action==='link'?{storefrontUrl:url.trim()}:action==='preview'?{preview:true,provider,page}:
          {provider:preview?.provider,account:preview?.account,productId:product,variantId:variant,cents:option?.cents,page:preview?.page})})
      })
      const data=await res.json()
      if(!res.ok||!data.ok)throw Error(data.error||'Unable to load the supplier.')
      if(action==='preview'){
        setPreview({...data,page})
        setProduct('');setVariant('')
      }else{
        if(data.status)setStatus(data.status)
        setFeedback({type:'success',text:action==='link'?(url.trim()?'Storefront published on /shop.':'Storefront link removed.'):
          (data.created?'Draft created. ':'Draft refreshed. ')+'Review it in Products before publishing.'})
      }
    }catch(e){setFeedback({type:'error',text:e instanceof Error?e.message:'Try again.'})}
    finally{setBusy(null)}
  }

  const savePreferences = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy('prefs')
    setFeedback(null)
    try {
      const res = await fetch('/api/fulfillment-ops/pod/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          tenantId,
          autoConfirmOrders: autoConfirm,
          packingSlipMessage,
          packingSlipPhone,
        }),
      })
      const json = (await res.json()) as { ok?: boolean; status?: SanitizedPODStatus; error?: string }
      if (!res.ok || !json.ok) {
        setFeedback({ type: 'error', text: json.error || 'Could not save POD preferences.' })
      } else {
        if (json.status) setStatus(json.status)
        setFeedback({ type: 'success', text: 'Print-on-Demand fulfillment settings saved.' })
      }
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Save failed' })
    } finally {
      setBusy(null)
    }
  }

  const handleDisconnect = async (provider: 'printful' | 'printify') => {
    setBusy(`disconnect-${provider}`)
    setFeedback(null)
    try {
      const res = await fetch('/api/fulfillment-ops/pod/disconnect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ tenantId, provider }),
      })
      const json = (await res.json()) as { ok?: boolean; status?: SanitizedPODStatus; error?: string }
      if (json.ok && json.status) {
        setStatus(json.status)
        setFeedback({ type: 'success', text: `Disconnected ${provider}.` })
      } else {
        setFeedback({ type: 'error', text: json.error || 'Disconnect failed.' })
      }
    } finally {
      setBusy(null)
    }
  }

  const printfulConnected = status?.printful.connected === true
  const printifyConnected = status?.printify.connected === true
  const anyConnected = printfulConnected || printifyConnected

  return (
    <div className="rounded-lg border border-border bg-card p-6 space-y-5">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="text-base font-semibold text-foreground">
              Print-on-Demand Merch (Creator-Owned Printful &amp; Printify)
            </h3>
            {anyConnected ? (
              <span className="inline-flex items-center rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2.5 py-0.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                Connected ({status?.activeProvider === 'printify' ? 'Printify' : 'Printful'})
              </span>
            ) : (
              <span className="inline-flex items-center rounded-full border border-border bg-muted px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
                Not connected
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            Choose a hosted shop or import supplier products for {tenantName}. Configure each design at the supplier first.
          </p>
        </div>

      </div>
      <section className="space-y-3 rounded-xl border border-border p-4">
        <h4 className="font-semibold">Already selling elsewhere?</h4>
        <p className="text-sm text-muted-foreground">Link your Printify Pop-Up Store or Spreadshop. Customers pay there. No token or duplicate checkout needed.</p>
        <form className="flex flex-wrap gap-2" onSubmit={e=>{e.preventDefault();void send('link')}}>
          <input aria-label="Hosted shop URL" type="url" className="min-w-0 flex-1 rounded-md border bg-background p-2 text-sm" placeholder="https://your-store.printify.me" value={url} onChange={e=>setUrl(e.target.value)}/>
          <button disabled={!!busy||(!url.trim()&&!status?.storefrontUrl)} className="rounded-md bg-primary px-3 py-2 text-sm text-primary-foreground">{url.trim()?'Publish shop link':'Remove shop link'}</button>
        </form>
        {status?.storefrontUrl&&<a className="underline text-sm" href="/shop" target="_blank" rel="noopener noreferrer">View your public shop ↗</a>}
      </section>
      {anyConnected&&<section className="space-y-3 rounded-xl border p-4 text-sm">
        <h4 className="font-semibold">Import one design and variant</h4>
        <div className="flex gap-3">{['printify','printful'].filter(p=>p==='printify'?printifyConnected:printfulConnected).map(p=><button key={p} disabled={!!busy} className="rounded-md border px-3 py-2 capitalize" onClick={()=>void send('preview',p)}>Preview {p}</button>)}</div>
        {busy==='preview'&&<p role="status">Checking supplier prices…</p>}
        {preview&&<>
          <p>{preview.provider} · {preview.products.length} designs on page {preview.page}</p>
          <select className="w-full rounded border bg-background p-2" aria-label="Supplier product" value={product} onChange={e=>{setProduct(e.target.value);setVariant('')}}>
            <option value="">Select a design</option>
            {preview.products.map(p=><option key={p.id} value={p.id} disabled={!p.variants.length}>{p.title} · {p.variants.length} available</option>)}
          </select>
          {item&&<select className="w-full rounded border bg-background p-2" aria-label="Supplier variant" value={variant} onChange={e=>setVariant(e.target.value)}>
            <option value="">Select a variant</option>
            {item.variants.map(v=><option key={v.id} value={v.id}>{v.name} · ${(v.cents/100).toFixed(2)} USD</option>)}
          </select>}
          {option && preview.provider==='printify' && <p role="status">{option.costCents
            ? 'Print cost $'+(option.costCents/100).toFixed(2)+' · Gross before shipping, tax and fees $'+((option.cents-option.costCents)/100).toFixed(2)
            : 'Supplier cost unknown. Check Printify before pricing.'}</p>}
          {preview.provider==='printify' && option?.costCents ? <MarginPreview key={product+'-'+variant} cost={option.costCents} retail={option.cents}/> : null}
          {preview.provider==='printify'&&<div className="flex gap-4"><button disabled={!!busy||preview.page===1} onClick={()=>void send('preview','printify',preview.page-1)}>← Previous</button><button disabled={!!busy||preview.products.length<40} onClick={()=>void send('preview','printify',preview.page+1)}>Next →</button></div>}
          <p>Confirm shipping, taxes and supplier costs before publishing. Published listings are protected.</p>
          <button className="rounded bg-primary text-primary-foreground px-4 py-2 disabled:opacity-50" disabled={!!busy||!option} onClick={()=>void send('import')}>Import as draft</button>
        </>}
      </section>}

      {feedback && (
        <div
          className={`rounded-md border px-3 py-2 text-xs ${
            feedback.type === 'success'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
              : 'border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {loading ? (
        <div className="text-xs text-muted-foreground">Checking Print-on-Demand connection...</div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {/* Printful Primary Card */}
          <div className="rounded-lg border border-border bg-background/70 p-4 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold text-foreground">Printful (Primary)</span>
                  <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-primary">
                    v2 / OAuth
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {printfulConnected
                    ? `Store: ${status?.printful.storeName || 'Printful Store'}${status?.printful.storeId ? ` (#${status.printful.storeId})` : ''}`
                    : '1-click OAuth 2.0 or Private API Token from Printful Developers.'}
                </p>
              </div>
              {printfulConnected && (
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => handleDisconnect('printful')}
                  className="text-xs text-muted-foreground hover:text-red-600"
                >
                  Disconnect
                </button>
              )}
            </div>

            {!printfulConnected && (
              <div className="space-y-3">
                {status?.oauthAvailable && (
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={startPrintfulOAuth}
                    className="w-full rounded-md bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground transition hover:bg-primary/90 disabled:opacity-50"
                  >
                    {busy === 'printful-oauth' ? 'Redirecting...' : 'Connect Printful (1-Click OAuth 2.0)'}
                  </button>
                )}

                <details open={!status?.oauthAvailable} className="rounded-md border border-border/80 p-3">
                  <summary className="cursor-pointer select-none text-xs font-medium text-foreground">
                    Connect with Printful Private Token
                  </summary>
                  <form onSubmit={connectPrintfulToken} className="mt-2.5 flex gap-2">
                    <input
                      type="password"
                      value={printfulToken}
                      onChange={(e) => setPrintfulToken(e.target.value)}
                      placeholder="Printful Private Token..."
                      className="flex-1 rounded-md border border-border bg-background px-2.5 py-1.5 text-xs"
                    />
                    <button
                      type="submit"
                      disabled={busy !== null || !printfulToken.trim()}
                      className="rounded-md border border-border bg-card px-3 py-1.5 text-xs font-medium hover:bg-muted disabled:opacity-50"
                    >
                      {busy === 'printful-token' ? 'Saving...' : 'Connect'}
                    </button>
                  </form>
                </details>
              </div>
            )}
          </div>

          {/* Printify Secondary Card */}
          <div className="rounded-lg border border-border bg-background/70 p-4 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold text-foreground">Printify · orders disabled</span>
                  <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium uppercase text-muted-foreground">
                    API v1
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {printifyConnected
                    ? `Shop: ${status?.printify.shopTitle || 'Printify Shop'}${status?.printify.shopId ? ` (#${status.printify.shopId})` : ''}`
                    : 'Use shops.read and products.read with an API store. Checkout and order submission stay off.'}
                </p>
              </div>
              {printifyConnected && (
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => handleDisconnect('printify')}
                  className="text-xs text-muted-foreground hover:text-red-600"
                >
                  Disconnect
                </button>
              )}
            </div>

            {(!printifyConnected || status?.printify.shopId) && (
              <details aria-label="Connect Printify" open={!printifyConnected} className="rounded-md border border-border/80 p-3">
                <summary className="cursor-pointer text-xs font-medium text-foreground">
                  {printifyConnected?'Replace read-only Printify token':'Connect Printify API Token'}
                </summary>
                {printifyConnected&&<p className="text-xs">Keep this shop connected while verifying a replacement with shops, catalog, products and orders read access. No order submission.</p>}
                <form onSubmit={connectPrintify} className="mt-2.5 space-y-2">
                  <input
                    type="password"
                    value={printifyToken}
                    onChange={(e) => setPrintifyToken(e.target.value.trim())}
                    aria-label="Printify API token" autoComplete="off" placeholder="Printify API Token..."
                    className="w-full rounded-md border border-border bg-background px-2.5 py-1.5 text-xs"
                  />
                  <div className="flex gap-2">
                    <input
                      type="text"
                      readOnly={printifyConnected} value={printifyConnected?String(status?.printify.shopId||''):printifyShopId}
                      onChange={(e) => setPrintifyShopId(e.target.value)}
                      aria-label="Printify shop ID" placeholder="Shop ID (required for multiple shops)"
                      className="flex-1 rounded-md border border-border bg-background px-2.5 py-1.5 text-xs"
                    />
                    <button
                      type="submit"
                      disabled={busy !== null || !printifyToken.trim()}
                      className="rounded-md border border-border bg-card px-3 py-1.5 text-xs font-medium hover:bg-muted disabled:opacity-50"
                    >
                      {busy === 'printify' ? 'Saving...' : printifyConnected?'Verify and replace':'Connect'}
                    </button>
                  </div>
                </form>
              </details>
            )}
          </div>
        </div>
      )}

      {anyConnected && !compact && (
        <form onSubmit={savePreferences} className="rounded-lg border border-border/80 bg-background/50 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <span>
              Last catalog sync:{' '}
              <strong className="text-foreground">
                {status?.lastSyncAt ? new Date(status.lastSyncAt).toLocaleString() : 'Never'}
              </strong>{' '}
              ({status?.syncedProductCount ?? 0} synced products)
            </span>
          </div>

          <label className="flex items-start gap-2.5 text-xs">
            <input
              type="checkbox"
              checked={autoConfirm}
              onChange={(e) => setAutoConfirm(e.target.checked)}
              className="mt-0.5 rounded border-border"
            />
            <span>
              <strong className="text-foreground">Auto-confirm paid orders to print immediately</strong>
              <span className="block text-muted-foreground">
                When unchecked, orders submit as Printful drafts so you can inspect shipping addresses before billing your Printful card.
              </span>
            </span>
          </label>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-foreground">
                Custom Packing Slip Message
              </label>
              <input
                type="text"
                value={packingSlipMessage}
                onChange={(e) => setPackingSlipMessage(e.target.value)}
                placeholder="Thank you for supporting the channel!"
                className="w-full rounded-md border border-border bg-background px-2.5 py-1.5 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-foreground">
                Packing Slip Support Phone (Optional)
              </label>
              <input
                type="text"
                value={packingSlipPhone}
                onChange={(e) => setPackingSlipPhone(e.target.value)}
                placeholder="+1 (555) 123-4567"
                className="w-full rounded-md border border-border bg-background px-2.5 py-1.5 text-xs"
              />
            </div>
          </div>

          {webhookUrl && (
            <div className="text-[11px] text-muted-foreground">
              Tracking Webhook URL:{' '}
              <code className="break-all rounded bg-muted px-1.5 py-0.5 text-[10px]">
                {webhookUrl}
              </code>
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={busy !== null}
              className="rounded-md border border-border bg-card px-3.5 py-1.5 text-xs font-medium hover:bg-muted disabled:opacity-50"
            >
              {busy === 'prefs' ? 'Saving...' : 'Save Fulfillment Settings'}
            </button>
          </div>
        </form>
      )}
    </div>
  )
}
