import { describe, expect, it } from 'vitest';
import { toPlayerCommand } from './NetSession';

describe('gate:deliver on the wire', () => {
  it('maps the sim command to the protocol command with its slot and gate id', () => {
    const c = toPlayerCommand({ type: 'gate:deliver', gateEntityId: 'island_2:poi:3', hotbarSlot: 4 }, 'cmd-1', 7);
    expect(c).toEqual({ commandId: 'cmd-1', sequence: 7, type: 'gate:deliver', payload: { gateEntityId: 'island_2:poi:3', hotbarSlot: 4 } });
  });
});
