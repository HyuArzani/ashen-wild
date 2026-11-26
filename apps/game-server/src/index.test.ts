import { describe, expect, it } from 'vitest';
import { PROTOCOL_VERSION } from '@ashen/protocol';
import { bootReport } from './index';

describe('game-server boot', () => {
  it('loads shared packages and finds a consistent catalogue', () => {
    const report = bootReport();
    expect(report.ok).toBe(true);
    expect(report.lines[1]).toContain(`protocol v${PROTOCOL_VERSION}`);
  });
});
