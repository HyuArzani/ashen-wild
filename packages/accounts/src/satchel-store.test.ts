import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SATCHEL_SQL } from './index';

describe('satchel migration 005', () => {
  it('SATCHEL_SQL matches apps/game-server/sql/005_satchel.sql', () => {
    expect(readFileSync(new URL('../../../apps/game-server/sql/005_satchel.sql', import.meta.url), 'utf8').replace(/\r\n/g, '\n')).toBe(SATCHEL_SQL.replace(/\r\n/g, '\n'));
  });
  it('enforces one prepared transfer per account and keeps the whole stack as json', () => {
    expect(SATCHEL_SQL).toMatch(/unique index[^;]*\(user_id\) where state = 'prepared'/);
    expect(SATCHEL_SQL).toMatch(/stack\s+jsonb/);
  });
});
