import { createLexicalContent, createHeadingNode, createParagraphNode } from './lexicalHelpers'

type Data = Record<string, unknown>
export const signFields = {
  title:'Headline, up to 90 characters', description:'Copy, up to 240 characters',
  url:'Portal path starting with / or an absolute https:// address', label:'Button text, up to 42 characters',
  kind:'house | affiliate | sponsored', theme:'classic | coast | lunar', paused:'boolean',
}
export function signName(value: unknown) {
  return typeof value === 'string' && /^street-sign(?:$|:)/i.test(value.trim())
}

function line(value: unknown, max: number, field: string) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max)
    throw Error('Provide '+field+' (1–'+max+' characters).')
  return value.trim()
}

export function signData(data: Data) {
  for (const key of Object.keys(data)) if (!Object.hasOwn(signFields,key)) throw Error('Unknown Street Sign field: '+key)
  const {kind='house',theme='classic',paused=false}=data
  if (kind!=='house' && kind!=='affiliate' && kind!=='sponsored') throw Error('Invalid Street Sign kind.')
  if (theme!=='classic' && theme!=='coast' && theme!=='lunar') throw Error('Invalid Street Sign theme.')
  if (typeof paused!=='boolean') throw Error('paused must be boolean.')
  const url=line(data.url,2048,'url')
  if (!/^(?:\/(?!\/)|https:\/\/[^/])/i.test(url) || /[\s\\\u0000-\u001f]/.test(url))
    throw Error('Use a portal path or HTTPS link.')
  const parsed=new URL(url,'https://portal.invalid')
  if (parsed.username || parsed.password) throw Error('Credentials are not allowed in links.')
  return {kind,theme,paused,url,title:line(data.title,90,'title'),
    description:line(data.description,240,'description'),label:line(data.label,42,'label')}
}
export type SignData = ReturnType<typeof signData>

export function signRow(input: Data) {
  const s=signData(input)
  return {blockType:'content',blockName:'street-sign:'+s.kind+':'+s.theme+(s.paused?':paused':''),
    columns:[{size:'full',richText:createLexicalContent([createHeadingNode(s.title),createParagraphNode(s.description)]),
      enableLink:true,link:{type:'custom',url:s.url,label:s.label,appearance:'default',newTab:!s.url.startsWith('/')}}]}
}

export function readSign(row: Data): SignData | null {
  if (row.blockType!=='content'||!signName(row.blockName)) return null
  const [,kind,theme,state,...extra]=String(row.blockName).trim().toLowerCase().split(':')
  if (extra.length || (state!==undefined && state!=='paused')) return null
  const col=Array.isArray(row.columns)&&row.columns.length===1 ? row.columns[0] : null
  if (!col?.enableLink || col.link?.type!=='custom') return null
  try {
    const lines=col.richText.root.children.map((node:{children:{text?:string}[]})=>
      node.children.map(child=>child.text||'').join('').trim()).filter(Boolean)
    return signData({kind,theme,paused:state==='paused',title:lines[0],description:lines.slice(1).join(' '),
      url:col.link.url,label:col.link.label})
  } catch { return null }
}
