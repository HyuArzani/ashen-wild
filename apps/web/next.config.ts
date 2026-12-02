import path from 'node:path';
import type { NextConfig } from 'next';

// Docker builds set NEXT_OUTPUT=standalone to get a self-contained server bundle.
// The tracing root is the monorepo root so the workspace packages are included.
const standalone = process.env.NEXT_OUTPUT === 'standalone';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // shared packages ship TypeScript source; Next compiles them
  // argon2 is a native addon: keep it out of the bundle
  serverExternalPackages: ['@node-rs/argon2'],
  transpilePackages: ['@ashen/accounts', '@ashen/game-core', '@ashen/game-data', '@ashen/protocol', '@ashen/worldgen'],
  ...(standalone ? { output: 'standalone' as const, outputFileTracingRoot: path.join(__dirname, '..', '..') } : {}),
};

export default nextConfig;
