import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

/** M13-09: `npm run island` explains itself instead of throwing or staying silent. */
const run = (...args: string[]) => spawnSync(process.execPath, ['--import', 'tsx', 'tools/render-island.ts', ...args], { encoding: 'utf8', cwd: process.cwd() });

describe('render-island usage', () => {
  it('prints usage and exits non-zero without a seed', () => {
    const r = run();
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('usage: npm run island');
    expect(r.stderr).toContain('cinder_isle');
  });

  it('names the valid templates and exits non-zero for an unknown one, with no stack trace', () => {
    const r = run('5', 'bogus_isle');
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('unknown template "bogus_isle"');
    expect(r.stderr).toContain('hearth_isle | greenveil_isle | murkmire_isle | frostglass_isle | cinder_isle');
    expect(r.stderr).not.toContain('TypeError');
  });

  it('still renders a valid template', () => {
    const r = run('5', 'hearth_isle');
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('template=hearth_isle');
  });
});
