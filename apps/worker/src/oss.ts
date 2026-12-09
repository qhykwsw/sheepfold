import {
  OSS_GROWTH_DAYS,
  OSS_NEW_DAYS,
  shanghaiDay,
  shiftDay,
  type GithubRepo,
} from '@sheepfold/domain';
import {
  findOssByNames,
  listOssToClassify,
  listOssToTranslate,
  listOssTracked,
  listOssWithoutGrowth,
  pruneOssSnapshots,
  saveOssClassification,
  saveOssRepos,
  saveOssWeekAgo,
  snapshotOssStars,
  type Database,
} from '@sheepfold/db';
import type { Llm } from '@sheepfold/llm';
import type { FetchContext } from '@sheepfold/sources';
import {
  countGithubStarsSince,
  fetchGithubRepo,
  fetchGithubReposByIds,
  fetchGithubTrending,
  searchGithubRepos,
} from '@sheepfold/sources/columns';
import type { Logger } from 'pino';

export interface OssDeps {
  db: Database;
  logger: Logger;
  ctx: FetchContext;
  token: string;
  llm?: Pick<Llm, 'classifyOssProjects'> | undefined;
  now?: () => Date;
}

const SEARCH_TOPICS = [
  'llm',
  'large-language-models',
  'llm-inference',
  'ai-agents',
  'agents',
  'mcp',
  'rag',
  'generative-ai',
  'chatgpt',
  'diffusion-models',
  'stable-diffusion',
  'text-to-speech',
  'speech-recognition',
  'computer-vision',
  'reinforcement-learning',
  'fine-tuning',
  'deep-learning',
  'machine-learning',
  'game-engine',
  'gamedev',
  'game-development',
  'godot',
  'unity',
  'unreal-engine',
  'bevy',
  'game',
  'games',
  'emulator',
  'minecraft',
  'roguelike',
  'procedural-generation',
  'pixel-art',
  'voxel',
] as const;

const POPULAR_PER_TOPIC = 200;
const NEW_PER_TOPIC = 100;
const TRENDING_LANGUAGES = [undefined, 'python', 'typescript', 'c++', 'rust', 'c#', 'gdscript'];
const CLASSIFY_BATCH = 20;
const MAX_CLASSIFY = 2000;
const MAX_BACKFILL = 1500;

const isoDay = (at: Date) => at.toISOString().slice(0, 10);

export async function refreshOssProjects(deps: OssDeps): Promise<void> {
  const { db, logger, ctx, token } = deps;
  const now = deps.now?.() ?? new Date();
  const log = logger.child({ column: 'oss' });

  const yearAgo = isoDay(new Date(now.getTime() - 365 * 86_400_000));
  const newSince = isoDay(new Date(now.getTime() - OSS_NEW_DAYS * 86_400_000));
  const found: GithubRepo[] = [];
  for (const topic of SEARCH_TOPICS) {
    try {
      found.push(
        ...(await searchGithubRepos(
          `topic:${topic} stars:>500 pushed:>${yearAgo} archived:false fork:false`,
          { sort: 'stars', maxResults: POPULAR_PER_TOPIC },
          ctx,
          token,
        )),
        ...(await searchGithubRepos(
          `topic:${topic} stars:>100 created:>${newSince} archived:false fork:false`,
          { sort: 'stars', maxResults: NEW_PER_TOPIC },
          ctx,
          token,
        )),
      );
    } catch (error) {
      log.warn({ err: error, topic }, '搜索 GitHub 仓库失败，跳过这个 topic');
    }
  }

  const trendingNames = new Set<string>();
  for (const since of ['daily', 'weekly'] as const) {
    for (const language of TRENDING_LANGUAGES) {
      try {
        for (const repo of await fetchGithubTrending(since, ctx, language)) {
          trendingNames.add(repo.fullName);
        }
      } catch (error) {
        log.warn({ err: error, since, language }, '读 GitHub Trending 失败');
      }
    }
  }
  const searched = new Set(found.map((repo) => repo.fullName.toLowerCase()));
  const known = new Set(
    (await findOssByNames(db, [...trendingNames])).map((row) => row.fullName.toLowerCase()),
  );
  for (const name of trendingNames) {
    if (searched.has(name.toLowerCase()) || known.has(name.toLowerCase())) continue;
    try {
      const repo = await fetchGithubRepo(name, ctx, token);
      if (repo) found.push(repo);
    } catch (error) {
      log.warn({ err: error, repo: name }, '取 Trending 上的仓库失败');
    }
  }
  const added = await saveOssRepos(
    db,
    found.filter((repo) => !repo.fork),
    now,
  );

  const classified = deps.llm ? await classifyPending(deps, now) : 0;

  const tracked = await listOssTracked(db);
  const fresh = new Set(found.map((repo) => repo.githubId));
  const stale = tracked.filter((row) => !fresh.has(row.githubId)).map((row) => row.githubId);
  try {
    await saveOssRepos(db, await fetchGithubReposByIds(stale, ctx, token), now);
  } catch (error) {
    log.warn({ err: error }, '更新开源项目星数失败，今天的记录用上次的星数');
  }
  const today = shanghaiDay(now);
  const weekAgo = shiftDay(today, -OSS_GROWTH_DAYS);
  await snapshotOssStars(db, today, weekAgo);

  const since = new Date(now.getTime() - OSS_GROWTH_DAYS * 86_400_000);
  let backfilled = 0;
  for (const project of await listOssWithoutGrowth(db, MAX_BACKFILL)) {
    try {
      const gained = await countGithubStarsSince(project.fullName, since, ctx, token);
      if (gained === null) continue;
      await saveOssWeekAgo(db, project.id, weekAgo, Math.max(0, project.stars - gained));
      backfilled += 1;
    } catch (error) {
      log.warn({ err: error, repo: project.fullName }, '回补开源项目增速失败');
    }
  }
  await pruneOssSnapshots(db, shiftDay(today, -2 * OSS_GROWTH_DAYS));

  log.info(
    { found: found.length, added, classified, tracked: tracked.length, backfilled },
    '开源项目已更新',
  );
}

async function classifyPending(deps: OssDeps, now: Date): Promise<number> {
  const { db, logger, llm } = deps;
  if (!llm) return 0;
  const pending = [
    ...(await listOssToClassify(db, MAX_CLASSIFY)),
    ...(await listOssToTranslate(db, MAX_CLASSIFY)),
  ];
  let done = 0;
  for (let start = 0; start < pending.length; start += CLASSIFY_BATCH) {
    const batch = pending.slice(start, start + CLASSIFY_BATCH);
    try {
      const results = await llm.classifyOssProjects(batch);
      for (const [index, project] of batch.entries()) {
        const result = results[index];
        if (!result) continue;
        await saveOssClassification(
          db,
          project.id,
          { category: result.category, descriptionZh: result.descriptionZh || null },
          now,
        );
        done += 1;
      }
    } catch (error) {
      logger.warn({ err: error, column: 'oss' }, '判断开源项目类别失败，下次再试');
    }
  }
  return done;
}
