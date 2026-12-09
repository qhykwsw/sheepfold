import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = new URL('../../../', import.meta.url).pathname;
const web = join(root, 'apps/web');

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory())
      return name === 'node_modules' || name === '.next' || name === 'test' ? [] : sources(path);
    return /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

describe('turbo.json', () => {
  // Vercel 上的构建经 turbo 执行，没写进 env 的变量传不到 next build，构建也不报错
  it('前台读的环境变量都写进了 turbo 的 build.env 或 globalEnv', () => {
    const turbo = JSON.parse(readFileSync(join(root, 'turbo.json'), 'utf8')) as {
      globalEnv?: string[];
      tasks: { build: { env?: string[] } };
    };
    const declared = new Set([...(turbo.globalEnv ?? []), ...(turbo.tasks.build.env ?? [])]);
    const used = new Set(
      sources(web).flatMap((file) =>
        [
          ...readFileSync(file, 'utf8').matchAll(
            /process\.env\.([A-Z][A-Z0-9_]*)|requireEnv\('([A-Z][A-Z0-9_]*)'\)/g,
          ),
        ].map((match) => (match[1] ?? match[2])!),
      ),
    );
    expect(used.size).toBeGreaterThan(0);
    expect([...used].filter((name) => !declared.has(name))).toEqual([]);
  });
});
