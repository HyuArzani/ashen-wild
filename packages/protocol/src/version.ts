/**
 * Wire protocol version. Bump on any breaking change to message shapes.
 * Client and server must match exactly; the server rejects a mismatched
 * `client:hello` with `PROTOCOL_MISMATCH` (docs/adr/0001-realtime-transport.md).
 */
export const PROTOCOL_VERSION = 3;
// 3: JoinRequest create/code carry `ticket`; userId/displayName/characterId
//    removed (identity comes from the signed ticket, ADR 0005). New server
//    error codes UNAUTHENTICATED and ALREADY_CONNECTED.
