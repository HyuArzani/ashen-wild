import { z } from 'zod';
import { AuthUserSchema } from './auth';
import { CommandIdSchema, SatchelSlotIndexSchema, SatchelSlotsSchema, SatchelStackSchema } from '@ashen/game-core';

/**
 * Satchel wire contract (M12, 02 §18, 04 §15). The satchel belongs to the
 * account; the game server is its only writer, the web app only reads it
 * (`GET /api/me`). The client never reports item ids or counts: commands name
 * slots (see commands.ts) and the server reads the contents.
 *
 * How a client learns the satchel:
 *  - `server:welcome.satchel`: on every join and reconnect.
 *  - `server:satchel`: after every transfer that commits, after a replayed
 *    key (`transfer.replayed = true`), and after crash recovery changed it.
 *    Sent to the owning connection only (never broadcast). When a transfer
 *    ends in a command ack, `server:satchel` is sent BEFORE the
 *    `server:ack { status: 'applied' }` for the same command.
 *  - A rejected transfer has no `server:satchel`: only
 *    `server:ack { status: 'rejected', reason }`.
 * The inventory side of a transfer arrives through the normal `self` delta; it
 * can show a pack or unpack a moment before `server:satchel` (the room mutates
 * first and confirms after the save, see accounts/satchel-store.ts). Treat
 * `server:satchel` and the `applied` ack as the confirmation.
 */

export const SatchelSchema = z.object({ slots: SatchelSlotsSchema });
export type Satchel = z.infer<typeof SatchelSchema>;

export const TransferDirectionSchema = z.enum(['pack', 'unpack']);
export type TransferDirection = z.infer<typeof TransferDirectionSchema>;

/** What one committed transfer moved: the exact stack, in the slot it used. */
export const SatchelTransferSchema = z.object({
  /** The command's `commandId`. */
  key: CommandIdSchema,
  direction: TransferDirectionSchema,
  satchelSlot: SatchelSlotIndexSchema,
  stack: SatchelStackSchema,
  /** True when this key had already committed and the stored result was returned without moving anything. */
  replayed: z.boolean(),
});
export type SatchelTransfer = z.infer<typeof SatchelTransferSchema>;

export const SatchelUpdateSchema = z.object({ satchel: SatchelSchema, transfer: SatchelTransferSchema.nullable() });
export type SatchelUpdate = z.infer<typeof SatchelUpdateSchema>;

/**
 * `GET /api/me` (apps/web/src/app/api/me): the directory header's data.
 *   200 { user, satchel } | 401 `unauthenticated`   (errors as in auth.ts: AuthErrorBody, AUTH_ERROR_STATUS)
 * `GET /api/auth/me` keeps returning `{ user }` only. Same cookie slide as
 * /api/auth/me. A user with no satchel row gets 4 empty slots.
 */
export const MeResponseSchema = z.object({ user: AuthUserSchema, satchel: SatchelSchema });
export type MeResponse = z.infer<typeof MeResponseSchema>;
