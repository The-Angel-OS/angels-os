// Only synthetic data in a fresh local database. Run once with 3.x, then with 4.x.
import {createRequire} from 'node:module'
import {pathToFileURL} from 'node:url'
import {resolve} from 'node:path'
import {randomBytes} from 'node:crypto'
import assert from 'node:assert/strict'

const phase=process.argv[2]
assert.ok(['seed','check'].includes(phase))
const seed=phase==='seed'
const pass=process.env.GUARDIAN_FIXTURE_PASSWORD
assert.match(pass||'',/^[a-f0-9]{48}$/)
const req=createRequire(seed?resolve(process.argv[3],'package.json'):import.meta.url)
const load=name=>import(pathToFileURL(req.resolve(name)).href)
const {buildConfig,getPayload}=await load('payload')
const {postgresAdapter}=await load('@payloadcms/db-postgres')
const {default:pg}=await import('pg')
const connectionString='postgres://fixture:'+pass+'@127.0.0.1:55942/guardian_trial'
const probe=new pg.Client({connectionString})
await probe.connect()
const result=await probe.query("select current_database() db,current_user usr,inet_server_port() port")
assert.deepEqual(result.rows[0],{db:'guardian_trial',usr:'fixture',port:55942})
if(seed)assert.equal((await probe.query("select count(*)::int n from pg_tables where schemaname='public'")).rows[0].n,0)
await probe.end()
const config=await buildConfig({
 secret:randomBytes(32).toString('hex'),telemetry:false,
 db:postgresAdapter({pool:{connectionString},push:seed}),
 collections:[
  {slug:'portals',access:{read:()=>true},fields:[{name:'name',type:'text',required:true}]},
  {slug:'reports',versions:{drafts:true},access:{read:()=>({_status:{equals:'published'}})},fields:[
    {name:'title',type:'text',required:true},{name:'portal',type:'relationship',relationTo:'portals',required:true},
    {name:'evidence',type:'array',fields:[{name:'source',type:'text'}]}
  ]}
 ]
})
const cms=await getPayload({config})
try{
 if(seed){
  const site=await cms.create({collection:'portals',data:{name:'Test moon'}})
  for(const draft of [false,true])await cms.create({collection:'reports',draft,data:{portal:site.id,title:draft?'Draft':'Public',_status:draft?'draft':'published',evidence:[{source:'Example'}]}})
 }
 const visible=await cms.find({collection:'reports',overrideAccess:false,depth:1})
 assert.equal(visible.totalDocs,1)
 assert.equal(visible.docs[0].title,'Public')
 assert.equal(visible.docs[0].portal.name,'Test moon')
 assert.equal(visible.docs[0].evidence[0].source,'Example')
 const drafts=await cms.find({collection:'reports',draft:true,where:{_status:{equals:'draft'}}})
 assert.equal(drafts.totalDocs,1)
 if(!seed){
  const saved=await cms.update({collection:'reports',id:drafts.docs[0].id,draft:true,data:{title:'Reviewed'}})
  assert.equal(saved._status,'draft')
  assert.equal(saved.title,'Reviewed')
  assert.equal((await cms.find({collection:'reports',overrideAccess:false})).totalDocs,1)
 }
 console.log('PASS',phase,'published and draft isolation, relationship and evidence array')
}finally{await cms.destroy()}
