import { execFile } from 'node:child_process';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';

const exec = promisify(execFile);

export interface CodeWorkspace {
  create(branch: string): Promise<string>;
  hasChanges(dir: string): Promise<boolean>;
  verify(dir: string, slug: string): Promise<{ ok: boolean; log: string }>;
  commit(dir: string, message: string): Promise<void>;
  merge(branch: string): Promise<'merged' | 'main_dirty' | 'conflict'>;
  deploy(): Promise<void>;
  remove(dir: string, branch: string, keepBranch: boolean): Promise<void>;
}

const MAX_BUFFER = 20 * 1024 * 1024;

async function run(cwd: string, command: string, args: string[], timeoutMs = 600_000) {
  return exec(command, args, { cwd, maxBuffer: MAX_BUFFER, timeout: timeoutMs });
}

async function attempt(cwd: string, command: string, args: string[]) {
  try {
    const { stdout, stderr } = await run(cwd, command, args);
    return { ok: true, output: `${stdout}${stderr}` };
  } catch (error) {
    const failed = error as { stdout?: string; stderr?: string; message: string };
    return { ok: false, output: `${failed.stdout ?? ''}${failed.stderr ?? ''}` || failed.message };
  }
}

export function createGitWorkspace(repoRoot: string): CodeWorkspace {
  let prefix: Promise<string> | undefined;
  const projectPrefix = () =>
    (prefix ??= run(repoRoot, 'git', ['rev-parse', '--show-prefix']).then((r) => r.stdout.trim()));
  let mainBranch: Promise<string> | undefined;
  const defaultBranch = () =>
    (mainBranch ??= run(repoRoot, 'git', [
      'symbolic-ref',
      '--short',
      'refs/remotes/origin/HEAD',
    ]).then(
      (r) => r.stdout.trim().replace(/^origin\//, ''),
      () => 'main',
    ));
  const worktreeRoot = async (dir: string) =>
    resolve(
      dir,
      ...(await projectPrefix())
        .split('/')
        .filter(Boolean)
        .map(() => '..'),
    );

  return {
    async create(branch) {
      const root = join(repoRoot, '.worktrees', branch.replaceAll('/', '-'));
      await run(repoRoot, 'git', ['worktree', 'add', '-b', branch, root, await defaultBranch()]);
      const dir = join(root, await projectPrefix());
      await run(dir, 'pnpm', ['install', '--frozen-lockfile', '--offline']);
      // 不往 worktree 里放 .env：改代码的 agent 用不着里面的凭证，环境变量从 runner 继承
      return dir;
    },

    async hasChanges(dir) {
      const { stdout } = await run(dir, 'git', ['status', '--porcelain', '--', '.']);
      return stdout.trim().length > 0;
    },

    async verify(dir, slug) {
      const steps: [string, string, string[]][] = [
        ['类型检查', 'pnpm', ['--filter', '@sheepfold/sources', 'typecheck']],
        ['单元测试', 'pnpm', ['exec', 'vitest', 'run', '--project', 'unit', 'packages/sources']],
        ['试抓', join(dir, 'bin/sheepfold'), ['source', 'try', slug]],
      ];
      const log: string[] = [];
      for (const [label, command, args] of steps) {
        const result = await attempt(dir, command, args);
        log.push(`## ${label}：${result.ok ? '通过' : '失败'}`, result.output.slice(-3_000));
        if (!result.ok) return { ok: false, log: log.join('\n') };
      }
      return { ok: true, log: log.join('\n') };
    },

    async commit(dir, message) {
      await run(dir, 'git', ['add', '-A', '--', '.']);
      await run(dir, 'git', ['commit', '-m', message]);
    },

    async merge(branch) {
      const { stdout: status } = await run(repoRoot, 'git', ['status', '--porcelain', '--', '.']);
      const { stdout: current } = await run(repoRoot, 'git', ['branch', '--show-current']);
      if (status.trim() || current.trim() !== (await defaultBranch())) return 'main_dirty';
      // 开发机和运行机都会推主分支，落后时合并后推不上去
      if (!(await attempt(repoRoot, 'git', ['pull', '--ff-only', '--quiet'])).ok)
        return 'main_dirty';
      const merged = await attempt(repoRoot, 'git', ['merge', '--no-edit', branch]);
      if (merged.ok) return 'merged';
      await attempt(repoRoot, 'git', ['merge', '--abort']);
      return 'conflict';
    },

    async deploy() {
      await attempt(repoRoot, 'git', ['push', '--quiet']);
      // 不用 up --build：它会连依赖的 Postgres 镜像一起构建
      await run(repoRoot, 'docker', ['compose', '--profile', 'app', 'build', 'migrate'], 1_200_000);
      await run(repoRoot, 'docker', ['compose', '--profile', 'app', 'up', '-d', 'worker']);
    },

    async remove(dir, branch, keepBranch) {
      await attempt(repoRoot, 'git', ['worktree', 'remove', '--force', await worktreeRoot(dir)]);
      if (!keepBranch) await attempt(repoRoot, 'git', ['branch', '-D', branch]);
    },
  };
}
