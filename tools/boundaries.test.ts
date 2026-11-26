import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * M0 acceptance: no game logic depends on React, Phaser or Next.js.
 * Shared packages may only import zod, node built-ins (tests only) and each other.
 */
const SHARED = ['game-core', 'game-data', 'protocol', 'worldgen'];
const FORBIDDEN = /from\s+['"](react|react-dom|phaser|next|socket\.io|ws)(\/|['"])/;

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (full.endsWith('.ts')) out.push(full);
  }
  return out;
}

describe('package boundaries', () => {
  for (const pkg of SHARED) {
    it(`@ashen/${pkg} has no UI, engine or transport dependencies`, () => {
      const manifest = JSON.parse(readFileSync(join('packages', pkg, 'package.json'), 'utf8')) as { dependencies?: Record<string, string> };
      const deps = Object.keys(manifest.dependencies ?? {});
      expect(deps.filter((d) => !d.startsWith('@ashen/') && d !== 'zod')).toEqual([]);
      for (const file of walk(join('packages', pkg, 'src'))) {
        expect(readFileSync(file, 'utf8'), file).not.toMatch(FORBIDDEN);
      }
    });
  }

  it('game-core depends on nothing but zod', () => {
    const manifest = JSON.parse(readFileSync('packages/game-core/package.json', 'utf8')) as { dependencies?: Record<string, string> };
    expect(Object.keys(manifest.dependencies ?? {})).toEqual(['zod']);
  });
});
