# ADR 0005: Accounts, tickets and the world directory

## Status

Accepted. The accounts and ticket parts landed with M9 (2026-12-02)
and supersede ADR 0002; the world directory parts landed with M10
(2026-12-03).

## Context

Direction 2.0 (01_PRD §4) turns private friend rooms into persistent
public worlds listed in a directory, with checkpoints and an
account-level satchel that moves items between worlds. ADR 0002's
client-minted `userId` cannot carry that: anyone who guesses an id can
take a slot, a satchel or a world membership, and a cleared browser
loses everything. Rooms keyed by template and seed cannot represent
two worlds with the same seed or a world that is listed before anyone
is inside it.

## Decision

- **Server-issued identity.** A `users` table (email + argon2id hash, or
  `is_guest`) and a `sessions` table owned by the Next.js app. Guests
  upgrade in place; the user id never changes. Guests can join worlds
  but not create them.
- **Signed ticket on the WebSocket.** The client exchanges its session
  cookie for a 60-second HMAC-signed ticket (`userId`, `displayName`,
  `characterId`, `isGuest`) and sends it in `client:hello`. The game
  server verifies it with a shared secret from env and derives identity
  only from it. The reconnect token flow from ADR 0002 stays, bound to
  the account.
- **Worlds are records first.** `worlds` and `world_members` are
  written by the directory API before any room exists; rooms are keyed
  by world id and loaded on first join. The 6-character code survives
  only as the join alias for private worlds.
- **One writer per table.** The room writes world saves and presence;
  the account service writes users, sessions, memberships and
  satchels. Satchel transfers that touch both a save and the satchel
  run in one Postgres transaction initiated by the room through the
  store interface, keyed by an idempotency key.
- **No hosted auth provider.** Local Docker Compose must work offline;
  OAuth is a P1 addition behind the same `users` row.

## As built in M9

- Tables `ashen_users` and `ashen_sessions`
  (`apps/game-server/sql/002_accounts.sql`); without `DATABASE_URL` the
  same store is a JSON file, `ASHEN_DATA_DIR/users.json`.
- Code lives in the server-only package `@ashen/accounts`; the schemas
  the browser needs are in `@ashen/protocol` (`auth.ts`).
- Session cookie `ashen_session`: httpOnly, SameSite=Lax, 30-day sliding
  expiry, `Secure` when the request is https.
- Ticket: `v1.<payload>.<HMAC-SHA256>`, 60 s, secret
  `ASHEN_TICKET_SECRET`. Every hello carries one, reconnects included,
  and a reconnect token only resumes a slot owned by the ticket's user.
- One live connection per account per room: a second join is refused
  (`ALREADY_CONNECTED`); a reconnect from elsewhere displaces the old
  connection, which is told `SESSION_REPLACED` and stops.
- Passwords are 10 to 128 characters, argon2id.
- Known gaps, deferred to M17: rate limits are in memory per process;
  the guest limit is keyed by `X-Forwarded-For`, which a client can
  rotate; registration has no limit. A ticket stays valid for up to
  60 s after logout.

## As built in M10

- Protocol version 4: hello joins by `{ kind: 'world', ticket, worldId }`;
  the create-by-seed and join-by-code kinds are gone. The character in
  the room comes from the membership row, not the ticket.
- Contract in `@ashen/protocol` (`worlds.ts`); service and stores in
  `@ashen/accounts`; routes `GET/POST /api/worlds`,
  `POST /api/worlds/lookup`, `POST /api/worlds/:id/join`.
- Tables in `apps/game-server/sql/003_directory.sql`. The migration
  drops the 1.0 save table of ADR 0004; old saves are not carried over.
- The file store has the full directory (this replaces "no directory
  on the file store"): web and game server share one `ASHEN_DATA_DIR`,
  one writer per file; last-played lives in the server's presence file.
- The API writes the world row and the owner's membership; the room
  generates the save from the seed on first load.
- Cap = concurrent online seats; the HTTP check is advisory, hello is
  authoritative. A seat is held through the 90 s reconnect grace.
- A private world's code is shown in the directory to its owner only;
  every member sees it in-game.
- Known gaps: no rate limit on `:id/join` code attempts, offset
  cursors, limits in memory (M17); nothing has run against a real
  Postgres yet.

## Consequences

Positive: slots, satchels and memberships are verifiable; the directory
can list worlds nobody is in; guests are one tap and still upgradeable.

Negative: a password store to protect (hashing, rate limits, reset
flow); the file-backed store used in tests needs in-memory users and
worlds; the protocol version bumps and 1.0 clients cannot join.

## Revisit triggers

- OAuth or magic-link demand: add providers to `users`, keep tickets.
- More than one game-server process: move presence and ticket secrets
  to shared config; consider a short-lived JWT instead of HMAC tickets.
- Public abuse: add email verification for world creation.
