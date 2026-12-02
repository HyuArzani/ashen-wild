# ADR 0002: Prototype session and auth

## Status

Accepted, 2026-11-26. Superseded by ADR 0005 on 2026-12-02 (M9).

## Context

The MVP has no accounts (06 §3 M6 "session/auth strategy for prototype"). The
server still needs to tell players apart across reconnects, island transitions
and world saves so a slot, its inventory and its reconnect state can be resumed
without duplication (scenarios 9 and 14).

## Decision

- **Anonymous `userId` minted by the client.** The browser generates a stable
  opaque id once, stores it locally, and sends it in every `client:hello`
  (`create` or `code` join). The server never validates it beyond the
  `UserIdSchema` shape; it is an identity claim, not a credential.
- **Reconnect token minted by the server.** `server:welcome` carries a random
  48-hex-character token bound to one player slot in one room. A `reconnect`
  hello with that token resumes the slot while the connection is inside the
  reconnect grace period (`SIMULATION.reconnectGraceSeconds`). After the grace
  period the token is rejected with `RECONNECT_EXPIRED`.
- **Rejoin by `userId` resumes the slot.** When a grace period expires or a
  player quits, the server removes the `SimPlayer` from the simulation but keeps
  the slot and the player state parked. Joining the same room again with the
  same `userId` (by code, or by creating the same seed and template, which loads
  the saved world) restores that player rather than adding a new one. Saved
  worlds carry the parked players, so this works across server restarts.
- Player ids are `${worldId}:p${n}` and stable for the life of a world; they are
  never derived from the `userId`.

## Consequences

Positive:

- No sign-up, no password handling, no session store; two browsers can play
  immediately with a join code.
- Reconnect without duplicated inventory or crafted output is testable end to
  end in the game-server package.

Negative:

- Anyone who knows a join code and a `userId` can take over that player; the
  reconnect token only protects the grace window. Acceptable for a private
  prototype, unacceptable for public hosting.
- A cleared browser storage creates a new anonymous player; the old slot stays
  parked in the save until a cleanup policy exists.

## Revisit triggers

- Accounts (M8+ or hosted deployment): replace the client-minted `userId` with
  a server-issued identity and sign the reconnect token.
- A world is shared with strangers (public lobbies): per-slot ownership must be
  verifiable, and parked slots need expiry.
- PostgreSQL persistence (04 §6) lands: `users` and `world_members` become the
  source of truth for slot ownership instead of the save's players list.
