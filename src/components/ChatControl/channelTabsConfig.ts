type Widget = {type:string;position:number;config:Record<string,unknown>}
const key='channel-applet-visibility'
export const defaults=['chat','voice','files','tasks','polls','notes','book','arcade']
export function hiddenTabs(widgets:unknown):string[]{
 const list=Array.isArray(widgets)?widgets.find(w=>w?.type===key)?.config?.hidden:null
 return Array.isArray(list)?defaults.filter(id=>id!=='chat'&&list.includes(id)):[]
}
export function setTabs(widgets:unknown,hidden:string[]):Widget[]{
 if(widgets!=null&&!Array.isArray(widgets))throw Error('Unexpected channel widgets')
 const rest=(widgets??[] as Widget[]) as Widget[]
 const kept=rest.filter(w=>w?.type!==key)
 const tabs=defaults.filter(id=>id!=='chat'&&hidden.includes(id))
 return tabs.length?[...kept,{type:key,position:kept.length,config:{hidden:tabs}}]:kept
}
