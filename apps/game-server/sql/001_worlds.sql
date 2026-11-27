-- Ashen Wilds world saves (04 §6). One row per world; `data` is the full
-- WorldSave JSON validated and migrated by @ashen/protocol on load.
-- The game server runs this on boot (idempotent). It is also safe to paste
-- into the Supabase SQL editor.
create table if not exists ashen_worlds (
  world_id       text primary key,
  template_id    text        not null,
  seed           bigint      not null,
  schema_version integer     not null,
  data           jsonb       not null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

-- Supabase exposes the public schema through its REST API. With RLS on and
-- no policies, the anon/authenticated keys cannot read or write saves; the
-- game server connects as the database owner, which bypasses RLS.
alter table ashen_worlds enable row level security;
