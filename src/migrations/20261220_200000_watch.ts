import {sql,type MigrateUpArgs,type MigrateDownArgs} from '@payloadcms/db-postgres'

export async function up({db}:MigrateUpArgs){
 await db.execute(sql`ALTER TABLE guardian_cases ADD COLUMN IF NOT EXISTS frequency integer NOT NULL DEFAULT 0 CHECK(frequency IN (0,1,7)),
 ADD COLUMN IF NOT EXISTS next_check timestamptz, ADD COLUMN IF NOT EXISTS checked_at timestamptz;
CREATE TABLE IF NOT EXISTS guardian_findings(
 owner_id integer NOT NULL,day text NOT NULL, clip integer NOT NULL,video text NOT NULL,found_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(owner_id,day,video),FOREIGN KEY(owner_id,day) REFERENCES guardian_cases(owner_id,day) ON DELETE CASCADE
);
-- Explicitly sponsored crews only. Holds and settlement share the participation transaction.
CREATE TABLE IF NOT EXISTS guardian_escrow(
 participation integer PRIMARY KEY REFERENCES quest_participations(id) ON DELETE RESTRICT,
 tenant integer NOT NULL, amount bigint NOT NULL CHECK(amount>0), created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS guardian_at_wallet ON wallets(tenant_id,account) WHERE token_kind='AT';
CREATE UNIQUE INDEX IF NOT EXISTS guardian_ledger_position ON token_ledger(tenant_id,seq);
CREATE OR REPLACE FUNCTION guardian_floor() RETURNS trigger LANGUAGE plpgsql AS $body$
DECLARE held numeric;
BEGIN
 IF OLD.token_kind='AT' AND OLD.account='float:tenant:'||OLD.tenant_id THEN
  SELECT coalesce(sum(amount),0) INTO held FROM guardian_escrow WHERE tenant=OLD.tenant_id;
  IF held>0 AND (TG_OP='DELETE' OR (NEW.account,NEW.tenant_id,NEW.token_kind) IS DISTINCT FROM (OLD.account,OLD.tenant_id,OLD.token_kind)
   OR NEW.balance IS NULL OR NEW.balance<held) THEN RAISE EXCEPTION 'Reserved for crew'; END IF;
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $body$;
CREATE OR REPLACE TRIGGER guardian_floor BEFORE UPDATE OR DELETE ON wallets FOR EACH ROW EXECUTE FUNCTION guardian_floor();

CREATE OR REPLACE FUNCTION guardian_hold() RETURNS trigger LANGUAGE plpgsql AS $body$
DECLARE offer quests%ROWTYPE;
BEGIN
 SELECT * INTO offer FROM quests WHERE id=NEW.quest_id AND metadata->>'escrow'='true';
 IF NOT FOUND THEN RETURN NEW; END IF;
 IF offer.metadata->>'collaborative' IS DISTINCT FROM 'true' OR NEW.status IS DISTINCT FROM 'accepted'
 OR NEW.team_id IS DISTINCT FROM 'crew-'||NEW.quest_id OR NEW.payout_amount IS NOT NULL AND NEW.payout_amount<>0
 THEN RAISE EXCEPTION 'Escrow requires crew enrollment'; END IF;
 INSERT INTO guardian_escrow(participation,tenant,amount) VALUES(NEW.id,NEW.tenant_id,offer.payout_amount);
 RETURN NEW;
END $body$;
CREATE OR REPLACE TRIGGER guardian_hold AFTER INSERT ON quest_participations FOR EACH ROW EXECUTE FUNCTION guardian_hold();

CREATE OR REPLACE FUNCTION guardian_lock_terms() RETURNS trigger LANGUAGE plpgsql AS $body$
BEGIN
 IF (NEW.metadata->>'escrow') IS DISTINCT FROM (OLD.metadata->>'escrow') AND EXISTS
 (SELECT FROM quest_participations WHERE quest_id=OLD.id) THEN RAISE EXCEPTION 'Cannot convert a populated quest'; END IF;
 RETURN NEW;
END $body$;
CREATE OR REPLACE TRIGGER guardian_lock_terms BEFORE UPDATE ON quests FOR EACH ROW EXECUTE FUNCTION guardian_lock_terms();

CREATE OR REPLACE FUNCTION guardian_settle() RETURNS trigger LANGUAGE plpgsql AS $body$
DECLARE
 hold guardian_escrow%ROWTYPE; entry token_ledger%ROWTYPE; site integer:=OLD.tenant_id;
 sponsor text:='float:tenant:'||site; recipient text:='user:'||OLD.participant_id;
 available numeric; prior numeric; stamp text; side integer;
BEGIN
 IF NOT EXISTS (SELECT FROM quests WHERE id=OLD.quest_id AND metadata->>'escrow'='true') THEN RETURN NEW; END IF;
 IF NEW.payout_status IS DISTINCT FROM OLD.payout_status OR NEW.payout_amount IS DISTINCT FROM OLD.payout_amount
 OR NEW.status='paid' OR (OLD.status='approved' AND NEW.status<>'approved')
 THEN RAISE EXCEPTION 'Only escrow can settle this award'; END IF;
 IF NEW.status IS NOT DISTINCT FROM OLD.status THEN RETURN NEW; END IF;
 SELECT * INTO STRICT hold FROM guardian_escrow WHERE participation=OLD.id AND tenant=site FOR UPDATE;
 IF NEW.status IN ('abandoned','rejected') THEN
    DELETE FROM guardian_escrow WHERE participation=OLD.id;
    RETURN NEW;
 END IF;
 IF NEW.status<>'approved' THEN RETURN NEW; END IF;
 IF OLD.status NOT IN ('submitted','under_review') OR NEW.reviewed_by_id IS NULL OR NEW.reviewed_by_id=OLD.participant_id
 OR NOT EXISTS(SELECT FROM tenant_memberships WHERE user_id=NEW.reviewed_by_id AND tenant_id=site AND status='active')
 THEN RAISE EXCEPTION 'Independent active reviewer required'; END IF;
 PERFORM pg_advisory_xact_lock(6199,site);
 SELECT balance INTO STRICT available FROM wallets WHERE tenant_id=site AND account=sponsor AND token_kind='AT' FOR UPDATE;
 INSERT INTO wallets(tenant_id,account,token_kind,balance,created_at,updated_at)
 VALUES(site,recipient,'AT',0,now(),now()) ON CONFLICT DO NOTHING;
 SELECT balance INTO STRICT prior FROM wallets WHERE tenant_id=site AND account=recipient AND token_kind='AT' FOR UPDATE;
 IF available<hold.amount OR available<>trunc(available) OR prior<>trunc(prior)
 OR available>9007199254740991 OR prior+hold.amount>9007199254740991 THEN RAISE EXCEPTION 'Invalid AT balances'; END IF;
 entry.ref:='questParticipation:'||OLD.id;
 IF EXISTS(SELECT FROM token_ledger WHERE ref=entry.ref) THEN RAISE EXCEPTION 'Already settled'; END IF;
 SELECT seq+1,hash INTO entry.seq,entry.prev_hash FROM token_ledger WHERE tenant_id=site ORDER BY seq DESC LIMIT 1;
 IF NOT FOUND THEN entry.seq:=0; entry.prev_hash:=repeat('0',64); END IF;
 stamp:=to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
 entry.reason:='Crew award '||OLD.quest_id;
 FOR side IN 0..1 LOOP
  IF side=0 THEN entry.account:=sponsor;entry.direction:='debit';entry.balance_after:=available-hold.amount;
  ELSE entry.account:=recipient;entry.direction:='credit';entry.balance_after:=prior+hold.amount; END IF;
  -- Match tokenLedger.hashEntry. All text here is generated and contains no comma.
  entry.hash:=encode(sha256(convert_to(replace(json_build_array(entry.seq::bigint,entry.account,'AT'::text,entry.direction,
    hold.amount,entry.reason,entry.ref,stamp,entry.balance_after::bigint,entry.prev_hash)::text,', ',','),'UTF8')),'hex');
  INSERT INTO token_ledger(tenant_id,account,token_kind,direction,amount,reason,ref,seq,balance_after,prev_hash,hash,at,created_at,updated_at)
  VALUES(site,entry.account,'AT',entry.direction,hold.amount,entry.reason,entry.ref,entry.seq,entry.balance_after,entry.prev_hash,entry.hash,stamp,now(),now());
  entry.prev_hash:=entry.hash;entry.seq:=entry.seq+1;
 END LOOP;
 DELETE FROM guardian_escrow WHERE participation=OLD.id;
 UPDATE wallets SET balance=balance-hold.amount,updated_at=now() WHERE tenant_id=site AND account=sponsor AND token_kind='AT';
 UPDATE wallets SET balance=balance+hold.amount,updated_at=now() WHERE tenant_id=site AND account=recipient AND token_kind='AT';
 NEW.payout_status:='paid';NEW.payout_amount:=hold.amount;
 RETURN NEW;
END $body$;
CREATE OR REPLACE TRIGGER guardian_settle BEFORE UPDATE ON quest_participations FOR EACH ROW EXECUTE FUNCTION guardian_settle();`)
}

// Keep holds, wallet protection and research history intact on application rollback.
export async function down(_args:MigrateDownArgs){}
