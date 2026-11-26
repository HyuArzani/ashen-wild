# ADR 0001: Realtime transport

## Status

Accepted, 2026-11-26.

## Context

The technical design (`04_TECHNICAL_DESIGN.md`) fixes the following constraints
for online co-op:

- The server is authoritative. Clients send intents/commands; the server decides
  movement outcomes, inventory, damage, crafting, enemy state, and world mutations.
- The simulation runs in a dedicated Node process at a 20 Hz tick, with snapshots
  or deltas sent to clients at a lower configurable rate (10 to 15 Hz).
- Every client command carries a sequence number and an idempotency key so the
  server can acknowledge, reorder, and dedupe late or repeated commands.
- A disconnect grace period must allow a player to reconnect without duplicating
  inventory or world mutations.
- Rooms hold 2 to 4 players. Clients are browsers only (desktop and mobile);
  there are no native clients.

The open question was which WebSocket library to use: Socket.IO or raw `ws`.

## Decision

Use the raw `ws` library on the game-server process. Each client opens one native
browser `WebSocket`. Messages are JSON, wrapped in a small envelope, and every
message is validated with the Zod schemas exported by `@ashen/protocol` before
it is acted on.

Socket.IO is not used for the prototype. Its main advantages (HTTP long-polling
fallback, built-in reconnection, rooms, acks) overlap with logic the technical
design already requires us to own: sequence numbers, idempotency keys, explicit
reconnect tokens, and server-side room management. Adding Socket.IO would mean a
second framing layer to debug, a larger client payload, and a client dependency
where a single native `WebSocket` is enough. We give up long-polling fallback,
which is acceptable for the supported MVP browsers.

## Message model

- One WebSocket connection per client, mapped to one player slot in one room.
- Envelope shape: every message is `{ v, type, ...fields }`, a discriminated
  union on `type` (`ClientMessageSchema` / `ServerMessageSchema`). `v` is the
  `PROTOCOL_VERSION` constant from `@ashen/protocol`.
- Client to server gameplay intents travel inside `client:command` as
  `{ commandId, sequence, type, payload }` (`PlayerCommandSchema`). `commandId`
  is the idempotency key and `sequence` is monotonic per connection session.
- Server to client messages are events (acks, errors, discrete world events) and
  snapshots (periodic authoritative state at the snapshot rate).
- The first client message is `client:hello`, carrying `protocolVersion` and
  either a join code (new session) or a reconnect token (resume).
- The server replies with `server:welcome` (player id, room metadata, reconnect
  token, initial snapshot) or `server:error`. A version mismatch returns
  `server:error` with code `PROTOCOL_MISMATCH` and the socket is closed.
- Any message that fails schema validation is rejected with `server:error` and
  never reaches the simulation.

## Reliability

- Heartbeat: the server pings every 10 seconds; a connection with no pong for
  30 seconds is treated as dead and enters the disconnect grace period.
- Reconnect token: issued in `server:welcome`, bound to the player slot and room.
  The server keeps the slot and its pending state for the configured grace period.
- Command replay: the client keeps unacknowledged commands and re-sends them by
  sequence after a reconnect. The server dedupes by `commandId`, so replaying a
  harvest or craft can never grant items twice.
- Ordering: the server processes commands in sequence order per player and drops
  commands with a sequence it has already acknowledged.

## Consequences

Positive:

- Minimal client bundle; no transport library shipped to the browser.
- One framing layer, fully described by `@ashen/protocol` schemas, easy to test
  with two independent browser clients.
- Transport is replaceable: the game loop only sees validated protocol messages.

Negative:

- No HTTP fallback for networks that block WebSockets.
- Reconnection, heartbeat, and room bookkeeping are our code and must be tested.
- JSON snapshots are larger than a binary encoding; bandwidth must be measured.

## Revisit triggers

- Snapshot payloads exceed the bandwidth budget on mobile: evaluate a binary
  encoding such as msgpack inside the same envelope.
- Multi-region or managed hosting requires fallback transports or sticky
  sessions: evaluate Socket.IO or a managed realtime service.
- Decision checkpoint: the two-client latency prototype in milestone M6. If the
  prototype shows the hand-rolled reconnect logic is costlier than expected, this
  ADR is superseded rather than amended.
