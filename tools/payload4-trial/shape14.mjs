import {Client} from 'pg'
import assert from 'node:assert/strict'

// Read only column names and types. Rebuild the structural markers in a disposable local DB.
const source=new Client({connectionString:process.env.SCHEMA_SOURCE,connectionTimeoutMillis:15000})
assert.ok(process.env.SCHEMA_SOURCE && /^[a-f0-9]{48}$/.test(process.env.GUARDIAN_FIXTURE_PASSWORD||''))
const lab=new Client({host:'127.0.0.1',port:55942,user:'fixture',database:'guardian_trial',password:process.env.GUARDIAN_FIXTURE_PASSWORD})
await source.connect()
let rows
try{
  await source.query('BEGIN READ ONLY')
  rows=(await source.query(`select table_name, bool_or(column_name='_parent_id') and bool_or(column_name='_order') as array_shape,
    bool_or(column_name='_uuid') as has_uuid from information_schema.columns
    where table_schema='public' group by table_name order by table_name`)).rows
} finally { await source.end() }
assert.ok(rows.length>0)
await lab.connect()
try{
  const tables=rows.map((r,i)=>({...r,name:'shape_'+i}))
  const targets=tables.filter(t=>t.array_shape&&!t.has_uuid)
  assert.ok(targets.length)
  await lab.query('BEGIN')
  await lab.query(tables.map(t=>'CREATE TEMP TABLE '+t.name+' (id serial'+(t.array_shape?', _parent_id int, _order int':'')+(t.has_uuid?', _uuid text':'')+')').join(';'))
  const count=async()=>Number((await lab.query("select count(*) n from pg_attribute where attrelid in (select oid from pg_class where relnamespace=pg_my_temp_schema()) and attname='_uuid'")).rows[0].n)
  const before=await count()
  await lab.query('SAVEPOINT migration')
  await lab.query(targets.map(t=>'ALTER TABLE '+t.name+' ADD COLUMN _uuid text').join(';'))
  assert.equal(await count(),before+targets.length)
  await lab.query('ROLLBACK TO migration')
  assert.equal(await count(),before)
  await lab.query('ROLLBACK')
  console.log({relations:tables.length,candidates:targets.length,rollback:true})
}finally{await lab.end()}
