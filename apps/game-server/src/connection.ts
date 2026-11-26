import type { WebSocket } from 'ws';
import { parseClientMessage, PROTOCOL_VERSION, type ClientMessage, type ServerMessage } from '@ashen/protocol';

/**
 * Thin wrapper over one `ws` socket (ADR 0001): JSON envelope with the
 * protocol version stamped on every outgoing message, schema validation of
 * every incoming message, and the 10 s ping / 30 s dead heartbeat.
 */

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
/** A server message before the envelope version is stamped. */
export type OutgoingMessage = DistributiveOmit<ServerMessage, 'v'>;

export const HEARTBEAT_INTERVAL_MS = 10_000;
export const HEARTBEAT_DEAD_MS = 30_000;

export class ClientConnection {
  private lastPong = Date.now();
  private readonly heartbeat: NodeJS.Timeout;
  private messageHandler: ((msg: ClientMessage) => void) | null = null;
  private closeHandler: (() => void) | null = null;
  private closed = false;

  constructor(private readonly socket: WebSocket) {
    socket.on('message', (raw) => this.receive(raw));
    socket.on('pong', () => {
      this.lastPong = Date.now();
    });
    socket.on('close', () => this.finish());
    socket.on('error', () => this.finish());
    this.heartbeat = setInterval(() => {
      if (Date.now() - this.lastPong > HEARTBEAT_DEAD_MS) {
        socket.terminate();
        return;
      }
      if (socket.readyState === socket.OPEN) socket.ping();
    }, HEARTBEAT_INTERVAL_MS);
  }

  get isOpen(): boolean {
    return !this.closed && this.socket.readyState === this.socket.OPEN;
  }

  onMessage(handler: (msg: ClientMessage) => void): void {
    this.messageHandler = handler;
  }

  onClose(handler: () => void): void {
    this.closeHandler = handler;
  }

  send(msg: OutgoingMessage): void {
    if (!this.isOpen) return;
    const envelope: ServerMessage = { v: PROTOCOL_VERSION, ...msg };
    this.socket.send(JSON.stringify(envelope));
  }

  close(code = 1000, reason = ''): void {
    if (this.closed) return;
    if (this.socket.readyState === this.socket.OPEN || this.socket.readyState === this.socket.CONNECTING) this.socket.close(code, reason);
    else this.finish();
  }

  private receive(raw: unknown): void {
    let json: unknown;
    try {
      json = JSON.parse(String(raw));
    } catch {
      this.send({ type: 'server:error', code: 'INVALID_MESSAGE', message: 'message is not valid JSON', fatal: false });
      return;
    }
    const parsed = parseClientMessage(json);
    if (!parsed.ok) {
      this.send({ type: 'server:error', code: 'INVALID_MESSAGE', message: parsed.error, fatal: false });
      return;
    }
    const msg = parsed.value;
    if (msg.type === 'client:ping') {
      this.lastPong = Date.now();
      this.send({ type: 'server:pong', sentAt: msg.sentAt, serverTime: Date.now() });
      return;
    }
    this.messageHandler?.(msg);
  }

  private finish(): void {
    if (this.closed) return;
    this.closed = true;
    clearInterval(this.heartbeat);
    this.closeHandler?.();
  }
}
