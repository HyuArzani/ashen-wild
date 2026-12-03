import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

/**
 * Directory the JSON file stores share (users, worlds, members, presence,
 * saves). ASHEN_DATA_DIR wins; otherwise `.ashen-data` at the repository root
 * (the nearest ancestor whose package.json declares workspaces), so the web
 * app and the game server agree whichever workspace directory they start in.
 */
export function resolveDataDir(env: NodeJS.ProcessEnv = process.env, cwd: string = process.cwd()): string {
  const explicit = env.ASHEN_DATA_DIR?.trim();
  if (explicit) return explicit;
  for (let dir = cwd; ; dir = dirname(dir)) {
    try {
      const pkg = join(dir, 'package.json');
      if (existsSync(pkg) && (JSON.parse(readFileSync(pkg, 'utf8')) as { workspaces?: unknown }).workspaces) return join(dir, '.ashen-data');
    } catch {
      // unreadable package.json: keep walking
    }
    if (dirname(dir) === dir) return join(cwd, '.ashen-data');
  }
}
