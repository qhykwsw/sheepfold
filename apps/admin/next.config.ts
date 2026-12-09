import type { NextConfig } from 'next';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const rootEnv = fileURLToPath(new URL('../../.env', import.meta.url));
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

const nextConfig: NextConfig = {
  transpilePackages: [
    '@sheepfold/db',
    '@sheepfold/domain',
    '@sheepfold/queue',
    '@sheepfold/sources',
    '@sheepfold/ui',
  ],
  serverExternalPackages: ['pg', 'pg-boss'],
  // 项目规则只在根目录的 AGENTS.md 维护
  agentRules: false,
  // 开发模式的悬浮标记默认在左下角，会挡住侧栏底部的导航
  devIndicators: { position: 'bottom-right' },
};

export default nextConfig;
