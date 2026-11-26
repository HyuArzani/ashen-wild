/**
 * Idempotency ledger for mutating commands (04 §4, §10). Remembers recent
 * commandIds so retries and duplicates are acknowledged without re-applying.
 */
export interface CommandLedger {
  has(commandId: string): boolean;
  remember(commandId: string): void;
  size(): number;
}

export function createCommandLedger(capacity = 512): CommandLedger {
  const order: string[] = [];
  const seen = new Set<string>();
  return {
    has: (id) => seen.has(id),
    remember: (id) => {
      if (seen.has(id)) return;
      seen.add(id);
      order.push(id);
      if (order.length > capacity) {
        const oldest = order.shift();
        if (oldest !== undefined) seen.delete(oldest);
      }
    },
    size: () => seen.size,
  };
}
