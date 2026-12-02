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
