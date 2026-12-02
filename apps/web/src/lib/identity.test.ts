import { beforeEach, describe, expect, it } from 'vitest';
import { bindAccount, clearAllReconnects, getReconnect, setReconnect } from './identity';

describe('reconnect tokens per account', () => {
  beforeEach(() => clearAllReconnects());

  it('clearAllReconnects drops every stored token', () => {
    setReconnect('ABC234', { token: 'a'.repeat(20), playerId: 'p1' });
    setReconnect('XYZ789', { token: 'b'.repeat(20), playerId: 'p2' });
    clearAllReconnects();
    expect(getReconnect('ABC234')).toBeNull();
    expect(getReconnect('XYZ789')).toBeNull();
  });

  it('keeps tokens for the same account and drops them for another', () => {
    bindAccount('user-a');
    setReconnect('ABC234', { token: 'a'.repeat(20), playerId: 'p1' });
    bindAccount('user-a');
    expect(getReconnect('ABC234')).not.toBeNull();
    bindAccount('user-b');
    expect(getReconnect('ABC234')).toBeNull();
  });
});
