import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // shared packages ship TypeScript source; Next compiles them
  transpilePackages: ['@ashen/game-core', '@ashen/game-data', '@ashen/protocol', '@ashen/worldgen'],
};

export default nextConfig;
