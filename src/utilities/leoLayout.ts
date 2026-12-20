import { readSign, signName, signFields, signRow } from './streetSignBlock'
import type { Payload } from 'payload'
import { createLexicalContent, createHeadingNode, createParagraphNode } from './lexicalHelpers'
import { encodeClientDirectiveMarker } from './clientDirectives'

type Input = Record<string, unknown>
type Row = Input & { id?: string; blockType: string; blockName?: string }
type Field = {
  name?: string; type: string; required?: boolean; fields?: Field[]
  tabs?: { fields: Field[] }[]; options?: (string | { value: string })[]
  relationTo?: string | string[]; hasMany?: boolean
}
type Definition = { slug: string; fields: Field[]; labels?: { singular?: unknown } }

export const layoutProperties = {
  campaignAction:{type:'string',enum:['report','discover','save','pause','resume'],description:'Street Sign campaigns. Use separately from layout and content edits. Report for placement, revision, variations and CTR. Discover for unassigned signs on a published document. Save a new campaign with revision 0 or update with the exact reported revision.'},
  campaignDays:{type:'integer',description:'Report over the last 1–365 UTC calendar days, default 30.'},
  allPortals:{type:'boolean',description:'Platform administrators only. Combined reporting only.'},
  campaignRevision:{type:'integer',description:'Exact revision from report, 0 for creation. Use blockId for placement.'},
  campaignConfig:{type:'object',description:'Save changed settings only. For new campaigns include name, paused boolean and variants array. Each item needs title, description, url, label, theme, kind and weight (1–20). Send the complete variants array when editing variations. Optional starts/ends are ISO times with zone or null.'},

  layoutAction: { type: 'string', enum: ['inspect', 'add', 'move', 'reorder', 'configure'],
    description: 'For block changes first inspect, then send the returned layoutVersion. Never include content or metadata in a layout edit. Preserve draft or live status.' },
  layoutVersion: { type: 'string', description: 'Exact updatedAt from inspect. Required for writes.' },
  blockType: { type: 'string', description: 'Use streetSign for a promotional block. Use configure with blockId and changed blockData only. Registered slug. Use recentPosts for newest posts. Supply during inspect to see fields.' },
  blockData: { type: 'object', description: 'Street Sign fields: title, description, url, label, kind (house, sponsored, affiliate), theme (classic, coast, lunar), paused (boolean). No id. Plain strings accepted for richText. For recentPosts pass heading and limit. For content a text field creates a full column.' },
  blockId: { type: 'string', description: 'Existing block id from inspect to move.' },
  position: { type: 'integer', description: 'Final one-based position. Default add at end. For move use position OR direction.' },
  direction: { type: 'string', enum: ['up','down','top','bottom'] },
  blockOrder: { type: 'array', items: { type: 'string' }, description: 'For reorder only. Every original block id once in desired order.' },
}

export function recentPosts(heading = 'Recent posts', limit = 6): Row {
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw Error('Choose a limit from 1 to 100.')
  return { blockType: 'archive', blockName: heading, introContent: createLexicalContent([createHeadingNode(heading)]),
    populateBy: 'collection', relationTo: 'posts', categories: [], limit, columns: '3',
    enableSearch: false, enableCategoryTabs: false, enablePagination: false }
}

function fields(list: Field[]): Field[] {
  return list.flatMap(f => f.type === 'tabs' ? f.tabs?.flatMap(t => fields(t.fields)) || []
    : f.name ? [f] : fields(f.fields || []))
}

function describe(list: Field[]): unknown[] {
  return fields(list).map(f => ({ name:f.name, type:f.type, required:f.required || undefined,
    options:f.options?.map(o => typeof o === 'string' ? o : o.value), multiple:f.hasMany,
    relationTo:f.relationTo, fields:f.fields && describe(f.fields) }))
}

function prepare(input: Input, list: Field[]): Input {
  const out: Input = {}
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw Error('Expected an object of block fields.')
  for (const [name, value] of Object.entries(input)) {
    const f = fields(list).find(x => x.name === name)
    if (!f || name === 'id' || name === '__proto__') throw Error('Unknown block field: ' + name + '. Inspect the block type first.')
    if (f.type === 'richText' && typeof value === 'string') {
      out[name] = createLexicalContent(value.split(/\n\n+/).map(s => createParagraphNode(s)))
    } else if (f.type === 'array' && f.fields && Array.isArray(value)) {
      out[name] = value.map(row => prepare(row, f.fields!))
    } else if (f.type === 'group' && f.fields && value) {
      out[name] = prepare(value as Input, f.fields)
    } else out[name] = value
  }
  return out
}

export function planLayout(rows: Row[], input: Input, types: Definition[]): Row[] {
  const ids = rows.map(r => r.id)
  if (ids.some(id => !id) || new Set(ids).size !== rows.length) throw Error('Existing blocks need unique saved IDs.')
  if (input.layoutAction === 'reorder') {
    const order = input.blockOrder
    if (!Array.isArray(order) || order.length !== ids.length || new Set(order).size !== ids.length ||
        order.some(id => !ids.includes(id))) throw Error('Include every current block ID exactly once.')
    return order.map(id => rows[ids.indexOf(id)])
  }
  const sign = input.blockType === 'streetSign'
  if (sign || input.layoutAction === 'configure') {
    if (!sign || !types.some(t=>t.slug==='content')) throw Error('Only Street Signs support configure.')
    if (input.layoutAction==='add' || input.layoutAction==='configure') {
      const data=input.blockData
      if (!data || typeof data!=='object' || Array.isArray(data)) throw Error('Provide Street Sign fields.')
      const at = input.layoutAction==='configure' ? ids.indexOf(String(input.blockId)) : -1
      const old = at<0 ? null : readSign(rows[at])
      if (input.layoutAction==='configure' && (!old || input.position!==undefined)) throw Error('Inspect a Street Sign and configure by blockId. Move separately.')
      const next=signRow({...old,...data})
      if (rows.some((r,i)=>i!==at && readSign(r)?.url===next.columns[0].link.url)) throw Error('That destination already has a Street Sign. Configure or move it.')
      if (old) {
        const before = (rows[at].columns as Input[])[0]
        const updated = {...rows[at],...next,columns:[{...before,...next.columns[0]}]}
        return rows.map((r,i)=>i===at?updated:r)
      }
      const pos=input.position===undefined? rows.length+1 : input.position
      if (typeof pos!=='number'||!Number.isInteger(pos)||pos<1||pos>rows.length+1) throw Error('Choose a valid final position.')
      return [...rows.slice(0,pos-1),next,...rows.slice(pos-1)]
    }
  }
  const result = [...rows]
  let row: Row
  let position = input.position
  if (input.layoutAction === 'move') {
    const from = ids.indexOf(String(input.blockId))
    if (from < 0) throw Error('Unknown block ID. Inspect again.')
    if (input.direction && position !== undefined) throw Error('Choose direction or position.')
    if (input.direction) {
      const targets = new Map([['up',from], ['down',from+2], ['top',1], ['bottom',rows.length]])
      position = targets.get(String(input.direction))
    }
    row = result.splice(from,1)[0]
  } else if (input.layoutAction === 'add') {
    const preset = input.blockType === 'recentPosts'
    const type = types.find(t => t.slug === (preset ? 'archive' : input.blockType))
    if (!type) throw Error('Unsupported block for this collection. Inspect available types.')
    const data = (input.blockData ?? {}) as Input
    if (preset) {
      if (rows.some(b => b.blockType === 'archive' && b.relationTo === 'posts' && b.populateBy === 'collection' &&
        !(Array.isArray(b.categories) && b.categories.length))) throw Error('A recent posts list already exists. Move it instead.')
      row = recentPosts(String(data.heading || 'Recent posts'), Number(data.limit ?? 6))
    } else {
      if (type.slug==='content' && signName(data.blockName)) throw Error('Use blockType streetSign.')
      const values = type.slug === 'content' && typeof data.text === 'string'
        ? { columns: [{ size:'full', richText:data.text }], ...(data.blockName ? {blockName:data.blockName} : {}) } : data
      row = { ...prepare(values, [...type.fields,{type:'text',name:'blockName'}]), blockType:type.slug }
    }
    if (position === undefined) position = rows.length + 1
  } else throw Error('Unknown layout action.')
  if (typeof position !== 'number' || !Number.isInteger(position) || position < 1 || position > result.length+1)
    throw Error('Choose a valid final position starting at 1.')
  result.splice(position-1,0,row)
  return result
}

export async function editLayout(payload: Payload, collection: 'pages'|'posts', input: Input,
  ctx: { userId?: number; tenantId?: number }) {
  try {
    if (!ctx.userId || !ctx.tenantId || input.tenantSlug) throw Error('Use the current portal as a signed-in editor.')
    if (input.content !== undefined || input.status !== undefined || input.title !== undefined)
      throw Error('Send a layout edit separately from other edits.')
    const page = collection === 'pages'
    const id = input[page ? 'pageId' : 'postId']
    const slug = input[page ? 'pageSlug' : 'slug']
    if (!id && !slug) throw Error('Provide an ID or slug.')
    const user = await payload.findByID({ collection:'users', id:ctx.userId, depth:0 })
    const access = { user, overrideAccess:false, depth:0, draft:true } as const
    const found = await payload.find({ ...access, collection, limit:2, where: {
      tenant:{equals:ctx.tenantId}, ...(id ? {id:{equals:id}} : {slug:{equals:slug}}) } })
    const doc = found.docs[0]
    if (found.docs.length !== 1 || !doc || (slug && doc.slug !== slug) ||
        Number(typeof doc.tenant === 'object' ? doc.tenant?.id : doc.tenant) !== Number(ctx.tenantId)) throw Error('No unique document in this portal.')
    const layout = payload.collections[collection].config.flattenedFields.find(f => 'name' in f && f.name === 'layout')
    if (!layout || layout.type !== 'blocks') throw Error('Layout unavailable.')
    const types = layout.blocks as unknown as Definition[]
    const rows = (doc.layout || []) as unknown as Row[]
    const summary = (list: Row[]) => list.map((r,i) => {
      const sign=readSign(r)
      if(sign) return {position:i+1,id:r.id,type:'streetSign',label:sign.title,blockData:sign}
      const col = Array.isArray(r.columns) ? r.columns[0] : undefined
      const preview = col?.richText?.root?.children?.[0]?.children?.[0]?.text
      return { position:i+1, id:r.id, type:r.blockType,
        label:String(r.blockName || r.heading || r.relationTo || preview || '').slice(0,90) }
    })
    if (input.layoutAction === 'inspect') {
      const type = types.find(t => t.slug === input.blockType)
      return JSON.stringify({ id:doc.id, slug:doc.slug, status:doc._status, layoutVersion:doc.updatedAt,
        blocks:summary(rows), available:[...types.map(t=>t.slug),...(types.some(t=>t.slug==='content')?['streetSign']:[])],
        fields:input.blockType==='streetSign'?signFields:type && describe(type.fields) })
    }
    if (!input.layoutVersion || doc.updatedAt !== input.layoutVersion) throw Error('Layout changed or version missing. Inspect again.')
    const next = planLayout(rows,input,types)
    if (next.every((b,i)=>rows[i]===b) && next.length === rows.length) return 'Layout already in that order.'
    const latest = await payload.findByID({ ...access, collection, id: doc.id })
    if (latest.updatedAt !== doc.updatedAt) throw Error('Another editor changed this layout. Inspect again.')
    const saved = await payload.update({ ...access, collection, id:doc.id, draft:doc._status !== 'published',
      overrideLock:false, data:{ layout:next, _status:doc._status } as never })
    return JSON.stringify({ saved:saved.id, status:saved._status, layoutVersion:saved.updatedAt,
      blocks:summary(saved.layout as unknown as Row[]) }) + encodeClientDirectiveMarker({type:'refresh_page',reason:'layout_updated'})
  } catch (e) {
    return 'Error: ' + (e instanceof Error ? e.message : 'Layout edit failed.')
  }
}
