/**
 * Wire protocol version. Bump on any breaking change to message shapes.
 * Client and server must match exactly; the server rejects a mismatched
 * `client:hello` with `PROTOCOL_MISMATCH` (docs/adr/0001-realtime-transport.md).
 */
export const PROTOCOL_VERSION = 2;
