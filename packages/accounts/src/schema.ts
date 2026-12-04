/**
 * Kept identical to apps/game-server/sql/002_accounts.sql (a test enforces it)
 * so the web app can create the tables without reading across packages.
 */
export const ACCOUNTS_SQL = `-- Ashen Wilds accounts (04 §13, ADR 0005). The account service (the Next.js
-- auth routes) is the only writer. Idempotent; also safe to paste into the
-- Supabase SQL editor.
create table if not exists ashen_users (
  user_id       text primary key,
  email         text unique,
  password_hash text,
  display_name  text        not null,
  character_id  text        not null,
  is_guest      boolean     not null default false,
  created_at    timestamptz not null default now()
);

create table if not exists ashen_sessions (
  token_hash text primary key,
  user_id    text        not null references ashen_users (user_id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists ashen_sessions_user_idx on ashen_sessions (user_id);

-- Same posture as ashen_worlds: RLS on with no policies, so the Supabase
-- anon/authenticated keys cannot touch accounts; the services connect as the owner.
alter table ashen_users enable row level security;
alter table ashen_sessions enable row level security;
`;

/**
 * Kept identical to apps/game-server/sql/003_directory.sql (a test enforces it).
 * 1.0 save rows (template_id/seed keyed) are discarded: the guarded block drops
 * the old `ashen_worlds` only while it still has `template_id`, so reruns keep
 * the directory table. Saves move to `ashen_world_saves`, keyed by world id.
 */
export const DIRECTORY_SQL = `-- Ashen Wilds world directory (04 §14, ADR 0005). The web app writes ashen_worlds
-- and ashen_world_members; the game server writes ashen_world_saves,
-- ashen_room_presence and ashen_world_members.last_played_at. Idempotent.
do $$
begin
  if exists (select 1 from information_schema.columns
             where table_schema = current_schema() and table_name = 'ashen_worlds' and column_name = 'template_id') then
    drop table ashen_worlds;
  end if;
end $$;

create table if not exists ashen_worlds (
  world_id          text primary key,
  name              text        not null,
  owner_user_id     text        not null references ashen_users (user_id),
  seed              bigint      not null,
  max_players       integer     not null check (max_players between 1 and 4),
  visibility        text        not null check (visibility in ('public', 'private')),
  code              text,
  status            text        not null default 'open' check (status in ('open', 'aftermath')),
  generator_version integer     not null,
  schema_version    integer     not null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create unique index if not exists ashen_worlds_code_idx on ashen_worlds (code) where code is not null;
create index if not exists ashen_worlds_public_idx on ashen_worlds (created_at desc) where visibility = 'public';

create table if not exists ashen_world_members (
  world_id       text        not null references ashen_worlds (world_id) on delete cascade,
  user_id        text        not null references ashen_users (user_id) on delete cascade,
  character_id   text        not null,
  joined_at      timestamptz not null default now(),
  last_played_at timestamptz,
  banned_at      timestamptz,
  primary key (world_id, user_id)
);
create index if not exists ashen_world_members_user_idx on ashen_world_members (user_id);

create table if not exists ashen_world_saves (
  world_id       text primary key references ashen_worlds (world_id) on delete cascade,
  schema_version integer     not null,
  data           jsonb       not null,
  updated_at     timestamptz not null default now()
);

-- empty until M15
create table if not exists ashen_world_objectives (
  world_id     text    not null references ashen_worlds (world_id) on delete cascade,
  objective_id text    not null,
  progress     integer not null default 0,
  completed_at timestamptz,
  primary key (world_id, objective_id)
);

create table if not exists ashen_room_presence (
  world_id   text primary key references ashen_worlds (world_id) on delete cascade,
  online     integer     not null,
  updated_at timestamptz not null
);

alter table ashen_worlds enable row level security;
alter table ashen_world_members enable row level security;
alter table ashen_world_saves enable row level security;
alter table ashen_world_objectives enable row level security;
alter table ashen_room_presence enable row level security;
`;

/** Kept identical to apps/game-server/sql/004_checkpoints.sql (a test enforces it). */
export const CHECKPOINTS_SQL = `-- Ashen Wilds checkpoints (M11, 04 §15). The game server is the only writer of
-- ashen_world_members.checkpoint_island_id (like last_played_at): it records the
-- island of each player's current checkpoint so the directory can show it without
-- parsing a save. Null means the world's first island. Idempotent.
alter table ashen_world_members add column if not exists checkpoint_island_id text;
`;

/** Kept identical to apps/game-server/sql/005_satchel.sql (a test enforces it). */
export const SATCHEL_SQL = `-- Ashen Wilds satchel (M12, 04 §15). The game server is the only writer of both
-- tables (the web app reads ashen_satchels for GET /api/me). \`stack\` is the whole
-- inventory stack as JSON (itemId, quantity, durability and any per-instance
-- state), so nothing is reset by a trip through the satchel. world_id has no
-- foreign key: a transfer outlives the world it came from. Idempotent.
create table if not exists ashen_satchels (
  user_id    text        not null references ashen_users (user_id) on delete cascade,
  slot       integer     not null check (slot between 0 and 3),
  stack      jsonb       not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, slot)
);

create table if not exists ashen_satchel_transfers (
  user_id      text        not null references ashen_users (user_id) on delete cascade,
  key          text        not null,
  world_id     text        not null,
  direction    text        not null check (direction in ('pack', 'unpack')),
  satchel_slot integer     not null check (satchel_slot between 0 and 3),
  stack        jsonb       not null,
  state        text        not null check (state in ('prepared', 'committed', 'aborted')),
  created_at   timestamptz not null default now(),
  resolved_at  timestamptz,
  primary key (user_id, key)
);
-- one pending transfer per account, across every room and process
create unique index if not exists ashen_satchel_transfers_pending_idx on ashen_satchel_transfers (user_id) where state = 'prepared';
create index if not exists ashen_satchel_transfers_world_idx on ashen_satchel_transfers (world_id) where state = 'prepared';

alter table ashen_satchels enable row level security;
alter table ashen_satchel_transfers enable row level security;
`;

/** Kept identical to apps/game-server/sql/006_island_count.sql (a test enforces it). */
export const ISLAND_COUNT_SQL = `-- Ashen Wilds archipelago (M13, 02 §19). island_count is the number of islands in the world's plan, rolled
-- from the seed once at creation by the web app's world service (the room keeps the full plan in the save).
-- Worlds created before M13 had two islands, hence the default. Idempotent.
alter table ashen_worlds add column if not exists island_count integer not null default 2 check (island_count between 2 and 5);
`;
