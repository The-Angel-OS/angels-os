import type {PODSyncProduct} from './types'

export function storefront(value:unknown){
  if(typeof value!=='string'||value.length>350)return null
  try {
    const url=new URL(value.trim())
    if(url.protocol!=='https:'||url.username||url.password||url.port||url.search||url.hash||url.pathname!=='/')return null
    const match=/^[a-z0-9][a-z0-9-]*\.(printify\.me|myspreadshop\.com|myspreadshop\.co\.uk|myspreadshop\.de)$/.exec(url.hostname)
    return match?{url:url.origin,provider:match[1]==='printify.me'?'Printify':'Spreadshop'}:null
  }catch{return null}
}

export function choices(products:PODSyncProduct[]){
  return products.map(p=>({
    id:p.externalProductId,title:p.title,provider:p.provider,
    variants:p.variants.filter(v=>v.inStock!==false && v.currency==='USD' &&
      Number.isSafeInteger(v.retailPriceCents) && v.retailPriceCents>0 && !!v.externalVariantId
    ).map(v=>({id:v.externalVariantId,name:v.name,cents:v.retailPriceCents,...(v.costCents ? {costCents:v.costCents} : {})}))
  }))
}

export function selectedDraft(products:PODSyncProduct[], input:Record<string,unknown>){
  const p=products.find(p=>p.externalProductId===input.productId && p.provider===input.provider)
  if(!p)return null
  const allowed=choices([p])[0].variants.find(v=>v.id===input.variantId && v.cents===input.cents)
  const v=p.variants.find(v=>v.externalVariantId===allowed?.id)
  if(!v||!allowed)return null
  return {...p,title:p.title+' · '+v.name,variants:[v]}
}
