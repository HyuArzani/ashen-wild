import { describe, expect, it } from 'vitest';
import { parseSessionParams } from './sessionFactory';

describe('parseSessionParams', () => {
  it('joins a directory world by id', () => {
    expect(parseSessionParams(new URLSearchParams('world=w_abc'))).toEqual({ mode: 'world', worldId: 'w_abc' });
  });
  it('has no solo default: a bare /play asks for a world', () => {
    expect(parseSessionParams(new URLSearchParams(''))).toMatchObject({ mode: 'invalid' });
    expect(parseSessionParams(new URLSearchParams('seed=5&island=hearth_isle'))).toMatchObject({ mode: 'invalid' });
  });
  it('ignores the retired host and join modes', () => {
    expect(parseSessionParams(new URLSearchParams('mode=host&seed=1'))).toMatchObject({ mode: 'invalid' });
    expect(parseSessionParams(new URLSearchParams('mode=join&code=ABC234'))).toMatchObject({ mode: 'invalid' });
  });
  it('keeps the solo simulation reachable by URL for the perf probe and smoke', () => {
    expect(parseSessionParams(new URLSearchParams('mode=solo&seed=777&new=1'))).toMatchObject({ mode: 'solo', seed: 777, fresh: true });
  });
});
