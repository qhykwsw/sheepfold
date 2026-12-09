import type { NextConfig } from 'next';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { pageCacheHeaders } from './lib/page-cache';

const rootEnv = fileURLToPath(new URL('../../.env', import.meta.url));
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

const nextConfig: NextConfig = {
  transpilePackages: ['@sheepfold/db', '@sheepfold/domain', '@sheepfold/queue', '@sheepfold/ui'],
  serverExternalPackages: ['pg'],
  // 项目规则只在根目录的 AGENTS.md 维护
  agentRules: false,
  headers: async () => pageCacheHeaders(process.env.SHEEPFOLD_PAGE_CACHE_SECONDS),
  redirects: async () => [
    { source: '/columns/calendar', destination: '/columns/earnings', permanent: true },
    {
      source: '/columns/calendar/licenses/:id',
      destination: '/columns/licenses/:id',
      permanent: true,
    },
    { source: '/columns/earnings-licenses', destination: '/columns/earnings', permanent: true },
    {
      source: '/columns/earnings-licenses/earnings/:id',
      destination: '/columns/earnings/:id',
      permanent: true,
    },
    {
      source: '/columns/earnings-licenses/licenses/:id',
      destination: '/columns/licenses/:id',
      permanent: true,
    },
  ],
};

export default nextConfig;
