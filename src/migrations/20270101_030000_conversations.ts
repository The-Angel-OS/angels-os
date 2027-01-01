import { sql, type MigrateUpArgs, type MigrateDownArgs } from '@payloadcms/db-postgres'
export async function up({ db }: MigrateUpArgs) {
  await db.execute(sql`CREATE TABLE IF NOT EXISTS pages_blocks_conversation (
_order integer NOT NULL,_parent_id integer NOT NULL REFERENCES pages(id) ON DELETE CASCADE,_path text NOT NULL,id varchar PRIMARY KEY,heading varchar,prompts varchar,allow_guests boolean DEFAULT true,block_name varchar);
CREATE TABLE IF NOT EXISTS _pages_v_blocks_conversation (
_order integer NOT NULL,_parent_id integer NOT NULL REFERENCES _pages_v(id) ON DELETE CASCADE,_path text NOT NULL,id serial PRIMARY KEY,heading varchar,prompts varchar,allow_guests boolean DEFAULT true,_uuid varchar,block_name varchar);
CREATE INDEX IF NOT EXISTS conversation_page ON pages_blocks_conversation(_parent_id);
CREATE INDEX IF NOT EXISTS conversation_version ON _pages_v_blocks_conversation(_parent_id);
CREATE TABLE IF NOT EXISTS guardian_conversations(
 id uuid PRIMARY KEY,tenant_id integer NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
 owner_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,title varchar(100) NOT NULL,
 pinned boolean NOT NULL DEFAULT false,archived boolean NOT NULL DEFAULT false,
 turns jsonb NOT NULL DEFAULT '[]',revision int NOT NULL DEFAULT 1,updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS guardian_conversations_person ON guardian_conversations(tenant_id,owner_id,updated_at DESC);
ALTER TYPE enum_payload_jobs_task_slug ADD VALUE IF NOT EXISTS 'uap-likes';
ALTER TYPE enum_payload_jobs_log_task_slug ADD VALUE IF NOT EXISTS 'uap-likes';
CREATE TABLE IF NOT EXISTS guardian_likes(
 tenant_id integer NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,video_id text NOT NULL,title text NOT NULL,channel text,liked_at timestamptz,observed_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(tenant_id,video_id));
CREATE TABLE IF NOT EXISTS guardian_calls (
 id uuid PRIMARY KEY,tenant_id integer NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
 channel_id integer NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
 caller integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,recipient integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 started timestamptz NOT NULL DEFAULT now(),closed timestamptz,answered boolean NOT NULL DEFAULT false);
CREATE INDEX IF NOT EXISTS guardian_incoming ON guardian_calls(tenant_id,recipient,started DESC);

CREATE TABLE IF NOT EXISTS guardian_contact_actions(
 tenant_id integer NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,contact_id integer NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
 enrollment integer NOT NULL,step integer NOT NULL,recorded_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(enrollment,step));
`)
}
export async function down({db}:MigrateDownArgs){await db.execute(sql`SELECT 1`)}
