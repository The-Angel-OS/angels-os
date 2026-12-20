import {sql,type MigrateUpArgs,type MigrateDownArgs} from '@payloadcms/db-postgres'

export async function up({db}:MigrateUpArgs){
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS place_links (
      channel_id integer NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
      tenant_id integer NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      kind text NOT NULL CHECK(kind IN ('posts','pages','products')),
      target_id integer NOT NULL,
      added_by integer REFERENCES users(id) ON DELETE SET NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY(channel_id,tenant_id,kind,target_id)
    );
    CREATE TABLE IF NOT EXISTS place_inventory (
      user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      channel_id integer NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
      tenant_id integer NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      media_id integer NOT NULL REFERENCES media(id) ON DELETE CASCADE,
      created_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY(user_id,channel_id,tenant_id,media_id)
    );
  `)
}
export async function down(_args:MigrateDownArgs) {} // Preserve curated references during rollback.
