-- Ashen Wilds world directory (04 §14, ADR 0005). The web app writes ashen_worlds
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
