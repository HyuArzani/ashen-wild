-- Ashen Wilds satchel (M12, 04 §15). The game server is the only writer of both
-- tables (the web app reads ashen_satchels for GET /api/me). `stack` is the whole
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
