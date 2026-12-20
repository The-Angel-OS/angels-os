// Run with an isolated, migrated Postgres test database. No live rows are copied.
import {Client} from 'pg'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {hashEntry} from '../../src/utilities/tokenLedger'
import {it} from 'vitest'

it.skipIf(!process.env.GUARDIAN_TEST_DATABASE_URL)('preserves escrow and the ledger chain across competing crew offers',async()=>{
const db=new Client({connectionString:process.env.GUARDIAN_TEST_DATABASE_URL})
await db.connect()
const q=async(sql:string)=>(await db.query(sql)).rows
const migration=(name:string)=>readFileSync('src/migrations/'+name+'.ts','utf8').split('db.execute(sql`')[1].split('`')[0]
 .replaceAll('FUNCTION guardian_','FUNCTION pg_temp.guardian_')
try{
await q("BEGIN")
await q("SET LOCAL search_path TO pg_temp, public")
for(const t of ['quests','quest_participations','wallets','tenant_memberships','token_ledger'])await q("CREATE TEMP TABLE "+t+" AS SELECT * FROM public."+t+" LIMIT 0")
await q('ALTER TABLE quest_participations ADD PRIMARY KEY(id)')
const eight=migration('20261220_180000_continuity')
const nine=migration('20261220_200000_watch')
await q(eight.slice(eight.indexOf('CREATE OR REPLACE VIEW')).replace('CREATE OR REPLACE VIEW','CREATE TEMP VIEW'))
await q(nine.slice(nine.indexOf('-- Explicitly sponsored')).replace('CREATE TABLE IF NOT EXISTS','CREATE TEMP TABLE IF NOT EXISTS'))
await q(`INSERT INTO quests(id,tenant_id,metadata,status,payout_type,payout_payment_method,payout_amount,requirements_max_participants)
VALUES (1,5,'{"collaborative":true,"escrow":true}','active','fixed','angel_token',10,2),(2,5,'{"collaborative":true,"escrow":true}','active','fixed','angel_token',10,2);
INSERT INTO wallets(tenant_id,account,token_kind,balance) VALUES (5,'float:tenant:5','AT',20);
INSERT INTO tenant_memberships(tenant_id,user_id,status) VALUES (5,1,'active'),(5,2,'active'),(5,3,'active')`)
const join=(p:number,t:number)=>q("INSERT INTO quest_participations(id,quest_id,tenant_id,participant_id,status) VALUES("+p+","+t+",5,"+p+",'accepted') RETURNING team_id")
const denied=async(f:()=>Promise<unknown>,re:RegExp)=>{await q('SAVEPOINT attempt');await assert.rejects(f,re);await q('ROLLBACK TO SAVEPOINT attempt')}
assert.equal((await join(1,1))[0].team_id,'crew-1')
await denied(()=>join(1,1),/Invalid crew/)
await join(2,1)
await denied(()=>join(3,2),/sponsor limit/)
await denied(()=>q("update quests set payout_amount=20 where id=1"),/reservations/)
await q("update quest_participations set status='rejected' where id=1")
await join(3,2)
assert.equal(Number((await q('select sum(amount) total from guardian_quest_holds'))[0].total),20)
await denied(()=>q("update wallets set balance=19"),/Reserved/)
await denied(()=>q("update quest_participations set payout_status='paid' where id=2"),/Only escrow/)
await q("update quest_participations set status='submitted' where id in (2,3)")
await denied(()=>q("update quest_participations set status='approved',reviewed_by_id=2 where id=2"),/Independent/)
await q("update quest_participations set status='approved',reviewed_by_id=1 where id in (2,3)")
await q("update quest_participations set status='approved' where id=2")
const ledger=await q('select * from token_ledger order by seq')
assert.equal(ledger.length,4)

for(const [i,r] of ledger.entries()){
 assert.equal(r.prev_hash,i?ledger[i-1].hash:'0'.repeat(64))
 assert.equal(r.hash,hashEntry({...r,tokenKind:r.token_kind,balanceAfter:r.balance_after,prevHash:r.prev_hash}))
}
assert.equal((await q('select * from guardian_escrow')).length,0)
assert.equal(Number((await q("select balance from wallets where account='float:tenant:5'"))[0].balance),0)
assert.equal(Number((await q('select sum(balance) total from wallets'))[0].total),20)

}finally{await db.query('ROLLBACK');await db.end()}
},30000)
