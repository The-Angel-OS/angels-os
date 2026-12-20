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
// Fixture only: this single leaf array has no incoming foreign keys.
// Real deployments require the complete Payload row-ids migration graph.
const ids=async()=> (await probe.query('SELECT id FROM reports_evidence ORDER BY _parent_id')).rows.map(r=>r.id)
let before
if(!seed){
 before=await ids()
 assert.equal(before.length,2)
 await probe.query(`
   BEGIN;
   ALTER TABLE reports_evidence DROP CONSTRAINT reports_evidence_pkey;
   ALTER TABLE reports_evidence RENAME COLUMN id TO _uuid;
   ALTER TABLE reports_evidence ADD COLUMN id serial PRIMARY KEY;
   CREATE UNIQUE INDEX reports_evidence_row ON reports_evidence (_parent_id, _uuid);
   CREATE TABLE reports_rels (
     id serial PRIMARY KEY, "order" integer, parent_id integer NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
     path varchar NOT NULL, users_id integer REFERENCES users(id) ON DELETE CASCADE
   );
   CREATE TABLE _reports_v_rels (
     id serial PRIMARY KEY, "order" integer, parent_id integer NOT NULL REFERENCES _reports_v(id) ON DELETE CASCADE,
     path varchar NOT NULL, users_id integer REFERENCES users(id) ON DELETE CASCADE
   );
   CREATE TABLE portals_rels (
     id serial PRIMARY KEY, "order" integer, parent_id integer NOT NULL REFERENCES portals(id) ON DELETE CASCADE,
     path varchar NOT NULL, users_id integer REFERENCES users(id) ON DELETE CASCADE
   );
   COMMIT;
 `)
 const after=await probe.query('SELECT _uuid FROM reports_evidence ORDER BY _parent_id')
 assert.deepEqual(after.rows.map(r=>r._uuid),before)
}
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
 const drafts=await cms.find({collection:'reports',overrideAccess:true,draft:true,where:{_status:{equals:'draft'}}})
 assert.equal(drafts.totalDocs,1)
 if(!seed){
  assert.ok(before.includes(visible.docs[0].evidence[0].id))
  const previous=drafts.docs[0].evidence[0].id
  assert.ok(before.includes(previous))
  const saved=await cms.update({overrideAccess:true,collection:'reports',id:drafts.docs[0].id,draft:true,data:{title:'Reviewed'}})
  assert.equal(saved._status,'draft')
  assert.equal(saved.title,'Reviewed')
  assert.equal(saved.evidence[0].id,previous)
  const history=await cms.findVersions({overrideAccess:true,collection:'reports',where:{parent:{equals:saved.id}}})
  assert.ok(history.docs.some(v=>v.version.title==='Draft'&&v.version.evidence[0].id===previous))
  assert.equal((await cms.find({collection:'reports',overrideAccess:false})).totalDocs,1)
 }
 console.log('PASS',phase,'published and draft isolation, relationship and evidence array')
}finally{await cms.destroy()}
