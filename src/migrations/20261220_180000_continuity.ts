import {sql,type MigrateUpArgs,type MigrateDownArgs} from '@payloadcms/db-postgres'

export async function up({db}:MigrateUpArgs){
 await db.execute(sql`CREATE TABLE IF NOT EXISTS guardian_cases (
 owner_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 day text NOT NULL, source text NOT NULL, question text NOT NULL,
 state text NOT NULL DEFAULT 'open' CHECK(state IN ('open','waiting','closed')),
 entries jsonb NOT NULL DEFAULT '[]', updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(owner_id,day)
);
CREATE TABLE IF NOT EXISTS guardian_dispatches (
 day text PRIMARY KEY,source text NOT NULL,story text NOT NULL,
 claimed_at timestamptz,editor integer REFERENCES users(id) ON DELETE SET NULL,post_id integer
);
-- Reservations on the quest board count unpaid commitments across all fixed AT offers.
CREATE OR REPLACE VIEW guardian_quest_holds AS
 SELECT p.tenant_id,p.id,p.quest_id,q.payout_amount AS amount
 FROM quest_participations p JOIN quests q ON q.id=p.quest_id AND q.tenant_id=p.tenant_id
 WHERE q.payout_type='fixed' AND q.payout_payment_method='angel_token' AND q.payout_amount>0
 AND p.status NOT IN ('paid','abandoned','rejected') AND p.payout_status IS DISTINCT FROM 'paid';

CREATE OR REPLACE FUNCTION guardian_team_join() RETURNS trigger LANGUAGE plpgsql AS $body$
DECLARE offer quests%ROWTYPE; funds numeric; seats integer;
BEGIN
 IF TG_OP='UPDATE' AND NEW.quest_id IS DISTINCT FROM OLD.quest_id AND EXISTS
   (SELECT FROM quests WHERE id=OLD.quest_id AND metadata->>'collaborative'='true') THEN RAISE EXCEPTION 'Crew assignment locked'; END IF;
 SELECT * INTO offer FROM quests WHERE id=NEW.quest_id AND metadata->>'collaborative'='true' FOR UPDATE;
 IF offer.metadata->>'collaborative' IS DISTINCT FROM 'true' THEN RETURN NEW; END IF;
 IF TG_OP='UPDATE' THEN
   IF (NEW.quest_id,NEW.tenant_id,NEW.participant_id,NEW.team_id) IS DISTINCT FROM
      (OLD.quest_id,OLD.tenant_id,OLD.participant_id,OLD.team_id)
      OR (OLD.status IN ('rejected','abandoned','paid') AND NEW.status<>OLD.status)
      THEN RAISE EXCEPTION 'Closed or changed crew assignment'; END IF;
   RETURN NEW;
 END IF;
 IF NEW.tenant_id IS DISTINCT FROM offer.tenant_id OR NEW.status IS DISTINCT FROM 'accepted'
 OR coalesce(NEW.payout_status::text,'pending')<>'pending'
 OR offer.status NOT IN ('posted','active') OR offer.requirements_starts_at>now() OR offer.requirements_expires_at<=now()
 OR offer.payout_type IS DISTINCT FROM 'fixed' OR offer.payout_payment_method IS DISTINCT FROM 'angel_token'
 OR coalesce(offer.payout_amount,0) NOT BETWEEN 1 AND 1000000 OR offer.payout_amount<>trunc(offer.payout_amount)
 OR coalesce(offer.requirements_max_participants,0) NOT BETWEEN 2 AND 50
 OR NOT EXISTS (SELECT FROM tenant_memberships WHERE tenant_id=NEW.tenant_id AND user_id=NEW.participant_id AND status='active')
 OR EXISTS (SELECT FROM quest_participations WHERE quest_id=NEW.quest_id AND participant_id=NEW.participant_id)
 THEN RAISE EXCEPTION 'Invalid crew enrollment'; END IF;
 SELECT count(*) INTO seats FROM quest_participations WHERE quest_id=NEW.quest_id AND status NOT IN ('abandoned','rejected');
 SELECT balance INTO funds FROM wallets WHERE tenant_id=NEW.tenant_id AND token_kind='AT' AND account='float:tenant:'||NEW.tenant_id FOR UPDATE;
 IF seats>=offer.requirements_max_participants OR coalesce(funds,0)<offer.payout_amount+
 (SELECT coalesce(sum(amount),0) FROM guardian_quest_holds WHERE tenant_id=NEW.tenant_id)
 THEN RAISE EXCEPTION 'Crew capacity or sponsor limit reached'; END IF;
 NEW.team_id:='crew-'||NEW.quest_id;
 RETURN NEW;
END $body$;
CREATE OR REPLACE FUNCTION guardian_team_terms() RETURNS trigger LANGUAGE plpgsql AS $body$
BEGIN
 IF (OLD.metadata->>'collaborative'='true' OR NEW.metadata->>'collaborative'='true')
 AND (OLD.metadata->>'collaborative',OLD.tenant_id,OLD.payout_amount,OLD.payout_type,OLD.payout_payment_method,OLD.requirements_max_participants)
 IS DISTINCT FROM (NEW.metadata->>'collaborative',NEW.tenant_id,NEW.payout_amount,NEW.payout_type,NEW.payout_payment_method,NEW.requirements_max_participants)
 AND EXISTS (SELECT FROM guardian_quest_holds WHERE quest_id=OLD.id)
 THEN RAISE EXCEPTION 'Crew reservations still open'; END IF;
 RETURN NEW;
END $body$;
CREATE OR REPLACE TRIGGER guardian_join BEFORE INSERT OR UPDATE ON quest_participations FOR EACH ROW EXECUTE FUNCTION guardian_team_join();
CREATE OR REPLACE TRIGGER guardian_terms BEFORE UPDATE ON quests FOR EACH ROW EXECUTE FUNCTION guardian_team_terms();`)
}

export async function down({db}:MigrateDownArgs){
 await db.execute(sql`DROP TRIGGER IF EXISTS guardian_terms ON quests;
DROP TRIGGER IF EXISTS guardian_join ON quest_participations;
DROP FUNCTION IF EXISTS guardian_team_terms(),guardian_team_join();
DROP VIEW IF EXISTS guardian_quest_holds;
DROP TABLE IF EXISTS guardian_dispatches,guardian_cases;`)
}
